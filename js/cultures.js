/* Gestion SU — module Suivi des cultures (demande du propriétaire, 09/12/2026, au champ en préparant une pépinière d'oignons :
   « oui, avec plusieurs paramètres et techniques de culture, fruits comme légumes »).
   Une seule collection `cultures` : les champs (kind 'champ') et les cultures (kind 'culture').
   Chaque culture part d'une fiche technique (CROPS, d'après le rapport « Techniques de culture Saloum Agro » : « vérifié » = chiffre sourcé,
   « à valider » = à confirmer par l'ANCAR ou l'ISRA) : les étapes se datent toutes seules depuis le semis ou le repiquage et sont gardées
   dans la culture (`plan` : [{ k, d, t }]) pour que le relais envoie les rappels WhatsApp du jour à Cheikh et Elhadji (cultTick()).
   Travaux (engrais, traitement, main-d'œuvre…) avec leur coût, récoltes reliées à « Notre production » (entrée de stock), bilan.
   Dépenses payées (le propriétaire, 17-18/12/2026 : semences, engrais et traitements ont chacun leur catégorie de dépense et « parlent directement » avec le suivi
   des cultures) : une dépense reliée à une culture (expenses.culture = id) compte dans les dépenses de cette culture ; « + Dépense payée » ouvre « Nouvelle dépense »
   déjà remplie. Le coût de la semence écrit dans la fiche ne compte plus quand une dépense « Semences » est reliée (jamais deux fois).
   v949 (le propriétaire, 21/12/2026) : « Ajouter une dépense payée » en haut de la culture (engrais, traitement, journaliers, semences, arrosage, autre), tout coût d'un travail
   devient une vraie dépense reliée à la culture (WCAT), « Mettre dans Dépenses » pour un coût noté avant ; système d'arrosage de la culture (`irr`, irrSheet) ; zone de culture
   du champ (`zone`) ; carte du calcul de l'assistant courte, avec « Voir le détail ». */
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
  /* Tout travail qui a un coût est une vraie dépense (le propriétaire, 21/12/2026 : « ajouter une autre dépense, par exemple engrais, traitement, journalier, et tout
     synchroniser avec les dépenses et les comptes », v949) : sa catégorie dans Dépenses. */
  var WCAT = { 'Engrais': 'engrais', 'Traitement': 'traitements', 'Semence': 'semences', 'Main-d\'œuvre': 'journaliers', 'Sarclage': 'journaliers', 'Arrosage': 'electricite', 'Transport': 'carburant', 'Autre': 'autres' };
  /* Touches « Ajouter une dépense payée » en haut d'une culture : [catégorie, texte de la touche]. */
  var QPAY = [['engrais', 'Engrais'], ['traitements', 'Traitement'], ['journaliers', 'Journaliers'], ['semences', 'Semences'], ['eau', 'Arrosage'], ['', 'Autre dépense']];
  /* Système d'arrosage d'une culture (le propriétaire, 21/12/2026 : « et aussi définir le système d'arrosage », v949) : gardé dans la culture (`irr`),
     donné à l'assistant agronome (calcul, conseils, rappels) et lu par l'assistant WhatsApp. Sans rien d'écrit, on part de l'eau du champ. */
  /* Gaine laser (le propriétaire, 21/12/2026, capture « système d'arrosage laser » : « catégorie de système d'arrosage : ajoute laser », v950) :
     gaine souple percée de très petits trous au laser, qui donne une pluie fine à basse pression (Laser Spray, Rain Drip). */
  var IRR = { goutte: 'Goutte-à-goutte', laser: 'Gaine laser (pluie fine)', aspersion: 'Aspersion (asperseurs)', main: 'Arrosoir ou tuyau, à la main', raie: 'À la raie (rigoles)', pluie: 'Pluie seulement' };
  /* Chaque source d'eau a son propre choix (le propriétaire, 21/12/2026 : « il faut séparer toutes les sources d'eau », v951 ; avant, « Bassin, fleuve ou mare »
     était un seul choix, et l'agronome ne savait pas laquelle). Mêmes clés que IRR_S du relais. */
  var IRS = { forage: 'Forage', puits: 'Puits', robinet: 'Robinet (réseau d\'eau)', bassin: 'Bassin (réservoir)', fleuve: 'Fleuve ou rivière', mare: 'Mare', lac: 'Lac', canal: 'Canal d\'irrigation' };
  var IRP = { solaire: 'Pompe solaire', moto: 'Motopompe (essence ou gasoil)', elec: 'Pompe électrique (courant)', sans: 'Sans pompe' };
  /* Zone de culture d'un champ (le propriétaire, 21/12/2026 : l'assistant doit « savoir lire les différentes zones de culture au Sénégal et le climat », v949) :
     les 6 zones agro-écologiques ; sans choix, l'assistant la trouve d'après le lieu. Mêmes mots que ZONE_T du relais. */
  var ZONES = { arachidier: 'Bassin arachidier (Thiès, Diourbel, Fatick, Kaolack, Kaffrine)', niayes: 'Niayes (côte, de Dakar à Saint-Louis)', fleuve: 'Vallée du fleuve Sénégal (Saint-Louis, Podor, Matam)', ferlo: 'Zone sylvo-pastorale (Ferlo : Louga, Linguère)', oriental: 'Sénégal oriental (Tambacounda, Kédougou)', casamance: 'Casamance (Ziguinchor, Sédhiou, Kolda)' };
  /* Bref et clair (le propriétaire, 21/12/2026 : « il doit toujours résumer bref et clair, pas besoin de beaucoup de lignes qui ne servent à rien ») :
     la première phrase d'un texte, coupée au mot entier ; le reste se lit avec « Voir le détail » ou « voir plus ». */
  function court(s, n) { s = String(s || '').replace(/\s+/g, ' ').trim(); n = n || 110; var m = s.match(/^(.{20,}?[.;!?])(\s|$)/), f = m ? m[1].replace(/[.;]$/, '').trim() : s; return f.length > n ? f.slice(0, n).replace(/\s+\S*$/, '') + '…' : f; }
  /* Le nombre de pieds : celui que le calcul écrit donne (« … = 30 000 pieds »), s'il est différent du nombre gardé (une culture affichait 300 000 pour un calcul de 30 000). */
  function piedsOf(ai) { var t = String((ai || {}).piedsTxt || ''), rx = /=\s*(\d[\d\s\u00a0\u202f.]*)\s*pieds(?!\s*(?:\/|par\b|sur\b|au\b))/gi, m, n = 0; while ((m = rx.exec(t))) n = +m[1].replace(/[^\d]/g, '') || n; return n || +(ai || {}).pieds || 0; }
  function irrOf(c, ch) { var i = (c && c.irr) || {}; if (i.type) return i; var w = (ch || {}).water; return w === 'goutte' ? { type: 'goutte', def: 1 } : w === 'pluie' ? { type: 'pluie', def: 1 } : { def: 1 }; }
  function nb(v) { return String(v).replace('.', ','); }
  function irrTxt(i) {
    if (!i || !i.type) return ''; var L = [IRR[i.type] || i.type];
    if (i.src) L.push('eau : ' + (IRS[i.src] || i.src).toLowerCase()); if (i.pump) L.push((IRP[i.pump] || i.pump).toLowerCase());
    if (i.type !== 'pluie' && +i.n > 0) L.push(nb(i.n) + ' fois par ' + (i.per === 'sem' ? 'semaine' : 'jour') + (+i.min > 0 ? ', ' + nb(i.min) + ' minutes à chaque fois' : ''));
    if ((i.type === 'goutte' || i.type === 'laser') && +i.gaine > 0) L.push('une gaine tous les ' + nb(i.gaine) + ' cm');
    if (i.type === 'goutte') { if (+i.gout > 0) L.push('un goutteur tous les ' + nb(i.gout) + ' cm'); if (+i.debit > 0) L.push(nb(i.debit) + ' litres par heure par goutteur'); }
    /* Le type de gaine laser (v951) : son diamètre et la largeur qu'une gaine arrose, pour que l'agronome sache laquelle on utilise. */
    if (i.type === 'laser') { if (+i.diam > 0) L.push('gaine de ' + nb(i.diam) + ' mm de diamètre'); if (+i.larg > 0) L.push('une gaine arrose ' + nb(i.larg) + ' m de large'); }
    if (i.note) L.push(i.note); return L.join(' · ');
  }
  /* Culture en préparation (le propriétaire, 28/12/2026 : « on doit pouvoir ajouter une nouvelle culture avant la date du semis, pour noter le matériel acheté, comme le
     système d'irrigation » ; « et Mandiaye doit pouvoir le faire », v1023) : `prep: true`, `sow` vide, `sowP` = date prévue (facultative). Ses achats et ses travaux se notent
     déjà ; ses étapes se datent seulement quand elle commence (startSheet()). Avec une date prévue, une seule étape, « semis », pour le rappel du matin. Même chose dans cropPlan() du relais. */
  function semer(T) { return T.mode === 'pep' || T.mode === 'dir' ? 'Semis' : 'Plantation'; }
  function prepPlan(c, T) { return /^\d{4}-\d{2}-\d{2}$/.test(c.sowP || '') ? [{ k: 'semis', d: c.sowP, t: semer(T) + (semer(T) === 'Semis' ? ' prévu' : ' prévue') }] : []; }
  function prepTxt(c, T) { return 'en préparation' + (c.sowP ? ', ' + semer(T).toLowerCase() + ' ' + (semer(T) === 'Semis' ? 'prévu' : 'prévue') + ' le ' + fr(c.sowP) : ''); }
  /* Le matériel d'une culture (irrigation, outils) : catégorie « Matériel agricole » de Dépenses, déjà créée par l'équipe. */
  var MAT = ['materiel', 'Matériel (irrigation, outils…)'];
  /* Le plan daté d'une culture : chaque étape avec son jour. Les arbres : les rappels du mois, de cette année et de la suivante. */
  function plan(c) {
    if (c.prep) return prepPlan(c, CROPS[c.crop] || CROPS.autre);
    var T = CROPS[c.crop] || CROPS.autre, out = [], s = c.sow || day(), r = c.rep || (T.mode === 'pep' ? add(s, T.pep || 30) : s), shift = c.cyc && T.cyc ? c.cyc - T.cyc : 0;
    if (T.mode === 'arbre') { var y = +day().slice(0, 4); [y, y + 1].forEach(function (yy) { (T.mois || []).forEach(function (m, i) { var d = yy + '-' + ('0' + m[0]).slice(-2) + '-01'; if (d >= day().slice(0, 7) + '-01') out.push({ k: 'm' + yy + '-' + i, d: d, t: m[1] }); }); }); return out.sort(function (x, y) { return x.d < y.d ? -1 : 1; }); }
    (T.steps || []).forEach(function (st, i) { var base = st[2] === 'r' ? r : s, n = st[0] + (/[Rr]écolte|Sécher|Arrêter/.test(st[1]) ? shift : 0);
      out.push({ k: 'e' + i, d: add(base, n), t: st[1], ok: st[3] }); });
    return out.sort(function (x, y) { return x.d < y.d ? -1 : 1; });
  }
  function canW() { var a = A(), S = a.S || {}; return S.owner || S.manager || S.agroRw || a.can(['agro', 'comptable']); }

  window.SU_VIEWS.cultures = function () {
    var a = A(), esc = a.esc, ed = canW(), all = [], prods = [], EXPS = [], LIVEW = null; /* LIVEW : la fenêtre d'une culture restée ouverte se redessine quand ses données changent */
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
    /* Ce qui est écrit seulement dans la culture, ni dans Dépenses ni dans les comptes (v1041) : le coût de la semence de la fiche, un travail avec un coût noté avant la v949. */
    var seul = function (c) { var P = paid(c), sm = P.some(function (x) { return x.cat === 'semences'; }) ? 0 : (+c.seedCost || 0), W = (c.works || []).filter(function (w) { return +w.cost > 0; }); return { amt: sm + W.reduce(function (t, w) { return t + (+w.cost || 0); }, 0), n: W.length + (sm ? 1 : 0), sm: sm }; };
    /* D'où l'argent est sorti : le compte de versement de celui qui l'a notée (Cheikh, Elhadji), sinon Saloum Agro. */
    var sorti = function (x) { var h = (window.SU_HOLDERS || {})[String(x.by || '').toLowerCase()]; return x.feeOf || x.service ? '' : h && h.agro ? ' · sorti de Versements Saloum Agro' : !x.acct || x.acct === 'acc-map' ? ' · sorti de Saloum Agro' : ''; };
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
          (ed ? '<button class="btn sm" data-done="' + i + '">' + (x.c.prep ? 'Commencer' : 'Fait') + '</button>' : '') + '</div>'; }).join('') : '<div class="empty">Rien à faire dans les 14 prochains jours.</div>';
      [].forEach.call(document.querySelectorAll('#cuT [data-done]'), function (b) { b.onclick = function () { var x = todo[+b.dataset.done]; if (x.c.prep) return startSheet(x.c); mark(x.c, x.p.k, true); }; });
      var kd = function (c) { return c.sow || c.sowP || (c.createdAt ? new Date(c.createdAt).toISOString().slice(0, 10) : ''); }; /* en préparation : sa date prévue, sinon le jour où elle est notée */
      var L = cults().filter(function (c) { return flt === 'fin' ? c.status === 'fin' : c.status !== 'fin'; }).sort(function (x, y) { return kd(y) < kd(x) ? -1 : 1; });
      document.getElementById('cuL').innerHTML = L.length ? L.map(function (c) { var T = CROPS[c.crop] || CROPS.autre, pl = c.plan || [], last = pl[pl.length - 1], nx = pl.filter(function (p) { return !(c.done || {})[p.k]; })[0];
        var pc = T.mode === 'arbre' || !last || c.prep ? 0 : Math.max(0, Math.min(100, Math.round(diff(t, c.sow) / Math.max(1, diff(last.d, c.sow)) * 100)));
        return '<button type="button" class="item" data-c="' + esc(c.id) + '"><div class="grow"><b>' + esc(T.l) + (c.variety ? ' · ' + esc(c.variety) : '') + '</b><div class="small muted">' + esc([chName(c.champ), c.area ? a.fmt(c.area) + ' m²' : '', c.prep ? '' : T.mode === 'arbre' ? 'plantée le ' + fr(c.sow) : 'semée le ' + fr(c.sow)].filter(Boolean).join(' · ')) +
          (c.prep ? '<br><b style="color:var(--vert)">' + esc(prepTxt(c, T).replace(/^e/, 'E')) + '</b>' : nx ? '<br>Prochaine étape : ' + esc(nx.t) + ' (' + fr(nx.d) + ')' : '') + '</div>' + (pc ? '<div style="height:5px;background:#e6efe6;border-radius:4px;margin-top:6px"><div style="height:5px;width:' + pc + '%;background:var(--vert);border-radius:4px"></div></div>' : '') + '</div><span class="badge">' + (cost(c) ? a.fmt(cost(c)) + ' F' : 'Voir') + '</span></button>'; }).join('') : '<div class="empty">' + (flt === 'fin' ? 'Aucune culture terminée.' : 'Aucune culture en cours. Touchez « + Nouvelle culture ».') + '</div>';
      [].forEach.call(document.querySelectorAll('#cuL [data-c]'), function (b) { b.onclick = function () { open(b.dataset.c); }; });
      document.getElementById('cuP').innerHTML = champs().length ? champs().map(function (c) { var n = cults().filter(function (x) { return x.champ === c.id && x.status !== 'fin'; }).length;
        return '<button type="button" class="item" data-p="' + esc(c.id) + '"><div class="grow"><b>' + esc(c.name) + '</b><div class="small muted">' + esc([c.place, c.ha ? String(c.ha).replace('.', ',') + ' ha' : '', WATER[c.water] || '', c.soil].filter(Boolean).join(' · ')) + '</div></div><span class="badge">' + n + ' culture' + (n > 1 ? 's' : '') + '</span></button>'; }).join('') : '<div class="empty">Aucun champ. Touchez « + Nouveau champ ».</div>';
      [].forEach.call(document.querySelectorAll('#cuP [data-p]'), function (b) { b.onclick = function () { if (ed) champSheet(champs().filter(function (x) { return x.id === b.dataset.p; })[0]); }; });
    };
    var col = function () { return a.db.collection('cultures'); };
    a.sub(col().onSnapshot(function (q) { all = []; q.forEach(function (d) { if (d.id === 'ref') return applyRef(d.data()); all.push(Object.assign({ id: d.id }, d.data())); }); draw(); if (LIVEW) LIVEW(); }, function (e) {
      document.getElementById('cuT').innerHTML = '<div class="empty">La base refuse encore cette page (' + esc(e.code || 'erreur') + ') : les règles de la base doivent être mises à jour.</div>'; }));
    if (window.SU_STOCK) window.SU_STOCK.watchProducts(function (l) { if (l) prods = l.filter(function (p) { return p.own || (window.SU_IS_AGRO && SU_IS_AGRO(p.cat)); }); });
    /* Les dépenses reliées aux cultures : toujours Saloum Agro (seule lecture permise à l'équipe agro). */
    a.sub(a.db.collection('expenses').where('act', '==', 'agro').onSnapshot(function (q) { EXPS = []; q.forEach(function (d) { var x = d.data(); if (x.culture && x.status !== 'annulee') { x.id = d.id; EXPS.push(x); } }); draw(); if (LIVEW) LIVEW(); }, function () {}));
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
        '<div class="field"><span>Eau</span><div class="chips" data-liste="1" id="fW" style="flex-wrap:wrap">' + Object.keys(WATER).map(function (k) { return '<button type="button" class="chip' + ((c.water || 'arrosage') === k ? ' on' : '') + '" data-w="' + k + '">' + WATER[k] + '</button>'; }).join('') + '</div></div>' +
        '<label class="field"><span>Zone de culture</span><select class="input" id="fZ"><option value="">L\'assistant la trouve d\'après le lieu</option>' + Object.keys(ZONES).map(function (k) { return '<option value="' + k + '"' + (c.zone === k ? ' selected' : '') + '>' + esc(ZONES[k]) + '</option>'; }).join('') + '</select></label>' +
        '<label class="field"><span>Sol (facultatif)</span><input class="input" id="fS" maxlength="60" placeholder="Sableux, argileux…" value="' + esc(c.soil || '') + '"></label>' +
        '<label class="field"><span>Remarque</span><input class="input" id="fR" maxlength="200" value="' + esc(c.note || '') + '"></label>' +
        '<button class="btn full" id="fGo">Enregistrer</button>', function (el, close) {
          var w = c.water || 'arrosage', $ = function (i) { return el.querySelector('#' + i); };
          $('fW').onclick = function (e) { var b = e.target.closest('[data-w]'); if (!b) return; w = b.dataset.w; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); };
          $('fGo').onclick = function () { var n = $('fN').value.trim(), b = this; if (n.length < 2) return a.toast('Écrivez le nom du champ');
            b.disabled = true; save(c.id, { kind: 'champ', name: n, place: $('fL').value.trim(), ha: +String($('fH').value).replace(',', '.') || 0, water: w, zone: $('fZ').value, soil: $('fS').value.trim(), note: $('fR').value.trim() })
              .then(function () { close(); a.toast('Champ enregistré'); if (then) setTimeout(then, 300); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
        });
    }

    function cultSheet(c) {
      c = c || {}; var crop = c.crop || 'oignon', prep = !!c.prep, canPrep = !c.id || c.prep || (!c.rep && !(c.harvests || []).length && !Object.keys(c.done || {}).length); /* déjà commencée pour de vrai : on ne revient plus en préparation */
      a.sheet('<h2>' + (c.id ? 'Modifier la culture' : 'Nouvelle culture') + '</h2>' +
        '<div class="field"><span>Culture *</span><div><input class="input" id="kCt" maxlength="60" autocomplete="off" data-nogarde value="' + esc((CROPS[crop] || CROPS.autre).l) + '"></div><input type="hidden" id="kC" value="' + esc(crop) + '"><div class="small muted" id="kCw" hidden></div></div>' +
        '<div class="grid2f"><div class="field"><span>Variété</span><div><input class="input" id="kV" maxlength="60" placeholder="Touchez pour choisir" autocomplete="off" value="' + esc(c.variety || '') + '"></div></div>' +
        '<label class="field"><span>Champ *</span><select class="input" id="kP">' + champs().map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === c.champ ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select></label></div>' +
        '<div class="field" id="kEw"' + (canPrep ? '' : ' hidden') + '><span>Où en est cette culture ? *</span><div class="chips" data-liste="1" id="kE" style="flex-wrap:wrap"><button type="button" class="chip' + (prep ? '' : ' on') + '" data-e="0"></button><button type="button" class="chip' + (prep ? ' on' : '') + '" data-e="1"></button></div><div class="small muted" id="kEh"></div></div>' +
        '<div class="grid2f"><label class="field"><span id="kSl">Date du semis *</span><input class="input" id="kS" type="date" value="' + esc(prep ? c.sowP || '' : c.sow || day()) + '"></label>' +
        '<label class="field" id="kRw"><span>Date du repiquage (si déjà faite)</span><input class="input" id="kR" type="date" value="' + esc(c.rep || '') + '"></label></div>' +
        '<label class="field" id="kPw"><span>Surface de la pépinière (m²)</span><input class="input" id="kPa" type="number" inputmode="decimal" min="0" step="any" value="' + esc(c.pepArea || '') + '" placeholder="ex. 50"></label>' +
        '<div class="grid2f"><label class="field"><span id="kAl">Surface de la culture (m²)</span><input class="input" id="kA" type="number" inputmode="decimal" min="0" step="any" value="' + esc(c.area || '') + '" placeholder="ex. 300"></label>' +
        '<label class="field"><span>Nombre de planches ou d\'arbres</span><input class="input" id="kN" type="number" inputmode="numeric" min="0" value="' + esc(c.units || '') + '"></label></div>' +
        '<div class="grid2f"><label class="field"><span>Semence ou plants (quantité)</span><input class="input" id="kQ" maxlength="40" value="' + esc(c.seed || '') + '" placeholder="ex. 2 kg"></label>' +
        '<label class="field"><span>Coût de la semence (F), si pas noté dans Dépenses</span><input class="input" id="kK" type="number" inputmode="numeric" min="0" value="' + esc(c.seedCost || '') + '"></label></div>' +
        '<label class="field"><span>Système d\'arrosage</span><select class="input" id="kW"><option value="">— pas encore défini —</option>' + Object.keys(IRR).map(function (k) { return '<option value="' + k + '">' + esc(IRR[k]) + '</option>'; }).join('') + '</select></label>' +
        '<label class="field"><span>Produit vendu (Notre production, facultatif)</span><select class="input" id="kL"><option value="">— aucun —</option>' + prods.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === c.pid ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select></label>' +
        '<div class="note" id="kI"></div><button class="btn full" id="kGo">Enregistrer</button>', function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); };
          var info = function () { var T = CROPS[$('kC').value] || CROPS.autre;
            var arb = T.mode === 'plant' || T.mode === 'arbre', E = $('kE').children; E[0].textContent = arb ? 'Déjà plantée' : 'Déjà semée'; E[1].textContent = arb ? 'Pas encore plantée' : 'Pas encore semée';
            $('kEh').textContent = prep ? 'En préparation : notez déjà le matériel acheté (irrigation, outils), la semence, les travaux. Les étapes se calculent quand vous touchez « Commencer la culture ».' : '';
            $('kRw').hidden = T.mode !== 'pep' || prep; $('kPw').hidden = T.mode !== 'pep'; $('kAl').textContent = T.mode === 'pep' ? 'Surface repiquée, au champ (m²)' : 'Surface de la culture (m²)'; $('kSl').textContent = prep ? (arb ? 'Date prévue de la plantation (si vous la connaissez)' : 'Date prévue du semis (si vous la connaissez)') : T.mode === 'pep' ? 'Date du semis en pépinière *' : T.mode === 'dir' ? 'Date du semis *' : 'Date de plantation *';
            $('kI').innerHTML = '<b>Fiche technique · ' + esc(T.l) + '</b><br>' + esc([T.seed ? 'Semence : ' + T.seed : '', T.mode === 'pep' ? 'Pépinière : environ ' + T.pep + ' jours' : '', T.cyc ? 'Récolte : environ ' + T.cyc + ' jours après ' + (T.mode === 'pep' ? 'le repiquage' : T.mode === 'dir' ? 'le semis' : 'la plantation') : '', T.rdt ? 'Rendement : ' + T.rdt : '', T.q.length ? 'Qualités : ' + T.q.join(', ') : ''].filter(Boolean).join(' · ')) + (T.note ? '<br>' + esc(T.note) : '') + '<br><span class="small muted">Les étapes et les rappels se calculent tout seuls. « À valider » = à confirmer par l\'ANCAR ou l\'ISRA.</span>'; };
          /* Déjà semée, ou pas encore : le jour d'aujourd'hui n'est pas une date prévue (vidé) ; une date à venir veut dire « pas encore semée ». */
          var setP = function (v, keep) { prep = v; [].forEach.call($('kE').children, function (x) { x.classList.toggle('on', x.dataset.e === (v ? '1' : '0')); }); var s = $('kS'); if (!keep) s.value = v ? (s.value > day() ? s.value : c.sowP || '') : c.sow || day(); info(); };
          $('kE').onclick = function (e) { var b = e.target.closest('[data-e]'); if (b && (b.dataset.e === '1') !== prep) setP(b.dataset.e === '1'); };
          $('kS').addEventListener('change', function () { if (!prep && canPrep && !c.sow && this.value > day()) { setP(true, true); a.toast('Date à venir : la culture est notée « pas encore ' + ($('kE').children[1].textContent.split(' ').pop()) + ' »'); } });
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
          /* L'arrosage : celui de la culture, sinon celui du champ choisi (suit le champ tant qu'on n'y a pas touché). */
          var wOf = function () { return irrOf(c, champs().filter(function (x) { return x.id === $('kP').value; })[0]).type || ''; }, wTouched = !!((c.irr || {}).type);
          $('kW').value = wOf(); $('kW').onchange = function () { wTouched = true; }; $('kP').addEventListener('change', function () { if (!wTouched) $('kW').value = wOf(); });
          $('kGo').onclick = function () { var b = this, d = { kind: 'culture', crop: $('kC').value, variety: $('kV').value.trim(), champ: $('kP').value, prep: prep, sow: prep ? '' : $('kS').value, sowP: prep ? $('kS').value : c.sowP || '', rep: $('kRw').hidden ? '' : $('kR').value, area: +String($('kA').value).replace(',', '.') || 0, pepArea: $('kPw').hidden ? 0 : +String($('kPa').value).replace(',', '.') || 0, units: +$('kN').value || 0, seed: $('kQ').value.trim(), seedCost: Math.round(+$('kK').value || 0), pid: $('kL').value };
            if (!d.champ) return a.toast('Choisissez le champ'); if (!prep && !d.sow) return a.toast('Écrivez la date, ou touchez « ' + $('kE').children[1].textContent + ' »');
            /* Arachide : le cycle de la variété (90, 110 ou 125 jours) décale la récolte. */
            var m = d.variety.match(/(\d{2,3})\s*j/); if (m) d.cyc = +m[1]; else if (/73-33/.test(d.variety)) d.cyc = 110;
            if ($('kW').value && $('kW').value !== ((c.irr || {}).type || '')) d.irr = Object.assign({}, c.irr || {}, { type: $('kW').value, at: Date.now(), by: a.myName() });
            if (!c.id) d.status = 'cours'; d.plan = plan(d); d.cropL = (CROPS[d.crop] || CROPS.autre).l; d.champName = chName(d.champ); /* lus par le relais pour les rappels WhatsApp */ b.disabled = true;
            save(c.id, d).then(function (ref) {
              if (prep) { close(); a.toast('Culture en préparation enregistrée : notez maintenant ce que vous achetez'); a.log('agro', a.myName() + ' a noté la culture ' + (CROPS[d.crop] || {}).l + (d.variety ? ' ' + d.variety : '') + ' (' + prepTxt(d, CROPS[d.crop] || CROPS.autre) + ')'); if (!c.id && ref) setTimeout(function () { open(ref.id); }, 350); return; }
              close(); a.toast('Culture enregistrée. L\'assistant calcule les pieds, l\'espacement et chaque étape…'); a.log('agro', a.myName() + ' a noté la culture ' + (CROPS[d.crop] || {}).l + (d.variety ? ' ' + d.variety : ''));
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
      return { cropL: T.l, mode: T.mode, variety: c.variety || '', champName: ch.name || '', place: ch.place || '', ha: ch.ha || '', water: WATER[ch.water] || '', zone: ZONES[ch.zone] || '', arrosage: irrTxt(irrOf(c, ch)), soil: ch.soil || '', area: c.area || 0, pepArea: c.pepArea || 0, units: c.units || 0, seed: c.seed || '', prep: !!c.prep, sow: c.sow || c.sowP || '', rep: c.rep || '',
        faites: (c.plan || []).filter(function (p) { return (c.done || {})[p.k]; }).map(function (p) { return p.t; }).join(' ; '), travaux: (c.works || []).map(function (w) { return [w.d, w.t, w.x].filter(Boolean).join(' '); }).join(' ; ') }; }
    function aiPlan(c, btn) {
      if (!c || !c.id) return; var T = CROPS[c.crop] || CROPS.autre;
      return window.SU_CLIENTS.waCall('/wa/culture', { mode: 'plan', c: ctxOf(c) }).then(function (j) { var r = j && j.r; if (!r || !r.etapes || !r.etapes.length) throw 0;
        var s0 = c.sow || day(), r0 = c.rep || (T.mode === 'pep' ? add(s0, +r.pepiniere_jours || T.pep || 30) : s0), old = c.done || {};
        var pl = r.etapes.slice(0, 40).map(function (x, i) { return { k: 'a' + i, d: add(x.depuis === 'r' ? r0 : s0, +x.jour || 0), t: String(x.titre || '').slice(0, 120), x: String(x.detail || '').slice(0, 600), ok: !!x.sur }; })
          .filter(function (x) { return x.t; }).sort(function (x, y) { return x.d < y.d ? -1 : 1; });
        var ai = { pieds: +r.pieds || 0, piedsTxt: String(r.pieds_detail || '').slice(0, 300), esp: String(r.espacement || '').slice(0, 300), pep: String(r.pepiniere || '').slice(0, 400), semence: String(r.semence || '').slice(0, 300),
          intrants: (r.intrants || []).slice(0, 15).map(function (x) { return { n: String(x.nom || '').slice(0, 80), q: String(x.quantite || '').slice(0, 120), w: String(x.quand || '').slice(0, 160) }; }), recolte: String(r.recolte || '').slice(0, 300), conseil: String(r.conseil || '').slice(0, 800), at: Date.now() };
        if (c.prep) return save(c.id, { ai: ai }).then(function () { a.toast('L\'assistant a calculé ' + (piedsOf(ai) ? a.fmt(piedsOf(ai)) + ' pieds, ' : '') + 'la semence et les intrants à prévoir'); }); /* en préparation : ses étapes se datent quand elle commence */
        var u = { ai: ai, plan: pl }; Object.keys(old).forEach(function (k) { if (!/^a\d/.test(k)) u['done.' + k] = firebase.firestore.FieldValue.delete(); });
        return save(c.id, u).then(function () { a.toast('L\'assistant a préparé le plan : ' + (piedsOf(ai) ? a.fmt(piedsOf(ai)) + ' pieds, ' : '') + pl.length + ' étapes'); }); })
        .catch(function () { if (btn) btn.disabled = false; a.toast('L\'assistant n\'a pas pu calculer le plan pour l\'instant : touchez « Calcul de l\'assistant » dans la culture.'); });
    }
    /* « Commencer la culture » : le semis (ou la plantation) est fait. Tout ce qui a été noté pendant la préparation reste ; les étapes se datent depuis ce jour. */
    function startSheet(c) {
      var T = CROPS[c.crop] || CROPS.autre, arb = semer(T) !== 'Semis';
      a.sheet('<h2>Commencer la culture</h2><div class="muted small">' + esc(cName(c)) + '</div>' +
        '<label class="field"><span>' + (T.mode === 'pep' ? 'Date du semis en pépinière *' : arb ? 'Date de plantation *' : 'Date du semis *') + '</span><input class="input" id="sD" type="date" max="' + day() + '" value="' + esc(c.sowP && c.sowP <= day() ? c.sowP : day()) + '"></label>' +
        '<div class="note small">Les achats et les travaux déjà notés restent dans cette culture. Les étapes et les rappels se calculent depuis ce jour.</div><button class="btn full" id="sGo">' + (arb ? 'La plantation est faite' : 'Le semis est fait') + '</button>', function (el, close) {
          el.querySelector('#sGo').onclick = function () { var b = this, s = el.querySelector('#sD').value; if (!s) return a.toast('Écrivez la date'); if (s > day()) return a.toast('Cette date n\'est pas encore arrivée');
            var d = { prep: false, sow: s }, n = Object.assign({}, c, d); d.plan = n.plan = plan(n); b.disabled = true;
            save(c.id, d).then(function () { close(); a.toast('La culture commence. L\'assistant calcule chaque étape…'); a.log('agro', a.myName() + ' a commencé la culture ' + cName(c) + ' le ' + fr(s)); aiPlan(n); })
              .catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
        });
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
      /* La règle du Retour (le propriétaire, 21/12/2026, vidéo : la culture › « Engrais » ouvrait « Nouvelle dépense », puis le Retour ramenait à la page au lieu de la
         fenêtre de la culture : « toutes les versions doivent respecter la règle du Retour », v953) : la fenêtre de la culture n'est plus fermée ; ce qu'on ouvre depuis elle
         s'ouvre par-dessus ; le Retour, « Fermer » ou la touche du téléphone ramène à la culture, à la même hauteur. Ce qui a changé y est redessiné sur place :
         calc() relit les données, html() refait le contenu, wire() rebranche les touches, repaint() garde la hauteur, la question écrite et le détail ouvert. */
      var c, T, t, h, co, sl, ir, np, p, val, repaint = function () {};
      var calc = function () { c = cults().filter(function (x) { return x.id === id; })[0]; if (!c) return false; T = CROPS[c.crop] || CROPS.autre; t = day(); h = harv(c); co = cost(c); sl = seul(c); ir = irrOf(c, champs().filter(function (x) { return x.id === c.champ; })[0]); np = piedsOf(c.ai); p = prods.filter(function (x) { return x.id === c.pid; })[0]; val = p ? Math.round(h * (+p.price || 0)) : 0; return true; };
      if (!calc()) return;
      var html = function () { return '<h2>' + esc(T.l) + (c.variety ? ' · ' + esc(c.variety) : '') + '</h2><div class="muted small">' + esc([chName(c.champ), c.area ? a.fmt(c.area) + ' m²' : '', c.prep ? prepTxt(c, T) : 'depuis le ' + fr(c.sow)].filter(Boolean).join(' · ')) + '</div>' +
        '<div class="grid2f" style="margin:10px 0"><div class="kpi" id="oKd"><div class="muted small">Dépensé</div><b>' + a.fmt(co) + ' F</b>' + (co ? (sl.amt ? '<div class="small" style="color:var(--rouge)">' + (sl.amt >= co ? 'pas encore dans Dépenses' : 'dont ' + a.fmt(sl.amt) + ' F pas encore dans Dépenses') + '</div>' : '<div class="small muted">noté dans Dépenses</div>') : '') + '</div><div class="kpi" id="oKh"><div class="muted small">Récolté</div><b>' + a.fmt(h) + ' ' + esc(T.u) + '</b>' + (p ? '<div class="small muted">≈ ' + a.fmt(val) + ' F au prix de vente</div>' : '') + '</div></div>' +
        (p ? '<div class="note">Bénéfice estimé : <b>' + a.fmt(val - co) + ' F</b> (valeur de la récolte au prix de vente − dépenses de cette culture : travaux, semences, engrais et traitements payés)</div>' : '') +
        /* Dit tout en haut (Cheikh, 30/12/2026, photo de l'arachide, 88 000 F ; v1041) : avant, il fallait descendre jusqu'à « Travaux et dépenses » pour voir qu'un coût n'était pas dans les comptes. */
        (sl.amt ? '<div class="note"><div><b>' + a.fmt(sl.amt) + ' F écrits seulement ici.</b> Cet argent n\'est ni dans Dépenses ni dans les comptes.' + (ed ? '<div style="margin-top:8px"><button type="button" class="btn sm" id="oSl">Mettre dans Dépenses</button></div>' : '') + '</div></div>' : '') +
        (c.prep ? '<div class="note"><div><b>Culture en préparation.</b> Notez déjà le matériel acheté (irrigation, outils), la semence et les travaux du champ.' + (ed ? ' Quand c\'est ' + (semer(T) === 'Semis' ? 'semé' : 'planté') + ', touchez « Commencer la culture ».' : '') + '</div></div>' + (ed ? '<button type="button" class="btn full" data-st style="margin:0 0 12px">Commencer la culture</button>' : '') : '') +
        /* Ajouter, tout en haut (le propriétaire, 21/12/2026, vidéo : il cherchait où ajouter une dépense ; les touches étaient tout en bas, sous le long calcul de l'assistant). */
        (ed ? '<div class="cu-add"><div class="cu-add-t">Ajouter une dépense payée pour cette culture</div><div class="cu-add-r">' + (c.prep ? [MAT].concat(QPAY) : QPAY.slice(0, -1).concat([MAT], QPAY.slice(-1))).map(function (q) { return '<button type="button" class="btn sm" data-pq="' + q[0] + '">' + q[1] + '</button>'; }).join('') + '</div>' +
          '<div class="small muted">Elle est notée dans Dépenses, l\'argent sort du compte, et elle compte dans cette culture.</div>' +
          '<div class="cu-add-r" style="margin-top:8px"><button type="button" class="btn sm ghost" data-ow>+ Travail fait</button>' + (c.prep ? '' : '<button type="button" class="btn sm ghost" data-oh>+ Récolte</button>') + '</div></div>' : '') +
        '<div class="card"><div class="card-h"><span>Système d\'arrosage</span>' + (ed ? '<button type="button" class="btn sm ghost" id="oIr">' + (ir.type && !ir.def ? 'Modifier' : 'Définir') + '</button>' : '') + '</div><div style="padding:10px 12px">' +
          (ir.type ? '💧 ' + esc(irrTxt(ir)) + (ir.def ? '<div class="small muted">D\'après le champ. Touchez « Définir » pour préciser : l\'eau, la pompe, combien de fois par jour.</div>' : '') : '<span class="muted">Pas encore défini' + (ed ? ' : touchez « Définir ».' : '.') + '</span>') + '</div></div>' +
        (c.ai ? '<div class="card"><div class="card-h"><span>Calcul de l\'assistant agronome</span><button type="button" class="btn sm ghost" id="oAiT">Voir le détail</button></div><div style="padding:10px 12px">' +
          /* Bref et clair : l'essentiel en quelques lignes ; tout le calcul s'ouvre avec « Voir le détail » (rien n'est retiré). */
          '<div id="oAiS">' + [['Pieds attendus', np ? a.fmt(np) : ''], ['Espacement', court(c.ai.esp)], ['Semence', court(c.ai.semence)], ['Récolte attendue', court(c.ai.recolte)]].filter(function (x) { return x[1]; }).map(function (x) { return '<div style="margin:4px 0"><b>' + x[0] + ' :</b> ' + esc(x[1]) + '</div>'; }).join('') + '</div><div id="oAiD" hidden>' +
          (np ? '<div class="kpi" style="margin-bottom:8px"><div class="muted small">Nombre de pieds attendus</div><b>' + a.fmt(np) + ' pieds</b>' + (c.ai.piedsTxt ? '<div class="small muted">' + esc(c.ai.piedsTxt) + '</div>' : '') + '</div>' : '') +
          [['Espacement', c.ai.esp], ['Pépinière', c.ai.pep], ['Semence', c.ai.semence], ['Récolte attendue', c.ai.recolte]].filter(function (x) { return x[1]; }).map(function (x) { return '<div style="margin:6px 0"><b>' + x[0] + ' :</b> ' + esc(x[1]) + '</div>'; }).join('') +
          ((c.ai.intrants || []).length ? '<div style="margin-top:8px"><b>Intrants pour cette surface :</b>' + c.ai.intrants.map(function (x) { return '<div class="small" style="margin:4px 0">• <b>' + esc(x.n) + '</b> : ' + esc(x.q) + (x.w ? ' · ' + esc(x.w) : '') + '</div>'; }).join('') + '</div>' : '') +
          (c.ai.conseil ? '<div class="note small" style="margin-top:8px;white-space:pre-wrap">' + esc(c.ai.conseil) + '</div>' : '') + '</div>' +
          '<div class="small muted">Calculé le ' + new Date(c.ai.at).toLocaleDateString('fr-FR') + '</div></div></div>' : '') +
        (ed ? '<button class="btn ghost full" id="oAi" style="margin:6px 0">' + (c.ai ? 'Refaire le calcul de l\'assistant' : c.prep ? 'Calcul de l\'assistant : pieds, semence, intrants à prévoir' : 'Calcul de l\'assistant : pieds, espacement, étapes') + '</button>' : '') +
        '<div class="card"><div class="card-h"><span>Étapes</span></div><div class="list">' + (c.plan || []).map(function (s) { var dn = (c.done || {})[s.k], n = diff(s.d, t);
          return '<div class="item"><div class="grow">' + (dn ? '✅ ' : n < 0 ? '⚠️ ' : '⏳ ') + esc(s.t) + (s.x ? (String(s.x).length > 170 ? '<div class="small" style="margin-top:3px" data-more="' + esc(s.x) + '">' + esc(court(s.x, 150)) + ' <u>voir plus</u></div>' : '<div class="small" style="margin-top:3px">' + esc(s.x) + '</div>') : '') + '<div class="small muted">' + fr(s.d) + (dn ? ' · fait par ' + esc(dn.by || '') : '') + (s.ok === false ? ' · à valider' : '') + '</div></div>' + (!ed ? '' : c.prep ? '<button type="button" class="btn sm ghost" data-st>Commencer</button>' : '<button class="btn sm ghost" data-k="' + esc(s.k) + '">' + (dn ? 'Annuler' : 'Fait') + '</button>') + '</div>'; }).join('') + (c.prep ? '<div class="empty">Les étapes se calculent quand la culture commence.</div>' : '') + '</div></div>' +
        '<div class="card" id="oTd" style="scroll-margin-top:64px"><div class="card-h"><span>Travaux et dépenses</span>' + (ed ? '<button type="button" class="btn sm" data-pq="">+ Dépense</button>' : '') + '</div><div class="list">' + (function () {
          /* Un coût noté seulement dans la culture (avant la v949) n'est ni dans Dépenses ni dans les comptes : « Mettre dans Dépenses » en fait une vraie dépense, comptée une seule fois. */
          var P = paid(c), L = (c.works || []).map(function (w, i) { return { d: w.d || '', h: '<div class="item"><div class="grow"><b>' + esc(w.t) + '</b>' + (w.x ? ' · ' + esc(w.x) : '') + '<div class="small muted">' + fr(w.d) + ' · ' + esc(w.by || '') + (w.exp ? ' · coût noté dans Dépenses' : +w.cost > 0 ? ' · noté ici seulement, pas encore dans Dépenses ni dans les comptes' : '') + '</div>' + (ed && +w.cost > 0 ? '<div style="margin-top:4px"><button type="button" class="btn sm ghost" data-wx="' + i + '">Mettre dans Dépenses</button></div>' : '') + '</div><b>' + (w.cost ? a.fmt(w.cost) + ' F' : '') + '</b></div>' }; })
            .concat(P.map(function (x) { return { d: x.date || '', h: '<div class="item"><div class="grow"><b>💰 ' + esc(EXL(x.cat)) + '</b>' + (x.note ? ' · ' + esc(x.note) : '') + '<div class="small muted">' + fr(x.date) + ' · ' + esc(x.byName || '') + ' · payé, noté dans Dépenses' + sorti(x) + '</div></div><b>' + a.fmt(x.amount) + ' F</b></div>' }; }));
          if (c.seedCost && !P.some(function (x) { return x.cat === 'semences'; })) L.push({ d: c.sow || '', h: '<div class="item"><div class="grow"><b>Semence</b>' + (c.seed ? ' · ' + esc(c.seed) : '') + '<div class="small muted">coût écrit dans la fiche de la culture, pas encore dans Dépenses ni dans les comptes</div>' + (ed ? '<div style="margin-top:4px"><button type="button" class="btn sm ghost" id="oSx">Mettre dans Dépenses</button></div>' : '') + '</div><b>' + a.fmt(c.seedCost) + ' F</b></div>' });
          L.sort(function (x, y) { return x.d < y.d ? 1 : -1; });
          return L.length ? L.map(function (x) { return x.h; }).join('') : '<div class="empty">Aucun travail ni dépense notés.</div>'; })() + '</div></div>' +
        '<div class="card" id="oRc" style="scroll-margin-top:64px"><div class="card-h"><span>Récoltes</span>' + (ed && !c.prep ? '<button type="button" class="btn sm" data-oh>+ Récolte</button>' : '') + '</div><div class="list">' + ((c.harvests || []).length ? window.SU_NEUF(c.harvests).map(function (r) { return '<div class="item"><div class="grow">' + fr(r.d) + (r.qual ? ' · ' + esc(r.qual) : '') + '</div><b>' + a.fmt(r.q) + ' ' + esc(T.u) + '</b></div>'; }).join('') : '<div class="empty">Pas encore de récolte.</div>') + '</div></div>' +
        (T.note ? '<div class="note small">' + esc(T.note) + '</div>' : '') +
        '<div class="card"><div class="card-h"><span>Conseils de l\'assistant : techniques et intrants</span></div><div style="padding:10px 12px">' +
          '<div class="chips" data-liste="act" data-lab="Choisir une question" id="oQ" style="flex-wrap:wrap">' + QS.map(function (q, i) { return '<button type="button" class="chip" data-q="' + i + '">' + esc(q) + '</button>'; }).join('') + '</div>' +
          '<textarea class="input" id="oQt" rows="2" maxlength="600" style="margin-top:8px" placeholder="Votre question : urée, NPK, traitement, conservation…"></textarea>' +
          '<button class="btn full" id="oAsk" style="margin-top:8px">Demander à l\'assistant</button><div id="oAns"></div>' +
          ((c.advice || []).length ? '<div class="list" style="margin-top:8px">' + c.advice.slice().reverse().map(function (v) { return '<div class="item"><div class="grow"><b>' + esc(v.q) + '</b><div class="small" style="white-space:pre-wrap">' + esc(v.r) + '</div><div class="small muted">' + new Date(v.at).toLocaleDateString('fr-FR') + ' · ' + esc(v.by || '') + '</div></div></div>'; }).join('') + '</div>' : '') +
        '</div></div>' +
        (ed ? '<div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" id="oP">+ Dépense payée (engrais, traitement, journaliers…)</button><button class="btn" id="oW">+ Travail</button>' + (c.prep ? '' : '<button class="btn" id="oH">+ Récolte</button>') + '<button class="btn ghost" id="oE">Modifier</button><button class="btn ghost" id="oF">' + (c.status === 'fin' ? 'Remettre en cours' : 'Terminer la culture') + '</button></div>' : ''); };
      a.sheet(html(), function (el, close) {
        var busy = false; /* l'assistant calcule : on ne redessine pas dessous */
        var wire = function () {
          [].forEach.call(el.querySelectorAll('[data-k]'), function (b) { b.onclick = function () { mark(c, b.dataset.k, !(c.done || {})[b.dataset.k]); close(); }; });
          ask(c, el);
          var at = el.querySelector('#oAiT'); if (at) at.onclick = function () { var d = el.querySelector('#oAiD'); d.hidden = !d.hidden; el.querySelector('#oAiS').hidden = !d.hidden; this.textContent = d.hidden ? 'Voir le détail' : 'Cacher le détail'; };
          [].forEach.call(el.querySelectorAll('[data-more]'), function (x) { x.onclick = function () { x.textContent = x.dataset.more; x.removeAttribute('data-more'); x.onclick = null; }; });
          /* Les deux cases du haut mènent à leur détail, plus bas dans la fenêtre. */
          var jump = function (i) { var x = el.querySelector('#' + i); if (x) x.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
          el.querySelector('#oKd').onclick = function () { jump('oTd'); }; el.querySelector('#oKh').onclick = function () { jump('oRc'); };
          if (!ed) return;
          var later = function (f) { f(); }; /* par-dessus : la culture reste ouverte dessous (règle du Retour) */
          [].forEach.call(el.querySelectorAll('[data-pq]'), function (b) { b.onclick = function () { var k = b.dataset.pq; later(function () { payExp(c, k === 'materiel' ? { cat: 'Matériel agricole', catNew: true } : k === 'eau' ? { cat: ir.pump === 'moto' ? 'carburant' : 'electricite', note: 'Arrosage' } : { cat: k }); }); }; });
          [].forEach.call(el.querySelectorAll('[data-ow]'), function (b) { b.onclick = function () { later(function () { workSheet(c); }); }; });
          [].forEach.call(el.querySelectorAll('[data-oh]'), function (b) { b.onclick = function () { later(function () { harvSheet(c); }); }; });
          [].forEach.call(el.querySelectorAll('[data-wx]'), function (b) { b.onclick = function () { var w = (c.works || [])[+b.dataset.wx]; if (!w || !(+w.cost > 0)) return;
            later(function () { payExp(c, { cat: WCAT[w.t] || 'autres', amount: w.cost, note: [w.t, w.x].filter(Boolean).join(' : '), date: w.d, done: function (id) { if (id) workMoved(c.id, w, id); } }); }); }; });
          [].forEach.call(el.querySelectorAll('[data-st]'), function (b) { b.onclick = function () { later(function () { startSheet(c); }); }; });
          var so = el.querySelector('#oSl'); if (so) so.onclick = function () { var b = sl.n === 1 && el.querySelector('#oTd [data-wx], #oSx'); if (b) b.onclick(); else jump('oTd'); }; /* un seul coût : sa dépense s'ouvre tout de suite ; plusieurs : la liste, chacun avec sa touche */
          var sx = el.querySelector('#oSx'); if (sx) sx.onclick = function () { later(function () { payExp(c, { cat: 'semences', amount: c.seedCost, note: 'Semence' + (c.seed ? ' : ' + c.seed : ''), date: c.sow }); }); };
          el.querySelector('#oIr').onclick = function () { later(function () { irrSheet(c); }); };
          el.querySelector('#oAi').onclick = function () { var b = this; b.disabled = true; b.textContent = '⏳ L\'assistant calcule… (jusqu\'à 2 minutes)'; busy = true; aiPlan(c, b).then(function () { busy = false; repaint(true); }, function () { busy = false; repaint(true); }); };
          el.querySelector('#oE').onclick = function () { later(function () { cultSheet(c); }); };
          el.querySelector('#oF').onclick = function () { save(c.id, { status: c.status === 'fin' ? 'cours' : 'fin' }).then(function () { close(); a.toast('Enregistré'); }); };
          el.querySelector('#oW').onclick = function () { later(function () { workSheet(c); }); };
          el.querySelector('#oP').onclick = function () { later(function () { payExp(c); }); };
          if (!c.prep) el.querySelector('#oH').onclick = function () { later(function () { harvSheet(c); }); };
        }; wire();
          var bgA = el.closest('.sheet-bg'), under = false, rt = 0, sig = function () { return JSON.stringify([c, co, h, val, ir, sl, paid(c).map(function (x) { return [x.id, x.amount, x.cat]; })]); }, shown = sig();
          var isTop = function () { var L = document.querySelectorAll('.sheet-bg:not(.su-choix-bg)'); return L[L.length - 1] === bgA; };
          repaint = function (force) {
            if (!bgA || !document.body.contains(bgA) || !isTop()) return;
            if (force !== true) { if (busy) return; var ae = document.activeElement; if (ae && el.contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName)) { clearTimeout(rt); rt = setTimeout(repaint, 1500); return; } } /* on écrit : plus tard */
            if (!calc()) return close();
            if (force !== true && sig() === shown) return; /* rien n'a changé : on ne touche à rien */
            var y = el.scrollTop, q = el.querySelector('#oQt'), qv = q ? q.value : '', an = el.querySelector('#oAns'), av = an ? an.innerHTML : '', dt = el.querySelector('#oAiD'), dOpen = !!(dt && !dt.hidden);
            var head = el.querySelector(':scope>.sheet-head'), tmp = document.createElement('div'); tmp.innerHTML = html();
            var h2 = tmp.querySelector('h2'), hh = head && head.querySelector('h2'); if (h2 && hh) { hh.innerHTML = h2.innerHTML; h2.parentNode.removeChild(h2); }
            [].slice.call(el.children).forEach(function (n) { if (n !== head && !(n.classList && n.classList.contains('sheet-x'))) el.removeChild(n); });
            while (tmp.firstChild) el.appendChild(tmp.firstChild);
            wire(); shown = sig();
            q = el.querySelector('#oQt'); if (q && qv) q.value = qv; an = el.querySelector('#oAns'); if (an && av) an.innerHTML = av;
            if (dOpen) { dt = el.querySelector('#oAiD'); var at2 = el.querySelector('#oAiT'); if (dt && dt.hidden && at2) at2.onclick(); }
            el.scrollTop = y; /* à la même hauteur */
          };
          LIVEW = repaint;
          if (window.MutationObserver) { var mo = new MutationObserver(function () {
            if (!document.body.contains(bgA)) { mo.disconnect(); if (LIVEW === repaint) LIVEW = null; return; }
            if (!isTop()) { under = true; return; }
            if (under) { under = false; setTimeout(repaint, 80); clearTimeout(rt); rt = setTimeout(repaint, 1200); } /* on revient d'une fenêtre ouverte par-dessus */
          }); mo.observe(document.body, { childList: true }); }
        });
    }
    function workSheet(c) {
      a.sheet('<h2>Travail ou dépense</h2><div class="chips" data-liste="1" id="wT" style="flex-wrap:wrap">' + WORK.map(function (w, i) { return '<button type="button" class="chip' + (i ? '' : ' on') + '" data-t="' + esc(w) + '">' + esc(w) + '</button>'; }).join('') + '</div>' +
        '<label class="field"><span>Détail</span><input class="input" id="wX" maxlength="120" placeholder="ex. urée 50 kg, 3 journaliers…"></label>' +
        '<div class="grid2f"><label class="field"><span>Jour</span><input class="input" id="wD" type="date" value="' + day() + '"></label><label class="field"><span>Coût (F)</span><input class="input" id="wC" type="number" inputmode="numeric" min="0"></label></div>' +
        '<div class="small muted" id="wNt"></div><button class="btn full" id="wGo">Enregistrer</button>', function (el, close) {
          /* Tout travail avec un coût est une vraie dépense (l'argent sort du compte) : « Nouvelle dépense » s'ouvre déjà remplie et reliée à la culture
             (avant la v949 : seulement engrais, traitement et semence ; les journaliers, le sarclage, l'arrosage et le transport restaient notés dans la culture seulement). */
          var PAYK = WCAT, ty = WORK[0], nt = function () { el.querySelector('#wNt').textContent = 'Avec un coût, c\'est noté dans Dépenses (catégorie « ' + EXL(PAYK[ty]) + ' », que vous pouvez changer), relié à cette culture : l\'argent sort du compte et compte une seule fois. Déjà noté dans Dépenses ? Laissez le coût vide ici, puis dans Dépenses touchez « Catégorie et culture » pour le relier.'; }; nt();
          el.querySelector('#wT').onclick = function (e) { var b = e.target.closest('[data-t]'); if (!b) return; ty = b.dataset.t; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); nt(); };
          el.querySelector('#wGo').onclick = function () { var b = this, w = { t: ty, x: el.querySelector('#wX').value.trim(), d: el.querySelector('#wD').value || day(), cost: Math.round(+el.querySelector('#wC').value || 0), by: a.myName() };
            if (PAYK[ty] && w.cost > 0) return payExp(c, { cat: PAYK[ty], amount: w.cost, note: [ty, w.x].filter(Boolean).join(' : '), date: w.d, done: function (id) { if (id) close(); } }); /* par-dessus (règle du Retour) ; enregistrée : cette fenêtre se ferme */
            b.disabled = true;
            save(c.id, { works: firebase.firestore.FieldValue.arrayUnion(w) }).then(function () { close(); a.toast('Travail noté'); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
        });
    }
    /* Le coût d'un ancien travail vient d'être noté dans Dépenses : il ne reste plus dans la culture (jamais compté deux fois). Le travail reste, avec `exp` = la dépense. */
    function workMoved(cid, w, id) {
      var same = function (x) { return !x.exp && x.t === w.t && (x.x || '') === (w.x || '') && (x.d || '') === (w.d || '') && (+x.cost || 0) === (+w.cost || 0); };
      var go = function () { return col().doc(cid).get().then(function (d) { var L = (((d.data && d.data()) || {}).works || []).slice(), k = -1; L.forEach(function (x, i) { if (k < 0 && same(x)) k = i; }); if (k < 0) return;
        L[k] = Object.assign({}, L[k], { cost: 0, costOld: +w.cost || 0, exp: id }); return save(cid, { works: L }); }); };
      return go().catch(function () { return go(); }).catch(function () { a.toast('La dépense est notée dans Dépenses, mais son coût est resté aussi dans la culture (compté deux fois ici). Annulez cette dépense dans Dépenses, puis réessayez.'); });
    }
    /* Système d'arrosage de la culture (v949) : le genre, d'où vient l'eau, la pompe, combien de fois ; pour le goutte-à-goutte, les gaines et les goutteurs. */
    function irrSheet(c) {
      var i0 = irrOf(c, champs().filter(function (x) { return x.id === c.champ; })[0]), ty = i0.type || '', src = i0.src || '', pump = i0.pump || '', per = i0.per === 'sem' ? 'sem' : 'jour';
      var chips = function (id, M, cur, at) { return '<div class="chips" data-liste="1" id="' + id + '" style="flex-wrap:wrap">' + Object.keys(M).map(function (k) { return '<button type="button" class="chip' + (cur === k ? ' on' : '') + '" ' + at + '="' + k + '">' + esc(M[k]) + '</button>'; }).join('') + '</div>'; };
      var num = function (id, v, ph) { return '<input class="input" id="' + id + '" type="number" inputmode="decimal" min="0" step="any" value="' + esc(v || '') + '" placeholder="' + ph + '">'; };
      a.sheet('<h2>Système d\'arrosage</h2><div class="muted small">' + esc(cName(c)) + '</div>' +
        /* Une liste (pas des touches) : c'est la première case de la fenêtre, elle reste en haut à l'ouverture. */
        '<label class="field"><span>Comment cette culture est arrosée *</span><select class="input" id="iT"><option value="">— choisir —</option>' + Object.keys(IRR).map(function (k) { return '<option value="' + k + '"' + (ty === k ? ' selected' : '') + '>' + esc(IRR[k]) + '</option>'; }).join('') + '</select></label>' +
        '<div id="iW"><div class="field"><span>D\'où vient l\'eau</span>' + chips('iS', IRS, src, 'data-v') + '</div>' +
        '<div class="field"><span>La pompe</span>' + chips('iP', IRP, pump, 'data-v') + '</div>' +
        '<div class="field"><span>Combien de fois on arrose</span><div class="chips" data-liste="1" id="iR"><button type="button" class="chip' + (per === 'jour' ? ' on' : '') + '" data-v="jour">Par jour</button><button type="button" class="chip' + (per === 'sem' ? ' on' : '') + '" data-v="sem">Par semaine</button></div></div>' +
        '<div class="grid2f"><label class="field"><span id="iNl">Nombre de fois</span>' + num('iN', i0.n, 'ex. 2') + '</label><label class="field"><span>Minutes à chaque fois</span>' + num('iM', i0.min, 'ex. 30') + '</label></div>' +
        '<div id="iG"><div class="small muted" id="iGh" style="margin:2px 0 6px">Goutte-à-goutte, si vous le savez (facultatif) :</div>' +
        '<div class="grid2f"><label class="field"><span>Écart entre deux gaines (cm)</span>' + num('iGa', i0.gaine, 'ex. 40') + '</label><label class="field" id="iGtW"><span>Écart entre deux goutteurs (cm)</span>' + num('iGt', i0.gout, 'ex. 20') + '</label></div>' +
        '<label class="field" id="iDeW"><span>Débit d\'un goutteur (litres par heure)</span>' + num('iDe', i0.debit, 'ex. 1,6') + '</label>' +
        /* Gaine laser : laquelle on utilise (le propriétaire, 21/12/2026 : « est-ce que l'assistant connaît le type de laser qu'on utilise », v951). */
        '<div id="iLz" style="margin-top:10px"><div class="grid2f"><label class="field"><span>Diamètre de la gaine (mm)</span>' + num('iLd', i0.diam, 'ex. 40') + '</label><label class="field"><span>Largeur arrosée par une gaine (m)</span>' + num('iLw', i0.larg, 'ex. 4') + '</label></div>' +
        '<div class="small muted">Le diamètre est écrit sur le rouleau (25, 32, 40, 50 mm…). La largeur arrosée : pendant l\'arrosage, mesurez la bande mouillée d\'un bord à l\'autre.</div></div></div></div>' +
        '<label class="field"><span>Remarque</span><input class="input" id="iX" maxlength="160" placeholder="ex. arrosage le matin et le soir" value="' + esc(i0.note || '') + '"></label>' +
        '<div class="small muted">L\'assistant agronome en tient compte pour ses calculs et ses conseils.</div><button class="btn full" id="iGo">Enregistrer</button>', function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); }, f = function (i) { var v = parseFloat(String($(i).value).replace(',', '.')); return v > 0 ? Math.round(v * 100) / 100 : 0; };
          var pick = function (id, set, free) { $(id).onclick = function (e) { var b = e.target.closest('[data-v]'); if (!b) return; var v = b.dataset.v, cur = set(); v = free && cur === v ? '' : v; set(v); [].forEach.call(this.children, function (x) { x.classList.toggle('on', x.dataset.v === v); }); show(); }; };
          var show = function () { var las = ty === 'laser'; $('iW').hidden = ty === 'pluie'; $('iG').hidden = ty !== 'goutte' && !las; $('iGtW').hidden = las; $('iDeW').hidden = las; $('iLz').hidden = !las; /* gaine laser : l'écart entre deux gaines, son diamètre et la largeur qu'elle arrose */
            $('iGh').textContent = (las ? 'Gaine laser' : 'Goutte-à-goutte') + ', si vous le savez (facultatif) :'; $('iGa').placeholder = las ? 'ex. 400' : 'ex. 40'; $('iNl').textContent = per === 'sem' ? 'Nombre de fois par semaine' : 'Nombre de fois par jour'; };
          $('iT').onchange = function () { ty = this.value; show(); }; pick('iS', function (v) { if (v !== undefined) src = v; return src; }, true); pick('iP', function (v) { if (v !== undefined) pump = v; return pump; }, true); pick('iR', function (v) { if (v !== undefined) per = v; return per; });
          show();
          $('iGo').onclick = function () { var b = this; if (!ty) return a.toast('Choisissez comment la culture est arrosée');
            var d = { type: ty, note: $('iX').value.trim(), at: Date.now(), by: a.myName() };
            if (ty !== 'pluie') { d.src = src; d.pump = pump; d.per = per; d.n = f('iN'); d.min = f('iM'); }
            if (ty === 'goutte' || ty === 'laser') d.gaine = f('iGa');
            if (ty === 'goutte') { d.gout = f('iGt'); d.debit = f('iDe'); }
            if (ty === 'laser') { d.diam = f('iLd'); d.larg = f('iLw'); }
            b.disabled = true; save(c.id, { irr: d }).then(function () { close(); a.toast('Arrosage enregistré : ' + IRR[ty] + '. Pour que l\'assistant en tienne compte, touchez « Refaire le calcul de l\'assistant ».'); a.log('agro', a.myName() + ' a défini l\'arrosage de ' + cName(c) + ' : ' + irrTxt(d)); })
              .catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
        });
    }
    function harvSheet(c) {
      var T = CROPS[c.crop] || CROPS.autre, p = prods.filter(function (x) { return x.id === c.pid; })[0], S = window.SU_STOCK, SITES = (S && S.SITES || []).filter(function (x) { return x && x !== 'Tous les lieux'; });
      a.sheet('<h2>Récolte</h2><div class="muted small">' + esc(T.l) + (p ? ' · le stock de « ' + esc(p.name) + ' » monte aussi (Notre production)' : ' · reliez un produit (Modifier) pour que le stock monte') + '</div>' +
        '<div class="grid2f"><label class="field"><span>Jour</span><input class="input" id="hD" type="date" value="' + day() + '" max="' + day() + '"></label><label class="field"><span>Quantité (' + esc(p ? S.unitOf(p) : T.u) + ')</span><input class="input" id="hQ" type="number" inputmode="decimal" min="0" step="any"></label></div>' +
        (T.q.length ? '<div class="field"><span>Qualité</span><div class="chips" data-liste="opt" id="hK">' + T.q.map(function (k) { return '<button type="button" class="chip" data-k="' + k + '">' + k + '</button>'; }).join('') + '</div></div>' : '') +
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
