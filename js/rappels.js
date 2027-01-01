/* Gestion SU — module rappels vocaux des clients de l'eau (Mon espace privé › « Rappels vocaux »).
   Cheikh, 01/01/2027 : « il faut un rappel automatique pour tous les clients qui n'ont pas payé, chaque 3 jours, en vocal » (v1058) ; le premier part « à partir du troisième jour qui suit le jour du relevé » (v1059), puis tous les 4 jours (v1061).
   Le relais fait tout, même logiciel fermé (outils/rappel-eau.js : la règle ; /wa/eau/rappels : l'état et les réglages, seulement son compte). Ici : écouter le vocal, mettre en marche ou
   arrêter, choisir le nombre de rappels, voir qui en reçoit et quand, et mettre un client de côté. La case est posée par js/eaupage.js. */
(function () {
  'use strict';
  var A = function () { return window.SU; }, P = '/wa/eau/rappels', LAST = null, ASK = 0, DEB = 3, PAS = 4; /* les mêmes que dans outils/rappel-eau.js : ils changent ensemble */
  var IC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>';
  function call(body) {
    return window.SU_CLIENTS.waRaw(P, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !j.ok) throw new Error(j.error || 'pas de réponse'); LAST = j; paintTile(); return j; }); });
  }
  /* Le petit texte de la case, sur la page des robinets. */
  function sub() { if (!LAST && Date.now() - ASK > 60e3) { ASK = Date.now(); call().catch(function () {}); } return LAST ? (LAST.on ? 'En marche, tous les ' + PAS + ' jours' : 'À l\'arrêt') : 'Clients qui n\'ont pas payé'; }
  function paintTile() { var e = document.getElementById('epRapS'); if (e) e.textContent = sub(); }
  var dfr = function (d) { var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(d || ''); return m ? m[3] + '/' + m[2] + '/' + m[1].slice(2) : ''; };
  function mot(c) {
    var n = c.n ? c.n + ' rappel' + (c.n > 1 ? 's' : '') + ' parti' + (c.n > 1 ? 's' : '') + (c.last ? ', le dernier le ' + dfr(c.last) : '') + '. ' : '';
    return n + ({ go: 'Un rappel part au prochain passage.', attend: 'Le prochain le ' + dfr(c.next) + '.', paye: 'Il vient de payer une partie : le prochain le ' + dfr(c.next) + '.', avant: 'Son 1er rappel : le ' + dfr(c.next) + ', s\'il n\'a pas payé.',
      dit: 'Il dit avoir déjà payé : vérifiez. On attend jusqu\'au ' + dfr(c.next) + '.', fini: 'Plus de rappel pour ce reçu.', stop: 'Vous avez arrêté ses rappels.', sans: 'Pas de numéro WhatsApp : pas de rappel.', chef: 'Responsable : jamais de rappel.' }[c.st] || '');
  }
  function open() {
    var a = A(), esc = a.esc, son = null, U = {};
    a.sheet('<h2>Rappels vocaux</h2><div class="small muted">Un client qui n\'a pas payé reçoit un rappel vocal en wolof ' + DEB + ' jours après son relevé, puis un autre tous les ' + PAS + ' jours. Dès qu\'il paie, ça s\'arrête tout seul.</div><div id="rpB" data-nogarde><div class="empty">Chargement…</div></div>', function (el) {
      var $ = function (i) { return el.querySelector('#' + i); }, sure = 0;
      var fail = function (e) { a.toast('Pas fait : ' + String((e && e.message) || 'pas de connexion')); };
      /* Deux vocaux à écouter : avant la date limite (1), et quand elle est passée (2). */
      var TX = { 1: 'Écouter le rappel', 2: 'Celui d\'après la date limite' };
      var txt = function (k, t) { var b = el.querySelector('[data-v="' + k + '"] span'); if (b) b.textContent = t || TX[k]; };
      var stopSon = function () { if (son) { son.pause(); txt(son._k); son = null; } };
      function ecoute() {
        var b = this, k = b.dataset.v, same = son && son._k === k; stopSon(); if (same) return; txt(k, 'Un instant…'); b.disabled = true;
        (U[k] ? Promise.resolve(U[k]) : window.SU_CLIENTS.waRaw(P + '?voix=' + k).then(function (r) { if (!r.ok) throw new Error('la voix ne répond pas pour l\'instant'); return r.blob(); }).then(function (x) { return (U[k] = URL.createObjectURL(x)); }))
          .then(function (u) { b.disabled = false; if (!document.body.contains(el)) return; stopSon(); son = new Audio(u); son._k = k; son.onended = stopSon; txt(k, 'Arrêter le son'); return son.play(); }).catch(function (e) { b.disabled = false; stopSon(); txt(k); fail(e); });
      }
      function draw(z) {
        if (!document.body.contains(el)) return stopSon(); var L = z.clients || [], R = L.filter(function (c) { return c.du > 0 && ['go', 'attend', 'paye'].indexOf(c.st) >= 0; }), G = L.filter(function (c) { return c.st === 'go'; });
        $('rpB').innerHTML = '<div class="rp-e' + (z.on ? ' on' : '') + '"><b>' + (z.on ? 'En marche' : 'À l\'arrêt') + '</b><span>' + (z.on ? 'Les rappels partent tout seuls, entre 10 h et 19 h.' : 'Aucun client ne reçoit de rappel.') + '</span></div>' +
          '<div class="rp-v">' + [1, 2].map(function (k) { return '<button type="button" class="btn ghost" data-v="' + k + '"><span>' + esc(TX[k]) + '</span></button>'; }).join('') + '</div><div class="small muted rp-f">Exemple, pour Moussa qui doit 3 500 F. En français : « ' + esc(z.fr) + ' » Après la date limite, il dit qu\'elle est passée.</div>' +
          '<button type="button" class="btn full' + (z.on ? ' ghost' : '') + '" id="rpO">' + (z.on ? 'Arrêter les rappels' : 'Mettre en marche') + '</button><div class="note" id="rpS" hidden></div>' +
          '<label class="field"><span>Rappels par reçu</span><select class="input" id="rpM">' + [[0, 'Jusqu\'au paiement'], [3, '3 au plus'], [5, '5 au plus']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === z.max ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label><div class="small muted rp-n">' + (z.max ? 'Le dernier part ' + (DEB + PAS * (z.max - 1)) + ' jours après le relevé. Ensuite vous êtes prévenu.' : 'Un rappel tous les ' + PAS + ' jours, tant qu\'il n\'a pas payé.') + '</div>' +
          '<div class="note"><div>Si le client vous a écrit depuis moins de 24 heures, le vocal arrive directement. Sinon WhatsApp ne le permet pas : il reçoit un message avec la touche « Écouter le message », et le vocal part dès qu\'il la touche.' +
          (z.modele === 'APPROVED' ? '' : z.modele === 'REJECTED' ? ' <b>WhatsApp a refusé ce message</b> : seuls les clients qui viennent d\'écrire reçoivent le vocal.' : ' <b>Ce message attend encore l\'accord de WhatsApp.</b>') + '</div></div>' +
          '<div class="card-h rp-h"><span>Clients qui n\'ont pas tout payé</span></div><div class="list">' + (L.length ? L.map(function (c) {
            return '<div class="item"><div class="grow"><b>' + esc(c.name) + '</b><div class="small muted">' + esc(mot(c)) + '</div></div><div class="ep-m"><b class="' + (c.du > 0 ? 'ep-r' : '') + '">' + a.fmt(c.du || c.reste) + ' F</b>' +
              (c.st === 'sans' || c.st === 'chef' ? '' : '<button type="button" class="btn ghost sm" data-noic data-rid="' + esc(c.rid) + '" data-s="' + (c.stop ? 0 : 1) + '">' + (c.stop ? 'Reprendre' : 'Ne pas rappeler') + '</button>') + '</div></div>';
          }).join('') : '<div class="empty">Tout le monde a payé.</div>') + '</div>';
        if (son) txt(son._k, 'Arrêter le son'); el.querySelectorAll('[data-v]').forEach(function (b) { b.onclick = ecoute; });
        $('rpO').onclick = function () {
          /* Des clients à rappeler dès maintenant : on dit qui, puis une 2e touche. */
          if (!z.on && G.length && !sure) { sure = 1; $('rpS').hidden = false; $('rpS').innerHTML = '<div><b>' + G.length + ' client' + (G.length > 1 ? 's recevront' : ' recevra') + ' un rappel au prochain passage (entre 10 h et 19 h)</b> : ' + esc(G.map(function (c) { return c.name + ' (' + a.fmt(c.du) + ' F)'; }).join(', ')) + '. Touchez encore « Mettre en marche » pour confirmer.</div>'; return; }
          var b = this; b.disabled = true; call({ on: !z.on }).then(function (j) { sure = 0; a.toast(j.on ? 'Rappels en marche' : 'Rappels arrêtés'); draw(j); }).catch(function (e) { b.disabled = false; fail(e); });
        };
        $('rpM').onchange = function () { var s = this; call({ max: +s.value }).then(draw).catch(function (e) { s.value = String(z.max); fail(e); }); };
        el.querySelectorAll('[data-rid]').forEach(function (b) { b.onclick = function () { b.disabled = true; call({ rid: b.dataset.rid, stop: b.dataset.s === '1' }).then(draw).catch(function (e) { b.disabled = false; fail(e); }); }; });
      }
      var load = function () { call().then(draw).catch(function (e) { if ($('rpB')) { $('rpB').innerHTML = '<div class="empty">Pas de réponse (' + esc(String((e && e.message) || '')) + '). <button type="button" class="btn sm" id="rpR">Réessayer</button></div>'; $('rpR').onclick = load; } }); };
      load(); var t = setInterval(function () { if (!document.body.contains(el)) { clearInterval(t); stopSon(); Object.keys(U).forEach(function (k) { URL.revokeObjectURL(U[k]); }); } }, 1000);
    });
  }
  window.SU_RAPPEL = { open: open, sub: sub, ic: IC };
})();
