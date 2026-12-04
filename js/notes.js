/* Gestion SU — module Notes de l'entreprise : un carnet pour noter ce qui doit être retenu
   (décisions du gérant, explications sur l'argent, les terrains, les clients, les fournisseurs…).
   Rangé dans « settings/notes » (une seule liste, lue une fois). Seuls le gérant et les propriétaires écrivent ;
   chaque note garde qui l'a écrite et quand. Une note effacée reste dans le journal. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  var CATS = ['Terrains', 'Argent', 'Clients', 'Fournisseurs', 'Atelier', 'Équipe', 'Autre'];
  var st = { q: '', cat: '' };
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function canWrite() { var a = A(); return !!(a.S.owner || a.S.manager); }

  window.SU_VIEWS.notes = function () {
    var a = A(), esc = a.esc, ref = a.db.collection('settings').doc('notes'), L = [];
    a.shell('notes', '<div class="stack"><div class="head"><div><h1>Notes de l\'entreprise</h1><div class="muted">Ce qu\'il faut retenir : décisions, explications, réponses du gérant. Chaque note garde son auteur et sa date.</div></div>' +
      (canWrite() ? '<button class="btn" id="nNew">Nouvelle note</button>' : '') + '</div>' +
      '<label class="search">' + a.I.search + '<input id="nQ" type="search" placeholder="Chercher dans les notes" value="' + esc(st.q) + '"></label>' +
      '<div class="chips" id="nC">' + [''].concat(CATS).map(function (c) { return '<button class="chip' + (st.cat === c ? ' on' : '') + '" data-c="' + esc(c) + '">' + esc(c || 'Toutes') + '</button>'; }).join('') + '</div>' +
      '<div class="card list" id="nL"><div class="empty">Chargement…</div></div></div>');
    var draw = function () {
      var el = document.getElementById('nL'); if (!el) return;
      var q = st.q.trim().toLowerCase(), l = L.filter(function (n) { return (!st.cat || n.cat === st.cat) && (!q || (n.text + ' ' + n.cat + ' ' + n.byName).toLowerCase().indexOf(q) >= 0); })
        .sort(function (x, y) { return (y.at || 0) - (x.at || 0); });
      el.innerHTML = l.length ? l.map(function (n) {
        return '<div class="item" style="align-items:flex-start"><div class="grow"><div class="small muted">' + esc(new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Dakar' }).format(new Date(n.at || 0))) + ' · ' + esc(n.byName || n.by || '') + '</div>' +
          '<div style="white-space:pre-wrap;margin-top:4px">' + esc(n.text) + '</div></div><span class="badge">' + esc(n.cat || 'Autre') + '</span>' +
          (canWrite() ? '<button class="btn sm ghost" data-e="' + esc(n.id) + '">Modifier</button>' : '') + '</div>';
      }).join('') : '<div class="empty">' + (L.length ? 'Aucune note pour ce choix.' : 'Aucune note pour le moment.') + '</div>';
      el.querySelectorAll('[data-e]').forEach(function (b) { b.onclick = function () { edit(L.filter(function (n) { return n.id === b.dataset.e; })[0]); }; });
    };
    var save = function (fn) { return a.db.runTransaction(function (tx) { return tx.get(ref).then(function (d) { var list = (d.exists && d.data().list) || []; list = fn(list); tx.set(ref, { list: list, updatedAt: Date.now(), updatedBy: a.S.email }); }); }); };
    var edit = function (n) {
      var isNew = !n; n = n || { cat: st.cat || 'Autre', text: '' };
      a.sheet('<h2>' + (isNew ? 'Nouvelle note' : 'Modifier la note') + '</h2>' +
        '<label class="field"><span>Sujet</span><select class="input" id="eC">' + CATS.map(function (c) { return '<option' + (c === n.cat ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></label>' +
        '<label class="field"><span>Note *</span><textarea class="input" id="eT" rows="6" maxlength="3000" style="height:auto;padding:10px 12px">' + esc(n.text) + '</textarea></label>' +
        '<button class="btn full" id="eOk">Enregistrer</button>' + (isNew ? '' : '<button class="btn ghost danger full" id="eX" style="margin-top:8px">Effacer cette note</button>'),
        function (el, close) {
          var busy = false;
          el.querySelector('#eOk').onclick = function () {
            var t = el.querySelector('#eT').value.trim(), c = el.querySelector('#eC').value; if (t.length < 3) return a.toast('Écrivez la note'); if (busy) return; busy = true;
            save(function (list) {
              if (isNew) return list.concat([{ id: uid(), at: Date.now(), by: a.S.email, byName: a.myName(), cat: c, text: t }]);
              return list.map(function (x) { return x.id === n.id ? Object.assign({}, x, { cat: c, text: t, editedAt: Date.now(), editedBy: a.myName() }) : x; });
            }).then(function () { a.log('notes', a.myName() + (isNew ? ' a ajouté une note (' : ' a modifié une note (') + c + ') : ' + t.slice(0, 120)); close(); })
              .catch(function (e) { busy = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
          };
          var x = el.querySelector('#eX'); if (x) x.onclick = function () {
            if (!x.dataset.s) { x.dataset.s = 1; x.textContent = 'Sûr ? Appuyez encore'; return; }
            save(function (list) { return list.filter(function (y) { return y.id !== n.id; }); }).then(function () { a.log('notes', a.myName() + ' a effacé une note (' + n.cat + ') : ' + String(n.text).slice(0, 200)); close(); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
          };
        });
    };
    var nb = document.getElementById('nNew'); if (nb) nb.onclick = function () { edit(null); };
    document.getElementById('nQ').oninput = function () { st.q = this.value; draw(); };
    document.getElementById('nC').onclick = function (e) { var b = e.target.closest('[data-c]'); if (!b) return; st.cat = b.dataset.c; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    a.sub(ref.onSnapshot(function (d) { L = (d.exists && d.data().list) || []; draw(); }, function () { var el = document.getElementById('nL'); if (el) el.innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
  };
})();
