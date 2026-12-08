# Règles permanentes du logiciel Gestion SU

- **L'écran reste toujours là où on l'a laissé, sur toutes les pages** (demande du propriétaire, à protéger pour toujours).
  Le mécanisme est central, dans `js/app.js` : `savePos()` + `snapPage()` en quittant une page, `restorePos(y, clé)` au Retour
  (photo `#suSnap` affichée à la même hauteur pendant le rechargement), et arrêt immédiat dès qu'on touche l'écran.
  Ne jamais l'enlever ni le contourner. Une nouvelle page doit passer par `shell()` / `route()` pour en profiter.
  Aussi : `holdCheck()` remet la hauteur si la page se redessine toute seule.
- **Chaque page reste comme on l'a laissée, 7 jours** (demande du propriétaire, 05/12/2026, choix « B », sans exception), dans `js/garde.js` :
  ce qu'on a écrit (seulement les cases touchées, `data-gu`), les onglets choisis et la fenêtre ouverte depuis la page (rouverte en touchant la même touche,
  puis remplie) sont gardés sur l'appareil (`su_garde_<compte>`). Tout s'efface quand on termine (Enregistrer, Encaisser, Valider… : `FIN`),
  quand on ferme la fenêtre (Fermer, Retour) ou par « Recommencer ». En revenant, le rappel « Vous étiez en train de faire : … » (`.su-garde`).
  `route()` appelle `SU_GARDE.leave()` puis `arrive()`, `sheet()` appelle `opened()` et `closed()`. Les 5 comptoirs de Nouvelle vente et la fiche de
  réception ont leur propre garde (aussi 7 jours) ; ils sont dans la liste. Une case qui ne doit pas être gardée : `data-nogarde`.
- **Le logiciel rouvert repart du tableau de bord** (`if (!location.hash) …` dans `app.js`), avec « Travail en cours » : pour le gérant, la boîte verte des alertes est partagée en deux, Alertes à gauche et Travail en cours à droite
  (`.db-al2`, `SU_GARDE.tcBtn()`, liste dans une fenêtre) ; pour les autres, une carte en haut (`#suEnCours`) :
  tout ce qui a été laissé en route, chaque ligne ramène à sa page. Une page ouverte par le menu commence tout en haut ; le Retour remet où l'on était.
  Le menu suit toujours la page : seule la rubrique de la page ouverte est dépliée (`menuPick` dans `menuHTML()`), les autres sont fermées.
  WhatsApp fermé puis rouvert repart de la liste (discussion, recherche, filtre de date et PDF fermés).
  `outils/verif-ecran.js` le vérifie à chaque envoi (GitHub Actions) : il doit rester vert.
- **Le glissement du doigt marche partout sur téléphone** (demande du propriétaire, 05/12/2026), dans `chipRows()` de `js/app.js` :
  avec des onglets en haut, on glisse d'un onglet à l'autre ; sans onglets, ou au premier et au dernier onglet, on glisse vers la page
  d'à côté dans la même rubrique du menu (`pages()`). WhatsApp, les fenêtres et les zones qui défilent de côté gardent leur propre geste.
- Sur téléphone, un lien du menu doit ouvrir sa page (ne pas revenir au tableau de bord) : garde `ovHash` dans `popstate`.
- **Résistant et fluide** (demande du propriétaire, à protéger pour toujours), dans `js/app.js` :
  `live()` charge une seule fois les grandes listes pour tout le logiciel (utiliser `a.live('collection')` au lieu de `a.db.collection('collection').onSnapshot`),
  `reportErr()` + `error`/`unhandledrejection` (une erreur ne casse rien), garde du double appui (900 ms), recherche qui attend 170 ms,
  « Chargement… » remplacé par « Réessayer » après 12 s, `watchMore()` (Afficher plus automatique), et `sw.js` qui garde les fichiers (démarrage instantané).
  Toute nouvelle liste longue : afficher par morceaux avec un bouton `#moreBtn`.
- **Les touches parlent clairement** (demande du propriétaire, 05/12/2026) : chaque touche a un texte simple et **l'icône de sa tâche**, posée toute seule
  par `iconize()` dans `js/app.js` d'après son texte (`BTN_IC` ; icônes dans `I`). Couleurs des touches : **seulement celles des deux sociétés**
  (Saloum Univers Services Groupe : vert et blanc, pas de noir ; Saloum Automobile : rouge), bloc « Touches (v510) » de `css/app.css`
  (`--vert`, `--rouge`). Depuis la v512, **tout le logiciel** n'utilise que ces deux familles (plus le blanc et le gris) : plus de bleu, violet, orange ni doré,
  dans `css/app.css` comme dans les couleurs écrites dans `js/` (sauf la page WhatsApp, les PDF et le logo Google). Une nouvelle couleur se prend dans ces deux familles.
  Ne pas agrandir les touches. Chaque fenêtre a « Retour » (flèche, à gauche du titre, `.sheet-back`) et chaque page le
  « Retour » de la barre du haut. Un choix entre les deux sociétés montre pour chacune son logo, sa couleur et son nom.
