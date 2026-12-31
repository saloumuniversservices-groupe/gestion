/* Gestion SU — module relevé des compteurs d'eau (« Faire le relevé » de Robinets d'eau, js/prive.js).
   Refait le 31/12/2026 (Cheikh, avant d'aller relever : « vérifier si cette partie n'a pas de défaut », v1047), pour marcher sur place, téléphone en main :
   1) ce qui est écrit reste gardé dans le téléphone (localStorage « su_releve_<compte> », 7 jours) : un Retour touché par erreur, un écran éteint ou le logiciel fermé n'efface rien ;
      gardé par client (pas par ligne) : si l'ordre de la liste change, chaque chiffre reste au bon client ;
   2) tous les relevés s'enregistrent d'un seul coup, avant les envois (avant : un client à la fois, chacun après l'envoi du reçu d'avant ; téléphone éteint ou réseau coupé = la suite perdue) ;
      sans Internet ils restent dans le téléphone et partent tout seuls (copie de la base sur l'appareil) ;
   3) puis les reçus partent l'un après l'autre, avec leur état (sendAll) ; ceux qui ne sont pas partis se renvoient, tout de suite ou plus tard (« Envoyer les reçus pas encore partis ») ;
   4) vérifier avant d'enregistrer : plus petit que l'ancien = refusé et dit (avant : sauté sans le dire) ; beaucoup plus que d'habitude, premier relevé compté depuis 0, déjà relevé ces
      10 derniers jours, date pas normale : montré, puis une 2e touche ;
   5) rien consommé : enregistré, pas de reçu de 0 F.
   js/prive.js donne les clients et les calculs (mêmes règles qu'avant) : SU_RELEVE.open({ robs, reg, last, calc, odd, make, save, send, sent, fr, day }). */
