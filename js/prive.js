/* Gestion SU — module Mon espace privé (demande du propriétaire Cheikh Tidjane MBOW, 09/12/2026 : « je veux des rubriques pour moi seulement,
   personne d'autre ne doit les voir »). Visible seulement pour son compte (PRIVE_OWNER) : ni le gérant, ni les propriétaires, ni l'équipe.
   Une seule collection `prive`, que les règles de la base n'ouvrent qu'à ce compte. Deux rubriques (il l'a précisé : « c'est pour la gestion des robinets d'eau, et Wi-Fi Ngayen Daour ») : chacune a ses entrées d'argent, ses dépenses, ses pannes ou réparations et ses notes, avec le reste en caisse.
   Les fichiers joints vont dans R2 (`pieces/prive/`), jamais publics, ouverts seulement dans le logiciel. */
(function () {
  'use strict';
  var A = function () { return window.SU; };
  window.SU_VIEWS = window.SU_VIEWS || {};
  var PRIVE_OWNER = 'mbow72816@gmail.com';
  window.SU_PRIVE = { ok: function () { var S = (A() || {}).S || {}; return String(S.email || '').toLowerCase() === PRIVE_OWNER; } };
  var TABS = [['eau', 'Robinets d\'eau'], ['wifi', 'Wi-Fi Ngayen Daour']];
  var KINDS = [['in', 'Entrée d\'argent'], ['out', 'Dépense'], ['panne', 'Panne ou réparation'], ['note', 'Note']];
  function day() { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()); }
  function fr(d) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return m ? m[3] + '/' + m[2] + '/' + m[1].slice(2) : ''; }

  window.SU_VIEWS.prive = function (arg) {
    var a = A(), esc = a.esc;
    if (!window.SU_PRIVE.ok()) { a.shell('prive', '<div class="empty">Cette page n\'existe pas.</div>'); return; }
    var tab = TABS.some(function (t) { return t[0] === arg; }) ? arg : 'eau', all = [], q = '';
    a.shell('prive', '<div class="stack"><div class="head"><div><h1>Mon espace privé</h1><div class="muted">🔒 Vous seul voyez cette page. Personne d\'autre : ni le gérant, ni l\'équipe.</div></div>' +
      '<button class="btn" id="pvN">+ Ajouter</button></div>' +
      '<div class="chips" id="pvT">' + TABS.map(function (t) { return '<button type="button" class="chip' + (t[0] === tab ? ' on' : '') + '" data-t="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<input class="input" id="pvQ" placeholder="Chercher…" autocomplete="off">' +
      '<div id="pvK"></div><div class="card"><div class="list" id="pvL"><div class="empty">Chargement…</div></div></div></div>');
    var col = function () { return a.db.collection('prive'); };
    var mine = function () { return all.filter(function (x) { return x.t === tab && (!q || JSON.stringify([x.title, x.text, x.mode]).toLowerCase().indexOf(q) >= 0); }); };
    var draw = function () {
      var L = mine().sort(function (x, y) { return (y.d || '') + (y.at || 0) > (x.d || '') + (x.at || 0) ? 1 : -1; }), k = document.getElementById('pvK');
      if (true) { var tin = 0, tout = 0; all.filter(function (x) { return x.t === tab && (x.k === 'in' || x.k === 'out' || (x.k === 'panne' && x.amount)); }).forEach(function (x) { if (x.k === 'in') tin += +x.amount || 0; else tout += +x.amount || 0; });
        k.innerHTML = '<div class="grid2f"><div class="kpi"><div class="muted small">Entrées</div><b>' + a.fmt(tin) + ' F</b></div><div class="kpi"><div class="muted small">Sorties</div><b>' + a.fmt(tout) + ' F</b></div></div>' +
          '<div class="note">Reste en caisse : <b>' + a.fmt(tin - tout) + ' F</b></div>'; }
      document.getElementById('pvL').innerHTML = L.length ? L.map(function (x) {
        var KL = {}; KINDS.forEach(function (k) { KL[k[0]] = k[1]; }); var sub = [esc(KL[x.k] || ''), x.amount ? (x.k === 'in' ? '+ ' : '− ') + a.fmt(x.amount) + ' F' + (x.mode ? ' · ' + esc(x.mode) : '') : ''].filter(Boolean).join(' · ');
        return '<button type="button" class="item" data-id="' + esc(x.id) + '"><div class="grow"><b>' + esc(x.title || x.what || '(sans titre)') + '</b>' +
          (x.text ? '<div class="small" style="white-space:pre-wrap">' + esc(String(x.text).slice(0, 220)) + '</div>' : '') +
          '<div class="small muted">' + [fr(x.d), sub].filter(Boolean).join(' · ') + ((x.files || []).length ? ' · 📎 ' + x.files.length : '') + '</div></div></button>';
      }).join('') : '<div class="empty">Rien pour l\'instant. Touchez « + Ajouter ».</div>';
      [].forEach.call(document.querySelectorAll('#pvL [data-id]'), function (b) { b.onclick = function () { edit(all.filter(function (x) { return x.id === b.dataset.id; })[0]); }; });
    };
    a.sub(col().where('owner', '==', PRIVE_OWNER).onSnapshot(function (s) { all = []; s.forEach(function (d) { all.push(Object.assign({ id: d.id }, d.data())); }); draw(); },
      function (e) { document.getElementById('pvL').innerHTML = '<div class="empty">La base refuse encore cette page (' + esc(e.code || 'erreur') + ').</div>'; }));
    document.getElementById('pvT').onclick = function (e) { var b = e.target.closest('[data-t]'); if (!b) return; tab = b.dataset.t; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); history.replaceState(null, '', '#/prive/' + tab); draw(); };
    document.getElementById('pvQ').oninput = function () { q = this.value.trim().toLowerCase(); draw(); };
    document.getElementById('pvN').onclick = function () { edit(null); };

    function edit(x) {
      x = x || { t: tab, d: day(), k: 'in' }; var t = x.t, kd = x.k || 'note';
      a.sheet('<h2>' + (x.id ? 'Modifier' : 'Ajouter') + ' · ' + esc((TABS.filter(function (z) { return z[0] === t; })[0] || [])[1] || '') + '</h2><div class="small muted">🔒 Vous seul le verrez.</div>' +
        '<div class="chips" id="eK" style="flex-wrap:wrap">' + KINDS.map(function (k) { return '<button type="button" class="chip' + (k[0] === kd ? ' on' : '') + '" data-v="' + k[0] + '">' + k[1] + '</button>'; }).join('') + '</div>' +
        '<label class="field"><span id="eTl">Quoi</span><input class="input" id="eT" maxlength="120" value="' + esc(x.title || '') + '"></label>' +
        '<div class="grid2f" id="eMw"><label class="field"><span>Montant (F)</span><input class="input" id="eA" type="number" inputmode="numeric" min="0" value="' + esc(x.amount || '') + '"></label>' +
        '<label class="field"><span>Moyen</span><select class="input" id="eM">' + ['Espèces', 'Wave', 'Orange Money', 'Banque CBAO', 'Autre'].map(function (m) { return '<option' + (m === x.mode ? ' selected' : '') + '>' + m + '</option>'; }).join('') + '</select></label></div>' +
        '<label class="field"><span>Détail (facultatif)</span><textarea class="input" id="eX" rows="3" maxlength="5000">' + esc(x.text || '') + '</textarea></label>' +
        '<label class="field"><span>Date</span><input class="input" id="eW" type="date" value="' + esc(x.d || day()) + '"></label>' +
        (a.filesHTML(x.files) ? '<div class="field"><span>Fichiers déjà joints</span>' + a.filesHTML(x.files) + '</div>' : '') + '<div id="eF"></div>' +
        '<button class="btn full" id="eGo">Enregistrer</button>' + (x.id ? '<button class="btn ghost full" id="eDel" style="margin-top:8px">Retirer de mon espace</button>' : ''), function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); }, att = a.attach($('eF'), 'prive');
          var show = function () { $('eMw').hidden = kd === 'note'; $('eTl').textContent = { in: 'D\'où vient l\'argent (ex. vente de tickets, abonnement)', out: 'Pour quoi (ex. tuyau, facture Sénélec)', panne: 'Quelle panne ou réparation', note: 'Titre' }[kd]; };
          $('eK').onclick = function (e) { var b = e.target.closest('[data-v]'); if (!b) return; kd = b.dataset.v; [].forEach.call(this.children, function (c) { c.classList.toggle('on', c === b); }); show(); }; show();
          $('eGo').onclick = function () {
            if (att.busy && att.busy()) return a.toast('Attendez la fin de l\'envoi du fichier');
            var d = { owner: PRIVE_OWNER, t: t, k: kd, title: $('eT').value.trim(), text: $('eX').value.trim(), d: $('eW').value || day(), at: x.at || Date.now(), upd: Date.now() }, b = this;
            if (kd !== 'note') { d.amount = Math.round(+$('eA').value || 0); d.mode = $('eM').value; if ((kd === 'in' || kd === 'out') && !(d.amount > 0)) return a.toast('Écrivez le montant'); }
            d.files = (x.files || []).concat(att.get ? att.get() : []);
            if (!d.title && !d.text && !d.files.length && !d.amount) return a.toast('Écrivez quelque chose');
            b.disabled = true;
            (x.id ? col().doc(x.id).set(d) : col().add(d)).then(function () { close(); a.toast('Enregistré dans votre espace privé'); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
          };
          if ($('eDel')) $('eDel').onclick = function () { var b = this; if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Touchez encore pour retirer'; return; }
            col().doc(x.id).delete().then(function () { close(); a.toast('Retiré'); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
        });
    }
  };
})();
