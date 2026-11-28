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
  "sunsgroupesarl@gmail.com": { name: "Compte de l'entreprise", title: "Propriétaire", hello: "SUNS Groupe" }
};

window.SU_COMPANY = {
  name: "SALOUM UNIVERS SERVICES GROUPE SARL",
  motto: "L'avenir nous inspire",
  manager: "Mandiaye MBOW",
  site: "https://saloumuniversservices-groupe.com",
  app: "https://gestion.saloumuniversservices-groupe.com"
};

/* Rôles : chaque tâche ne voit que ses menus. */
window.SU_ROLES = {
  vendeur:    { label: "Vendeur / caisse",  desc: "Caisse, devis, commandes des boutiques, clients" },
  magasinier: { label: "Magasinier",        desc: "Stock, réceptions fournisseurs, transferts, retours" },
  atelier:    { label: "Chef d'atelier",    desc: "Réparations, rendez-vous, véhicules, pièces utilisées" },
  comptable:  { label: "Comptable",         desc: "Factures, dépenses, créances, dettes, comptabilité OHADA" },
  agro:       { label: "Responsable agro",  desc: "Boutique Agro : fruits, légumes, tilapia, commandes" }
};

/* Lieux de travail */
window.SU_SITES = ["Cité Keur Gorgui", "Tous les lieux"];