(function () {
  'use strict';
  var KEEP = 7 * 864e5, BUSY = {};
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
    var a = window.SU, esc = a.esc, R = o.reg, L = o.robs, U = esc(R.unit), K = 'su_releve_' + ((a.S && a.S.email) || ''), D = draft(K), vals = {}, back = 0, NOTE = {};
    if (D) L.forEach(function (r) { if (!blank(D.v[r.id])) { vals[r.id] = String(D.v[r.id]); back++; } });
    if (!back) D = null;
    var mo = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'Africa/Dakar' }).format(new Date()); mo = mo.charAt(0).toUpperCase() + mo.slice(1);
    a.sheet('<h2>Relevé des compteurs</h2><div class="small muted">Écrivez le nouveau chiffre de chaque compteur : la consommation et le montant se calculent tout seuls (' + a.fmt(R.prix) + ' FCFA / ' + U + ', à payer avant le ' + esc(String(R.delai)) + ' de chaque mois). Un compteur pas relevé : laissez sa case vide.</div>' +
      '<div data-nogarde>' + (D ? '<div class="note" id="lB"><div>Vos ' + pl(back, 'relevé(s)') + ' déjà ' + (back > 1 ? 'écrits sont revenus' : 'écrit est revenu') + ' : vous pouvez continuer. <button type="button" class="btn ghost sm" id="lZ">Tout effacer</button></div></div>' : '') +
      '<div class="grid2f"><label class="field"><span>Date du relevé</span><input class="input" id="lD" type="date" value="' + esc((D && D.d) || o.day()) + '"></label><label class="field"><span>Période</span><input class="input" id="lM" maxlength="40" value="' + esc((D && D.per) || mo) + '"></label></div>' +
      (L.length > 8 ? '<input class="input" id="lQ" type="search" placeholder="Chercher un client…" autocomplete="off" style="margin-top:10px">' : '') +
      '<div class="small muted" id="lN" style="margin:6px 2px"></div>' +
      '<div class="list">' + L.map(function (r, i) {
        var l = o.last(r);
        return '<div class="item" data-row="' + i + '" style="flex-wrap:wrap"><div class="grow"><b>' + esc(r.name) + '</b><div class="small muted">' + (l ? 'ancien relevé : <b>' + esc(String(l.v)) + ' ' + U + '</b>' + (l.d ? ' (' + o.fr(l.d) + ')' : '') : 'ancien relevé : <b>0 ' + U + '</b> (premier relevé)') + (r.phone || r.phone2 ? '' : ' · pas de numéro') + '</div><div class="small" id="lC' + i + '"></div></div>' +
          '<input class="input" data-i="' + i + '" type="number" inputmode="decimal" enterkeyhint="next" min="0" step="any" placeholder="Nouveau" aria-label="Nouveau relevé de ' + esc(r.name) + '" value="' + esc(blank(vals[r.id]) ? '' : vals[r.id]) + '" style="max-width:150px"></div>';
      }).join('') + '</div>' +
      '<div class="note" id="lT"></div><label class="row" style="gap:8px;align-items:center;margin:6px 0"><input type="checkbox" id="lS" checked> Envoyer le reçu par WhatsApp à chaque client</label>' +
      '<div id="lW"></div><button class="btn full" id="lGo">Enregistrer et envoyer les reçus</button></div>', function (el, close) {
        var $ = function (i) { return el.querySelector('#' + i); }, go = $('lGo'), GO = 'Enregistrer et envoyer les reçus', GO2 = 'Enregistrer sans envoyer';
        var dk = function () { return $('lD').value || o.day(); };
        /* Ce qu'il faut dire d'une ligne : bad = refusé ; w = à vérifier (2e touche) ; x = consommation et montant. */
        var check = function (r) {
          if (blank(vals[r.id])) return null; var v = num(vals[r.id]); if (v == null) return { bad: 'chiffre pas clair' };
          var l = o.last(r), p = l ? l.v : 0, d = l && l.d; if (v < p) return { bad: 'plus petit que l\'ancien relevé (' + p + ' ' + R.unit + ')' };
          var x = o.calc(p, v), w = [];
          if (d && d > dk()) w.push('son dernier relevé est du ' + o.fr(d) + ', après la date choisie');
          else if (d && days(d, dk()) <= 10) w.push('déjà relevé le ' + o.fr(d) + ' : ce sera un 2e reçu');
          if (o.odd(r, x.conso)) w.push(l ? x.conso + ' ' + R.unit + ', beaucoup plus que d\'habitude' : 'premier relevé compté depuis 0 : ' + x.conso + ' ' + R.unit + '. Si son compteur n\'était pas neuf, écrivez d\'abord son ancien chiffre dans sa fiche (« Index de départ »)');
          return { v: v, x: x, w: w };
        };
        var btn = function () { go.dataset.sure = ''; $('lW').innerHTML = ''; go.textContent = $('lS').checked ? GO : GO2; };
        var upd = function () {
          var tot = 0, n = 0;
          L.forEach(function (r, i) {
            var c = check(r), h = !c ? '' : c.bad ? '<b style="color:var(--rouge)">' + esc(c.bad.charAt(0).toUpperCase() + c.bad.slice(1)) + '</b>' :
              'Consommation : <b>' + c.x.conso + ' ' + U + '</b> · Montant : <b>' + a.fmt(c.x.amount) + ' FCFA</b>' + c.w.map(function (t) { return ' <b style="color:var(--rouge)">⚠ ' + esc(t) + '</b>'; }).join('');
            if (c && !c.bad) { n++; tot += c.x.amount; } if (NOTE[i] !== h) { NOTE[i] = h; $('lC' + i).innerHTML = h; }
          });
          $('lN').innerHTML = '<b>' + n + '</b> sur ' + pl(L.length, 'compteur(s)') + ' écrit' + (n > 1 ? 's' : '') + '. Ce que vous écrivez reste gardé dans cet appareil.'; $('lT').innerHTML = '<div>Total : <b>' + a.fmt(tot) + ' FCFA</b></div>';
        };
        var keep = function () { var v = {}, n = 0; Object.keys(vals).forEach(function (k) { if (!blank(vals[k])) { v[k] = vals[k]; n++; } }); draft(K, n ? { t: Date.now(), d: $('lD').value, per: $('lM').value, v: v } : null); };
        var IN = [].slice.call(el.querySelectorAll('[data-i]'));
        IN.forEach(function (inp) {
          inp.oninput = function () { var r = L[+this.dataset.i]; if (blank(this.value) && this.validity && this.validity.badInput) vals[r.id] = '?'; else vals[r.id] = this.value; keep(); btn(); upd(); };
          inp.onkeydown = function (e) { if (e.key !== 'Enter') return; e.preventDefault(); var N = IN.filter(function (z) { return z.offsetParent; }), z = N[N.indexOf(this) + 1]; if (z) z.focus(); else this.blur(); };
        });
        $('lD').onchange = function () { keep(); btn(); upd(); }; $('lM').oninput = keep; $('lS').onchange = btn;
        if ($('lQ')) $('lQ').oninput = function () { var q = this.value.trim().toLowerCase(); [].forEach.call(el.querySelectorAll('[data-row]'), function (d) { d.style.display = !q || String(L[+d.dataset.row].name).toLowerCase().indexOf(q) >= 0 ? '' : 'none'; }); };
        if ($('lZ')) $('lZ').onclick = function () { if (this.dataset.sure !== '1') { this.dataset.sure = '1'; this.textContent = 'Touchez encore pour effacer'; return; } vals = {}; IN.forEach(function (z) { z.value = ''; }); draft(K, null); $('lB').parentNode.removeChild($('lB')); btn(); upd(); };
        btn(); upd();
        go.onclick = function () {
          var todo = [], warn = [], bad = [], d = dk();
          L.forEach(function (r, i) { var c = check(r); if (!c) return; if (c.bad) return bad.push({ i: i, t: r.name + ' : ' + c.bad }); todo.push({ r: r, v: c.v, x: c.x }); if (c.w.length) warn.push(r.name + ' : ' + c.w.join(' ; ')); });
          var box = function (h, t) { $('lW').innerHTML = '<div class="note" style="border:1px solid var(--rouge);margin-bottom:8px"><div><b>' + h + '</b><br>' + t.map(esc).join('<br>') + '</div></div>'; };
          if (bad.length) { box('À corriger (ou videz la case) :', bad.map(function (x) { return x.t; })); if ($('lQ') && $('lQ').value) { $('lQ').value = ''; $('lQ').oninput(); } var f = IN[bad[0].i]; f.scrollIntoView({ block: 'center' }); f.focus(); return a.toast(bad[0].t); }
          if (!todo.length) return a.toast('Écrivez au moins un nouveau relevé');
          if (d > o.day()) warn.unshift('La date du relevé (' + o.fr(d) + ') n\'est pas encore arrivée');
          var sg = JSON.stringify([d, warn, todo.map(function (t) { return [t.r.id, t.v]; })]);
          if (warn.length && go.dataset.sure !== sg) { box('Vérifiez avant d\'enregistrer :', warn); go.dataset.sure = sg; go.textContent = 'C\'est juste, enregistrer'; return; }
          var send = $('lS').checked, per = $('lM').value.trim(), was = draft(K), docs = todo.map(function (t) { return o.make(t.r, t.v, d, per); }), done = false;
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

  /* Les reçus, l'un après l'autre. auto : tout de suite ; sinon la personne touche « Envoyer ». Fenêtre fermée : les envois continuent. */
  function sendAll(o, docs, auto) {
    var a = window.SU, esc = a.esc, T = docs.map(function (d) { return { d: d, st: '' }; }), run = false, lock = null;
    var TX = { '': 'en attente', go: 'envoi…', ok: 'envoyé ✅', ko: 'pas envoyé' };
    a.sheet('<h2>Reçus d\'eau sur WhatsApp</h2><div class="note" id="vS"></div><button class="btn full" id="vG"></button><div class="list" id="vL" style="margin-top:8px"></div>', function (el) {
      var $ = function (i) { return el.querySelector('#' + i); }, count = function (s) { return T.filter(function (t) { return t.st === s; }).length; };
      var paint = function () {
        var ok = count('ok'), ko = count('ko'), rest = T.length - ok;
        $('vS').innerHTML = '<div><b>' + ok + '</b> sur ' + pl(T.length, 'reçu(s) envoyé(s)') + (run ? '. Laissez le téléphone allumé jusqu\'à la fin.' : ko ? '. ' + pl(ko, 'reçu(s)') + ' pas parti' + (ko > 1 ? 's' : '') + ' : réseau ou numéro WhatsApp.' : rest ? '.' : '. Tout est parti.') + '</div>';
        $('vG').style.display = run || !rest ? 'none' : ''; $('vG').textContent = (ko ? 'Réessayer : ' : 'Envoyer ') + pl(rest, 'reçu(s)');
        $('vL').innerHTML = T.map(function (t) { return '<div class="item"><div class="grow"><b>' + esc(t.d.name) + '</b><div class="small muted">' + a.fmt(t.d.amount) + ' FCFA</div></div><b class="small"' + (t.st === 'ko' ? ' style="color:var(--rouge)"' : '') + '>' + TX[t.st] + '</b></div>'; }).join('');
      };
      var start = function () {
        if (run) return; run = true; T.forEach(function (t) { if (t.st === 'ko') t.st = ''; if (t.st !== 'ok') BUSY[t.d.id] = 1; });
        try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { if (run) lock = l; else l.release(); }, function () {}); } catch (e) {}
        var next = function () {
          var t = T.filter(function (z) { return !z.st; })[0];
          if (!t) { run = false; if (lock) { try { lock.release(); } catch (e) {} lock = null; } T.forEach(function (z) { delete BUSY[z.d.id]; }); paint(); if (!document.body.contains(el)) a.toast(count('ok') + ' sur ' + pl(T.length, 'reçu(s) envoyé(s)')); if (o.end) o.end(); return; }
          t.st = 'go'; paint();
          /* pas de réponse en une minute : compté « pas envoyé ». L'heure de l'envoi s'écrit sans attendre : sans réseau, la suite ne reste pas bloquée. */
          Promise.race([o.send(t.d), new Promise(function (x, ko) { setTimeout(ko, 60000); })]).then(function () { t.st = 'ok'; o.sent(t.d); }).catch(function () { if (t.st !== 'ok') t.st = 'ko'; }).then(function () { delete BUSY[t.d.id]; next(); });
        };
        next();
      };
      $('vG').onclick = start; paint(); if (auto) start();
    });
  }
  window.SU_RELEVE = { open: open, sendAll: sendAll, busy: function (id) { return !!BUSY[id]; } };
})();
