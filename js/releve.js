/* Gestion SU — module relevé des compteurs d'eau (« Faire le relevé » de Robinets d'eau, js/prive.js).
   Refait le 31/12/2026 (Cheikh, avant d'aller relever : « vérifier si cette partie n'a pas de défaut », v1047), pour marcher sur place, téléphone en main :
   1) ce qui est écrit reste gardé dans le téléphone (localStorage « su_releve_<compte> », 7 jours) : un Retour touché par erreur, un écran éteint ou le logiciel fermé n'efface rien ;
      gardé par client (pas par ligne) : si l'ordre de la liste change, chaque chiffre reste au bon client ;
   2) tous les relevés s'enregistrent d'un seul coup, avant les envois (avant : un client à la fois, chacun après l'envoi du reçu d'avant ; téléphone éteint ou réseau coupé = la suite perdue) ;
      sans Internet ils restent dans le téléphone et partent tout seuls (copie de la base sur l'appareil) ;
   3) puis les reçus partent l'un après l'autre, avec leur état (sendAll) ; ceux qui ne sont pas partis se renvoient, tout de suite ou plus tard (« Envoyer les reçus pas encore partis ») ;
   4) vérifier avant d'enregistrer : plus petit que l'ancien = refusé et dit (avant : sauté sans le dire) ; beaucoup plus que d'habitude, premier relevé compté depuis 0, déjà relevé ces
      10 derniers jours, date pas normale : montré, puis une 2e touche ;
   5) rien consommé : enregistré, pas de reçu de 0 F ;
   6) « Envoyer » à côté de chaque case (Cheikh, 31/12/2026 : « une touche pour chaque client, pour écrire son relevé et l'envoyer immédiatement », v1048) : ce relevé seul s'enregistre
      et son reçu part tout de suite, mêmes vérifications ; la ligne dit ensuite « enregistré · reçu envoyé » ; la grande touche du bas fait les autres, d'un coup ;
   7) un prix à part pour un client (Cheikh, même jour : « écrire un prix différent du prix du logiciel, par exemple pour un client qui utilise l'eau pour arroser son jardin ») : « Prix : 175 F / m³ ✎ »
      sur sa ligne ouvre une case ; le prix écrit est gardé tout de suite sur sa fiche (`prix` du robinet) et sert aux prochains relevés ; vide = le prix normal ;
   8) client sans numéro : rien ne part plus sur le WhatsApp de Cheikh ; sa ligne a « Imprimer » (le relevé s'enregistre et l'impression s'ouvre), la liste des reçus aussi
      (Cheikh, 31/12/2026 : « imprimer directement pour les clients qui n'ont pas de numéro », v1052).
   js/prive.js donne les clients et les calculs (mêmes règles qu'avant) : SU_RELEVE.open({ robs, reg, last, calc, odd, make, save, send, sent, tel, print, fr, day }). */
