# Règles permanentes du logiciel Gestion SU

- **L'écran reste toujours là où on l'a laissé, sur toutes les pages** (demande du propriétaire, à protéger pour toujours).
  Le mécanisme est central, dans `js/app.js` : `savePos()` + `snapPage()` en quittant une page, `restorePos(y, clé)` au Retour
  (photo `#suSnap` affichée à la même hauteur pendant le rechargement), et arrêt immédiat dès qu'on touche l'écran.
  Ne jamais l'enlever ni le contourner. Une nouvelle page doit passer par `shell()` / `route()` pour en profiter.
  Aussi : `holdCheck()` remet la hauteur si la page se redessine toute seule, et `su_last` rouvre le logiciel sur la même page et la même hauteur.
  `outils/verif-ecran.js` le vérifie à chaque envoi (GitHub Actions) : il doit rester vert.
- Sur téléphone, un lien du menu doit ouvrir sa page (ne pas revenir au tableau de bord) : garde `ovHash` dans `popstate`.
- **Résistant et fluide** (demande du propriétaire, à protéger pour toujours), dans `js/app.js` :
  `live()` charge une seule fois les grandes listes pour tout le logiciel (utiliser `a.live('collection')` au lieu de `a.db.collection('collection').onSnapshot`),
  `reportErr()` + `error`/`unhandledrejection` (une erreur ne casse rien), garde du double appui (900 ms), recherche qui attend 170 ms,
  « Chargement… » remplacé par « Réessayer » après 12 s, `watchMore()` (Afficher plus automatique), et `sw.js` qui garde les fichiers (démarrage instantané).
  Toute nouvelle liste longue : afficher par morceaux avec un bouton `#moreBtn`.
- Le bouton « Fermer » (texte, pas de croix) reste toujours visible en haut de chaque fenêtre, même quand on a descendu (`.sheet>.sheet-x` sticky).