- **Barre de défilement visible dans les rubriques** (demande du propriétaire, 07/12/2026) : les rangées d'onglets (`.chips`, `.db-per`) et les tableaux qui défilent de côté (`.tw`, `.db-scroll`, `.at-scroll`, `.o-tw`) montrent une fine barre verte (fin de `css/app.css`), le menu aussi ; sur Chrome Android, ne pas imposer `scrollbar-width` (sinon la barre verte disparaît) : ne plus la cacher.
- **Jamais de doublon, dans tout le logiciel** (demande du propriétaire, 07/12/2026 : « qu'il prenne le temps de comparer tous les détails pour ne pas se tromper de bonne foi ») :
  avant d'enregistrer, chaque page cherche si la même chose existe déjà et le montre au-dessus de la touche (`SU.dupWarn(touche, lignes, quoi)` ; `SU.dupGate(touche, chercher, quoi)`
  au début d'un `onclick`) ; il faut toucher une 2e fois pour enregistrer quand même. Branché : dépense (même montant à 2 jours près), paiement d'un client (même montant le même jour),
  vente à la caisse (même total et mêmes articles en 30 min), nouveau produit (même nom ; même référence ou code-barres = refusé), nouveau client (même nom ; même numéro = refusé),
  réparation (véhicule déjà à l'atelier), rendez-vous (même client le même jour), devis (même client et même total en 3 jours), commande fournisseur (mêmes produits en 3 jours).
  **Reçus** (relais) : `recuDup()` compare avec toutes les dépenses et celles qui attendent un « oui » ; sûr (même fournisseur + même numéro, mêmes lignes + même montant,
  ou même montant + même jour + même fournisseur) → refusé (« déjà noté »), aussi juste avant d'écrire ; possible (même montant à 2 jours près) → ⚠️ dans la fiche.
  `recuRead()` relit le reçu avec Opus, plus attentif, si la 1re lecture n'est pas sûre ou si les lignes ne donnent pas le total. Par WhatsApp : rendez-vous du même client
  le même jour refusé ; vente, paiement et commande pareils → ⚠️ dans la fiche (`dupVente()`, `dupPaie()`). Toute nouvelle page qui enregistre doit faire pareil.
- **Toutes les cases de chiffres sont des touches** (demande du propriétaire, 07/12/2026, « sans exception ») : chaque `.kpi` du logiciel est décorée comme les tuiles du tableau de bord
  (contour vert pâle, coin rouge, filet vert et rouge en bas, fin de `css/app.css`) avec « Voir le détail › », posé tout seul par `kpiWire()` dans `js/app.js`.
  Une page peut donner son propre détail (`onclick`, `data-k`, lien) ; sinon `kpiGeneric()` montre le chiffre et toutes les lignes de la liste qu'il résume (recherche, chaque ligne ramène à la vraie ligne).
  **Le détail s'ouvre à droite comme au tableau de bord** : une fenêtre ouverte juste après avoir touché une `.kpi` devient un panneau à droite sur toute la hauteur (`kpi-side` dans `sheet()`), plein écran sur téléphone.
- **Vue dégagée** (demande du propriétaire, 05/12/2026) : ce qui ne peut pas servir là où il est ne s'affiche pas ; ce qui est utilisable n'est jamais retiré.
  `tidy()` dans `js/app.js` cache les filtres au repos d'une liste vide (dates, liste « Tous… », recherche) et les compteurs d'étapes de l'atelier
  quand ils sont tous à zéro ; tout revient dès qu'une ligne arrive (`.su-hid`, `data-tidy`). Un filtre déjà réglé reste visible.
- **Le numéro de version en bas du menu** (demande du propriétaire, 08/12/2026) : « Version NN » (`.mi-ver`, fin de `menuHTML()`), pour voir si l'appareil a la dernière version.
- **L'heure dans la barre du haut** (demande du propriétaire, 05/12/2026) : `clockHTML()` dans `app.js` (`#tbClock`, heure de Dakar, date en petit,
  deux points qui clignotent), juste avant le compte ; le nom du compte est replié sur deux lignes (`.tb-un`) pour laisser la place.
- Le bouton « Fermer » (texte, pas de croix) reste toujours visible en haut de chaque fenêtre, même quand on a descendu : en-tête collé `.sheet>.sheet-head` (titre à gauche, « Fermer » à droite), fabriqué par `sheet()` dans `app.js`.
- **Tous les messages envoyés s'affichent dans Messages** (demande du propriétaire, 06/12/2026) : chaque envoi du relais (réponses, rappels, rendez-vous,
  assistant, message « tache_attente » à Mandiaye) passe par `waNote()` dans `outils/saloum-envoi.js`, **même refusé par Meta** (`fail` : le texte de l'erreur,
  numéro `x-…` donné par `waNote()`). `sort()` de `js/wamsg.js` l'affiche alors comme un échec. Un nouvel envoi doit toujours appeler `waNote()`.
  Toutes les réponses des clients aussi : `msgText()` du relais lit chaque genre de message (texte, légende, touche de réponse rapide d'un modèle,
  choix d'une liste, réaction, position, contact…) ; les réponses par touche vont aussi à l'assistant. `TYPN` dans `wamsg.js` nomme les anciens messages sans texte.
  Le relais lit le journal (`wa-log/`, `wa-arch/`) page par page avec `r2All()` : R2 rend parfois moins de 1000 lignes par page ; ne jamais lire seulement la 1re page.
- **L'assistant s'appelle Modou Khayri Ndiaye** (demande du propriétaire, 06/12/2026) : `AI_NAME` dans le relais ; il se présente et signe ainsi (`AI_SIGN` : « Modou Khayri Ndiaye, l'assistant de Saloum Automobile »), avec les clients comme avec Mandiaye et l'équipe.
- **L'assistant exécute les ordres de Mandiaye** (demande du propriétaire, 06/12/2026, `aiBossAgent()` du relais) : il lit tout (clients, comptes,
  créances, ventes, pièces, réparations, rendez-vous) et prépare puis fait, après le « oui » de Mandiaye : relevé, rappel, message, pause des rappels,
  **encaisser un paiement** (factures les plus anciennes d'abord, échange compris), **noter une dépense**, **prendre un rendez-vous**, **désactiver un véhicule**,
  **noter une récolte** (`bossOrder()` prépare, `aiTaskDo()` écrit, kinds `paie`, `depense`, `rdv`, `vehoff`, `recolte`, tout noté au journal).
  **Il sait tout faire comme Mandiaye** (demande du propriétaire, 06/12/2026, `bossOrder2()` prépare, `aiTaskDo2()` écrit) : **faire_vente** (kind `vente` ; **plusieurs moyens sur une seule facture** (demande du propriétaire, 07/12/2026 : « une seule facture, 41 000 F espèces et 5 000 F Wave », comme « Plusieurs moyens » de la caisse) : `paiements` [{moyen, montant}] → la vente passe « à crédit » avec `split` et un vrai paiement (`payments`) par moyen, écrits ensemble ; ce qui n'est pas couvert reste à crédit (nom et numéro obligatoires) ; jamais deux ventes pour ça ; la facture PDF montre « Payé : … + … » ; **lieux** : tous les lieux ouverts du logiciel (`settings/sites`, `openSites()`), Ngayen Daour compris ; une vente agro sans boutique dite sort du lieu du produit (celui de son premier mouvement de stock, ex. Ngayen Daour), jamais de Cité Keur Gorgui par défaut (demande du propriétaire, 07/12/2026) ; une ligne peut donner le **montant** au lieu de la quantité : « papaya 76 400 F » → quantité = montant ÷ prix, la ligne fait juste ce montant, sans demander le poids :
  mêmes règles que la caisse : numéro V… ou FAC… du même compteur, stock qui sort par boutique, récolte « d'après la vente » pour notre production, TVA SUNUS,
  agro → Saloum Agro, compte de l'argent comme `SU_ACCT.co`, crédit seulement avec nom et numéro ; alerte « stock bas » après la vente),
  **modifier_facture** (kind `factedit`, comme `editSale()` : liste complète des articles, stock à la différence, supplément sur facture payée → toujours demander
  « oui il a payé / non » ; « non » = à crédit + vrai paiement de ce qui était payé ; factures d'avant décembre 2026 : seulement dans le logiciel),
  **changer_prix** (`prix`), **corriger_stock** (`stock`, comptage), **changer_proprietaire_vehicule** (kind `vehown`, demande de Mandiaye du 06/12/2026 : « ce numéro n'est pas celui du propriétaire, enlève le numéro, garde la voiture » : le véhicule passe à un autre client, ou à une fiche sans téléphone `ancien-<plaque>` au nom du vrai propriétaire ; l'ancien client perd l'alias de la plaque ; factures et réparations ne bougent pas), **creer_client** (`client`), **commande_fournisseur** (`cmdfourn` : `suppliers/<id>.orders.<A…>`,
  avec ou sans prix, à envoyer depuis Achats › Commandes). L'équipe agro (Cheikh, El Hadji) peut aussi `faire_vente` (produits agro seulement, l'argent
  va dans son compte de versement) et `corriger_stock` (agro).
  **Facture PDF par le relais** : `pdfInvoice()` (même style que les relevés) ; après `faire_vente`, la facture part au client (`envoyer_facture`, oui par défaut
  s'il a un numéro) avec le modèle `document_client` (`sendDocPdf()`, marche hors des 24 heures) ; outil `envoyer_facture` (kind `envfac`) pour toute facture. **« Envoie-moi la facture »** (`a_moi`, demande du propriétaire, 06/12/2026, pour Cheikh, Ablaye, El Hadji et Mandiaye) : le PDF part tout de suite sur le WhatsApp de celui qui demande (sans « oui ») ; l'équipe ne peut l'envoyer qu'à elle-même. Après une vente par WhatsApp, si le client n'a pas de numéro, la facture part en PDF à celui qui a vendu (`t.who.tel`, sinon Mandiaye).
  Les **commandes de la semaine** (« À commander » du lundi, kind `commande`) se créent maintenant à la nouvelle façon (`ordCreate()` : commande sur la fiche
  du fournisseur, avec ou sans prix), plus comme achat « commandé ». **Crédit de la voix** : `elCredit()` (si la clé ElevenLabs a le droit « Utilisateur ») ;
  sinon le relais compte lui-même les caractères lus ce mois-ci (`elCount()`, `ai/conv/_voixCompte`, départ réglé par `/wa/setup/voix` avec `deja`), sur
  `ELEVEN_LIMIT` crédits (ou `limite` donné à `/wa/setup/voix` ; formule Creator prise le 06/12/2026 : 127 113 crédits) ; `aiHealth()` prévient sous 20 %. **Prévenir à temps** : `aiRdvSoon()` envoie à Mandiaye un rappel 15 à 50 minutes avant chaque
  rendez-vous du jour. **Langue** : français de tous les jours (Français et Sénégalais), wolof normal et naturel des Sénégalais de tous les jours, jamais
  le wolof artificiel des vidéos d'IA (TikTok). Un ordre
  reçu en message vocal doit être réécrit. `BOSS_MAP` donne à l'assistant la carte du logiciel avec les mots exacts des touches : toute nouvelle touche
  ou page importante s'y ajoute. Une nouvelle action se fait toujours en deux temps (préparer, puis « oui »).
  Aiguillage (`aiBossIn()`) : seuls « oui », « non », « N correction » et un long message transmis (client, fournisseur, photo) restent directs ;
  tout autre ordre ou question va à l'agent (il cherchait trop peu et répondait « je ne trouve pas »). `aiWriteTo()` cherche comme `chercher_client`
  (nom approchant, plaque) et accepte plusieurs numéros. **Sonnet retiré** (décision du propriétaire, 07/12/2026 vers 21 h : « supprimer Sonnet, c'est mieux de laisser Opus gérer le système ») : `AI_MIX = false`, tout passe par Opus (plus lent et plus cher, mais un seul modèle), sans 2e essai. Pour remettre le mélange : `AI_MIX = true`. **Mélange des modèles** (quand `AI_MIX = true` ; accord du propriétaire, 06/12/2026, pour la vitesse et le coût) : **Sonnet** (`AI_FAST`, deux fois plus rapide et moins cher) pour les questions et demandes simples, le tri `aiBossTalk()` et les clients (sauf photo, document ou long message) ; **Opus** (`AI_MODEL`) pour les ordres qui touchent l'argent, les factures, le stock, les rendez-vous, les relevés et rappels (`AI_HEAVY`, `aiHeavy()`), les messages de plus de 280 caractères et les vocaux trop courts ou pas clairs. `env.FAST` choisit dans `aiCall()` ; si Sonnet répond mal, Opus reprend tout seul ; et si Sonnet répond « je ne peux pas / je ne trouve pas… » sans rien préparer, Opus refait la même demande et seule sa réponse part (`aiBossAgent()` → `aiBossAgent1()`, `env.HEAVY`). Haiku n'est plus utilisé.
  **Il connaît tout, comme le développeur** (demande du propriétaire, 06/12/2026) : ce fichier CLAUDE.md est son guide (`bossGuide()` le lit sur le site
  toutes les 30 minutes) : **chaque nouveauté décrite ici, il la connaît sans qu'on la lui apprenne ; garder ce fichier juste et complet est donc obligatoire.**
  Il a une mémoire qui ne s'efface pas (`retenir`, `oublier`, `ai/conv/_memoire`), lit toutes les données (`lire_donnees`, lecture seule), voit ses
  15 dernières tâches et sait refaire une tâche annulée (`refaire_tache`) ; la discussion gardée passe à 40 messages. Le gros texte fixe est mis en cache chez Claude.
- **Messages WhatsApp : un seul mode d'utilisation, celui du téléphone** (demande du propriétaire, 05/12/2026), dans `js/wamsg.js` :
  une seule colonne (la liste, puis la discussion qui glisse), en-têtes fins, loupe, menu ⋮, PDF qui s'ouvre à l'intérieur.
  Sur téléphone il prend tout l'écran. Sur grand écran (1100 px et plus) c'est une colonne étroite à droite (`#waDockBox`, hors de la page) :
  elle reste ouverte pendant qu'on change de page, et une fois fermée le logiciel reprend tout l'écran (`body.wa-dk`, `body.wa-fold`).

- **Les données de l'ancien logiciel sont nos propres données** (demande du propriétaire, à protéger pour toujours) :
  le logiciel respecte ce qui est enregistré et calcule les factures, achats et paiements repris de l'ancien logiciel
  exactement comme les siens. Un paiement ou un avoir saisi aujourd'hui sur une ancienne pièce compte partout
  (tableau de bord, Clients, Achats, Toutes les ventes, fiches). Un même chiffre (ex. « Ventes dues ») se calcule
  d'une seule façon, pièce par pièce : deux pages ne doivent jamais afficher deux montants différents.

# Guide du projet

Logiciel interne de SALOUM UNIVERS SERVICES GROUPE SARL (Dakar) : ventes, caisse, stock, atelier auto,
clients, achats, devis, comptabilité, équipe, assistant WhatsApp. Publié par GitHub Pages sur
https://gestion.saloumuniversservices-groupe.com (fichier `CNAME`). Application web installable (PWA, `manifest.json`).

## Langue
- Répondre à l'utilisateur en français simple.
- Texte de l'interface, commentaires du code et messages de commit en français simple.
  Les utilisateurs sont des vendeurs, mécaniciens et magasiniers : des phrases courtes, sans jargon informatique.

## Pas de build, pas de dépendances
- HTML, CSS et JavaScript à la main, sans framework, sans npm et sans étape de build. Ce qui est sur `main` est en ligne.
- Firebase (compat) est chargé depuis gstatic dans `index.html`.
- `js/vendor/` contient des outils extérieurs (jsPDF, qrcode, opus-recorder). On ne les retouche pas à la main :
  une mise à jour remplace le fichier entier et change son `?v=` là où il est chargé.
- À chaque envoi, GitHub Actions (`.github/workflows/verif.yml`) vérifie les fichiers (`node --check`) et l'écran (`outils/verif-ecran.js`).
  Avant chaque commit, faire la même chose :
  ```bash
  for f in js/*.js sw.js outils/*.js; do node --check "$f" || exit 1; done; node outils/verif-ecran.js
  ```
- Pour voir la page : `python3 -m http.server 8000` puis http://localhost:8000.
  La connexion et Firestore (projet `suns-boutique`, la vraie base) sont nécessaires pour aller plus loin que l'écran de connexion.

## Version : à changer à chaque modification publiée
Le numéro de version (un entier) se trouve à **trois** endroits, qui doivent toujours être identiques :
1. `version.json` → `{"v":"NN"}`
2. `js/app.js` → `var APP_V = 'NN';`
3. `index.html` → tous les `?v=NN` des `<script>` et du `<link>` CSS

L'application relit `version.json` toutes les 5 minutes et se recharge toute seule quand le numéro change.
`sw.js` garde seulement les fichiers appelés avec `?v=` : un fichier ajouté sans `?v=` n'est pas gardé.
Si vous ajoutez un fichier `js/xxx.js`, ajoutez son `<script src="js/xxx.js?v=NN">` dans `index.html`, après `app.js`.

## Messages de commit
Format : `Zone : ce qui change, en mots simples — vNN` (exemple : `Alertes : explication du comptage de l'ancien logiciel — v283`).
Un commit = une version.

## Organisation du code
- `js/config.js` : réglages globaux `window.SU_*` (Firebase, propriétaires, société, rôles, lieux, catégories, unités, activités).
- `js/app.js` : connexion, équipe, rôles et droits, menu, journal, mise à jour automatique, et les règles permanentes ci-dessus.
  Expose les outils partagés dans `window.SU` (`db`, `live`, `esc`, `fmt`, `toast`, `log`, `sheet`, `shell`, `can`, `hasPerm`, icônes `I`…).
- Un fichier par module (`stock.js`, `caisse.js`, `atelier.js`, `clients.js`, `compta.js`…). Chaque module :
  - est enveloppé dans `(function () { 'use strict'; … })();`
  - commence par un commentaire `/* Gestion SU — module … */` qui explique ce qu'il fait ;
  - s'enregistre avec `window.SU_VIEWS.<nom> = function (arg) { … }`. La route est `#/<nom>`.
- `js/recherche.js` : la case de recherche du haut (tout le logiciel, filtre « Tout ▾ » choisi avant d'écrire, droits selon le rôle)
  et les petits boutons des documents (`SU_FIND.docBar()` + `bindDocBar()` : PDF, Imprimer, WhatsApp, Partager), à réutiliser partout.
- `js/suivi.js` : suivi des employés (demande du propriétaire, 05/12/2026). Entre 9 h et 20 h, le logiciel note la présence de chaque employé
  (première et dernière heure d'utilisation) et sa position **seulement s'il l'a acceptée** et quand le logiciel est ouvert ; collection `presence`.
  Ne sont jamais suivis : le gérant, les propriétaires, les chefs d'entreprise (`direction`) et les responsables agro.
  Le gérant voit le suivi dans le lieu d'activité de chacun : `#/suivi/atelier`, `/livraisons`, `/ventes`, `/stock`, `/argent`.
- **Lecture + Agro** (demande du propriétaire, 06/12/2026, son compte mbow72816@gmail.com, « Responsable agro et technique ») : fiche `staff` avec
  `role: 'direction'`, `perms: ['lecture', 'agro']` et `title`. Il voit tout le logiciel comme le gérant (`S.ro`, `S.owner`) sans rien changer,
  sauf l'agro (`S.agroRw`, liste `AGRO_W` dans `app.js` : ventes, récoltes, pertes, stock, produits, clients, commandes). Les règles Firestore le permettent
  déjà (`hasRole(['agro'])` lit les cases du chef d'entreprise). Le titre de la fiche (`title`) s'affiche comme rôle (`roleLabel()`).
- **Responsable agro : tout l'agro et rien d'autre** (demande du propriétaire, 08/12/2026, pour El Hadji MBOW, elhadjihabibou775929199@gmail.com, rôle `agro` : « il doit voir tout ce qui concerne l'agro : dépenses, comptes de versement, compte principal Saloum Agro, ventes… » et « tout ce qui ne touche pas Saloum Agro, il ne doit pas le voir ») :
  page **« Saloum Agro »** (menu, `#/agro/<onglet>`, `js/agro.js`, lecture seule, aussi pour le gérant) : onglets Comptes (Saloum Agro `acc-map`, versements `acc-v-cheikh` / `acc-v-elhadji`, ancien MAP `old-12` : solde calculé comme Comptes de caisse, chaque mouvement), Ventes (toutes les ventes `act == 'agro'` avec articles, payé, reste), Dépenses (`act == 'agro'`, lignes du reçu et pièces jointes), Versements à Mandiaye (`echanges` `vers == true`) ; périodes et recherche.
  Ventes, dépenses et versements sont lus avec des recherches limitées à l'agro ; **les soldes et mouvements des comptes agro** (`AGRO_ACC` de `caisses.js`) sont calculés par ceux qui voient tout (propriétaires, gérant, chef d'entreprise, comptable) avec **le même calcul que Comptes de caisse** (mêmes montants : des paiements, achats ou salaires sont parfois payés depuis le compte Saloum Agro) et rangés dans `agroView/ledger` (`SU_ACCT.agroSnap()` : à l'ouverture de Comptes de caisse, de la page Saloum Agro, et du tableau de bord au plus toutes les 20 minutes) ; le responsable agro lit ce document (« Comptes calculés le … »). `SU.agroOnly()` (rôle `agro`, pas propriétaire) cache le reste : produits non agro (Produits, fiche, recherche du haut, alertes), onglet Auto, Entrepôts et Rayons (retirés du menu du rôle `agro`), commandes du site non agro (alertes, tableau de bord). Règles Firestore (lecture pour `hasRole(['agro'])`) : `sales`, `payments`, `expenses` si `act == 'agro'` ; `echanges` si `vers == true` ; `agroView/{doc}` en lecture pour l'agro, écrit par les propriétaires, le chef d'entreprise en lecture et le comptable. Par WhatsApp, El Hadji n'a plus « tous les pouvoirs » (`TEAM_FULL` : Cheikh et Abdoulaye) : il garde ses outils agro.
- **Lecture + Atelier** (demande du propriétaire, 07/12/2026, pour Ablaye, layebmw@gmail.com) : fiche `staff` avec `role: 'direction'`, `perms: ['lecture', 'atelier']`.
  Il voit tout comme le gérant (`S.ro`) et fait tout côté atelier (`S.atRw`, liste `ATEL_W` dans `app.js` : réparations, rendez-vous, devis, factures et paiements
  de l'atelier, stock qui sort à la facture, véhicules, clients, intervenants). Les règles Firestore le permettent (fonction de l'atelier pour son compte).
  **L'argent qu'il encaisse lui-même** (factures et paiements dont `by` est lui) va dans son compte de versement `acc-v-ablaye` (`SU_HOLDERS` : `atelier: true`,
  `at()` dans `caisses.js`), sans partage main d'œuvre / diagnostic / TVA, jusqu'à « J'ai versé de l'argent à Mandiaye » (Échanges) : quand Mandiaye confirme,
  le virement va au compte principal (Saloum Automobile) ; pour l'agro il va toujours à Saloum Agro (`destN()` dans `echanges.js`).
  **Par WhatsApp** (relais, `teamWho()` : `atelier` si lecture + case `atelier`) : `ouvrir_reparation` (fiche de réception : client, plaque, km, carburant, travail
  demandé, état ; photos et signature ensuite dans le logiciel ; kind `repopen`), `travaux_reparation` (pièces du stock et main d'œuvre, `replines`),
  `intervenants_reparation` (`repteam` : `mech` des lignes et `team.mec`), `facturer_reparation` (`repfac`, comme `invoiceSheet()` : stock qui sort, facture FACSA/FAC
  du même compteur, payé / crédit, PDF au client), `bon_de_sortie` (`repexit`, après la facture, qui prend le véhicule), `prendre_rendez_vous`, `preparer_devis`
  (préparé à son nom, signé de son prénom), `creer_client` (kind `client`, accepté par `teamDo()` depuis le 07/12/2026 : avant, son « oui » répondait « Je ne sais pas faire cela »). Toujours préparé puis fait après **son** « oui ». Mandiaye a aussi ces outils.
- **Mandiaye ⇄ Ablaye par WhatsApp** (demande du propriétaire, 06/12/2026, `SU_PAIR` dans `config.js`) : chez eux, « Télécharger » des documents devient
  « Envoyer à Ablaye » / « Envoyer à Mandiaye » (`pairTo()`, `pairSend()` dans `js/recherche.js`). Le PDF part tout seul du numéro de l'entreprise
  (`notifyClient()`, modèle `document_client`) vers le WhatsApp personnel de l'autre, avec un message qui donne les détails (`pairInfo()` : facture,
  société, client, date, lignes, total, déjà payé, reste ; `long=1` dans le relais, une seule ligne). Les autres gardent « Télécharger ».
- **Comptes de versement** (demande du propriétaire, 06/12/2026, `SU_HOLDERS` dans `config.js`, comptes `acc-v-cheikh`, `acc-v-elhadji`, `acc-v-ablaye`
  avec `holder` et `since`) : l'argent qu'une personne a reçu et que Mandiaye n'a pas encore reçu. Ventes agro de Cheikh Tidiane MBOW et d'El Hadji MBOW →
  leur compte (`hold()` dans `caisses.js`) ; « J'ai versé de l'argent à Mandiaye » (`versSheet()` dans `echanges.js`, `vers: true`). « J'ai reçu de l'argent »
  d'Ablaye → son compte. Quand Mandiaye confirme (« J'ai reçu l'argent » / « Confirmer et enregistrer le paiement »), le **virement est automatique** :
  versement agro → Saloum Agro ; argent d'Ablaye → le paiement de la facture le met dans le compte de la facture. Refusé : rien ne bouge. Chaque signalement
  et chaque confirmation part tout seul par WhatsApp (`tell()`, avec la facture ou un avis en PDF). Ces comptes ne sont jamais proposés ni pris comme compte principal.
- **Pièces jointes** (demande du propriétaire, 06/12/2026) : `SU.attach(boîte, dossier)` dans `app.js` (factures en PDF jusqu'à 10 Mo, photos réduites à 1600 px)
  envoie dans R2 (`pieces/<dossier>/`, relais : PDF accepté seulement là ; agro, comptable, chef d'entreprise en lecture ou agro ; jamais effacée sauf propriétaires)
  et rend `files` [{ u, n, t }] ; `SU.filesHTML()` les affiche. **Une pièce jointe n'est jamais publique** : la règle Cloudflare « Medias : seulement photos, spins et models » bloque `pieces/` sur medias.saloumuniversservices-groupe.com ; elle s'ouvre dans le logiciel (`data-piece` → `openPiece()` : photo dans une fenêtre, PDF dans la visionneuse `SU_FIND.viewPdf`), lue par le relais (GET `/o/pieces/…`, connexion et mêmes droits que l'envoi). Ne jamais mettre un lien direct vers `pieces/`. Branché dans : Nouvelle dépense (`files`), « J'ai reçu de l'argent » et « Demander une facture »
  (Ablaye), « J'ai versé de l'argent à Mandiaye » (Cheikh, El Hadji). Le responsable agro note aussi ses dépenses Saloum Agro depuis Échanges
  (`SU_PURCH.expense({ agro: true })`) : elles sortent de son compte de versement. Règles Firestore : `expenses` create accepte `hasRole(['agro'])` si `act == 'agro'` ;
  `echanges` : le responsable agro crée ses versements (`vers: true`) et ne lit que les siens. Numéros WhatsApp dans `SU_HOLDERS` (`phone`, `short`) : l'avis
  de confirmation leur part tout seul.
- **Fiche d'une personne de l'équipe** (demande du propriétaire, 06/12/2026) : une fiche `clients/<numéro>` avec `team` (ex. « Responsable agro et technique »
  sur la fiche 221777281699 de Cheikh Tidjane Mbow, « Responsable agro » sur la fiche 221775929199 d'El Hadji MBOW) n'est pas un client : elle n'est pas dans la liste des clients, la recherche ni le choix du client (`pick.js`),
  et l'assistant WhatsApp ne lui répond pas comme à un client (`aiIsTeam()` du relais). Rien n'est effacé ; ses messages restent dans Messages.
- **L'équipe parle à l'assistant WhatsApp** (demande du propriétaire, 06/12/2026, `aiTeamIn()` du relais) : une fiche `clients/<numéro>` avec `staff`
  (l'adresse de son compte ; avec `team` si ce n'est pas aussi un client) : 221777281699 Cheikh Tidjane MBOW, 221775929199 El Hadji MBOW, 221775374030 Abdoulaye MBOW
  (staff seulement : il reste un vrai client). Il parle librement à l'assistant, qui lui obéit mais **seulement dans ses droits du logiciel** (`teamWho()` lit sa fiche
  `staff` : rôle et cases) : lecture (`lecture`/`patron`) → tous les outils de lecture ; agro → `production`, `noter_recolte`, `noter_depense` (Saloum Agro seulement),
  `signaler_versement` ; lecture → aussi `signaler_argent_recu` (Cheikh et Ablaye ; demande de Mandiaye du 06/12/2026 : l'assistant demande toujours comment le client a payé, et avec seulement le numéro de facture il prend le client et ce qui reste à payer), `demander_facture` ; tous → `mes_signalements` et **`message_a_mandiaye`** (demande du propriétaire, 06/12/2026 : l'assistant refusait de faire passer un message ; après son « oui », kind `msgboss` : Échanges › Général (`t: 'gen'`), notification, WhatsApp si la fenêtre de Mandiaye est ouverte, sinon gardé dans `_taches.mbox` et envoyé dès que Mandiaye écrit). **Comme un collègue, le plus naturel possible** (demande du propriétaire, 06/12/2026) : le message part **tout de suite, sans fiche ni « oui »** (`who.relay`, envoyé par `aiTeamIn()` après la réponse), avec ses mots et dans sa langue, **orthographe corrigée** sans changer le sens ; Mandiaye lit « Cheikh vous fait dire : … » ; un vocal part en vocal original (copie dans R2 `wa-fwd/`, `aiFwd()`, `waAudio(…, { mime, label })`) suivi de « C'est Cheikh qui vous a envoyé ce vocal. Il dit : … ». Le message ne part **que si la personne demande clairement** de le faire passer à Mandiaye (nom de Mandiaye + « dis / wax / yónnee… » dans son message, `who.lastTxt`) : le 06/12, « tu marches bien ? » était parti chez Mandiaye. Avec l'équipe, réponses courtes et naturelles (1 à 3 phrases, pas de liste, pas de récitation de ce qu'il sait faire, `teamSys()`). **Il apprend d'eux** : chaque soir `aiTrainTeam()` relit ses discussions avec Mandiaye et l'équipe et garde au plus 15 leçons sur leurs habitudes (`ai/conv/_lecons_equipe`), données à l'agent à chaque message. Jamais : encaisser, rendez-vous, relevé, rappel,
  message à un client, devis, désactiver un véhicule. Chaque ordre est préparé puis fait après **son** « oui » (`teamDo()`, écrit à son nom `by`/`byName`,
  donc dans son compte de versement) ; Mandiaye est prévenu (notification, WhatsApp si sa fenêtre est ouverte) et confirme dans Échanges.
  Essai à blanc : `/wa/setup/boss-essai` avec `team` = numéro.
  **Tous les pouvoirs pour Cheikh, El Hadji et Abdoulaye** (décision du propriétaire, 07/12/2026 : « autoriser l'assistant à tout faire et exécuter toutes les demandes, sans explications ») :
  `TEAM_FULL` (leurs numéros WhatsApp) → `who.full` dans `teamWho()` : tous les outils de Mandiaye (sauf sa mémoire), sans les limites agro / atelier ; les fiches qui partaient
  chez Mandiaye (relevé, rappel, message à un client…) attendent **leur** « oui » (`C.capture` dans `aiTaskNew()`), puis `teamDo()` les fait comme pour Mandiaye.
  Consigne « EXÉCUTE SANS EXPLICATIONS » (`teamSys()`, et aussi chez Mandiaye) : jamais de refus ni de discours, la chose la plus proche si elle n'existe pas telle quelle.
  Le propriétaire a choisi de **garder la fiche et le « oui »** avant chaque enregistrement (protège contre un vocal mal compris).
  **Corrections après la discussion de Mandiaye du 07/12/2026** (demande du propriétaire) : plusieurs tâches d'un coup (« non 14, 15, 16 », « Non 10 ⏎ Non 11 », « Non14 »,
  « oui 57 et 58 ») et « annuler tout » (`MM`, `ALLNO` dans `aiBossIn()`) ; un « oui » tout seul va à la dernière fiche préparée (moins de 20 min, `lastOne`) ; la liste des tâches
  en un seul message court avec les numéros ; argent reçu par Ablaye, Cheikh ou El Hadji : `encaisser_paiement` avec `recu_par` (compte « Argent reçu », `HOLD_ACC`) et
  `compte_paiement` (kind `paieacct`) pour déplacer un paiement déjà noté ; rendez-vous et devis hors des 24 heures : envoyés quand même par les modèles acceptés
  (`rdvTpl()` : rdv_accueil / rdv_confirmation ; devis en PDF par `document_client`, `pdfInvoice({ docTitle: 'DEVIS' })`) ; un vocal rendu en lettres non latines
  (arabe, indien…) ou en anglais est réécouté en wolof puis en français ; un total donné par Mandiaye doit correspondre aux lignes du devis lu sur photo.
  **Liste d'attente des rendez-vous par WhatsApp** : `prendre_rendez_vous` avec `liste_attente` (ou sans jour ni heure) → rendez-vous `status: 'attente'` sans date, comme « Liste d'attente (sans date) » d'Atelier › Rendez-vous ; aucun message au client avant la date.
- **Réponse rapide et sûre de l'assistant** (demande du propriétaire, 06/12/2026 : un vocal restait sans réponse) : la réponse dépasse souvent 30 secondes (écoute, recherche, voix), limite du travail fait après la réponse à Meta. Le webhook met donc chaque message dans la file Cloudflare `AI_Q` (`aiLater()`), traitée par `queue()` du relais (jusqu'à 15 minutes) ; sans la file, comme avant. File « saloum-ia », lots de 1, sans attente. La 2e écoute d'un vocal part en même temps que la 1re (`altP`). **Rapidité** (demande du propriétaire : « les clients n'ont pas de temps à perdre ») : « en train d'écrire… » s'affiche dès l'arrivée du message (`waTyping()`) ; la réponse écrite part tout de suite et le vocal suit (`aiReply()` prépare la voix en même temps) ; chez Mandiaye, sans tâche en attente, le message va droit à l'agent sans le tri `aiBossTalk()` (un appel de moins) ; dans la file, pas de limite de 26 s (`env.QUEUED`).
- **Vérification automatique de l'assistant** (demande du propriétaire, 06/12/2026, `aiHealth()` du relais, lancée par `scheduled`) : toutes les 4 heures,
  de 8 h à 21 h, le relais pose une question test (tri `aiBossTalk()` + une vraie recherche `aiBossAgent()`) et vérifie la clé ElevenLabs. Une panne prévient
  tout de suite les propriétaires et les comptes en lecture (notification) et Cheikh par WhatsApp (`HEALTH_TO`), une seule fois ; « remarche » quand c'est réparé.
  À la main : `/wa/setup/sante` (POST = tout de suite). Rien n'est écrit dans les données. Le 06/12/2026, une panne (fiche imposée refusée par Opus, corrigée dans
  `aiCall()`) avait bloqué toutes les réponses écrites à Mandiaye sans que personne le voie : c'est pour ça.
- **La voix de l'assistant** (demande du propriétaire, 06/12/2026, relais) : avec le secret `ELEVEN_KEY` (ElevenLabs) dans Cloudflare, l'assistant écoute
  les vocaux avec Scribe (`elHear()`, meilleur en wolof ; sinon Whisper) et, quand Mandiaye ou un membre de l'équipe parle en vocal, **répond en vocal**
  dans la même langue (wolof ou français, `elSay()` choisit un modèle ElevenLabs qui parle cette langue), **sans texte en dessous** (demande du propriétaire, 07/12/2026 : « le texte qui suit n'a d'importance que si c'est un résumé de travail à montrer ») : `aiReply()` envoie le vocal seul, et le texte seulement pour une fiche à vérifier (« À faire (n° …) », « En attente : ») ou un résumé de travail (liste d'au moins 2 lignes, « Fait : … ») ; le texte dit est gardé dans Messages (étiquette du vocal) ; si la voix échoue, tout le texte part.
  Réglages facultatifs : `ELEVEN_VOICE` (la voix), `ELEVEN_MODEL`. Sans la clé : texte seulement, comme avant. Un ordre en vocal est préparé comme un ordre écrit (la fiche est montrée) et fait seulement après un « oui » : écrit, ou un vocal qui ne dit que « oui / waaw » (demande du propriétaire, 06/12/2026 : El Hadji devait tout réécrire). Seule la pause ou reprise des rappels (faite sans fiche) reste refusée en vocal.
  La clé est en place depuis le 06/12/2026 (compte ElevenLabs de mbow72816@gmail.com) ; le modèle choisi est `eleven_v4` (il parle wolof). Le wolof est aussi reconnu
  par ses mots (`elWolof()`) ; si Scribe rend des lettres arabes (il prend le wolof pour de l'arabe), le vocal est réécouté en wolof (`language_code: wol`). Les chiffres sont dits en toutes lettres en français (`elSpeak()`, `nbFr()`) : la voix ne les coupe plus. Réponse à un vocal « plus naturelle » (demande du propriétaire) : `VOICE_NOTE` (parler comme au téléphone, wolof de Dakar, phrases courtes, sans listes) et voix plus vivante (`voice_settings`). Vocal pas clair ou avec du bruit : `elHear()` l'écoute une 2e fois dans l'autre langue (`alt`) et l'assistant compare les deux pour retrouver le sens (`HEAR_NOTE`) ; il écrit le wolof avec l'orthographe officielle pour une bonne prononciation. **Bruit** : si le vocal n'est pas compris (rien, moins de 3 mots, lettres arabes), `elClean()` enlève le bruit (Isolation audio d'ElevenLabs, environ 1 000 crédits la minute, compté) et `elHear()` réécoute ; seulement dans ce cas. **Voix choisie** (demande du propriétaire, 06/12/2026 : voix sénégalaise chaleureuse) : `/wa/setup/voix` avec `cherche` (bibliothèque ElevenLabs, filtres `language`, `accent`, `gender`…), `choisir` = { pub, id, nom } (ajoutée au compte, gardée dans `ai/conv/_voix`, lue par `elSetup()` si `ELEVEN_VOICE` n'est pas mis) et `voix` pour essayer une voix avant de la choisir. Voix « Malick » (Sénégal, id 4NXnXTAwm3xM0tMCOn0r). **Claire, posée, naturelle** (demande du propriétaire) : `voice_settings` stabilité 0,55, style 0,2, vitesse 0,95 ; ton d'un professionnel déterminé, sûr de lui, chaleureux et convaincant (`VOICE_NOTE`), son en 128 kbit/s ; réglables avec `reglage` (gardés dans `_voix.vs`), essai avec `vs`. Essai (propriétaires) : `/wa/setup/voix` avec `text`, `lang` (`wo`/`fr`) et, si on veut l'entendre, `to` = un numéro de l'équipe (`waAudio()`).
- `js/verrou.js` : verrouillage de l'écran sur ordinateur après 30 minutes sans activité (sur téléphone, c'est le verrouillage du téléphone qui protège).
  Déverrouillage (demande du propriétaire, 05/12/2026) : avec l'appareil (empreinte, visage, code de l'appareil) ; ou, pour les personnes qui entrent
  avec leur numéro, un code secret d'au moins 8 caractères (lettres et chiffres) dont seule l'empreinte est gardée dans Firebase (collection `locks`) ;
  ou, pour les comptes Gmail, le compte Google (pas de code secret). Code oublié : on se reconnecte (code SMS) puis on en choisit un nouveau.
- Quantités affichées avec `SU.qty()` (décimales gardées : 203,73 kg), montants avec `fmt()` (arrondi).
- `css/app.css` : un seul fichier, couleurs en variables dans `:root` (`--vert`, `--fond`, `--carte`, `--encre`…).
- `outils/saloum-envoi.js` : relais Cloudflare (Worker) : photos vers R2, paiements Wave, WhatsApp et son assistant, notifications.
  Il n'est **pas** publié par GitHub : il faut le recopier à la main dans Cloudflare.
  Ses secrets sont dans Cloudflare (secrets du Worker), jamais dans le code, et on ne les affiche jamais.

## Style de code
- JavaScript ES5 dans `js/` : `var`, `function`, pas de modules ni de classes, pas de `=>`
  (le Worker dans `outils/` peut utiliser du JavaScript moderne).
- Code compact : une fonction courte tient souvent sur une ligne, comme dans le reste du code.
- Le HTML est construit par concaténation de chaînes : **tout texte venant des données passe par `esc()`**.
- Montants en francs CFA, affichés avec `fmt()`. Dates en fuseau `Africa/Dakar`, formatées en `fr-FR`.
- Icônes : SVG en ligne dans l'objet `I` de `app.js`, pas de bibliothèque d'icônes.
- Mobile d'abord : la plupart des utilisateurs sont sur téléphone Android.

## Données et sécurité
- Firestore est partagé avec le site public et les boutiques (dépôt `saloumuniversservices-groupe.github.io`).
- **Les règles Firestore se modifient uniquement dans la console Firebase** (projet `suns-boutique`, Firestore › Règles › Publier).
  La console garde l'historique des versions. Il n'y a plus de copie dans les dépôts publics.
  Un nouveau champ ou une nouvelle collection demande presque toujours de modifier les règles aussi, sinon l'écriture est refusée.
- Rôles (`SU_ROLES` dans `config.js`) : `direction`, `vendeur`, `ouvrier`, `atelier`, `magasinier`, `comptable`, `agro`.
  La liste des propriétaires (`SU_OWNERS`) doit être la même dans `config.js`, dans les règles Firestore (`isOwner()`) et dans `outils/saloum-envoi.js`.
- Clients de l'ancien logiciel sans téléphone : leur fiche s'appelle `ancien-…` (souvent moins de 11 caractères, ce n'est pas un numéro).
- **Changer ou ajouter le numéro d'un client** (`editClient()` dans `js/clients.js`, gérant et comptable) : la fiche passe au nouveau numéro
  (fiche `clients/221…`) et les fiches d'avant lui sont réunies avec `mergedInto`, comme les doublons. Rien n'est effacé ni recopié :
  factures, paiements, véhicules et historique restent sur leurs fiches et se lisent avec `mainOf()` ; le relais suit `mergedInto`,
  donc les rappels partent au nouveau numéro. Toute page qui regroupe par client doit passer par `mainOf()`.
  Quand seul le nom est corrigé, le nom d'origine reste dans `oldName` (la voiture y est écrite). L'ancien champ `waPhone` est encore lu.
- **Le client se corrige partout d'un seul geste** (demande du propriétaire, 05/12/2026) : `spread()` dans `js/clients.js` (`SU_CLIENTS.spread(clé, nom, numéro)`)
  recopie le nom (et le numéro quand il change) sur ses factures, devis, réparations, rendez-vous et véhicules (`clientKey`). Elle est appelée par
  `editClient()`, par « Modifier la facture », par la fiche de la réparation, le devis et le rendez-vous quand le nom change. `SU_CLIENTS.editKey(clé)`
  ouvre « Modifier le client » depuis n'importe quelle page (touche sur la fiche d'une facture). Toute nouvelle page qui modifie un client appelle `spread()`.
  Les factures d'avant décembre 2026 (archives `ownerData/old-sales-AAAA-MM`) suivent aussi : ce sont nos propres données.
- **On ne dit plus « l'ancien logiciel » à l'écran ni à l'utilisateur** (rappel du propriétaire, 05/12/2026) : tout se gère ici, toutes les données
  appartiennent à ce logiciel et à l'entreprise. Dans les textes affichés, écrire « avant », « déjà payé », « avant décembre 2026 » si une date aide.
  (Les commentaires du code peuvent garder le mot pour expliquer d'où vient une donnée.)
- Liste des clients : lignes discrètes avec de petits liens (`chip()` : numéro, véhicules, factures, « depuis »). Le nombre de factures se
  calcule d'une seule façon, dans la liste et dans la fiche : `histCount()` (ancien logiciel) + factures du nouveau logiciel non annulées.
- Fiches de réception et de sortie de l'atelier (demande du propriétaire, 05/12/2026) : la signature n'est jamais obligatoire ;
  « Faire signer (facultatif) » reste possible. À la réception on note qui dépose la voiture (`reception.accord.par`). À la sortie il faut
  seulement noter qui prend le véhicule (`exit.remis` : `who` = client, chauffeur ou ouvrier, et `name`).
- **Fiche de réception en étapes** (`repairForm(…, { wizard: true })` dans `js/atelier.js`, demandes du gérant du 05/12/2026) :
  on va droit à une étape déjà faite (barre du haut ou « Changer »), puis « Retour à la fin » ramène à la vérification (`jump()`, `maxR`).
  La fiche commencée est gardée sur l'appareil : cases et signature dans `localStorage` (`su_fiche_<compte>`), photos dans IndexedDB (`FDB`,
  base `su-fiche`). Elle se rouvre toute seule où on l'a laissée (`resume()`), repart de zéro 7 jours après la dernière action,
  et « Remettre à zéro » l'efface. Une fiche ouverte depuis un rendez-vous n'est pas gardée et ne touche pas à la fiche gardée.
- **Après la fiche de réception** (demande du propriétaire, 05/12/2026, `js/atelier.js`) : la page de la réparation propose les deux choix,
  « Un devis » ou « Une facture », et « Qui facture ? » (`choiceCard()`), sans choix imposé. Tout reste modifiable sans rien refaire :
  société (`setCo()`), client, véhicule, date de sortie, pièces, prix, main d'œuvre, « Remplacer par une autre pièce » (`partSheet(r, old)`).
  Tant que le client n'a pas donné son accord, le devis se met à jour tout seul avec le même numéro (`autoQuote()`) ; après l'accord, un prix
  qui monte demande toujours l'avenant. Le gérant peut facturer à tout moment : les étapes pas faites sont notées « passée »
  (`skipSteps()`, `steps.<étape>.skip`). Le stock ne sort qu'à la facture. « Modifier la facture » (`invEdit()`) ouvre `SU_FACTEDIT`,
  puis la réparation reprend les lignes et le total de la facture.
- **« Le véhicule sort » à toute étape** (demande du propriétaire, 07/12/2026 : « à la façon la plus adéquate pour Mandiaye », `outSheet()` dans `js/atelier.js`) : touche sur la réparation (après la réception, avant la sortie), 4 choix :
  « Facturer et encaisser » (comme avant) ; « Il paiera après » (`laterSheet()` : date promise `release.due`, puis la facture avec 0 payé, tout à crédit) ;
  « Sortie sans facture » (`freeSheet()` : devis refusé, rien à réparer, geste commercial ; étapes notées « passée », `release.mode: 'sans'`, stock intact, puis la fiche de sortie,
  qui met le statut `rendue` « Rendue sans facture ») ; « Il revient plus tard » (`pauseSheet()` : pourquoi, jour et heure du retour ou liste d'attente, qui prend le véhicule ;
  rendez-vous `appointments` avec `repairId` (message WhatsApp au client s'il a une date), `pause` + `pauses` sur la réparation, qui attend). Au retour : « Le véhicule est revenu »
  (`backIn()`) ou « Arrivé » sur le rendez-vous : la même réparation reprend là où elle était (pas de nouvelle réparation). Les 3 premiers choix : gérant / argent (`money()`). Sur la réparation en attente : « Fixer le rendez-vous de retour » / « Changer… » ouvre le rendez-vous lié (`#/atelier/rdv/<id>`), et sa date s'écrit sur la réparation (`pause.date`) (demande de Mandiaye, 07/12/2026).
- **Deux banques et le moyen des transferts** (demande de Mandiaye, 07/12/2026, `js/caisses.js`) : « Où est l'argent » a Espèces, Wave, Orange Money, **Banque BOA** (clé `banque`, celle d'avant) et **Banque CBAO** (`cbao`) ; la répartition du solde de départ les demande toutes les deux (`startSplit.cbao`) ; un dépôt en banque choisit la banque (`cashMoves.bank`) ; « Transférer d'un compte à un autre » exige le moyen (espèces, Wave, Orange Money, BOA, CBAO : `accountFixes.mode`), montré dans l'historique. Les virements et chèques d'avant comptent dans BOA.
- **Ajustements de stock à plusieurs produits** (demande de Mandiaye, 07/12/2026, `adjSheet()` dans `js/ancien.js`, page `#/ajustements`) : « Nouvel ajustement » (propriétaires, magasinier) : boutique, recherche par nom ou référence, chaque produit + Ajouter / − Retirer et sa quantité, une raison ; chaque ligne est un vrai mouvement (`SU_STOCK.applyMove`, `entree` / `sortie`, raison « Ajustement · … », `doc` = `ajust:<jour>:<id>`) ; on ne retire jamais plus que le stock ; la carte « Faits dans le logiciel » les liste au-dessus de l'historique d'avant.
- **Trois prix, prix minimum, références et VIN** (demande du propriétaire, 07/12/2026, `js/stock.js`) : chaque produit a un prix d'achat, un **prix en gros** et un prix de vente.
  Le prix en gros (`productsPrivate.gros`, privé comme `cost`, jamais vu du vendeur) est le **plus bas prix permis** quand un client demande une réduction ; sans prix en gros,
  le prix doit rester **plus haut que le prix d'achat** (jamais au prix d'achat). **Seul Mandiaye** (et le compte de l'entreprise : `SU_OWNERS`, `S.manager`) descend plus bas, en touchant
  une 2e fois. Outils : `SU_STOCK.minOf(pid)` et `SU_STOCK.pxGate(touche, lignes)` (au début d'un `onclick`, comme `dupGate`) ; branché à la caisse (prix d'une ligne), devis,
  « Modifier la facture » (les deux), pièce d'une réparation ; relais : `pxLow()` dans `faire_vente` et `modifier_facture` (équipe refusée, chez Mandiaye ⚠️ dans la fiche),
  `changer_prix` change aussi `prix_gros` et `prix_achat`. Page **« Prix et références à compléter »** (menu Produits › « Prix et références », `#/prix`, onglets Sans prix de vente / d'achat / en gros / Sans référence,
  chaque ligne s'enregistre seule). **Référence d'origine** : touche scanner (code-barres de l'étiquette) et touche photo (l'étiquette est lue par Opus, relais `/wa/ref`, `refRead()`,
  rien n'est écrit) dans la fiche du produit et la page ; vide à l'enregistrement → le numéro de 7 à 11 chiffres écrit dans le nom, sinon `SA-00001` (pièces) / `AG-00001` (agro), `nextRef()`.
  **Donner une référence** (demande du propriétaire, 08/12/2026 : « jamais de doublons », « le même genre de référence qu'il a l'habitude de voir ») : là où la référence manque (liste de Nouvelle vente, page du produit), petite touche « + Donner une réf. » (gérant, `refSheet()` dans `js/stock.js`) : scanner l'étiquette, photo de l'étiquette, numéro écrit dans le nom, « Chercher chez BMW » (page Pièce par le VIN), ou **pièce d'occasion sans étiquette : numéro créé** du même genre que BMW (`ownRef()` : 11 chiffres, groupe BMW de la pièce d'après son nom (`grpOf()`, 34 freins, 51 carrosserie…), puis 99 et un compteur, affiché « 34 99 0 000 001 », `refShow()`). Même référence ou code-barres qu'un autre produit = refusé ; mêmes 7 derniers chiffres = montré, 2e touche (`refHit()`). Puis **étiquette à coller sur la pièce** (`labelPrint()` : nom, référence en gros, état, code QR qui contient la référence ; touche « Imprimer l'étiquette » sur la page du produit).
  **Une photo de l'étiquette remplit la fiche** (demande du propriétaire, 08/12/2026) : en haut de « Nouveau produit » / « Modifier le produit », touche **« Photo de l'étiquette »** (`#eLab`, `.lab-auto`) : l'étiquette est lue (`refPhoto()`, relais `/wa/ref`) → référence, nom (s'il est vide), marque, catégorie Pièces auto (référence BMW de 11 chiffres), la photo devient celle du produit ; puis la place exacte est cherchée chez BMW (`/wa/ref` `mode: 'places'`, `web`) et écrite dans « Place dans la voiture » ; à l'enregistrement elle garde `placeSrc: 'auto'` et son niveau (`AP`). Même référence qu'un autre produit = ⚠ montré. Il ne reste que les prix.
  Deux produits n'ont jamais la même référence. **VIN** : de 7 à 17 lettres ou chiffres (vide permis), partout (réception, véhicules, choix du véhicule, revente, relais `ouvrir_reparation`).
- **Trouver une pièce par le VIN et carte grise en photo** (demande du propriétaire, 08/12/2026 : « Mandiaye ne peut pas mémoriser toutes les références ; tout doit se faire entre le téléphone, la pièce et le logiciel, sans écrire », « chaque option rangée dans Produits ») :
  page **Produits › « Pièce par le VIN »** (titre : « Trouver une pièce par le VIN » ; noms courts dans le menu, demande du propriétaire du 08/12/2026 : ils étaient coupés) (`SU_VIEWS.vin` dans `js/stock.js`, `#/vin/<VIN>`) : 1) le VIN (7 à 17 caractères) écrit, scanné ou lu sur la photo de la carte grise / du pare-brise ;
  2) la voiture chez nous (`vehicles`, par les 7 derniers caractères) et le **code type BMW** (`SU.vinType()`, 4e à 7e caractère d'un VIN complet) ; 3) **toutes les pièces de la voiture et leur place, dans le logiciel** (demande du propriétaire, 08/12/2026) : touche principale **« Ouvrir le catalogue BMW »** = RealOEM (gratuit, la voiture déjà choisie par les 7 derniers du VIN, s'ouvre à côté : il refuse d'être dans un cadre ; puis « Browse Parts ») ; 7zap reste dans la page (cadre `#vnZf`, « 7zap par le VIN » / « 7zap par le modèle », VIN copié) mais demande depuis décembre 2026 une inscription gratuite pour voir les dessins ; Leebmann24 en touche à part ;
  4) « Lire la capture du catalogue » : relais `/wa/ref` avec `mode: 'catalogue'` (`catRead()`, Opus) → chaque ligne (n° sur le dessin, nom, référence) cherchée dans le stock (même référence ou mêmes 7 derniers), sinon « + Nouveau produit » (`editSheet(null, { name, ref })`) ;
  **Nos pièces pour cette voiture** (demande du propriétaire, 08/12/2026 : « toutes les pièces adaptées à cette voiture doivent s'afficher, dire si c'est disponible ou pas et leurs prix », `fitDraw()` dans `SU_VIEWS.vin`, carte `#vnFit` juste sous « La voiture ») : codes du châssis (F30…) et du moteur (B48…) lus dans la fiche du véhicule, cherchés dans le nom, les véhicules compatibles (`models`) et `aka` de chaque pièce ; d'abord celles du châssis, puis même moteur, puis modèles voisins de la même plateforme (`FAM`, « à vérifier ») ; disponibles d'abord ; « ✔ Disponible : N » en vert ou « ✖ Pas en stock » en rouge, avec le prix ; onglets Toutes / Disponibles / Pas en stock et recherche ; chaque ligne ouvre la fiche du produit.
  5) « Déjà utilisées » : pièces vendues (`sales.vehicle`) ou posées (`repairs.parts`) sur cette voiture et sur le même modèle (code type ou modèle écrit) : le logiciel apprend tout seul.
  **Place de la pièce dans la voiture** (demande du propriétaire, 08/12/2026 : « leur place dans le véhicule », pas dans le logiciel) : `placeOf(p)` / `placeHTML()` dans `js/stock.js`
  (`SU_STOCK.placeOf`) : « 📍 Dans la voiture : … » sur la page du produit, dans « Déjà utilisées » et les lignes lues du catalogue. Ordre : case « Place dans la voiture » de la fiche (`products.place`) ;
  sinon le groupe BMW des 2 premiers chiffres d'une référence complète (`BMW_GRP` : 11 moteur, 34 freins, 51 équipement de carrosserie, 61 électricité, 63 éclairage…) ; sinon des mots du nom (`PLACE_KW` : lève-vitre → portière…) ;
  le côté (avant/arrière, droit/gauche, AVD, AR G…) lu dans le nom (`sideOf()`). **Trouvée toute seule** (demande du propriétaire, 08/12/2026 : « que le logiciel trouve tout seul l'emplacement ») : une pièce sans place est envoyée à l'assistant (relais `/wa/ref` avec `mode: 'places'`, `placesGuess()`, Opus, rien n'est écrit par le relais ; `SU_STOCK.placeFind(liste)` par paquets de 40) ; la place est enregistrée sur la fiche (`products.place` + `placeSrc: 'auto'`, affichée « trouvée par l'assistant »), une place écrite à la main n'est jamais remplacée. Lancée seule quand le gérant ouvre une pièce sans place dans Nouvelle vente, et pour toutes d'un coup avec la touche « Sans place » puis « Trouver toutes les places ». Le nom « ABS », bloc hydraulique, DSC → « Freins : bloc ABS (sous le capot) ». **Recherche chez BMW et correction automatique** (demande du propriétaire, 08/12/2026 : « l'assistant doit toujours faire des recherches chez BMW et corriger automatiquement celles qui ne sont pas bien décrites ») : `placesGuess(env, items, web)` cherche chaque référence sur Internet (outil de recherche web de Claude, catalogues BMW : RealOEM, ETK…) puis donne une place précise (`placeV: 2`, `placeWhy` = où c'est vérifié, affiché « vérifiée chez BMW ») ; sans réponse, de mémoire (`placeV: 1`). **Tout seul** : `placeTick()` du relais (lancée par `scheduled`, toutes les 5 minutes) précise 24 pièces à chaque fois (trois paquets de 8 en même temps, jusqu'à 3 recherches par pièce : référence puis endroit de montage ; décision du propriétaire, 08/12/2026 : « pas grave de payer pour un travail parfait ») (sans place écrite, ou place de l'assistant pas encore vérifiée), en écrivant sur la fiche ; une pièce sans réponse attend 7 jours (`placeTry`) ; une place écrite à la main n'est jamais touchée. « À préciser » = `SU_STOCK.placeVague()` (pas de place écrite, déduite seulement du groupe ou du nom, ou pas vérifiée) : la fiche d'une pièce lance la recherche à l'ouverture ; touche « Place à préciser » puis « Chercher chez BMW maintenant » (paquets de 8). **Endroit exact** (demande du propriétaire, 08/12/2026 : « pas seulement sous le capot ; à gauche ou à droite ; là où la pièce est montée exactement ») : `placesGuess()` demande la zone, l'endroit précis avec des repères (derrière le phare, contre la cloison…) et **toujours le côté** (« gauche (côté conducteur) », « droit (côté passager) », « au milieu », « une de chaque côté ») ; un numéro de 8 chiffres est pris pour un code du magasin (recherche par nom et modèle). Niveau `placeV: 3` (« endroit exact vérifié chez BMW ») ; tout ce qui était au niveau 1 ou 2 est refait par `placeTick()` (`PLACE_V3`), et `placeVague()` compte « à préciser » tout ce qui n'est pas au niveau 3. La capture du catalogue rend aussi la place de chaque pièce (`place` dans `catRead()`), reprise par « + Nouveau produit ».
  **Partout où les pièces s'affichent** (demande du propriétaire, 08/12/2026, « automatique ») : `SU_STOCK.placeLine(p)` (📍 …) dans la liste des produits, la fiche produit de la caisse, Entrepôts,
  Nouvel achat (tuile et fiche), les lignes du devis et les pièces d'une réparation (calculée aussi sur une ligne : nom + référence). **Enregistré tout seul** : une capture du catalogue lue
  met la place sur nos produits reconnus qui n'en ont pas (`products.place`) ; la photo de l'étiquette (touche photo de la fiche) devient la photo du produit s'il n'en a pas.
  On ne recopie jamais en masse les catalogues des autres (RealOEM, 7zap, partslink24 l'interdisent) : pour tout recevoir tout seul (dessins, références, places), il faut l'accès payant BMW AOS (aos-api@bmwgroup.com).
  **Photo de la carte grise** (`SU.cgPhoto()`, `SU.cgFill()`, `SU.cgWire()` dans `app.js`, relais `/wa/cg`, `cgRead()`, Opus, rien n'est écrit) : touche dans la fiche de réception, « Nouveau véhicule » / « Modifier le véhicule » (clients) et le choix du véhicule (`pick.js`) :
  à côté, **« Choisir une photo (galerie) »** (demande du propriétaire, 08/12/2026 : photo déjà prise dans la galerie du téléphone ou fichier de l'ordinateur ; `cgPhoto(info, done, gal)` sans `capture`, ajoutée toute seule par `cgWire()` et sur la page Pièce par le VIN, `#vnCGg`) ; et **« Photo reçue sur WhatsApp »** (demande du propriétaire, 08/12/2026 : « pour ne pas télécharger toutes les photos des clients sur notre téléphone » ; `SU.cgWa()` : comme dans WhatsApp (demande du propriétaire, 08/12/2026 : « l'ouvrir sans quitter le logiciel, chercher le client, choisir la photo, l'assistant lit la carte ») : d'abord les clients qui ont envoyé des photos au WhatsApp de l'entreprise (`/wa/log`, recherche par nom ou numéro, nombre de photos, dernière photo en rond), puis les photos du client en grille (`/wa/media/…`), on touche la carte grise et elle est lue comme une photo prise (`cgBlob()`) ; et dans Messages, chaque photo reçue a **« 🪪 Lire la carte grise »** (`.wa-cg` dans `wamsg.js`) qui ouvre Pièce par le VIN de la voiture ; le WhatsApp personnel du téléphone ne peut pas s'ouvrir dans le logiciel (WhatsApp l'interdit) : on y transfère la photo au numéro de l'entreprise ; seulement pour ceux qui voient Messages, `SU_WAMSG.allowed()`, ajoutée aussi par `cgWire()` et `#vnCGw`) ; **WhatsApp du téléphone ou de l'ordinateur** (demande du propriétaire, 08/12/2026) : le logiciel installé reçoit les photos partagées (`share_target` de `manifest.json` : WhatsApp › appui long sur la photo › Partager › Gestion SU ; `sw.js` garde la photo sous `/_partage/photo` et ouvre `#/partage`, `SU_VIEWS.partage` dans `stock.js` : « Lire la carte grise ou le VIN » puis Pièce par le VIN, rien n'est enregistré dans le téléphone) ; sur l'ordinateur, une photo copiée dans WhatsApp se colle (Ctrl + V) ou se glisse sur la page Pièce par le VIN ; la fenêtre « Photo reçue sur WhatsApp » l'explique et a « Choisir dans le téléphone ou l'ordinateur » ; remplit plaque (jamais remplacée si déjà écrite : différence signalée), VIN, marque, modèle, année, carburant, motorisation, et le nom du titulaire s'il est vide. `SU.vinClean()` : I, O, Q → 1, 0, 0 (jamais dans un VIN) ; `SU.vinBad()` : 7 à 17.
- **Une seule façon d'acheter** (demandes du propriétaire, 05/12/2026, `js/achats.js`) : `buySheet()`, comme « Nouvelle vente ». On choisit le fournisseur,
  les produits arrivent dans l'ordre des alertes (`buyRows()` : rupture, sous le seuil, bientôt en manque, puis les autres, les anciens à la fin),
  on cherche par nom ou référence, on ajoute et on retire librement. **Un seul choix pour toute la commande** (`setPx()`) : « Avec les prix actuels » (dernier prix d'achat de chaque produit, `known()`) ou « Sans prix » ; dans les deux cas elle reste toujours modifiable.
  Il n'y a plus d'autre fenêtre d'achat : « À commander » crée la même commande. Ne pas rajouter une deuxième façon.
  1. *Commande* : gardée sur la fiche du fournisseur (`suppliers/<id>.orders.<numéro>` ; lignes : `qty` commandé, `got` reçu, `bil` déjà passé en achat,
     `cost` prix du fournisseur). Elle ne compte dans aucun chiffre et reste modifiable. Sa page : `viewOrder()` (`#/achats/c/<fournisseur>/<numéro>`).
  2. *Réception* (`recvSheet()`, ou la case « Déjà reçu » → `receiveNow()`) : en une ou plusieurs fois, le stock monte même sans prix. On trie encore
     chaque ligne (`lineSheet()`) : le fournisseur n'en a plus, remplacer par un autre produit (`pickProduct()`), corriger la quantité reçue (le stock suit).
  3. *Validation* (`validSheet()` → `validateBuy()`, un geste voulu, avec le détail) : ce qui est reçu avec ses prix devient un achat normal
     (`purchases`, statut `recue`, `flow: 2`) : la dette, le tableau de bord et la comptabilité ne changent pas de calcul.
  Les règles Firestore n'acceptent sur un achat que le statut, la réception, les retours et l'avoir : ne jamais essayer de modifier `items` ou `total`.
  Après validation : « Retour au fournisseur » (avoir), ou le gérant l'annule pour le corriger (`reopenBuy()` : l'achat passe « annulé », sa marchandise
  revient sur la commande, le stock ne bouge pas, les prix d'achat reviennent à ceux d'avant grâce à `bills[].prev`).
  `productsPrivate` : `cost` = dernier prix du fournisseur (comme avant), `rev` = prix de revient (frais partagés selon la valeur), `avg` = coût moyen pondéré.
  L'ancienne réception `receive()` sert encore aux achats « à recevoir » créés avant (ou par l'assistant WhatsApp).
  Page « Commandes » (menu Achats › Commandes, `viewOrders()`, `#/achats/commandes`) : Non traitées, En cours, Reçues, **Retours** (`ordState()` ; le 4e onglet montre les commandes dont une partie est repartie chez le fournisseur), chaque commande
  avec son détail, « Ouvrir et modifier » et les touches Voir, Télécharger (PDF), WhatsApp, Partager (`docBar`). L'envoi au fournisseur reste dans le logiciel
  (`ordSend()` → `notifyClient()` : le bon de commande part du numéro de l'entreprise). **Le logiciel envoie à tout le monde** (demande du propriétaire,
  05/12/2026) : numéro du Sénégal (9 chiffres) ou de l'étranger avec l'indicatif du pays (`notifyClient()` dans `app.js`, `/wa/notify` dans le relais).
  **Retour depuis la commande** (`retSheet()`, touche « Retour au fournisseur » sur la commande et « Retour » sur la page Commandes, dès qu'une chose est reçue) :
  la partie pas encore validée sort du stock et baisse sur la ligne ; la partie déjà passée en achat sort du stock et l'achat reçoit `returns` + `avoir`
  (même calcul que `returnSupplier()`). La ligne garde ce qui est rendu (`ret`).
  Les touches des achats sont volontairement grandes et décorées (bloc « Achats (v500) » de `css/app.css`) : garder ce soin.
- **Facture payée dont le total monte** (signalé par le gérant, 05/12/2026, `editSale()` dans `js/factedit.js`) : le logiciel ne décide jamais tout seul
  que le supplément est payé. Il demande « Oui, il a payé » / « Non, pas encore » (`needUp()`, `#eUp`), et sans réponse rien ne s'enregistre.
  « Non » : la facture passe « à crédit », ce qui était payé devient un vrai paiement (`payments`, même mode, même jour que la vente) et le reste
  s'ajoute à la dette du client. Ce qui est payé sur une facture à crédit se lit toujours dans `payments`, jamais dans `sales.paid`.
  La fiche d'une facture à crédit (`saleSheet()` dans `js/recherche.js`) montre « Déjà payé », « Reste à payer » et la touche **« Le client a payé »**
  (somme entière ou en partie, mode), qui ouvre le même encaissement que la fiche du client (`SU_CLIENTS.paySheet()`).
- **« Nouveau produit » partout où l'on choisit un produit** (demande du propriétaire, 05/12/2026) : `SU_STOCK.addBtn(caseDeRecherche, done)` dans `js/stock.js`
  met la touche « + Nouveau produit » sous la case (gérant) et ouvre la fenêtre complète de Produits (`editSheet(null, { name, done })` : nom, référence,
  stock de départ, lieu, prix d'achat, prix de vente). Branché dans : Nouvelle vente, devis, Nouvel achat, remplacement d'une ligne de commande,
  pièce d'une réparation, « Modifier la facture », Entrepôts, Rayons (et « Ajouter une pièce à ce rayon »), véhicules à revendre, À commander. Toute nouvelle page où l'on choisit un produit appelle `addBtn()`.
- **Rendez-vous modifiables partout** (demande du propriétaire, 06/12/2026, `rdvSheet()` dans `js/atelier.js`) : touche « Modifier » sur chaque rendez-vous ;
  client, véhicule, prestations, remarque, date et heure se changent. `#/atelier/rdv/<numéro>` ouvre un rendez-vous pour le modifier (alertes, tableau de bord).
  Date ou heure changée : le client reçoit le nouveau message et le rappel de la veille repart (`remindSent` remis à 0). Rien de changé : aucun message. Le rappel de la veille (`rdvTick()` du relais) ne part pas si le client a déjà reçu la confirmation le jour même (`waSent` d'aujourd'hui) : le 06/12, un client avait reçu les deux à 2 minutes d'écart.
- **Véhicule désactivé** (demande du propriétaire, 06/12/2026, `vehOff()` dans `js/clients.js`) : vendu, offert ou autre (`off`, `offWhy`, `offTo`, `offAt`).
  Il n'est plus proposé ni affiché nulle part (choix du véhicule `SU_PICK`, Véhicules des clients, recherche, assistant WhatsApp), sauf sur la fiche du client
  (barré, « Réactiver »). Rien n'est effacé, aucun chiffre ne change. Le même matricule enregistré de nouveau (nouvelle réparation, vente) le réactive.
- **Notre production** (demande du propriétaire, 06/12/2026, `js/production.js`, menu Produits › Notre production, `#/production`) : fruits, légumes, poissons
  que l'entreprise produit (papayes, mangues, clémentines, oignons extra…). Produit marqué `own` : pas de fournisseur ni de prix d'achat, jamais dans « À commander »
  ni dans Nouvel achat. « Nouvelle récolte » = entrée de stock « Production (récolte, pêche) · qualité · champ » : jour de la récolte (`doc` = `recolte:AAAA-MM-JJ`),
  quantité en kg, tonnes ou sacs de 25 / 50 kg (convertie dans l'unité du produit, `CONV`), qualité Extra / Catégorie I / Catégorie II (normes des fruits et légumes) ;
  l'historique est rangé par jour avec le total récolté de chaque produit ; « Perte » = sortie « Casse ou perte » (pourri, donné, mangé, volé, autre).
  **Récolte continue : la vente décide de la récolte** (demande du propriétaire, 06/12/2026) : un produit `own` n'est jamais « épuisé » à la caisse ;
  à l'encaissement, ce qui manque en stock est noté dans la même transaction comme récolte du jour « Production (récolte, pêche) · d'après la vente »
  (`doc` = `recolte:AAAA-MM-JJ`), puis la vente le sort. Une récolte déjà pesée est prise d'abord : rien n'est compté deux fois.
  **Vente agro** (06/12/2026) : à l'étape 2 de Nouvelle vente, 3e choix « Saloum Agro » (`agroOn`, gardé dans le comptoir comme `co: 'AGRO'`) :
  facture Saloum Univers Services Groupe sans TVA, argent dans Saloum Agro, seulement les produits agro, pas de véhicule (`.pos-agro`).
  Vendus par Saloum Univers Services Groupe, **sans TVA** (règle déjà dans `coInfo()` de la caisse pour l'agro) ; **l'argent va toujours
  dans le compte Saloum Agro** (`acc-map`, compte marqué `agro`, `SU_ACCT.co()` / `auto()` dans `js/caisses.js`), ventes comme paiements de dettes. Chiffres : ventes agro, frais (dépenses « Agro »), bénéfice.
- **Plusieurs moyens de paiement** (demande du propriétaire, 06/12/2026) : `SU.multiPay(boîte, total)` dans `app.js` (lignes « moyen + montant »,
  « Ajouter un moyen de paiement », « Retirer », payé et reste). Choix « Plusieurs moyens » dans Encaisser (caisse, gérant et comptable : `canSplit()`),
  la facture de réparation et la vente de services (`payFields()` / `payRead()` dans `atelier.js`), et le paiement d'une facture à crédit
  (`paySheet()` de `clients.js`). Jamais dans les devis. La vente passe « à crédit » (`pay: 'credit'`) avec un vrai paiement (`payments`) par moyen,
  écrits ensemble ; `split` sur la vente garde le détail pour le ticket et le PDF (`SU.payTxt()`). Ce qui n'est pas couvert reste à crédit.
- **Paiement par échange** (demande du propriétaire, 06/12/2026) : moyen « Échange (véhicule, terrain…) » dans `SU.multiPay()` (`MP_MODES.echange`, `MP_GOODS`) :
  quoi (Véhicule, Terrain, Marchandise, Autre), lequel (obligatoire, `SU.mpBad()`), et sa valeur. Choix « Échange » à la caisse (gérant, comptable), à la facture
  de réparation, à la vente de services et au paiement d'une dette. Il devient un paiement `mode: 'echange'` avec `detail` (et `d` dans `split`).
  Ce n'est pas de l'argent : `caisses.js` le met à part (« Biens reçus en échange », `GOODS`), la comptabilité le passe au compte 4718 (à classer).
- **Dépenses** (demande du propriétaire, 06/12/2026, `expenseSheet()` dans `js/achats.js`) : **Lire un reçu** (touche en haut de Nouvelle dépense) : photo prise ou choisie, ou PDF → joint à la dépense (`SU.attach().add()`) et lu par le relais (`/wa/recu`, Sonnet, rien n'est écrit par le relais) : montant, date, catégorie (liste du logiciel), détail, moyen de paiement ; **la fiche part sur le WhatsApp de la personne qui a importé le reçu** (`confirm`, `recuConfirm()` : Mandiaye comme ses tâches, l'équipe agro par sa fiche `staff`) et la dépense s'enregistre, reçu joint, après son « oui » ; si elle n'est pas joignable sur WhatsApp, le logiciel remplit la fiche et l'enregistre seul si la lecture est sûre (`sur`). **Reçu envoyé sur WhatsApp** (photo ou PDF, par Mandiaye ou l'équipe agro) : `recuRead()` le lit, `recuKeep()` le garde dans `pieces/depenses/`, `recuTask()` prépare la dépense (équipe : Saloum Agro seulement), enregistrée après le « oui » (`files` dans la dépense). **Exactement comme sur le reçu** (demande du propriétaire, 07/12/2026) : `recuRead()` recopie le fournisseur, le numéro, l'heure et **chaque ligne** (désignation, quantité, unité, prix unitaire, montant, mots du reçu sans rien changer) ; la dépense les garde (`lines` [{d, q, u, pu, m}], `supplier`, `ref`, `time`, `gap` = écart entre le montant et la somme des lignes) et la liste les montre (`recuHTML()` dans `achats.js`). Les **cases du haut de Dépenses sont des touches** (demande du propriétaire, 07/12/2026) : Total du mois, chaque activité, chaque catégorie ; une fois touchée, `expDetail()` montre tout ce qu'elle compte (total, part de chaque catégorie qu'on touche pour filtrer, chaque dépense avec son détail, ses lignes et son reçu). Les reçus sont **rangés comme les documents** (demande du propriétaire, 07/12/2026) : rubrique « Dépenses » de la page Documents (`#/documents/depenses`, `documents.js`) : chaque dépense avec un reçu ou des lignes, recherche par fournisseur, numéro, article ; elle s'ouvre comme une pièce (détails, lignes exactes, « Voir le PDF » / « Voir la photo » par `SU.openPiece`). Un reçu déjà joint se relit avec « Ranger les lignes du reçu » (`/wa/recu` avec `exp` : le relais relit le fichier dans R2 et ajoute les lignes, sans changer le montant) ; « Joindre le reçu (PDF ou photo) » dans le document (`exp` + `type`/`data` : le fichier est gardé dans `pieces/depenses/`, ajouté à `files`, et c'est lui qui est lu). Chaque ligne garde aussi la référence de l'article (`r`). Une photo qui n'est pas un reçu (véhicule, devis, légende avec client/devis/fournisseur) suit le chemin d'avant. Plusieurs fiches à la suite (équipe : reçus et ordres) : chacune est gardée et numérotée (`c.pends`, `recuPush()`), l'agent voit les numéros et peut en retirer une (`retirer_en_attente`, pour regrouper ou corriger) ; « oui » enregistre tout ce qui attend, « oui 2 » / « non 2 » un seul (le 06/12, le 2e reçu avait remplacé le 1er). le gérant ajoute ses propres catégories (« Nouvelle catégorie »,
  `settings/options.expCats`, la dépense garde le nom comme `cat`). Catégorie « Dépense quotidienne » (`quotidien`). Activités (`SU_ACTS` dans `config.js`) : Saloum Automobile (`auto`),
  Saloum Univers Services Groupe (`suns`), Saloum Agro (`agro`, frais de Notre production) et Commun. Les règles Firestore ne limitent pas `act` ni `cat`.
- **Main d'œuvre modifiable** (demande du propriétaire, 06/12/2026) : « Modifier la facture » (`factedit.js`) sépare les pièces et la main d'œuvre
  (texte, quantité, prix, « Ajouter de la main d'œuvre », totaux Pièces / Main d'œuvre) et recalcule `sub.mo` ; à la facturation de l'atelier,
  « Modifier » à côté de « Main d'œuvre HT » ouvre `moEdit()` (après l'accord, un prix qui monte demande toujours l'avenant).
- **Photos des produits chez Cloudflare** (demande du propriétaire, 08/12/2026 : « tout enregistrer à Cloudflare », photos nettes pour les clients) : une photo prise ou choisie (fiche du produit, touche 📷) est gardée en pleine qualité, jusqu'à 3840 px (la vraie qualité de l'appareil, rien d'inventé), dans R2 (`photoUp()` dans `js/stock.js` : PUT `/o/photos/p-<produit>/…` du relais, permis aux propriétaires, magasinier, chef d'entreprise, comptable ; publique sur medias.saloumuniversservices-groupe.com) ; la fiche ne garde que l'adresse (`photos`, `photo`). Les anciennes photos gardées en texte dans la fiche passent chez Cloudflare (`SU_STOCK.photosToCloud()`, touche « Ranger chez Cloudflare »). Nouvelle vente › « Sans photo » : chaque ligne a 📷 (`SU_STOCK.shoot()`) : l'appareil photo s'ouvre, la photo part chez Cloudflare et devient la 1re photo de la fiche, puis la pièce suivante est montrée. Les photos des autres (BMW, vendeurs, sites) ne sont jamais copiées : elles leur appartiennent.
- **Nouvelle vente : produits en liste** (demande du propriétaire, 08/12/2026 : « horizontalement, avec les détails, pour afficher beaucoup de pièces à la fois », `drawTiles()` dans `js/caisse.js`) :
  une ligne par produit, de bout en bout (photo, nom, référence, 📍 place dans la voiture, stock, prix, « + » ; une seule colonne, aussi sur ordinateur, demande du propriétaire du 08/12/2026) ; **toutes les informations en entier** (`plInfo()` : référence, 📍 place, code-barres, état, marque, véhicules compatibles, garantie, prix barré si promotion), jamais le prix d'achat ni le prix en gros ; **fiches à compléter** (demande du propriétaire, 08/12/2026), à côté de Liste / Cases (gérant) ; **partout où les produits s'affichent** (demande du propriétaire, 08/12/2026 : « sans exceptions ») avec l'outil partagé `SU_STOCK.fixKit(redraw)` de `js/stock.js` (`bar()`, `apply(liste)`, `banner()`, `head(p)`, `shot(p)`, `wire(liste)`, test `fixTest()`) : Nouvelle vente, Produits, Entrepôts (un dépôt), Rayons (un rayon), Nouvel achat, À commander (les lignes sont seulement cachées, la commande les garde toutes) et « Nos pièces pour cette voiture » (Pièce par le VIN) ; toute nouvelle liste de produits l'utilise : « Sans réf. », « Sans prix », « Sans nom », « Place à préciser », « Sans photo », « En double » avec leur nombre ; « En double » range les fiches par groupe (même nom sans accents ni espaces, ou même référence / mêmes 7 derniers chiffres, `SU_STOCK.dupGroups()`) avec « Fusionner… » (`mergeSheet()` : on choisit la fiche gardée ; le stock des autres y passe par de vrais mouvements « Fusion » (`doc` = `fusion:<id>`), ce qui manque est repris (référence, photo, place, prix, prix d'achat…), anciens noms et références gardés dans `aka` (cherchables), les autres fiches cachées avec `mergedInto`, jamais effacées ; stock négatif = corriger d'abord); **toucher une pièce** (demande du propriétaire, 08/12/2026 : « bien affiché, bien décoré ») n'affiche plus le gros prix ni la quantité : `detailSheet()` (blocs `.cd2-*` : photo, pastilles Réf. / état / garantie, encadré 📍, cases à filet vert et rouge) montre tous ses détails (référence, place, code-barres, état, marque, véhicules, garantie, prix, stock par lieu, « aussi appelée ») et, pour le gérant, **« À corriger »** (pas de référence → « Donner une réf. », pas de prix, pas de vrai nom, place inconnue → « Modifier la fiche », en double → « Fusionner… »), plus « Modifier la fiche » et « Imprimer l'étiquette » ; la petite touche décorée **« Ajouter au panier »** de la ligne (`.pl-cart`, chariot `CARTI`, à la place du gros « + », demande du propriétaire du 08/12/2026 ; le « + » reste en mode Cases) ou « + Ajouter au panier » de la fiche ajoute 1, la quantité se change dans le panier; touches « Liste » / « Cases » (`#cVue`, choix gardé sur l'appareil `su_caisse_vue`) : « Cases » garde l'affichage d'avant.
- **5 ventes ouvertes en même temps** (demande du propriétaire, 05/12/2026, `js/caisse.js`, `NSLOT`) : en haut de « Nouvelle vente », 5 onglets (`#cSlots`) comme
  5 comptoirs. Chaque onglet garde son client, son panier, sa société et sa boutique (`SLOTS`, `slotSave()`, `slotApply()`, `slotGo()`), sur l'appareil
  (`localStorage` `su_pos_<compte>`), même si le logiciel se ferme. Un point rouge signale une vente qui attend depuis plus de 15 minutes.
  `zero()` vide l'écran sans toucher à la vente gardée (`slotMute`) ; une vente encaissée libère son onglet. Le stock ne bouge qu'à l'encaissement.
- **Factures et devis en PDF : la date et l'heure ensemble** (demande du propriétaire, 05/12/2026), dans un petit cadre à la couleur de la société,
  en haut à droite (`opt.when` dans `base()` de `js/docs.js`). Une date sans vraie heure (jour seul, rangé à midi pile) n'affiche pas d'heure inventée (`HASTIME`).
- **Garantie partout où l'on fait une facture ou un devis** (demande du propriétaire, 07/12/2026) : chaque ligne garde `warranty` (texte : « 3 mois », « 1 an »…).
  Outils partagés dans `app.js` : `SU.warBtn()` (petite touche « + Garantie » / « 🛡 Garantie : … ✎ » sous la ligne), `SU.warSheet()` (choix rapides ou texte libre), `SU.warSub()` (sous-ligne du PDF : réf., n° de série, garantie).
  Branché : panier de Nouvelle vente (la garantie de la fiche du produit vient toute seule, modifiable ; aussi sur le ticket), « Modifier la facture », devis (et le passage du devis à la caisse),
  réparations (déjà : `extraFields()`), PDF des factures, devis et aperçus (`docs.js`), fiche d'une facture (`saleSheet()`), facture PDF du relais (`pdfInvoice()`), et par WhatsApp
  (`garantie` dans les lignes de `faire_vente` / `modifier_facture`). L'assistant corrige aussi la fiche d'un produit (nom, référence, garantie) : outil `modifier_produit` (kind `prodedit`).
  Ventes du jour sur téléphone : les touches passent sous la vente (`.sale-row`, `.sale-acts`).
- **Boutique d'une vente corrigée par un propriétaire** (accord du propriétaire, 07/12/2026) : règle Firestore `sales` update `isOwner()` avec seulement `site` et `siteFix` ({ from, by, at, why }) ; le stock ne bouge pas (fait pour FAC2026-00002 : Cité Keur Gorgui → Ngayen Daour).
- Prix d'achat dans `productsPrivate` (jamais visibles du vendeur ni du magasinier).
  Les mouvements de stock (`stockMoves`) et le journal ne sont jamais modifiés ni effacés.
- Le dépôt est public, et GitHub Pages publie tous ses fichiers : n'y mettez aucun mot de passe ni aucune clé secrète.
  (La clé `apiKey` Firebase de `config.js` est publique par nature, et elle est limitée aux adresses de l'entreprise.)

## Fichiers en double
**Vue 360° retirée** (décision du propriétaire, 08/12/2026 : « la supprimer partout », remplacée par les photos) : `js/spin.js` n'est plus dans le logiciel (ni la touche « Filmer en 360° » ni l'affichage) ; les fichiers `spins/` restent chez Cloudflare et `products.spin` reste dans les fiches (rien n'est effacé).
