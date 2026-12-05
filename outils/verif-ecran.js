/* Protection : « l'écran reste là où on l'a laissé », sur toutes les pages.
   Ce contrôle tourne à chaque envoi sur GitHub (onglet Actions). S'il devient rouge,
   quelqu'un a enlevé une pièce de ce réglage : il faut la remettre avant de continuer. */
const fs = require('fs');
const app = fs.readFileSync('js/app.js', 'utf8'), css = fs.readFileSync('css/app.css', 'utf8');
const need = [
  [app, 'function snapPage()', 'la photo de la page quand on la quitte'],
  [app, 'savePos(); snapPage();', 'la photo et la hauteur sont gardées à chaque changement de page'],
  [app, 'restorePos(POS[kh.k], kh.k)', 'au Retour, la page revient à sa hauteur'],
  [app, "'touchstart', 'wheel', 'mousedown', 'keydown'", "l'écran ne saute jamais quand on le touche"],
  [app, "location.hash !== ovHash", 'les liens du menu ouvrent bien la page sur téléphone'],
  [app, 'function holdCheck()', 'la page garde sa hauteur quand elle se redessine'],
  [app, "if (!location.hash) location.hash = '#/accueil';", 'on rouvre le logiciel après l\'avoir fermé : il repart du tableau de bord'],
  [app, 'var open = pk ? pk.g === x.grp : x.items.indexOf(best) >= 0;', 'le menu suit toujours la page ouverte'],
  [app, 'function live(key, mk)', 'les grandes listes sont chargées une seule fois pour tout le logiciel'],
  [app, 'function reportErr(e)', 'une erreur ne casse jamais le logiciel'],
  [app, "addEventListener('unhandledrejection'", 'les erreurs cachées sont aussi attrapées'],
  [app, 'now - lastBtnT < 900', 'double appui : une seule action'],
  [app, 'Le réseau est lent ou coupé', 'plus de « Chargement… » sans fin'],
  [app, 'function watchMore()', 'longues listes par morceaux'],
  [app, "serviceWorker.register('/sw.js')", 'démarrage instantané'],
  [fs.readFileSync('sw.js', 'utf8'), "addEventListener('fetch'", 'le téléphone garde les fichiers du logiciel'],
  [css, 'content-visibility:auto', 'les lignes hors écran ne ralentissent pas'],
  [css, '.sheet>.sheet-head{position:sticky', 'le bouton Fermer reste toujours en haut des fenêtres (en-tête collé)'],
  [css, '#suSnap{', 'la photo est affichée à sa place'],
  [app, 'window.SU_GARDE.leave()', 'chaque page reste gardée 7 jours (js/garde.js)'],
  [fs.readFileSync('js/garde.js', 'utf8'), 'Vous étiez en train de faire', 'le petit rappel en revenant sur une page'],
];
let bad = need.filter(([t, s]) => !t.includes(s));
bad.forEach(([, s, why]) => console.error('MANQUE : ' + why + '  (' + s + ')'));
if (bad.length) process.exit(1);
console.log('OK : écran à sa place, résistance et fluidité en place sur toutes les pages.');
