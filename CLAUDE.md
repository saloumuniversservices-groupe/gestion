# Gestion SU : logiciel de gestion

Logiciel interne de SALOUM UNIVERS SERVICES GROUPE SARL (Dakar) : ventes, caisse, stock, atelier auto,
clients, achats, devis, comptabilité, équipe. Publié sur GitHub Pages à
https://gestion.saloumuniversservices-groupe.com (fichier `CNAME`). Application web installable (PWA, `manifest.json`).

## Langue
- Répondre à l'utilisateur en français.
- Tout le texte de l'interface, les commentaires du code et les messages de commit sont en français simple.
  Les utilisateurs sont des vendeurs, mécaniciens et magasiniers : des phrases courtes, sans jargon informatique.

## Pas de build, pas de dépendances
- HTML, CSS et JavaScript à la main, sans framework, sans npm et sans étape de build. Ce qui est sur `main` est en ligne.
- Firebase (compat 10.12.2) est chargé depuis gstatic dans `index.html`. `js/vendor/` contient jsPDF et qrcode : ne pas les modifier.
- Il n'y a aucun test automatique. Avant chaque commit, au minimum :
  ```bash
  for f in js/*.js outils/*.js; do node --check "$f"; done
  ```
- Pour voir la page : `python3 -m http.server 8000` puis ouvrir http://localhost:8000.
  La connexion Google et Firestore (projet `suns-boutique`, la vraie base) sont nécessaires pour aller plus loin que l'écran de connexion.

## Version : à changer à chaque modification publiée
Le numéro de version (un entier, actuellement 74) se trouve à **trois** endroits, qui doivent toujours être identiques :
1. `version.json` → `{"v":"NN"}`
2. `js/app.js` → `var APP_V = 'NN';`
3. `index.html` → tous les `?v=NN` des `<script>` et du `<link>` CSS

L'application relit `version.json` toutes les 5 minutes et se recharge toute seule quand le numéro change.
Si vous ajoutez un fichier `js/xxx.js`, ajoutez son `<script src="js/xxx.js?v=NN">` dans `index.html`, après `app.js`.

## Messages de commit
Format : `vNN : ce qui change, en mots simples` (exemple : `v68 : recherche client ou véhicule (nom, téléphone, matricule, VIN) dans la barre du haut`).
Un commit = une version.

## Organisation du code
- `js/config.js` : réglages globaux `window.SU_*` (Firebase, propriétaires, société, rôles, lieux, catégories, unités, activités).
- `js/app.js` : connexion, équipe, rôles et droits, menu, journal, tableau de bord, mise à jour automatique.
  Expose les outils partagés dans `window.SU` (`db`, `esc`, `fmt`, `toast`, `log`, `sheet`, `shell`, `can`, `hasPerm`, icônes `I`…).
- Un fichier par module (`stock.js`, `caisse.js`, `atelier.js`, `clients.js`, `compta.js`…). Chaque module :
  - est enveloppé dans `(function () { 'use strict'; … })();`
  - commence par un commentaire `/* Gestion SU — module … */` qui explique ce qu'il fait ;
  - s'enregistre avec `window.SU_VIEWS.<nom> = function (arg) { … }`. La route est `#/<nom>`.
- `css/app.css` : un seul fichier, couleurs en variables françaises dans `:root` (`--vert`, `--orange`, `--gris`…).
- `outils/saloum-envoi.js` : Worker Cloudflare (envoi des photos vers R2 `saloum-medias`, paiements Wave, WhatsApp).
  Il n'est **pas** publié par GitHub : il faut le recopier à la main dans Cloudflare. Ses secrets (`WAVE_*`, `WA_*`) sont dans Cloudflare, jamais dans le code.

## Style de code
- JavaScript ES5 : `var`, `function`, pas de modules ni de classes, pas de `=>` dans `js/` (le Worker dans `outils/` peut utiliser du JS moderne).
- Code compact : une fonction courte tient souvent sur une ligne, comme dans le reste du code.
- Le HTML est construit par concaténation de chaînes : **tout texte venant des données passe par `esc()`**.
- Montants en francs CFA, affichés avec `fmt()`. Dates en fuseau `Africa/Dakar`, formatées en `fr-FR`.
- Icônes : SVG en ligne dans l'objet `I` de `app.js`, pas de bibliothèque d'icônes.
- Mobile d'abord : la plupart des utilisateurs sont sur téléphone Android.

## Données et sécurité
- Firestore est partagé avec le site public et les boutiques (dépôt `saloumuniversservices-groupe.github.io`).
  **Les règles Firestore sont dans ce dépôt-là** (`firestore.rules`). Un nouveau champ ou une nouvelle collection
  demande presque toujours de modifier les règles aussi, sinon l'écriture est refusée.
- Rôles (`SU_ROLES` dans `config.js`) : `direction`, `vendeur`, `ouvrier`, `atelier`, `magasinier`, `comptable`, `agro`.
  La liste des propriétaires (`SU_OWNERS`) doit être la même dans `config.js`, dans `firestore.rules` et dans `outils/saloum-envoi.js`.
- Prix d'achat dans `productsPrivate` (jamais visible du vendeur ni du magasinier). Les mouvements de stock (`stockMoves`) et le journal ne sont jamais modifiés ni effacés.
- Le dépôt est public, et GitHub Pages publie tous ses fichiers : n'y mettez aucun mot de passe ni aucune clé secrète.
  (La clé `apiKey` Firebase de `config.js` est publique par nature, c'est normal.)

## Fichiers en double
`js/spin.js` (vue 360° des produits) existe à l'identique dans le dépôt du site. Une correction de l'un se recopie dans l'autre.
