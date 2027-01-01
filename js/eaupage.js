/* Gestion SU — la page des robinets d'eau (Mon espace privé), sa mise en page.
   Refaite le 31/12/2026 (Cheikh, deux captures de son téléphone : « il faut voir comment organiser cette page pour qu'elle soit plus propre, mieux accessible ;
   le message qui dit que c'est seulement moi, ce n'est pas important », v1054). Tout ce qui sert tient sur le premier écran du téléphone :
   1) l'argent dans un seul cadre : ce que les clients doivent (touché : la liste de ceux qui doivent), puis Entrées, Sorties, Reste en caisse sur une ligne (touchés : leur détail) ;
   2) « Faire le relevé » en grand, puis les cases : Robinets et comptes, Messages des clients, Nouveau client, Prix de l'eau, Rappels vocaux (v1058) ;
   3) ce qui attend, une ligne chacun : reçus à imprimer, reçus pas encore partis ;
   4) la liste, avec sa recherche et « + Ajouter » juste au-dessus d'elle ; rangée par jour, le montant et l'état à droite.
   js/prive.js garde les clients, les calculs, l'écriture et les fenêtres : SU_EAUPAGE.shell(lecture, onglets), .draw(o), .cash(o, k). */
(function () {
  'use strict';
  var A = function () { return window.SU; };
  var JOUR = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone: 'Africa/Dakar' });
  var pl = function (n, s) { return n + ' ' + s.replace(/\(s\)/g, n > 1 ? 's' : ''); };
  var vir = function (v) { return String(v == null ? '' : v).replace('.', ','); };
  /* N'écrit que si ce qu'on montre a changé : la page ne clignote pas quand un reçu part. */
  var put = function (el, h) { if (!el || el.__h === h) return false; el.__h = h; el.innerHTML = h; return true; };

  function shell(RO, tabs) {
    return '<div class="stack ep"><div class="head"><div><h1>' + (RO ? 'Robinets d\'eau' : 'Mon espace privé') + '</h1>' +
      (RO ? '<div class="muted">👁 Lecture seule : vous voyez les robinets, les relevés et les paiements, sans rien changer.</div>' : '') + '</div></div>' + tabs +
      '<div id="pvK"></div><div class="card ep-l"><div class="card-h"><span>Reçus et caisse</span>' + (RO ? '' : '<button class="btn sm" id="pvN">+ Ajouter</button>') + '</div>' +
      '<div class="ep-q"><input class="input" id="pvQ" type="search" placeholder="Chercher un nom, une date…" autocomplete="off"></div>' +
      '<div class="list" id="pvL"><div class="empty">Chargement…</div></div></div></div>';
  }
  function top(o) {
    var a = A(), I = a.I, F = function (n) { return (n < 0 ? '− ' : '') + a.fmt(Math.abs(n)) + ' F'; };
    var tile = function (id, ic, t, s, c) { return '<button type="button" class="ep-t' + (c || '') + '" id="' + id + '"><i>' + ic + '</i><span><b>' + t + '</b><small>' + s + '</small></span></button>'; };
    var todo = function (id, ic, t, s, g) { return '<button type="button" class="ep-do" id="' + id + '"><i>' + ic + '</i><span><b>' + t + '</b><small>' + s + '</small></span><em>' + g + ' ›</em></button>'; };
    return '<div class="ep-top"><button type="button" class="ep-due' + (o.due ? ' du' : '') + '" id="epDue"><span><small>' + (o.RO ? 'Les clients doivent' : 'Les clients vous doivent') + '</small><b>' + F(o.due) + '</b></span><em>' + (o.qui ? pl(o.qui, 'client(s)') : 'Tout est payé') + ' ›</em></button>' +
      '<div class="ep-cash"><button type="button" id="epIn"><small>Entrées</small><b>' + F(o.tin) + '</b></button><button type="button" id="epOut"><small>Sorties</small><b>' + F(o.tout) + '</b></button><button type="button" id="epBal"><small>Reste en caisse</small><b>' + F(o.tin - o.tout) + '</b></button></div></div>' +
      '<div class="ep-act' + (o.RO ? ' ro' : '') + '">' + (o.RO ? '' : tile('eRel', I.doc, 'Faire le relevé', 'Compteurs et reçus', ' main')) +
      tile('eRob', I.team, 'Robinets et comptes', pl(o.nb, 'client(s)')) +
      (o.RO ? '' : tile('eMsg', I.chat, 'Messages des clients', 'Lire et répondre') + tile('eNew', I.user, 'Nouveau client', 'Son robinet') + tile('eReg', I.tag, 'Prix de l\'eau', a.fmt(o.prix) + ' F / ' + a.esc(o.unit)) + tile('eRap', window.SU_RAPPEL.ic, 'Rappels vocaux', '<span id="epRapS">' + window.SU_RAPPEL.sub() + '</span>', ' wide')) + '</div>' +
      (o.nPrt ? todo('ePrt', I.print, pl(o.nPrt, 'reçu(s)') + ' à imprimer', o.nPrt > 1 ? 'Clients sans numéro' : 'Client sans numéro', 'Imprimer') : '') +
      (o.nSnd ? todo('eSnd', I.send, pl(o.nSnd, 'reçu(s)') + ' pas encore parti' + (o.nSnd > 1 ? 's' : ''), 'Sur WhatsApp', 'Envoyer') : '');
  }
  /* Une ligne : à gauche le client et son relevé, à droite le montant et où en est le paiement. */
  function row(o, x) {
    var a = A(), esc = a.esc, tag = o.RO && x.k !== 'releve' ? 'div' : 'button', T = '<' + tag + (tag === 'button' ? ' type="button"' : '') + ' class="item" data-id="' + esc(x.id) + '"><div class="grow">';
    if (x.k === 'releve') {
      var s = o.st(x), u = esc(x.unit || 'm³'), du = !x.first && s.rest > 0;
      var et = x.first ? 'pas facturé' : !(+x.amount > 0) ? 'rien à payer' : !du ? 'payé' : s.paid ? 'reste ' + a.fmt(s.rest) + ' F' : 'à payer';
      return T + '<b>' + esc(x.name || '') + '</b><div class="small">' + (x.first ? 'Premier relevé : ' + esc(vir(x.cur)) + ' ' + u : esc(vir(x.conso)) + ' ' + u + ' · ' + esc(vir(x.prev)) + ' → ' + esc(vir(x.cur))) + '</div><div class="small muted">' +
        [du && x.due ? (x.due < o.day ? '<b class="ep-r">date limite dépassée</b>' : 'avant le ' + o.fr(x.due)) : '', x.sent ? 'reçu envoyé' : '', x.printed ? 'imprimé' : '', x.wa ? 'par WhatsApp' : ''].filter(Boolean).join(' · ') + '</div></div>' +
        '<div class="ep-m"><b>' + (x.first ? '' : a.fmt(x.amount) + ' F') + '</b><span class="' + (du ? 'ep-r' : 'ep-v') + '">' + et + '</span></div></' + tag + '>';
    }
    var k = (o.kinds.filter(function (z) { return z[0] === x.k; })[0] || [])[1] || '';
    return T + '<b>' + esc(x.title || x.what || '(sans titre)') + '</b>' + (x.text ? '<div class="small" style="white-space:pre-wrap">' + esc(String(x.text).slice(0, 220)) + '</div>' : '') +
      '<div class="small muted">' + [esc(k), x.amount && x.mode ? esc(x.mode) : '', (x.files || []).length ? '📎 ' + x.files.length : ''].filter(Boolean).join(' · ') + '</div></div>' +
      (x.amount ? '<div class="ep-m"><b class="' + (x.k === 'in' ? 'ep-v' : 'ep-r') + '">' + (x.k === 'in' ? '+ ' : '− ') + a.fmt(x.amount) + ' F</b></div>' : '') + '</' + tag + '>';
  }
  /* Les lignes rangées par jour, le plus récent en haut ; l'ordre reçu ne change pas. */
  function rows(o, L) {
    var a = A(), N = {}, d0 = null;
    L.forEach(function (x) { var g = N[x.d] = N[x.d] || { n: 0, m: 0 }; if (x.k === 'releve' && +x.amount > 0) { g.n++; g.m += Math.round(+x.amount); } });
    return L.map(function (x) {
      var h = ''; if (x.d !== d0) { d0 = x.d; var g = N[x.d], j = /^\d{4}-\d\d-\d\d$/.test(x.d || '') ? JOUR.format(new Date(x.d + 'T12:00:00Z')) : '';
        h = '<div class="ep-d"><b>' + (x.d === o.day ? 'Aujourd\'hui' : j.charAt(0).toUpperCase() + j.slice(1)) + ' ' + o.fr(x.d) + '</b>' + (g.n > 1 ? '<span>' + g.n + ' reçus · ' + a.fmt(g.m) + ' F</span>' : '') + '</div>'; }
      return h + row(o, x);
    }).join('');
  }
  function draw(o) {
    var $ = function (i) { return document.getElementById(i); }, k = $('pvK'), l = $('pvL'); if (!k || !l) return;
    put(k, top(o)); put(l, o.L.length ? rows(o, o.L) : '<div class="empty">' + (o.q ? 'Aucun résultat pour « ' + A().esc(o.q) + ' ».' : o.RO ? 'Rien pour l\'instant.' : 'Rien pour l\'instant. Touchez « + Ajouter ».') + '</div>');
    /* Rebranché à chaque fois : les touches suivent les données du moment. */
    Object.keys(o.act).forEach(function (i) { if ($(i)) $(i).onclick = o.act[i]; });
    if ($('eRap')) $('eRap').onclick = function () { window.SU_RAPPEL.open(); }; /* js/rappels.js (v1058) */
    ['epIn', 'epOut', 'epBal'].forEach(function (i, n) { $(i).onclick = function () { cash(o, ['in', 'out', ''][n]); }; });
    l.onclick = function (e) { var b = e.target.closest('button[data-id]'); if (b) o.open(b.dataset.id); };
  }
  /* Entrées, Sorties, Reste en caisse : le total et chaque ligne ; une ligne touchée s'ouvre par-dessus (règle du Retour). */
  function cash(o, k) {
    var a = A(), sum = function (L, i) { return L.reduce(function (t, x) { return t + ((x.k === 'in') === i ? +x.amount || 0 : 0); }, 0); };
    a.sheet('<h2>' + ({ in: 'Entrées', out: 'Sorties' }[k] || 'Reste en caisse') + '</h2><div class="note" id="epS"></div>' +
      (o.RO ? '' : '<div class="row" style="gap:8px;flex-wrap:wrap;margin:8px 0">' + (k !== 'out' ? '<button class="btn" id="epA1">+ Entrée d\'argent</button>' : '') + (k !== 'in' ? '<button class="btn" id="epA2">+ Dépense</button>' : '') + '</div>') +
      '<div class="list" id="epC"></div>', function (el) {
        var $ = function (i) { return el.querySelector('#' + i); };
        var paint = function () {
          var C = o.cash(), i = sum(C, true), s = sum(C, false), L = C.filter(function (x) { return !k || (x.k === 'in') === (k === 'in'); }), F = function (n) { return '<b>' + (n < 0 ? '− ' : '') + a.fmt(Math.abs(n)) + ' F</b>'; };
          put($('epS'), k === 'in' ? 'Total entré : ' + F(i) : k === 'out' ? 'Total sorti : ' + F(s) : 'Entré ' + F(i) + ' − sorti ' + F(s) + ' = ' + F(i - s));
          put($('epC'), L.length ? rows(o, L) : '<div class="empty">' + (k === 'in' ? 'Aucune entrée d\'argent. Quand un client paie, elle s\'écrit ici toute seule.' : k === 'out' ? 'Aucune dépense notée.' : 'Rien pour l\'instant.') + '</div>');
        };
        paint(); if (o.live) o.live(el, paint);
        $('epC').onclick = function (e) { var b = e.target.closest('button[data-id]'); if (b) o.open(b.dataset.id); };
        if ($('epA1')) $('epA1').onclick = function () { o.add('in'); }; if ($('epA2')) $('epA2').onclick = function () { o.add('out'); };
      });
  }
  window.SU_EAUPAGE = { shell: shell, draw: draw, cash: cash };
})();