(function () {
  'use strict';
  var KEEP = 7 * 864e5, BUSY = {}, LINE = Promise.resolve();
  function draft(k, v) {
    try {
      if (v === undefined) { var x = JSON.parse(localStorage.getItem(k) || 'null'); return x && x.v && Date.now() - (+x.t || 0) < KEEP ? x : null; }
      if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k);
    } catch (e) {}
    return null;
  }
  var blank = function (s) { return s == null || String(s).trim() === ''; };
  var num = function (s) { if (blank(s)) return null; s = String(s).replace(/\s/g, '').replace(',', '.'); return isNaN(+s) || +s < 0 ? null : +s; };
  var days = function (d1, d2) { return Math.round((Date.parse(d2 + 'T12:00:00Z') - Date.parse(d1 + 'T12:00:00Z')) / 864e5); };
  var pl = function (n, s) { return n + ' ' + s.replace(/\(s\)/g, n > 1 ? 's' : ''); };

  function open(o) {
    var a = window.SU, esc = a.esc, R = o.reg, L = o.robs, U = esc(R.unit), K = 'su_releve_' + ((a.S && a.S.email) || ''), D = draft(K), vals = {}, back = 0, NOTE = {}, PEND = {}, DONE = {}, PX = {}, NP = L.map(function (r) { return !o.tel({ rid: r.id, name: r.name }); }), LB = function (i) { return NP[i] ? 'Imprimer' : 'Envoyer'; };
    if (D) L.forEach(function (r) { if (!blank(D.v[r.id])) { vals[r.id] = String(D.v[r.id]); back++; } });
    if (!back) D = null;
    var mo = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'Africa/Dakar' }).format(new Date()); mo = mo.charAt(0).toUpperCase() + mo.slice(1);
    a.sheet('<h2>Relevé des compteurs</h2><div class="small muted">Écrivez le nouveau chiffre de chaque compteur : la consommation et le montant se calculent tout seuls (' + a.fmt(R.prix) + ' FCFA / ' + U + ', sauf prix à part ; à payer avant le ' + esc(String(R.delai)) + ' de chaque mois). Un compteur pas relevé : laissez sa case vide.</div>' +
      '<div data-nogarde>' + (D ? '<div class="note" id="lB"><div>Vos ' + pl(back, 'relevé(s)') + ' déjà ' + (back > 1 ? 'écrits sont revenus' : 'écrit est revenu') + ' : vous pouvez continuer. <button type="button" class="btn ghost sm" id="lZ">Tout effacer</button></div></div>' : '') +
      '<div class="grid2f"><label class="field"><span>Date du relevé</span><input class="input" id="lD" type="date" value="' + esc((D && D.d) || o.day()) + '"></label><label class="field"><span>Période</span><input class="input" id="lM" maxlength="40" value="' + esc((D && D.per) || mo) + '"></label></div>' +
      (L.length > 8 ? '<input class="input" id="lQ" type="search" placeholder="Chercher un client…" autocomplete="off" style="margin-top:10px">' : '') +
      '<div class="small muted" id="lN" style="margin:6px 2px"></div>' +
      '<div class="list">' + L.map(function (r, i) {
        var l = o.last(r);
        return '<div class="item" data-row="' + i + '" style="flex-wrap:wrap"><div class="grow"><b>' + esc(r.name) + '</b><div class="small muted">' + (l ? 'ancien relevé : <b>' + esc(String(l.v)) + ' ' + U + '</b>' + (l.d ? ' (' + o.fr(l.d) + ')' : '') : 'ancien relevé : <b>0 ' + U + '</b> (premier relevé)') + (NP[i] ? ' · pas de numéro' : '') + '</div><button type="button" class="small" data-p="' + i + '" style="border:0;background:none;padding:4px 0;text-align:left;color:var(--vert);text-decoration:underline;font-weight:600;cursor:pointer"></button><div class="small" id="lC' + i + '"></div></div>' +
          '<label class="field" data-pf="' + i + '" style="display:none;flex:1 1 100%;margin-top:6px"><span>Prix du ' + U + ' pour ' + esc(r.name) + '</span><input class="input" data-px="' + i + '" type="number" inputmode="decimal" min="0" step="any" placeholder="' + esc(String(R.prix)) + ' (prix normal)" value="' + (+r.prix > 0 ? esc(String(r.prix)) : '') + '"></label>' +
          '<div data-c="' + i + '" style="display:flex;gap:8px;align-items:center;flex:1 1 100%;min-width:0;margin-top:6px"><input class="input" data-i="' + i + '" type="number" inputmode="decimal" enterkeyhint="next" min="0" step="any" placeholder="Nouveau" aria-label="Nouveau relevé de ' + esc(r.name) + '" value="' + esc(blank(vals[r.id]) ? '' : vals[r.id]) + '" style="flex:1 1 0;min-width:0;width:auto"><button type="button" class="btn" data-s="' + i + '" style="flex:0 0 auto">' + LB(i) + '</button></div></div>';
      }).join('') + '</div>' +
      '<div class="note" id="lT"></div><label class="row" style="gap:8px;align-items:center;margin:6px 0"><input type="checkbox" id="lS" checked> Envoyer le reçu par WhatsApp à chaque client</label>' +
      '<div id="lW"></div><button class="btn full" id="lGo">Tout enregistrer et envoyer les reçus</button></div>', function (el, close) {
        var $ = function (i) { return el.querySelector('#' + i); }, go = $('lGo'), GO = 'Tout enregistrer et envoyer les reçus', GO2 = 'Tout enregistrer sans envoyer';
        var dk = function () { return $('lD').value || o.day(); };
        /* Le prix de ce client : ce qu'on est en train d'écrire, sinon celui de sa fiche, sinon le prix normal. */
        var pr = function (r) { var v = PX[r.id] !== undefined ? num(PX[r.id]) : +r.prix; return v > 0 ? v : +R.prix; };
        var pxT = function (i) { var b = el.querySelector('[data-p="' + i + '"]'), v = pr(L[i]); if (b) b.textContent = 'Prix : ' + a.fmt(v) + ' F / ' + R.unit + (v !== +R.prix ? ' (prix à part)' : '') + ' ✎'; };
        [].forEach.call(el.querySelectorAll('[data-p]'), function (b) { pxT(+b.dataset.p); b.onclick = function () { var f = el.querySelector('[data-pf="' + b.dataset.p + '"]'), on = f.style.display === 'none'; f.style.display = on ? '' : 'none'; if (on) f.querySelector('input').focus(); }; });
        [].forEach.call(el.querySelectorAll('[data-px]'), function (x) {
          var i = +x.dataset.px, r = L[i];
          x.oninput = function () { PX[r.id] = x.value; pxT(i); btn(); upd(); };
          x.onchange = function () { var v = num(x.value), old = r.prix; v = v > 0 && v !== +R.prix ? v : null; if ((v || 0) === (+old > 0 ? +old : 0)) return; r.prix = v; delete PX[r.id]; pxT(i); upd();
            o.setPrix(r, v).then(function () { a.toast(v ? r.name + ' : ' + a.fmt(v) + ' F par ' + R.unit + ', gardé pour lui' : r.name + ' : prix normal'); }, function (e) { r.prix = old; pxT(i); upd(); a.toast('Prix refusé (' + ((e && e.code) || 'erreur') + ')'); }); };
          x.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); x.blur(); } };
        });
        var sbtn = function (i) { return el.querySelector('[data-s="' + i + '"]'); };
        /* Ce qu'il faut dire d'une ligne : bad = refusé ; w = à vérifier (2e touche) ; x = consommation et montant. */
        var check = function (r) {
          if (blank(vals[r.id])) return null; var v = num(vals[r.id]); if (v == null) return { bad: 'chiffre pas clair' };
          var l = o.last(r), p = l ? l.v : 0, d = l && l.d; if (v < p) return { bad: 'plus petit que l\'ancien relevé (' + p + ' ' + R.unit + ')' };
          var x = o.calc(p, v, pr(r)), w = [];
          if (d && d > dk()) w.push('son dernier relevé est du ' + o.fr(d) + ', après la date choisie');
          else if (d && days(d, dk()) <= 10) w.push('déjà relevé le ' + o.fr(d) + ' : ce sera un 2e reçu');
          if (o.odd(r, x.conso)) w.push(l ? x.conso + ' ' + R.unit + ', beaucoup plus que d\'habitude' : 'premier relevé compté depuis 0 : ' + x.conso + ' ' + R.unit + '. Si son compteur n\'était pas neuf, écrivez d\'abord son ancien chiffre dans sa fiche (« Index de départ »)');
          return { v: v, x: x, w: w };
        };
        var btn = function () { go.dataset.sure = ''; $('lW').innerHTML = ''; go.textContent = $('lS').checked ? GO : GO2; };
        var sigOf = function (r) { return dk() + '|' + vals[r.id] + '|' + pr(r); };
        var upd = function () {
          var tot = 0, n = 0, f = Object.keys(DONE).length;
          L.forEach(function (r, i) {
            var c = check(r), h = !c ? '' : c.bad ? '<b style="color:var(--rouge)">' + esc(c.bad.charAt(0).toUpperCase() + c.bad.slice(1)) + '</b>' :
              'Consommation : <b>' + c.x.conso + ' ' + U + '</b> · Montant : <b>' + a.fmt(c.x.amount) + ' FCFA</b>' + c.w.map(function (t) { return ' <b style="color:var(--rouge)">⚠ ' + esc(t) + '</b>'; }).join('');
            if (c && !c.bad) { n++; tot += c.x.amount; } if (NOTE[i] !== h) { NOTE[i] = h; $('lC' + i).innerHTML = h; }
            var b = sbtn(i); if (b) { b.disabled = !c || !!PEND[r.id]; if (b.dataset.sure && b.dataset.sure !== sigOf(r)) { b.dataset.sure = ''; b.textContent = LB(i); } }
          });
          $('lN').innerHTML = '<b>' + n + '</b> sur ' + pl(L.length, 'compteur(s)') + ' écrit' + (n > 1 ? 's' : '') + (f ? ' · <b>' + f + '</b> déjà enregistré' + (f > 1 ? 's' : '') : '') + '. Ce que vous écrivez reste gardé dans cet appareil.'; $('lT').innerHTML = '<div>Total : <b>' + a.fmt(tot) + ' FCFA</b></div>';
        };
        /* PEND : en train de s'enregistrer, gardé aussi tant que ce n'est pas fait. */
        var keep = function () { var v = {}, n = 0; Object.keys(PEND).forEach(function (k) { v[k] = PEND[k]; n++; }); Object.keys(vals).forEach(function (k) { if (!blank(vals[k])) { v[k] = vals[k]; n++; } }); draft(K, n ? { t: Date.now(), d: $('lD').value, per: $('lM').value, v: v } : null); };
        var IN = [].slice.call(el.querySelectorAll('[data-i]'));
        IN.forEach(function (inp) {
          inp.oninput = function () { var r = L[+this.dataset.i]; if (blank(this.value) && this.validity && this.validity.badInput) vals[r.id] = '?'; else vals[r.id] = this.value; keep(); btn(); upd(); };
          inp.onkeydown = function (e) { if (e.key !== 'Enter') return; e.preventDefault(); var N = IN.filter(function (z) { return z.offsetParent; }), z = N[N.indexOf(this) + 1]; if (z) z.focus(); else this.blur(); };
        });
        $('lD').onchange = function () { keep(); btn(); upd(); }; $('lM').oninput = keep; $('lS').onchange = btn;
        if ($('lQ')) $('lQ').oninput = function () { var q = this.value.trim().toLowerCase(); [].forEach.call(el.querySelectorAll('[data-row]'), function (d) { d.style.display = !q || String(L[+d.dataset.row].name).toLowerCase().indexOf(q) >= 0 ? '' : 'none'; }); };
        if ($('lZ')) $('lZ').onclick = function () { if (this.dataset.sure !== '1') { this.dataset.sure = '1'; this.textContent = 'Touchez encore pour effacer'; return; } vals = {}; IN.forEach(function (z) { z.value = ''; }); draft(K, null); $('lB').parentNode.removeChild($('lB')); btn(); upd(); };
        /* « Envoyer » d'un client (« Imprimer » s'il n'a pas de numéro) : son relevé seul, tout de suite. */
        var one = function (i) {
          var r = L[i], b = sbtn(i), c = check(r), d = dk(); if (!c || PEND[r.id]) return; if (c.bad) { IN[i].focus(); return a.toast(r.name + ' : ' + c.bad); }
          var w = c.w.slice(); if (d > o.day()) w.unshift('la date du relevé (' + o.fr(d) + ') n\'est pas encore arrivée');
          if (w.length && b.dataset.sure !== sigOf(r)) { b.dataset.sure = sigOf(r); b.textContent = 'C\'est juste, ' + LB(i).toLowerCase(); return a.toast('Vérifiez : ' + w[0]); }
          var doc = o.make(r, c.v, d, $('lM').value.trim(), pr(r)), done = false, bill = !doc.first && +doc.amount > 0;
          PEND[r.id] = vals[r.id]; delete vals[r.id]; keep(); b.textContent = '⏳'; b.disabled = true; IN[i].disabled = true; IN[i].blur(); btn();
          var row = function (t, again, lab) { /* again : la touche à droite ; sans lab, un envoi raté (« Réessayer », en rouge) */
            var x = el.querySelector('[data-c="' + i + '"]'); if (!x) return;
            x.innerHTML = '<div class="grow"><b>✔ ' + esc(String(doc.cur)) + ' ' + U + ' · ' + a.fmt(doc.amount) + ' FCFA</b><div class="small"' + (again && !lab ? ' style="color:var(--rouge)"' : '') + '>' + t + '</div></div>' + (again ? '<button type="button" class="btn' + (lab === 'Réimprimer' ? ' ghost' : '') + '" data-again="1" style="flex:0 0 auto">' + (lab || 'Réessayer') + '</button>' : '');
            if (again) x.querySelector('[data-again]').onclick = again;
          };
          var prt = function () { row('Enregistré · impression…'); o.print([doc]).then(function (ok) { row(ok ? 'Enregistré · reçu imprimé' : 'Enregistré · reçu à imprimer', prt, ok ? 'Réimprimer' : 'Imprimer'); }, function () { row('Enregistré · reçu à imprimer', prt, 'Imprimer'); }); };
          /* Les reçus partent l'un après l'autre, même si on touche vite plusieurs « Envoyer ». Fenêtre fermée : l'envoi continue. */
          var send = function () {
            BUSY[doc.id] = 1; row('Enregistré · envoi du reçu…');
            LINE = LINE.then(function () { return Promise.race([o.send(doc), new Promise(function (x, ko) { setTimeout(ko, 60000); })]); }).then(function (got) {
              delete BUSY[doc.id]; o.sent(doc); var qui = Array.isArray(got) && got.length ? ' à ' + esc(got.join(' et ')) : ''; row('Enregistré · reçu envoyé' + qui + ' ✅'); if (!document.body.contains(el)) a.toast('Reçu de ' + r.name + ' envoyé');
            }, function () { delete BUSY[doc.id]; row('Enregistré, mais le reçu n\'est pas parti (réseau ou numéro WhatsApp)', send); if (!document.body.contains(el)) a.toast('Le reçu de ' + r.name + ' n\'est pas parti'); }).then(function () { if (o.end) o.end(); });
          };
          var fin = function (net) {
            if (done) return; done = true; delete PEND[r.id]; DONE[r.id] = 1; keep(); el.querySelector('[data-p="' + i + '"]').disabled = true; el.querySelector('[data-pf="' + i + '"]').style.display = 'none'; $('lC' + i).innerHTML = NOTE[i] = ''; upd();
            if (!bill) return row(doc.first ? 'Enregistré (premier relevé)' : 'Enregistré · rien consommé, pas de reçu à payer');
            if (NP[i]) prt(); else if (net) send(); else row('Gardé dans cet appareil, pas d\'Internet : le relevé partira tout seul. Le reçu, quand le réseau revient', send);
          };
          o.save([doc]).then(function () { fin(true); }, function (e) {
            var late = done; done = true; delete PEND[r.id]; delete DONE[r.id]; el.querySelector('[data-p="' + i + '"]').disabled = false; vals[r.id] = String(doc.cur); keep(); if (late) return a.toast('Relevé de ' + r.name + ' refusé (' + ((e && e.code) || 'erreur') + ') : rouvrez « Faire le relevé », son chiffre est là');
            IN[i].disabled = false; b.textContent = LB(i); upd(); a.toast('Refusé (' + ((e && e.code) || 'erreur') + ') : le chiffre est gardé');
          });
          setTimeout(function () { fin(false); }, navigator.onLine === false ? 700 : NP[i] ? 2500 : 9000); /* imprimer n'attend pas le réseau */
        };
        [].forEach.call(el.querySelectorAll('[data-s]'), function (b) { b.onclick = function () { one(+this.dataset.s); }; });
        btn(); upd();
        go.onclick = function () {
          var todo = [], warn = [], bad = [], d = dk();
          L.forEach(function (r, i) { var c = check(r); if (!c) return; if (c.bad) return bad.push({ i: i, t: r.name + ' : ' + c.bad }); todo.push({ r: r, v: c.v, x: c.x }); if (c.w.length) warn.push(r.name + ' : ' + c.w.join(' ; ')); });
          var box = function (h, t) { $('lW').innerHTML = '<div class="note" style="border:1px solid var(--rouge);margin-bottom:8px"><div><b>' + h + '</b><br>' + t.map(esc).join('<br>') + '</div></div>'; };
          if (bad.length) { box('À corriger (ou videz la case) :', bad.map(function (x) { return x.t; })); if ($('lQ') && $('lQ').value) { $('lQ').value = ''; $('lQ').oninput(); } var f = IN[bad[0].i]; f.scrollIntoView({ block: 'center' }); f.focus(); return a.toast(bad[0].t); }
          if (!todo.length) return a.toast('Écrivez au moins un nouveau relevé');
          if (d > o.day()) warn.unshift('La date du relevé (' + o.fr(d) + ') n\'est pas encore arrivée');
          var sg = JSON.stringify([d, warn, todo.map(function (t) { return [t.r.id, t.v, t.x.amount]; })]);
          if (warn.length && go.dataset.sure !== sg) { box('Vérifiez avant d\'enregistrer :', warn); go.dataset.sure = sg; go.textContent = 'C\'est juste, enregistrer'; return; }
          if (Object.keys(PEND).length) return a.toast('Un relevé s\'enregistre encore : attendez une seconde');
          var send = $('lS').checked, per = $('lM').value.trim(), was = draft(K), docs = todo.map(function (t) { return o.make(t.r, t.v, d, per, pr(t.r)); }), done = false;
          go.disabled = true; go.textContent = '⏳ Enregistrement…';
          var fin = function (net) {
            if (done) return; done = true; draft(K, null); close();
            var bills = docs.filter(function (x) { return !x.first && +x.amount > 0; }), n = pl(docs.length, 'relevé(s) enregistré(s)');
            if (!net) return a.toast(n + ' dans cet appareil. Pas d\'Internet : ils partiront tout seuls. Envoyez les reçus quand le réseau revient.');
            a.toast(n); if (send && bills.length) setTimeout(function () { sendAll(o, bills, true); }, 400);
          };
          o.save(docs).then(function () { fin(true); }, function (e) {
            var late = done; done = true; if (late) { draft(K, was); return a.toast('Relevés refusés (' + ((e && e.code) || 'erreur') + ') : rouvrez « Faire le relevé », vos chiffres sont là'); }
            go.disabled = false; btn(); a.toast('Refusé (' + ((e && e.code) || 'erreur') + ') : vos chiffres sont gardés');
          });
          setTimeout(function () { fin(false); }, navigator.onLine === false ? 700 : 9000);
        };
      });
  }

  /* Les reçus, l'un après l'autre. auto : tout de suite ; sinon la personne touche « Envoyer ». Fenêtre fermée : les envois continuent.
     S = les reçus à envoyer ; P = ceux des clients sans numéro, à imprimer (un par un, ou tous d'un coup : un ticket par page). */
  function sendAll(o, docs, auto) {
    var a = window.SU, esc = a.esc, T = docs.map(function (d) { return { d: d, st: '', np: !o.tel(d) }; }), run = false, lock = null, S = T.filter(function (t) { return !t.np; }), P = T.filter(function (t) { return t.np; });
    var TX = { '': 'en attente', go: 'envoi…', ok: 'envoyé ✅', ko: 'pas envoyé' };
    a.sheet('<h2>' + (!P.length ? 'Reçus d\'eau sur WhatsApp' : S.length ? 'Reçus d\'eau' : 'Reçus à imprimer') + '</h2><div class="note" id="vS"></div><button class="btn full" id="vG"></button><button class="btn full" id="vP" style="margin-top:8px"></button><div class="list" id="vL" style="margin-top:8px"></div>', function (el) {
      var $ = function (i) { return el.querySelector('#' + i); }, count = function (s) { return S.filter(function (t) { return t.st === s; }).length; };
      var paint = function () {
        var ok = count('ok'), ko = count('ko'), rest = S.length - ok, ap = P.filter(function (t) { return !t.pr; }).length;
        $('vS').innerHTML = '<div>' + (S.length ? '<b>' + ok + '</b> sur ' + pl(S.length, 'reçu(s) envoyé(s)') + (run ? '. Laissez le téléphone allumé jusqu\'à la fin.' : ko ? '. ' + pl(ko, 'reçu(s)') + ' pas parti' + (ko > 1 ? 's' : '') + ' : réseau ou numéro WhatsApp.' : rest ? '.' : '. Tout est parti.') : '') +
          (P.length ? (S.length ? '<br>' : '') + (ap ? '<b>' + ap + '</b> reçu' + (ap > 1 ? 's' : '') + ' à imprimer (client' + (ap > 1 ? 's' : '') + ' sans numéro).' : 'Clients sans numéro : tout est imprimé.') : '') + '</div>';
        $('vG').style.display = run || !rest ? 'none' : ''; $('vG').textContent = (ko ? 'Réessayer : ' : 'Envoyer ') + pl(rest, 'reçu(s)');
        $('vP').style.display = ap > 1 ? '' : 'none'; $('vP').textContent = 'Imprimer les ' + ap + ' reçus';
        $('vL').innerHTML = T.map(function (t, i) { return '<div class="item"><div class="grow"><b>' + esc(t.d.name) + '</b><div class="small muted">' + a.fmt(t.d.amount) + ' FCFA' + (t.pr ? ' · imprimé' : '') + '</div></div>' +
          (t.np ? '<button type="button" class="btn sm' + (t.pr ? ' ghost' : '') + '" data-pr="' + i + '">' + (t.pr ? 'Réimprimer' : 'Imprimer') + '</button>' : '<b class="small"' + (t.st === 'ko' ? ' style="color:var(--rouge)"' : '') + '>' + TX[t.st] + '</b>') + '</div>'; }).join('');
        [].forEach.call(el.querySelectorAll('[data-pr]'), function (b) { b.onclick = function () { prt([T[+b.dataset.pr]], b); }; });
      };
      var prt = function (l, b) {
        b.disabled = true; var fini = function (ok) { b.disabled = false; if (ok === true) l.forEach(function (t) { t.pr = 1; }); else if (ok !== false) a.toast('Impression impossible pour le moment, réessayez'); paint(); };
        o.print(l.map(function (t) { return t.d; })).then(fini, function () { fini(); });
      };
      $('vP').onclick = function () { prt(P.filter(function (t) { return !t.pr; }), this); };
      var start = function () {
        if (run || !S.length) return; run = true; S.forEach(function (t) { if (t.st === 'ko') t.st = ''; if (t.st !== 'ok') BUSY[t.d.id] = 1; });
        try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { if (run) lock = l; else l.release(); }, function () {}); } catch (e) {}
        var next = function () {
          var t = S.filter(function (z) { return !z.st; })[0];
          if (!t) { run = false; if (lock) { try { lock.release(); } catch (e) {} lock = null; } S.forEach(function (z) { delete BUSY[z.d.id]; }); paint(); if (!document.body.contains(el)) a.toast(count('ok') + ' sur ' + pl(S.length, 'reçu(s) envoyé(s)')); if (o.end) o.end(); return; }
          t.st = 'go'; paint();
          /* pas de réponse en une minute : compté « pas envoyé ». L'heure de l'envoi s'écrit sans attendre : sans réseau, la suite ne reste pas bloquée. */
          Promise.race([o.send(t.d), new Promise(function (x, ko) { setTimeout(ko, 60000); })]).then(function () { t.st = 'ok'; o.sent(t.d); }).catch(function () { if (t.st !== 'ok') t.st = 'ko'; }).then(function () { delete BUSY[t.d.id]; next(); });
        };
        next();
      };
      $('vG').onclick = start; paint(); if (auto) start();
    });
  }
  /* Le nom à écrire pour le client (reçu, ticket de paiement, message) : « Client Essai 2 » → « Client Essai ». Le chiffre à la fin sert seulement à distinguer deux clients du même nom
     dans la liste (Cheikh, 31/12/2026 : « ce n'est pas la peine de mettre le numéro sur son reçu », v1055) ; il reste partout où Cheikh lit. Un ou deux chiffres, avec ou sans « n° », « - » ou ( ).
     Même règle : eauNom() du relais ; les deux changent ensemble (outils/essai-recu.js le vérifie). */
  function nom(n) {
    var s = String(n || '').trim(), r = s.replace(/\s*\(\s*(?:n\s*[°ºo.]?\s*)?\d{1,2}\s*\)$|\s*-\s*\d{1,2}$|\s+(?:n[°ºo.]\s*|n(?=\d)|num[ée]ro\s+|#\s*)?\d{1,2}$|([^\d\s.,\/])\d{1,2}$/i, '$1').trim();
    return /[a-zà-ÿ]{2}/i.test(r) ? r : s;
  }
  /* Le reçu d'un paiement d'eau, revu (Cheikh, 01/01/2027 : « les reçus après les paiements d'eau, il faut le revoir », v1073). Avant : la date écrite deux fois, le nom du client aussi,
     et ni ce qu'il devait, ni le relevé payé, ni la date limite de ce qui reste, ni son avance. Maintenant il se lit comme un calcul : vous deviez, payé, reste à payer (ou « tout est payé »).
     etat : le compte juste avant et juste après le paiement y ; ses autres paiements paient ses relevés du plus ancien au plus récent (comme acct() de js/prive.js) ; un paiement noté plus tard
     n'y change rien, donc le reçu réimprimé dit toujours la même chose. pour = les relevés que ce paiement paie ; due = la date limite du plus ancien relevé pas fini de payer.
     paie : les lignes du reçu ([nom, valeur], ou [texte, '', 'n'] = la bande noire) ; dit : la même chose dans le message WhatsApp. F écrit un montant, D une date.
     Mêmes règles dans le relais (eauPayEtat, eauPayRows, eauPayDit) ; ils changent ensemble (outils/essai-recu.js le vérifie). */
  function etat(rels, pays, y) {
    var v = Math.round(+y.amount || 0), k = function (z) { return (z.d || '') + String(+z.at || 0); }, ky = k(y), me = function (z) { return y.id && z.id ? z.id === y.id : z.at === y.at && +z.amount === +y.amount; };
    var B = rels.filter(function (x) { return !x.first && !x.hist && !x.paidBefore && +x.amount > 0 && ((y.rel && x.id === y.rel) || k(x) <= ky); }).sort(function (p, q) { return k(p) > k(q) ? 1 : -1; });
    var av = pays.filter(function (z) { return !me(z) && k(z) <= ky; }).reduce(function (s, z) { return s + Math.round(+z.amount || 0); }, 0), t = 0, pour = [], due = '';
    B.forEach(function (x) { var a = t; t += Math.round(+x.amount); if (av < t && av + v > a) pour.push(x.d || ''); if (!due && av + v < t) due = x.due || ''; });
    return { du: Math.max(0, t - av), reste: Math.max(0, t - av - v), avance: Math.max(0, av + v - t), pour: pour, due: due };
  }
  function paie(e, o, F, D) {
    var R = [['Client', o.nom]], p = e.pour, n = p.length; if (o.par && o.par !== o.nom) R.push(['Payé par', o.par]);
    if (n) R.push(n > 2 ? ['Relevés', n + ', depuis le ' + D(p[0])] : [n > 1 ? 'Relevés du' : 'Relevé du', p.map(D).join(' et ')]);
    if (e.du > 0) R.push(['Vous deviez', F(e.du)]);
    if (o.mode) R.push(['Moyen de paiement', o.mode]);
    R.push(['PAYÉ', F(o.v)], [e.reste > 0 ? 'RESTE À PAYER : ' + F(e.reste) : 'TOUT EST PAYÉ', '', 'n']);
    if (e.reste > 0 && e.due) R.push(['Date limite de paiement', D(e.due)]);
    if (e.avance > 0) R.push(['Avance (prochain reçu)', F(e.avance)]);
    return R;
  }
  function dit(e, o, F, D) {
    return 'paiement reçu : ' + F(o.v) + (o.par && o.par !== o.nom ? ' (payé par ' + o.par + ')' : '') + (e.reste > 0 ? ', il vous reste ' + F(e.reste) + ' à payer' + (e.due && e.due >= (o.d || '') ? ' avant le ' + D(e.due) : '') :
      ', tout est payé' + (e.avance > 0 ? ', avance de ' + F(e.avance) + ' pour le prochain reçu' : ''));
  }
  /* Le reçu du relevé, imprimé ou renvoyé après un paiement : il ne demande plus toute la somme. m = { paid, rest } de ce relevé. */
  function suite(m, x, F, D) {
    var lim = ['Date limite de paiement', D(x.due)]; if (!m || !(m.paid > 0)) return [lim];
    return m.rest > 0 ? [['Déjà payé', F(m.paid)], ['RESTE À PAYER : ' + F(m.rest), '', 'n'], lim] : [['REÇU PAYÉ', '', 'n']];
  }
  window.SU_RELEVE = { open: open, sendAll: sendAll, nom: nom, etat: etat, paie: paie, dit: dit, suite: suite, busy: function (id) { return !!BUSY[id]; } };
})();
