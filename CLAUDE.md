# Règles permanentes du logiciel Gestion SU

- **L'écran reste toujours là où on l'a laissé, sur toutes les pages** (demande du propriétaire, à protéger pour toujours).
  Le mécanisme est central, dans `js/app.js` : `savePos()` + `snapPage()` en quittant une page, `restorePos(y, clé)` au Retour
  (photo `#suSnap` affichée à la même hauteur pendant le rechargement), et arrêt immédiat dès qu'on touche l'écran.
  Ne jamais l'enlever ni le contourner. Une nouvelle page doit passer par `shell()` / `route()` pour en profiter.
  Aussi : `holdCheck()` remet la hauteur si la page se redessine toute seule, et `su_last` rouvre le logiciel sur la même page et la même hauteur.
  `outils/verif-ecran.js` le vérifie à chaque envoi (GitHub Actions) : il doit rester vert.
- Sur téléphone, un lien du menu doit ouvrir sa page (ne pas revenir au tableau de bord) : garde `ovHash` dans `popstate`.
