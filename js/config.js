/* Logiciel de gestion SU : réglages. Même projet Firebase que le site et les boutiques. */
window.SU_FIREBASE = {
  apiKey: "AIzaSyAiVwXpq3lVcwR36p1A0by5IwN2EDN10fE",
  authDomain: "suns-boutique.firebaseapp.com",
  projectId: "suns-boutique",
  storageBucket: "suns-boutique.firebasestorage.app",
  messagingSenderId: "1041500654801",
  appId: "1:1041500654801:web:331cb809ff4d645cd349f0"
};

/* Propriétaires : voient tout, invitent et retirent. Doit correspondre aux règles Firestore. */
window.SU_OWNERS = {
  "mandiayembow4@gmail.com": { name: "Mandiaye MBOW", title: "Gérant", hello: "Mandiaye" },
  "sunsgroupesarl@gmail.com": { name: "Saloum Univers Services Groupe", title: "Entreprise", hello: "Saloum Univers Services Groupe" }
};

/* Les 4 responsables (demande du propriétaire, 09/12/2026) : ils entrent librement avec leur compte Google OU leur numéro de téléphone
   (le numéro est relié une fois à leur compte Google, js/app.js : chiefLink()), et personne ne peut leur retirer l'accès depuis la page Équipe. */
window.SU_CHIEFS = {
  "mandiayembow4@gmail.com": { name: "Mandiaye MBOW", phone: "779483690" },
  "mbow72816@gmail.com": { name: "Cheikh Tidjane MBOW", phone: "777281699" },
  "layebmw@gmail.com": { name: "Abdoulaye MBOW", phone: "775374030" },
  "elhadjihabibou775929199@gmail.com": { name: "Elhadji MBOW", phone: "775929199" }
};

window.SU_COMPANY = {
  name: "SALOUM UNIVERS SERVICES GROUPE SARL",
  motto: "L'avenir nous inspire",
  manager: "Mandiaye MBOW",
  managerPhone: "77 948 36 90",
  /* Contacts imprimés sur les factures */
  contacts: [["Abdoulaye MBOW", "77 537 40 30"], ["Mandiaye MBOW", "77 948 36 90"]],
  address: "Cité Keur Gorgui, Dakar",
  phone: "77 537 40 30",
  rccm: "SN.DKR.2026.B.10704",
  ninea: "012911922",
  site: "https://saloumuniversservices-groupe.com",
  app: "https://gestion.saloumuniversservices-groupe.com"
};

/* Rôles : chaque tâche ne voit que ses menus. */
window.SU_ROLES = {
  direction:  { label: "Chef d'entreprise", desc: "Le gérant coche ce qu'il peut voir et faire" },
  vendeur:    { label: "Vendeur / comptoir",  desc: "Fait les ventes et voit seulement ses ventes du jour" },
  ouvrier:    { label: "Ouvrier (mécanicien)", desc: "Voit les voitures à l'atelier et envoie les photos des pièces au bureau" },
  atelier:    { label: "Chef d'atelier",    desc: "Réception des voitures, travaux, pièces, rendez-vous (sans les prix)" },
  magasinier: { label: "Magasinier",        desc: "Entrées et sorties de stock, réceptions (sans les prix)" },
  comptable:  { label: "Comptable",         desc: "Créances, achats, dépenses, factures, comptabilité" },
  agro:       { label: "Responsable agro",  desc: "Ventes et commandes de la boutique Agro" },
  livreur:    { label: "Livreur",           desc: "Voit les commandes prêtes à livrer (client, téléphone, adresse) et marque « Livrée ». Pas de caisse ni de prix d'achat" }
};

/* Lieux de travail */
window.SU_SITES = ["Cité Keur Gorgui", "SA BISNESS", "SA-MBOW-BABACAR", "Tous les lieux"];

/* Catalogue : mêmes catégories que les boutiques du site (id identiques). */
window.SU_CATS = [
  { id: "bmw", label: "Pièces auto", shop: "auto" },
  { id: "agro", label: "Fruits", shop: "agro" },
  { id: "legumes", label: "Légumes", shop: "agro" },
  { id: "cereales", label: "Céréales", shop: "agro" }, /* maïs, mil, riz… (demande du propriétaire, 15/12/2026) */
  { id: "tilapia", label: "Poissons", shop: "agro" },
  { id: "transport", label: "Transport et services", shop: "transport" }
];
window.SU_UNITS = { piece: "pièce", plant: "plant", ligne: "ligne", kg: "kg", tonne: "tonne", sac: "sac", carton: "carton", caisse: "caisse", lot: "lot", litre: "litre" };
/* Pépinière (Cheikh, 25/12/2026 : « dans Vente on doit aussi pouvoir ajouter de nouveaux produits comme pépinière de légumes, fruitiers… », v975) : les plants à repiquer
   et les jeunes arbres que l'on vend. Un plant garde une vraie catégorie agro (légumes, fruits : mêmes droits, sans TVA, argent dans Saloum Agro) et la marque `pep` sur sa fiche ;
   vendu par « plant ». Son nom commence toujours par « Plant de … » (SU_PEP_NOM) : un plant de papayer ne se confond jamais avec la papaya. Même règle dans le relais (PEP, pepNom).
   Vendu aussi par « ligne » (le propriétaire, 26/12/2026, v1022) : une ligne = un rang de plants de la pépinière ; le prix est celui d'une ligne, et la vente se fait
   comme la papaya au kilo ou le manioc au sac (le nombre de lignes, ou le montant). Même liste d'unités dans le relais (S5_U) et sur la boutique (SHOP_UNITS). */
