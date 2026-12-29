/* Gestion SU — module Notes de l'entreprise (menu Biens de l'entreprise) : un carnet bien rangé pour tout ce qu'il faut retenir
   (réponses et décisions du gérant, terrains, argent, véhicules, fournisseurs, clients…).
   - Chaque note : titre, sujet, texte, « qui l'a dit » et la date, liens vers un bien, un fournisseur ou un client,
     photos des papiers, épinglée ou non, « à faire » avec une date de rappel, privée (gérant et propriétaires) ou non.
   - Rangé dans « settings/notes » (une seule liste, lue une fois et suivie en direct). Seuls le gérant et les propriétaires écrivent.
   - Dans la fiche d'un bien, le bloc « Notes » montre seulement les notes liées à ce bien (SU_NOTES.mount).
   Une note effacée reste dans le Journal. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  var CATS = ['Terrains', 'Argent', 'Véhicules', 'Fournisseurs', 'Clients', 'Décisions', 'Atelier', 'Équipe', 'Autre'];
  var COL = { Terrains: ['#e6f0e3', '#1f5f2a'], Argent: ['#f9dddc', '#771713'], 'Véhicules': ['#eaf8e7', '#36842a'], Fournisseurs: ['#f3e3e2', '#7a1714'], Clients: ['#e5f1e3', '#21511a'], 'Décisions': ['#e9f6e7', '#38822d'], Atelier: ['#edf1ec', '#3a4f37'], 'Équipe': ['#fbe9ee', '#8a1c3b'], Autre: ['#f1f4ef', '#3d4a40'] };
  var LT = { bien: 'Bien', fournisseur: 'Fournisseur', client: 'Client' };
  var MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var st = { q: '', cat: '' };
  function ref() { return A().db.collection('settings').doc('notes'); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function today() { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()); }
  function frD(k) { k = String(k || ''); return k.length >= 10 ? k.slice(8, 10) + '/' + k.slice(5, 7) + '/' + k.slice(0, 4) : k; }
  function canWrite() { var a = A(); return !!(a.S.manager || (a.S.owner && !a.S.ro)); }
  function canPriv() { return canWrite(); }
  function linkHref(l) { return l.t === 'bien' ? '#/patrimoine/' + encodeURIComponent(l.id) : l.t === 'fournisseur' ? '#/achats/f/' + encodeURIComponent(l.id) : l.t === 'client' ? '#/clients/' + encodeURIComponent(l.id) : '#/notes'; }
  function visible(n) { return !n.priv || canPriv(); }

  /* Une seule lecture en direct, partagée par la page et les fiches des biens. */
  var L = [], subs = [], live = null;
  function watch(cb) {
    subs.push(cb); if (live) { setTimeout(function () { cb(L); }, 0); return function () { subs = subs.filter(function (f) { return f !== cb; }); }; }
    live = ref().onSnapshot(function (d) { L = ((d.exists && d.data().list) || []).filter(visible); subs.slice().forEach(function (f) { try { f(L); } catch (e) {} }); }, function () { subs.slice().forEach(function (f) { try { f(null); } catch (e) {} }); });
    return function () { subs = subs.filter(function (f) { return f !== cb; }); };
  }
  function save(fn) { var a = A(), r = ref(); return a.db.runTransaction(function (tx) { return tx.get(r).then(function (d) { var list = (d.exists && d.data().list) || []; tx.set(r, { list: fn(list), updatedAt: Date.now(), updatedBy: a.S.email }); }); }); }

  function card(n, opt) {
    var a = A(), esc = a.esc, c = COL[n.cat] || COL.Autre, late = n.todo && !n.done && n.remind && n.remind < today();
    return '<div class="card" style="padding:12px 14px;display:flex;flex-direction:column;gap:6px' + (n.todo && !n.done ? ';background:#fff8ec;border-color:#f1bfbd' : '') + '">' +
      '<div class="row" style="justify-content:space-between;gap:8px;align-items:flex-start"><b style="font-size:15px">' + (n.pin ? '📌 ' : '') + esc(n.title || 'Note') + '</b>' +
      '<span style="font-size:12px;background:' + c[0] + ';color:' + c[1] + ';border-radius:10px;padding:3px 8px;white-space:nowrap">' + esc(n.cat || 'Autre') + '</span></div>' +
      '<div style="font-size:14px;line-height:1.45;white-space:pre-wrap">' + esc(n.text || '') + '</div>' +
      ((n.photos || []).length ? '<div class="row" style="gap:6px;flex-wrap:wrap">' + n.photos.map(function (p) { return '<a href="' + esc(p.url) + '" target="_blank" rel="noopener"><img src="' + esc(p.url) + '" alt="Papier" loading="lazy" style="width:64px;height:64px;object-fit:cover;border-radius:8px;display:block"></a>'; }).join('') + '</div>' : '') +
      '<div class="row small muted" style="gap:6px;flex-wrap:wrap">' + (n.links || []).filter(function (l) { return !opt || !opt.skip || !(l.t === opt.skip.t && l.id === opt.skip.id); }).map(function (l) { return '<a href="' + linkHref(l) + '" style="background:#f1f4ef;border-radius:8px;padding:2px 8px;text-decoration:none">' + esc(l.label || LT[l.t]) + '</a>'; }).join('') +
      '<span>' + esc(n.who || n.byName || '') + ' · ' + esc(frD(n.date)) + '</span>' + (n.priv ? '<span>· privée</span>' : '') +
      (n.todo ? '<span style="color:' + (n.done ? '#1f6f2a' : late ? '#c1502a' : '#771713') + '">· ' + (n.done ? 'fait ✓' : 'à faire' + (n.remind ? ' · rappel le ' + esc(frD(n.remind)) : '')) + '</span>' : '') + '</div>' +
      (canWrite() ? '<div class="row" style="gap:6px;flex-wrap:wrap">' + (n.todo && !n.done ? '<button class="btn sm" data-done="' + esc(n.id) + '">C\'est fait</button>' : '') + '<button class="btn sm ghost" data-e="' + esc(n.id) + '">Modifier</button></div>' : '') + '</div>';
  }
  function bind(el) {
    el.querySelectorAll('[data-e]').forEach(function (b) { b.onclick = function () { edit(L.filter(function (n) { return n.id === b.dataset.e; })[0]); }; });
    el.querySelectorAll('[data-done]').forEach(function (b) { b.onclick = function () { var a = A(); b.disabled = true; save(function (list) { return list.map(function (x) { return x.id === b.dataset.done ? Object.assign({}, x, { done: true, doneAt: Date.now(), doneBy: a.myName() }) : x; }); }).then(function () { a.log('notes', a.myName() + ' a marqué fait : ' + b.dataset.done); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); }; });
  }

  /* Les choses qu'on peut lier à une note : biens, fournisseurs, clients (lus une fois). */
  var linkP = null;
  function linkables() {
    if (linkP) return linkP;
    var db = A().db, get = function (c) { return db.collection(c).get().then(function (q) { var l = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); return l; }).catch(function () { return []; }); };
    linkP = Promise.all([get('assets'), get('suppliers'), get('clients')]).then(function (r) {
      return r[0].filter(function (x) { return x.status !== 'annule' || x.sale; }).map(function (x) { return { t: 'bien', id: x.id, label: 'Bien ' + (x.no || '') + ' · ' + (x.name || '') }; })
        .concat(r[1].map(function (x) { return { t: 'fournisseur', id: x.id, label: 'Fournisseur · ' + (x.name || '') }; }))
        .concat(r[2].filter(function (x) { return !x.mergedInto; }).map(function (x) { return { t: 'client', id: x.id, label: 'Client · ' + (x.name || x.id) }; }));
    });
    return linkP;
  }

  function edit(n, preset) {
    var a = A(), esc = a.esc, isNew = !n;
    n = n || { cat: (preset && preset.cat) || st.cat || 'Autre', title: '', text: '', who: a.myName(), date: today(), links: preset && preset.link ? [preset.link] : [], photos: [], pin: false, todo: false, remind: '', priv: false };
    var links = (n.links || []).slice(), photos = (n.photos || []).slice(), cat = n.cat || 'Autre';
    a.sheet('<h2>' + (isNew ? 'Nouvelle note' : 'Modifier la note') + '</h2>' +
      '<label class="field"><span>Titre *</span><input class="input" id="eTi" maxlength="120" value="' + esc(n.title || '') + '"></label>' +
      '<div class="field"><span>Sujet</span><div class="chips" data-liste="1" id="eCa">' + CATS.map(function (c) { return '<button type="button" class="chip' + (c === cat ? ' on' : '') + '" data-c="' + esc(c) + '">' + esc(c) + '</button>'; }).join('') + '</div></div>' +
      '<div class="field"><span>Lié à (facultatif)</span><div class="row" id="eLk" style="gap:6px;flex-wrap:wrap;margin-bottom:6px"></div><input class="input" id="eLq" placeholder="Chercher un bien, un fournisseur, un client…" autocomplete="off"><div class="list" id="eLr"></div></div>' +
      '<label class="field"><span>Note *</span><textarea class="input" id="eTx" rows="7" maxlength="4000" style="height:auto;padding:10px 12px">' + esc(n.text || '') + '</textarea></label>' +
      '<div class="grid2f"><label class="field"><span>Qui l\'a dit</span><input class="input" id="eWh" maxlength="80" value="' + esc(n.who || '') + '"></label><label class="field"><span>Date</span><input class="input" id="eDa" type="date" value="' + esc(n.date || today()) + '"></label></div>' +
      '<div class="field"><span>Papiers et photos</span><div class="row" id="ePh" style="gap:8px;flex-wrap:wrap"></div><div class="small muted" id="ePs"></div></div>' +
      '<label class="row" style="gap:10px;margin:6px 0"><input type="checkbox" id="ePi"' + (n.pin ? ' checked' : '') + ' style="width:20px;height:20px"> Épingler en haut de la liste</label>' +
      '<label class="row" style="gap:10px;margin:6px 0;flex-wrap:wrap"><input type="checkbox" id="eTd"' + (n.todo ? ' checked' : '') + ' style="width:20px;height:20px"> C\'est une chose à faire · me le rappeler le <input class="input" id="eRm" type="date" value="' + esc(n.remind || '') + '" style="width:auto"></label>' +
      '<label class="row" style="gap:10px;margin:6px 0"><input type="checkbox" id="ePv"' + (n.priv ? ' checked' : '') + ' style="width:20px;height:20px"> Visible seulement par le gérant et les propriétaires</label>' +
      '<button class="btn full" id="eOk">Enregistrer la note</button>' + (isNew ? '' : '<button class="btn ghost danger full" id="eX" style="margin-top:8px">Effacer cette note</button>'),
      function (el, close) {
        var $ = function (i) { return el.querySelector('#' + i); }, busy = false, all = null;
        var drawLinks = function () { $('eLk').innerHTML = links.map(function (l, i) { return '<span class="badge" style="padding:6px 10px">' + esc(l.label) + ' <button type="button" class="x-btn" data-rm="' + i + '" aria-label="Enlever ce lien" style="margin-left:4px">✕</button></span>'; }).join(''); $('eLk').querySelectorAll('[data-rm]').forEach(function (b) { b.onclick = function () { links.splice(+b.dataset.rm, 1); drawLinks(); }; }); };
        var drawPh = function () {
          $('ePh').innerHTML = photos.map(function (p, i) { return '<span style="position:relative"><img src="' + esc(p.url) + '" alt="Papier" style="width:72px;height:72px;object-fit:cover;border-radius:10px;display:block"><button type="button" class="x-btn" data-px="' + i + '" aria-label="Enlever cette photo" style="position:absolute;top:2px;right:2px">✕</button></span>'; }).join('') +
            '<label class="btn ghost" style="width:72px;height:72px;display:flex;align-items:center;justify-content:center;cursor:pointer;font-size:12px">+ Ajouter<input type="file" id="ePf" accept="image/*" multiple hidden></label>';
          $('ePh').querySelectorAll('[data-px]').forEach(function (b) { b.onclick = function () { photos.splice(+b.dataset.px, 1); drawPh(); }; });
          $('ePf').onchange = function () { upload([].slice.call(this.files || []), $('ePs'), function (p) { photos.push(p); drawPh(); }); };
        };
        drawLinks(); drawPh();
        $('eCa').onclick = function (e) { var b = e.target.closest('[data-c]'); if (!b) return; cat = b.dataset.c; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); };
        linkables().then(function (l) { all = l; var q = $('eLq'); if (q && q.value.trim().length > 1) q.oninput(); });
        $('eLq').oninput = function () {
          var q = this.value.trim().toLowerCase(), box = $('eLr');
          if (q.length < 2) { box.innerHTML = ''; return; }
          if (!all) { box.innerHTML = '<div class="empty small">Chargement…</div>'; return; }
          var hits = all.filter(function (x) { return x.label.toLowerCase().indexOf(q) >= 0 && !links.some(function (l) { return l.t === x.t && l.id === x.id; }); }).slice(0, 8);
          box.innerHTML = hits.length ? hits.map(function (x, i) { return '<button type="button" class="item" data-h="' + i + '" style="width:100%;text-align:left;background:none;border:0;cursor:pointer">' + esc(x.label) + '</button>'; }).join('') : '<div class="empty small">Rien trouvé.</div>';
          box.querySelectorAll('[data-h]').forEach(function (b) { b.onclick = function () { links.push(hits[+b.dataset.h]); $('eLq').value = ''; box.innerHTML = ''; drawLinks(); }; });
        };
        $('eOk').onclick = function () {
          var d = { title: $('eTi').value.trim().slice(0, 120), cat: cat, text: $('eTx').value.trim().slice(0, 4000), who: $('eWh').value.trim().slice(0, 80), date: $('eDa').value || today(), links: links, photos: photos, pin: $('ePi').checked, todo: $('eTd').checked, remind: $('eTd').checked ? ($('eRm').value || '') : '', priv: $('ePv').checked };
          if (d.title.length < 2) return a.toast('Écrivez un titre'); if (d.text.length < 3) return a.toast('Écrivez la note'); if (busy) return; busy = true;
          save(function (list) {
            if (isNew) return list.concat([Object.assign({ id: uid(), at: Date.now(), by: a.S.email, byName: a.myName() }, d)]);
            return list.map(function (x) { return x.id === n.id ? Object.assign({}, x, d, { done: d.todo ? !!x.done : false, editedAt: Date.now(), editedBy: a.myName() }) : x; });
          }).then(function () { a.log('notes', a.myName() + (isNew ? ' a ajouté la note « ' : ' a modifié la note « ') + d.title + ' » (' + d.cat + ')'); close(); })
            .catch(function (e) { busy = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
        var x = $('eX'); if (x) x.onclick = function () {
          if (!x.dataset.s) { x.dataset.s = 1; x.textContent = 'Sûr ? Appuyez encore'; return; }
          save(function (list) { return list.filter(function (y) { return y.id !== n.id; }); }).then(function () { a.log('notes', a.myName() + ' a effacé la note « ' + n.title + ' » : ' + String(n.text).slice(0, 300)); close(); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  /* Photos des papiers : réduites puis envoyées au même endroit que les photos du patrimoine. */
  function upload(files, stEl, add) {
    var a = A(), P = window.SU_PAT; if (!files.length || !P) return; var done = 0; stEl.textContent = 'Envoi de ' + files.length + ' photo(s)…';
    firebase.auth().currentUser.getIdToken().then(function (tok) {
      return files.reduce(function (pr, f, k) {
        return pr.then(function () { return P.shrink(f, 1600); }).then(function (blob) {
          var path = 'photos/notes/' + Date.now() + '-' + k + '.jpg';
          return fetch(P.UP + path, { method: 'PUT', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'image/jpeg' }, body: blob }).then(function (r) { if (!r.ok) throw new Error('envoi ' + r.status); done++; add({ url: P.PUB + path, path: path, at: Date.now(), by: a.S.email }); });
        });
      }, Promise.resolve());
    }).then(function () { stEl.textContent = done + ' photo(s) ajoutée(s) : appuyez sur « Enregistrer la note ».'; }).catch(function (e) { stEl.textContent = 'Envoi impossible (' + (e.message || 'erreur') + ').'; });
  }

  // ---------- Page « Notes de l'entreprise » ----------
  window.SU_VIEWS.notes = function () {
    var a = A(), esc = a.esc;
    a.shell('notes', '<div class="stack"><div class="head"><div><h1>Notes de l\'entreprise</h1><div class="muted">Tout ce qu\'il faut retenir : réponses et décisions, terrains, argent, véhicules… Chaque note garde qui l\'a dit et quand.</div></div>' +
      (canWrite() ? '<button class="btn" id="nNew">+ Note</button>' : '') + '</div>' +
      '<label class="search">' + a.I.search + '<input id="nQ" type="search" placeholder="Chercher : terrain, nom, montant…" aria-label="Chercher dans les notes" value="' + esc(st.q) + '"></label>' +
      '<div class="chips" id="nC"></div><div id="nL"><div class="card"><div class="empty">Chargement…</div></div></div></div>');
    var draw = function () {
      var el = document.getElementById('nL'), ch = document.getElementById('nC'); if (!el) return;
      var cnt = function (f) { return L.filter(f).length; }, chips = [['', 'Toutes', L.length]].concat(CATS.map(function (c) { return [c, c, cnt(function (n) { return n.cat === c; })]; })).concat([['@todo', 'À faire', cnt(function (n) { return n.todo && !n.done; })]]);
      ch.innerHTML = chips.filter(function (c) { return !c[0] || c[2] || c[0] === st.cat; }).map(function (c) { return '<button class="chip' + (st.cat === c[0] ? ' on' : '') + '" data-c="' + esc(c[0]) + '">' + esc(c[1]) + (c[2] ? ' · ' + c[2] : '') + '</button>'; }).join('');
      var q = st.q.trim().toLowerCase(), QR = window.SU_FIND && window.SU_FIND.qDate ? window.SU_FIND.qDate(q) : null; if (QR) q = '';
      var dOk = window.SU_FIND && window.SU_FIND.dateOk, l = L.filter(function (n) { return (!dOk || dOk('notes', [n.date, n.remind], QR)) && (!st.cat || (st.cat === '@todo' ? n.todo && !n.done : n.cat === st.cat)) && (!q || [n.title, n.text, n.cat, n.who, n.byName].concat((n.links || []).map(function (x) { return x.label; })).join(' ').toLowerCase().indexOf(q) >= 0); })
        .sort(function (x, y) { return String(y.date || '').localeCompare(String(x.date || '')) || (y.at || 0) - (x.at || 0); });
      if (!l.length) { el.innerHTML = '<div class="card"><div class="empty">' + (L.length ? 'Aucune note pour ce choix.' : 'Aucune note pour le moment.' + (canWrite() ? ' Appuyez sur « + Note ».' : '')) + '</div></div>'; return; }
      var pins = l.filter(function (n) { return n.pin || (n.todo && !n.done); }), rest = l.filter(function (n) { return pins.indexOf(n) < 0; }), h = '', lastM = '';
      if (pins.length) h += '<div class="label">Épinglées et à faire</div><div class="stack">' + pins.map(function (n) { return card(n); }).join('') + '</div>';
      rest.forEach(function (n) { var m = String(n.date || '').slice(0, 7); if (m !== lastM) { lastM = m; h += '<div class="label">' + esc(m ? a.cap(MOIS[+m.slice(5) - 1] + ' ' + m.slice(0, 4)) : 'Sans date') + '</div>'; } h += card(n); });
      el.innerHTML = '<div class="stack">' + h + '<div class="small muted" style="text-align:center">Chaque note garde son auteur et sa date. Une note effacée reste dans le Journal.</div></div>'; bind(el);
    };
    var nb = document.getElementById('nNew'); if (nb) nb.onclick = function () { edit(null); };
    document.getElementById('nQ').oninput = function () { st.q = this.value; draw(); };
    if (window.SU_FIND && window.SU_FIND.dateFilter) window.SU_FIND.dateFilter('nQ', 'notes', function () { draw(); });
    document.getElementById('nC').onclick = function (e) { var b = e.target.closest('[data-c]'); if (!b) return; st.cat = b.dataset.c; draw(); };
    a.sub(watch(function (l) { if (l === null) { var el = document.getElementById('nL'); if (el) el.innerHTML = '<div class="card"><div class="empty">Lecture refusée.</div></div>'; return; } draw(); }));
  };

  /* Bloc « Notes » dans une fiche (ex. un bien) : seulement les notes liées, et un bouton qui crée une note déjà liée. */
  window.SU_NOTES = { mount: function (el, link) {
    var a = A(), esc = a.esc; if (!el) return;
    var draw = function () {
      if (!el.isConnected) return;
      var l = L.filter(function (n) { return (n.links || []).some(function (x) { return x.t === link.t && x.id === link.id; }); }).sort(function (x, y) { return (y.pin ? 1 : 0) - (x.pin ? 1 : 0) || String(y.date || '').localeCompare(String(x.date || '')); });
      el.innerHTML = '<div class="card"><div class="card-h"><span>Notes <span class="muted small">' + l.length + '</span></span>' + (canWrite() ? '<button class="btn sm" data-nadd>+ Ajouter une note</button>' : '') + '</div>' +
        (l.length ? '<div class="stack" style="padding:0 12px 12px">' + l.map(function (n) { return card(n, { skip: link }); }).join('') + '</div>' : '<div class="empty small">Aucune note sur ce bien.</div>') + '</div>';
      var b = el.querySelector('[data-nadd]'); if (b) b.onclick = function () { edit(null, { link: link, cat: link.t === 'bien' ? 'Terrains' : 'Autre' }); };
      bind(el);
    };
    var un = watch(function (l) { if (!el.isConnected) { un(); return; } if (l !== null) draw(); });
  } };
})();