window.SU_PEP = [
  { id: "legumes", cat: "legumes", label: "Pépinière · légumes" },
  { id: "fruitiers", cat: "agro", label: "Pépinière · fruitiers" },
  { id: "autres", cat: "agro", label: "Pépinière · autres plants" }
];
window.SU_PEP_NOM = function (n) {
  n = String(n || "").replace(/\s+/g, " ").trim(); if (!n || /plant|p[ée]pini[èe]re/i.test(n)) return n;
  var up = n === n.toUpperCase(), l = up ? n : n.charAt(0).toLowerCase() + n.slice(1), v = /^[aeiouyhàâäéèêëîïôöùûüœ]/i.test(l), t = v ? "Plant d'" : "Plant de ";
  return ((up ? t.toUpperCase() : t) + l).slice(0, 120);
};
window.SU_COND = { origine: "Neuf d'origine", adaptable: "Neuf adaptable", occasion: "Occasion contrôlée" };
window.SU_DEFAULT_ALERT = 3; /* seuil d'alerte par défaut */

window.SU_IS_AGRO = function (cat) { return cat === "agro" || cat === "legumes" || cat === "cereales" || cat === "tilapia"; };
/* Activités : chaque opération appartient à une activité, pour tenir des comptes séparés. */
/* Activités (demande du propriétaire, 06/12/2026) : Saloum Automobile, Saloum Univers Services Groupe (« suns »), Saloum Agro (« agro » : fruits, légumes,
   poissons, l'argent du compte Saloum Agro) et Commun. Le code « agro » ne change pas : ventes agro, frais de Notre production et comptabilité suivent. */
/* Mandiaye et Ablaye s'envoient les documents par le numéro WhatsApp de l'entreprise, vers leur WhatsApp personnel (demande du propriétaire, 06/12/2026). */
window.SU_PAIR = {
  boss: { name: "Mandiaye MBOW", short: "Mandiaye", phone: "779483690" },
  chef: { email: "layebmw@gmail.com", name: "Abdoulaye MBOW", short: "Ablaye", phone: "775374030" }
};
/* Les vendeuses de la maison (le propriétaire, 19/12/2026 : « 10 % de chaque vente qu'elles fassent, parce que c'est elles qui vendent la plupart des papayes ») :
   seulement sur la papaya (only = début du nom) et seulement sur leurs propres ventes ; elles gardent les 10 % sur l'argent de la vente ; Cheikh ou Elhadji notent la vente.
   « Les 10 % c'est pour elles, quel que soit qui l'a vendu entre elles » (même jour) : une seule commission commune à Awa Ndiaye et Fatima Niass, pas un compte pour chacune.
   La commission devient une dépense « Commission vendeur » de Saloum Agro, sortie du même compte que l'argent de la vente (même liste dans le relais : VENDEUSES). */
window.SU_VENDEUSES = [
  { id: "maison", name: "Awa et Fatima", full: "Awa Ndiaye et Fatima Niass", rate: 10, only: "papay" }
];
/* Comptes de versement (demande du propriétaire, 06/12/2026) : l'argent qu'une personne a reçu et que Mandiaye n'a pas encore reçu.
   Quand Mandiaye confirme l'avoir reçu, le virement vers le bon compte se fait tout seul (js/caisses.js).
   agro : ses ventes agro entrent dans son compte (pas directement dans Saloum Agro) ; il les verse à Mandiaye. */
window.SU_HOLDERS = {
  "mbow72816@gmail.com": { acct: "acc-v-cheikh", name: "Versements Agro · Cheikh Tidiane MBOW", agro: true, short: "Cheikh", phone: "777281699" },
  "elhadjihabibou775929199@gmail.com": { acct: "acc-v-elhadji", name: "Versements Agro · Elhadji MBOW", agro: true, short: "Elhadji", phone: "775929199" },
  "layebmw@gmail.com": { acct: "acc-v-ablaye", name: "Argent reçu · Abdoulaye MBOW", atelier: true, short: "Ablaye", phone: "775374030" }
};
window.SU_ACTS = { auto: "Saloum Automobile", suns: "Saloum Univers Services Groupe", agro: "Saloum Agro", commun: "Commun (toutes)" };
window.SU_ACT = function (cat) { return cat === "bmw" ? "auto" : window.SU_IS_AGRO(cat) ? "agro" : "commun"; };
/* Activité principale d'une liste d'articles (selon le montant). */
window.SU_ACT_OF = function (items) { var m = {}; (items || []).forEach(function (i) { var k = i.cat ? window.SU_ACT(i.cat) : (i.kind === "mo" || i.kind === "diag" ? "auto" : ""); if (k) m[k] = (m[k] || 0) + Math.round((i.qty || 0) * (i.price || 0)); }); var ks = Object.keys(m); return ks.length ? ks.sort(function (x, y) { return m[y] - m[x]; })[0] : "commun"; };
