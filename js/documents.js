/* Gestion SU — module Documents : toutes les pièces de l'entreprise rangées au même endroit, et chacune s'ouvre dans le logiciel même.
   Factures (nouveau et ancien logiciel), devis (vente et réparation), relevés de compte des clients, fiches atelier (réception et sortie),
   rapports et bilans. Les PDF sont les mêmes que partout ailleurs (js/docs.js) ; la visionneuse est SU_FIND.viewPdf (js/recherche.js). */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  var SVG = function (p) { return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; };
  /* clé, nom, explication, couleur, icône, qui peut voir */
  var TABS = [
    ['factures', 'Factures', 'Toutes les factures', '#2e7d32', SVG('<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h6M9 17h6"/>'), ['comptable']],
    ['devis', 'Devis', 'Ventes et réparations', '#36842a', SVG('<path d="M4 4h16v16H4z"/><path d="M8 9h8M8 13h8M8 17h5"/>'), ['comptable']],
    ['releves', 'Relevés de compte', 'Clients qui doivent', '#c62828', SVG('<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>'), ['comptable']],
    ['fiches', 'Fiches atelier', 'Réception et sortie', '#ce2721', SVG('<circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/><path d="M5 17H3v-5l2-5h10l4 5h2v5h-2M9 17h6"/>'), ['atelier', 'comptable']],
    /* Reçus et factures des dépenses (demande du propriétaire, 07/12/2026 : « les ranger comme les documents ») : chaque reçu joint, avec ses lignes exactes. */
    ['depenses', 'Dépenses', 'Reçus et factures payés', '#1b5e20', SVG('<path d="M5 2h14v20l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>'), ['comptable']],
    ['rapports', 'Rapports', 'Bénéfices et produits', '#337e28', SVG('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'), ['comptable']],
    ['bilans', 'Bilans', 'Résultat, balance, TVA', '#2c6d22', SVG('<path d="M12 3v18M5 7h14M5 7l-3 7h6zM19 7l-3 7h6z"/>'), ['comptable']]
  ];
  var st = { q: '', shown: 40, month: '' };
  var ymd = function (d) { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(d); };
  var frD = function (d) { return d ? new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Africa/Dakar' }).format(d) : ''; };
  var norm = function (t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); };
  function okTab(t) { return A().can(t[5]); }

  window.SU_VIEWS.documents = function (arg) {
    var a = A(), esc = a.esc, tabs = TABS.filter(okTab), key = (arg || '').split('/')[0];
    if (!tabs.length) { a.shell('documents', '<div class="card"><div class="empty">Réservé au gérant, à l\'entreprise et au comptable.</div></div>'); return; }
    var T = tabs.filter(function (t) { return t[0] === key; })[0] || tabs[0]; key = T[0];
    /* Chaque rubrique garde sa propre recherche. */
    if (st.key !== key) { st.key = key; st.q = ''; st.shown = 40; }
    if (!st.month) st.month = ymd(new Date()).slice(0, 7);
    var withList = ['factures', 'devis', 'releves', 'fiches', 'depenses'].indexOf(key) >= 0;
    a.shell('documents', '<div class="stack"><div class="head"><div><h1>Documents</h1><div class="muted">Toutes les pièces de l\'entreprise. Touchez une pièce : elle s\'ouvre ici, prête à imprimer ou à envoyer.</div></div></div>' +
      '<div class="dc-tiles">' + tabs.map(function (t) { return '<a class="dc-tile' + (t === T ? ' on' : '') + '" href="#/documents/' + t[0] + '"><span class="dc-ico" style="background:' + t[3] + '">' + t[4] + '</span><b>' + t[1] + '</b><small>' + t[2] + '</small>' + (t === T ? '<span class="dc-n" id="dcN"></span>' : '') + '</a>'; }).join('') + '</div>' +
      (withList ? '<div class="row" style="gap:8px;flex-wrap:wrap">' + (key === 'factures' ? '<label class="small muted row" style="gap:6px">Mois <input class="input sm-input" type="month" id="dcM" value="' + esc(st.month) + '"></label>' : '') +
        '<label class="search grow">' + a.I.search + '<input id="dcQ" type="search" placeholder="' + ({ factures: 'Numéro, client, téléphone, montant', devis: 'Numéro, client, véhicule', releves: 'Nom ou téléphone du client', depenses: 'Fournisseur, numéro, article, montant', fiches: 'Matricule, client, numéro' })[key] + '" value="' + esc(st.q) + '"></label></div>' +
        '<div class="card list dc-list" id="dcL"><div class="empty">Chargement…</div></div><div id="dcMore"></div>' : '<div id="dcL"></div>') + '</div>');
    var L = document.getElementById('dcL'), rows = null;
    var color = T[3];
    /* Dessiner la liste : recherche (texte ou date écrite), filtre de dates, puis par morceaux de 40. */
    var draw = function () {
      if (!rows || !document.getElementById('dcL')) return;
      var q = norm(st.q).trim(), qr = window.SU_FIND && window.SU_FIND.qDate ? window.SU_FIND.qDate(st.q) : null;
      var l = rows.filter(function (r) {
        if (qr) { if (!window.SU_FIND.dateOk('doc-' + key, r.day, qr)) return false; }
        else { if (window.SU_FIND && window.SU_FIND.dateOk && r.day && !window.SU_FIND.dateOk('doc-' + key, r.day)) return false; if (q && r.hay.indexOf(q) < 0 && r.hay.replace(/\s/g, '').indexOf(q.replace(/\s/g, '')) < 0) return false; }
        return true;
      });
      var n = document.getElementById('dcN'); if (n) n.textContent = a.fmt(l.length);
      L.innerHTML = l.length ? l.slice(0, st.shown).map(function (r, i) {
        return '<div class="item" data-i="' + rows.indexOf(r) + '" role="button" tabindex="0"><span class="dc-doc" style="background:' + (r.color || color) + '">' + esc(r.tag) + '</span>' +
          '<div class="grow"><b>' + esc(r.no) + '</b>' + (r.who ? ' · ' + esc(r.who) : '') + '<div class="small muted">' + esc([r.day ? frD(new Date(r.day + 'T12:00:00Z')) : '', r.sub].filter(Boolean).join(' · ')) + '</div></div>' +
          '<div class="dc-amt">' + (r.amt != null ? '<b>' + a.fmt(r.amt) + ' F</b>' : '') + (r.badge ? '<div><span class="badge ' + (r.badge[1] || '') + '">' + esc(r.badge[0]) + '</span></div>' : '') + '</div></div>';
      }).join('') : '<div class="empty">Aucune pièce pour ce choix.</div>';
      var mo = document.getElementById('dcMore');
      if (mo) { mo.innerHTML = l.length > st.shown ? '<button class="btn ghost full" id="moreBtn">Afficher plus (' + a.fmt(l.length - st.shown) + ' restantes)</button>' : ''; var mb = document.getElementById('moreBtn'); if (mb) mb.onclick = function () { st.shown += 40; draw(); }; }
    };
    if (withList) {
      L.onclick = function (e) { var it = e.target.closest('[data-i]'); if (it && rows) rows[+it.dataset.i].open(); };
      L.onkeydown = function (e) { if (e.key === 'Enter') { var it = e.target.closest('[data-i]'); if (it && rows) rows[+it.dataset.i].open(); } };
      var qi = document.getElementById('dcQ'), tq = null;
      qi.oninput = function () { clearTimeout(tq); tq = setTimeout(function () { st.q = qi.value; st.shown = 40; draw(); }, 170); };
      if (window.SU_FIND && window.SU_FIND.dateFilter) window.SU_FIND.dateFilter('dcQ', 'doc-' + key, function () { st.shown = 40; draw(); });
    }
    var view = function (mk, fname, msg, phone) { if (window.SU_FIND && window.SU_FIND.viewPdf) window.SU_FIND.viewPdf(mk, fname, msg, phone); else a.toast('Mettez le logiciel à jour'); };
    var C = window.SU_COMPANY || {}, sign = '\n' + (C.manager || 'Mandiaye MBOW') + '\nSaloum Automobile';
    var fail = function () { if (document.getElementById('dcL')) L.innerHTML = '<div class="empty">Lecture impossible pour le moment. <button class="btn sm" id="dcR">Réessayer</button></div>'; var r = document.getElementById('dcR'); if (r) r.onclick = function () { window.SU_VIEWS.documents(key); }; };
    var D = window.SU_DOCS;

    if (key === 'factures') {
      var load = function () {
        var m = st.month, db = a.db; rows = null; L.innerHTML = '<div class="empty">Chargement…</div>';
        Promise.all([
          db.collection('sales').where('day', '>=', m + '-01').where('day', '<=', m + '-31').get().then(function (q) { var l = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); return l; }),
          db.collection('ownerData').doc('old-sales-' + m).get().then(function (d) { return d.exists ? (d.data().list || []) : []; }).catch(function () { return []; })
        ]).then(function (r) { return window.SU_CRED.load(r[0]).then(function () { return r; }); }).then(function (r) {
          if (st.month !== m) return;
          var out = r[0].map(function (s) {
            var cl = s.client || {}, left = s.pay === 'credit' ? null : 0;
            return { tag: 'FAC', no: s.no || '', who: cl.name || '', day: s.day, sub: [cl.phone, s.company === 'SUNUS' ? 'Saloum Univers Services Groupe' : 'Saloum Automobile'].filter(Boolean).join(' · '), amt: s.total || 0,
              badge: s.status === 'annulee' ? ['Annulée', 'grey'] : s.pay === 'credit' ? [window.SU_CRED.txt(s), window.SU_CRED.txt(s) === 'Payée' ? '' : 'warn'] : ['Payée', ''], hay: norm([s.no, cl.name, cl.phone, s.total, (s.items || []).map(function (i) { return i.name; }).join(' ')].join(' ')), left: left,
              open: function () { view(function () { return D.saleInvoice(s); }, 'Facture-' + s.no + '.pdf', 'Bonjour ' + (cl.name || '') + ',\nVoici votre facture ' + s.no + '.' + sign, cl.phone || ''); } };
          }).concat(r[1].map(function (o) {
            var day = String(o.date || '').slice(0, 10), due = +o.due || 0;
            return { tag: 'ANC', color: '#5d6b5a', no: o.Ref || '', who: o.client_name || '', day: day, sub: [o.client_tele, 'Avant décembre 2026'].filter(Boolean).join(' · '), amt: +o.GrandTotal || 0,
              badge: due > 0 ? ['Reste ' + a.fmt(due) + ' F', 'warn'] : ['Payée', ''], hay: norm([o.Ref, o.client_name, o.client_tele, o.GrandTotal, (o.L || []).map(function (l) { return l.name; }).join(' ')].join(' ')),
              open: function () { view(function () { return window.SU_FIND.oldPdf(o); }, 'Facture-' + String(o.Ref || 'vente').replace(/[^\w-]+/g, '-') + '.pdf', 'Bonjour ' + (o.client_name || '') + ',\nVoici votre facture ' + (o.Ref || '') + '.' + sign, o.client_tele || ''); } };
          }));
          rows = out.sort(function (x, y) { return String(y.day).localeCompare(String(x.day)) || String(y.no).localeCompare(String(x.no)); }); draw();
        }).catch(fail);
      };
      document.getElementById('dcM').onchange = function () { st.month = this.value || ymd(new Date()).slice(0, 7); st.shown = 40; load(); };
      load();
    } else if (key === 'devis') {
      var qs = null, reps = null, both = function () {
        if (!qs || !reps) return;
        rows = qs.map(function (d) {
          var t = d.oldAt ? new Date(d.oldAt) : (a.toDate(d.at) || new Date()), cl = d.client || {};
          return { tag: 'DEV', no: d.no || '', who: cl.name || '', day: ymd(t), sub: [cl.phone, d.kind === 'rep' ? 'Réparation' : ''].filter(Boolean).join(' · '), amt: d.total || 0,
            badge: ({ accepte: ['Accepté', ''], refuse: ['Refusé', 'grey'], facture: ['Facturé', ''] })[d.status] || ['En attente', 'warn'], hay: norm([d.no, cl.name, cl.phone, d.total, d.repair && d.repair.plate].join(' ')),
            open: function () { view(function () { return D.quote(d); }, 'Devis-' + d.no + '.pdf', 'Bonjour ' + (cl.name || '') + ',\nVoici votre devis ' + d.no + '.' + sign, cl.phone || ''); } };
        }).concat(reps.filter(function (r) { return r.quote && r.quote.no && window.SU_ATELIER; }).map(function (r) {
          var q = r.quote, t = q.at ? new Date(q.at) : (r.createdAt ? new Date(r.createdAt) : new Date());
          return { tag: 'DEV', color: '#36842a', no: q.no, who: r.clientName || '', day: ymd(t), sub: [r.plate, 'Atelier'].filter(Boolean).join(' · '), amt: q.total || null, badge: q.accord ? ['Accepté', ''] : ['Atelier', 'grey'],
            hay: norm([q.no, r.clientName, r.phone, r.plate, r.model].join(' ')),
            open: function () { view(function () { return window.SU_ATELIER.quoteDoc(r); }, 'Devis-' + q.no + '.pdf', 'Bonjour ' + (r.clientName || '') + ',\nVoici le devis ' + q.no + (r.plate ? ' pour ' + r.plate : '') + '.' + sign, r.phone || ''); } };
        })).sort(function (x, y) { return y.day.localeCompare(x.day); });
        draw();
      };
      a.sub(a.live('quotes').onSnapshot(function (q) { qs = []; q.forEach(function (d) { var x = d.data(); if (x.kind === 'cmd') return; x.id = d.id; qs.push(x); }); both(); }, fail));
      a.db.collection('repairs').orderBy('createdAt', 'desc').limit(500).get().then(function (q) { reps = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; reps.push(x); }); both(); }).catch(function () { reps = []; both(); });
    } else if (key === 'fiches') {
      a.db.collection('repairs').orderBy('createdAt', 'desc').limit(500).get().then(function (q) {
        rows = [];
        q.forEach(function (d) {
          var r = d.data(); r.id = d.id;
          [['reception', 'REC', 'Fiche de réception', '#ce2721'], ['sortie', 'SOR', 'Fiche de sortie', '#791714']].forEach(function (w) {
            var S = r[w[0] === 'sortie' ? 'exit' : 'reception']; if (!S) return;
            var t = S.at ? new Date(S.at) : (r.createdAt ? new Date(r.createdAt) : new Date());
            rows.push({ tag: w[1], color: w[3], no: r.no || r.plate || '', who: r.clientName || '', day: ymd(t), sub: [w[2], r.plate, [r.brand, r.model].filter(Boolean).join(' ')].filter(Boolean).join(' · '), amt: null,
              badge: S.img || S.sign ? ['Signée', ''] : ['À signer', 'warn'], hay: norm([r.no, r.plate, r.clientName, r.phone, r.brand, r.model, w[2]].join(' ')),
              open: function () { view(function () { return window.SU_ATELIER.recPdf(r, w[0]); }, w[2].replace(/\s+/g, '-') + '-' + String(r.no || r.plate || '').replace(/[^\w-]+/g, '-') + '.pdf', 'Bonjour ' + (r.clientName || '') + ',\nVoici la ' + w[2].toLowerCase() + ' de votre véhicule ' + (r.plate || '') + '.' + sign, r.phone || ''); } });
          });
        });
        rows.sort(function (x, y) { return y.day.localeCompare(x.day); }); draw();
      }).catch(fail);
    } else if (key === 'depenses') {
      /* Chaque dépense qui a un reçu ou une facture : on l'ouvre comme un document (fournisseur, numéro, lignes, et le reçu lui-même). */
      var EXN = (window.SU_PURCH || {}).EXP || {}, ACT = window.SU_ACTS || {};
      a.db.collection('expenses').orderBy('date', 'desc').limit(1000).get().then(function (q) {
        rows = [];
        q.forEach(function (d) {
          var x = d.data(); x.id = d.id; if (x.status === 'annulee' || x.legacy) return;
          var F = (x.files || []).slice(); if (x.photo) F.push({ u: '', img: x.photo, n: 'Photo du reçu', t: 'img' });
          if (!F.length && !(x.lines || []).length) return;
          var cat = EXN[x.cat] || x.cat || '';
          rows.push({ tag: 'DEP', no: x.supplier || cat || 'Dépense', who: x.ref ? 'n° ' + x.ref : '', day: String(x.date || '').slice(0, 10), sub: [cat, ACT[x.act || 'commun'], (x.lines || []).length ? x.lines.length + ' ligne' + (x.lines.length > 1 ? 's' : '') : '', x.byName].filter(Boolean).join(' · '), amt: x.amount || 0,
            badge: x.gap ? ['Écart ' + a.fmt(x.gap) + ' F', 'warn'] : (x.lines || []).length ? ['Lignes rangées', ''] : ['Reçu joint', 'grey'],
            hay: norm([x.supplier, x.ref, cat, x.note, x.amount, x.byName, (x.lines || []).map(function (l) { return l.d; }).join(' ')].join(' ')),
            open: function () {
              var rh = window.SU_PURCH && window.SU_PURCH.recuHTML ? window.SU_PURCH.recuHTML(x).replace('<details class="exp-recu">', '<details class="exp-recu" open>') : '';
              a.sheet('<h2>' + esc(x.supplier || cat || 'Dépense') + '</h2><div class="card list">' +
                [['Montant', a.fmt(x.amount || 0) + ' F'], ['Date', frD(new Date(String(x.date).slice(0, 10) + 'T12:00:00Z')) + (x.time ? ' à ' + x.time : '')], ['N° du reçu', x.ref || ''], ['Catégorie', cat], ['Activité', ACT[x.act || 'commun'] || ''], ['Détail', x.note || ''], ['Noté par', x.byName || x.by || '']].filter(function (r) { return r[1]; }).map(function (r) { return '<div class="item dc-kv"><span class="muted">' + esc(r[0]) + '</span><b>' + esc(r[1]) + '</b></div>'; }).join('') + '</div>' +
                rh + '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:10px">' + F.map(function (f, i) { return '<button class="btn" data-f="' + i + '">' + (f.t === 'pdf' ? 'Voir le PDF' : 'Voir la photo') + (F.length > 1 ? ' ' + (i + 1) : '') + '</button>'; }).join('') + '</div>' +
                /* Joindre le vrai reçu (PDF ou photo) et ranger ses lignes exactes : celui qui a noté la dépense ou le gérant (le relais vérifie). */
                (a.S.manager || x.by === a.S.email ? '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px"><label class="btn ghost" id="dcAdd">Joindre le reçu (PDF ou photo)<input type="file" id="dcAddF" accept="image/*,application/pdf" hidden></label>' + (!(x.lines || []).length && (x.files || []).length ? '<button class="btn ghost" id="dcRl">Ranger les lignes du reçu</button>' : '') + '</div><div class="small muted" id="dcSt"></div>' : ''), function (el, close) {
                var st2 = function (t) { var e = el.querySelector('#dcSt'); if (e) e.textContent = t; };
                /* Un papier de ventes n'est pas le reçu d'une dépense (v967) : la page le dit ; « C'est bien le reçu » le range quand même. */
                var ven = function (j, again) { st2(j.vente + ' Vérifiez cette dépense. '); var b = document.createElement('button'); b.className = 'btn sm ghost'; b.type = 'button'; b.textContent = 'C\'est bien le reçu de cette dépense'; b.onclick = function () { st2('Rangement du reçu…'); again(); }; var e = el.querySelector('#dcSt'); if (e) e.appendChild(b); };
                var done = function (j) { if (!j || !j.ok) { st2('Lecture impossible.'); return; } a.toast('Reçu rangé : ' + ((j.d && j.d.lines) || []).length + ' ligne(s)' + (j.d && j.d.gap ? ' · écart de ' + a.fmt(j.d.gap) + ' F avec le montant noté' : '')); close(); window.SU_VIEWS.documents('depenses'); };
                var fail2 = function (e) { st2('Lecture impossible (' + ((e && (e.error || e.status)) || 'réseau') + ').'); };
                var rl = el.querySelector('#dcRl'); if (rl) rl.onclick = function () { rl.disabled = true; st2('Lecture du reçu…'); var go = function (force) { window.SU_CLIENTS.waCall('/wa/recu', { exp: x.id, force: force }).then(function (j) { if (j && j.vente) { rl.disabled = false; ven(j, function () { go(true); }); return; } done(j); }).catch(fail2); }; go(false); };
                var af = el.querySelector('#dcAddF'); if (af) af.onchange = function () {
                  var f = this.files[0]; this.value = ''; if (!f) return; var pdf = f.type === 'application/pdf';
                  if (!pdf && !/^image\//.test(f.type)) return a.toast('Seulement une photo ou un PDF'); if (f.size > 10e6) return a.toast('Fichier trop lourd (10 Mo au plus)');
                  st2('Envoi et lecture du reçu…');
                  var fr = new FileReader(); fr.onload = function () { var go = function (force) { window.SU_CLIENTS.waCall('/wa/recu', { exp: x.id, force: force, type: f.type === 'image/jpg' ? 'image/jpeg' : f.type, data: String(fr.result).split(',')[1] || '', name: f.name || '' }).then(function (j) { if (j && j.vente) { ven(j, function () { go(true); }); return; } done(j); }).catch(fail2); }; go(false); }; fr.readAsDataURL(f);
                };
                el.querySelectorAll('[data-f]').forEach(function (b) { b.onclick = function () { var f = F[+b.dataset.f]; if (f.img) return a.sheet('<h2>Photo du reçu</h2><img src="' + esc(f.img) + '" alt="Reçu" style="width:100%;border-radius:10px">'); a.openPiece(f.u, f.t, f.n || 'Reçu'); }; });
              });
            } });
        });
        draw();
      }).catch(fail);
    } else if (key === 'releves') {
      var cSnap = a.liveSnap && a.liveSnap('clients'); /* liste déjà chargée : tout de suite ; sinon la copie de l'appareil (fastGet) */
      Promise.all([window.SU_CLIENTS.debts(), (cSnap ? Promise.resolve(cSnap) : a.fastGet(a.db.collection('clients'))).then(function (q) { var m = {}; q.forEach(function (d) { m[d.id] = d.data(); }); return m; }).catch(function () { return {}; })]).then(function (r) {
        var by = {}, cl = r[1], C = window.SU_CLIENTS;
        /* Un client par fiche gardée (mainOf) : un client qui a changé de numéro n'apparaît qu'une fois, avec tout ce qu'il doit. */
        r[0].sales.forEach(function (s) { if (s.status === 'annulee' || !(s.left > 0)) return; var k = s.clientKey || C.keyOf(s.client && s.client.phone); if (!k) return; k = C.mainOf(cl, k); (by[k] = by[k] || []).push(s); });
        rows = Object.keys(by).map(function (k) {
          var l = by[k], due = l.reduce(function (t, s) { return t + s.left; }, 0), info = cl[k] || {}, name = (info.name ? C.personOf(info) || info.name : '') || (l[0].client && l[0].client.name) || 'Client';
          var phone = /^221\d{9}$/.test(k) ? window.SU_CLIENTS.prettyPhone(k) : ((l[0].client && l[0].client.phone) || '');
          var old = l.map(function (s) { return s.oldAt || (a.toDate(s.at) || new Date()).getTime(); }).sort()[0], days = Math.floor((Date.now() - old) / 864e5);
          return { tag: 'REL', no: name, who: '', day: '', sub: [phone, l.length + ' facture' + (l.length > 1 ? 's' : '') + ' à payer', 'la plus ancienne : ' + days + ' j'].filter(Boolean).join(' · '), amt: due, due: due,
            badge: days > 30 ? ['En retard', 'warn'] : ['À payer', ''], hay: norm([name, phone, k].join(' ')),
            open: function () {
              a.toast('Préparation du relevé…');
              D.openFor(k).then(function (items) {
                var g = {}; items.forEach(function (x) { if (x.left > 0) { var c = x.company === 'SUNUS' ? 'SUNUS' : 'SA'; (g[c] = g[c] || []).push(x); } });
                var cos = ['SA', 'SUNUS'].filter(function (c) { return g[c]; }); if (!cos.length) return a.toast('Ce client ne doit plus rien');
                var one = function (c) { var d2 = g[c].reduce(function (t, x) { return t + x.left; }, 0), nm = c === 'SUNUS' ? 'Saloum Univers Services Groupe' : 'Saloum Automobile';
                  view(function () { return D.statement({ client: { name: name, phone: phone }, items: g[c], company: c }); }, 'Relevé-' + name.replace(/[^\wÀ-ÿ]+/g, '-') + (cos.length > 1 ? '-' + nm.replace(/\s+/g, '-') : '') + '.pdf',
                    'Bonjour ' + name + ',\nVoici votre relevé de compte ' + nm + ' : il reste ' + a.fmt(d2) + ' F à payer.' + sign, /^221\d{9}$/.test(k) ? k : ''); };
                if (cos.length === 1) return one(cos[0]);
                a.sheet('<h2>Relevé de ' + esc(name) + '</h2><div class="muted small">Ce client doit aux deux sociétés : un relevé pour chacune.</div><div class="grid2f" style="margin-top:10px">' + cos.map(function (c) { return '<button class="btn' + (c === 'SA' ? '' : ' ghost') + '" data-co="' + c + '">' + (c === 'SA' ? 'Saloum Automobile' : 'Saloum Univers Services Groupe') + '<br><small>' + a.fmt(g[c].reduce(function (t, x) { return t + x.left; }, 0)) + ' F</small></button>'; }).join('') + '</div>', function (el, close) {
                  el.querySelectorAll('[data-co]').forEach(function (b) { b.onclick = function () { one(b.dataset.co); }; }); /* par-dessus (règle du Retour, v956) */
                });
              }).catch(function () { a.toast('Relevé impossible pour le moment'); });
            } };
        }).sort(function (x, y) { return y.due - x.due; });
        draw();
      }).catch(fail);
    } else {
      /* Rapports et bilans : chaque page fabrique son PDF, qui s'ouvre aussi ici (bouton « Voir »). */
      var cards = key === 'rapports' ? [
        ['#/rapports/produits', 'Bénéfice par produit', 'Ce que rapporte chaque pièce vendue'],
        ['#/rapports/clients', 'Bénéfice par client', 'Ce que rapporte chaque client'],
        ['#/rapports/dormant', 'Produits qui ne se vendent pas', 'Le stock qui dort'],
        ['#/alertes', 'Alertes', 'Stock bas, factures en retard']
      ] : [
        ['#/compta/resume', 'Bilan du mois ou de l\'année', 'Chiffre d\'affaires, charges et résultat, en PDF'],
        ['#/compta/balance', 'Balance des comptes', 'Tous les comptes SYSCOHADA de la période'],
        ['#/compta/journal', 'Journal comptable', 'Toutes les écritures, jour par jour'],
        ['#/tva', 'TVA à verser', 'Saloum Univers Services Groupe : TVA collectée et à payer']
      ];
      L.innerHTML = '<div class="card list dc-list">' + cards.map(function (c) { return '<a class="item" href="' + c[0] + '"><span class="dc-doc" style="background:' + color + '">' + (key === 'rapports' ? 'RAP' : 'BIL') + '</span><div class="grow"><b>' + esc(c[1]) + '</b><div class="small muted">' + esc(c[2]) + '</div></div><span class="muted">›</span></a>'; }).join('') + '</div>' +
        '<div class="note">' + a.I.shield + '<span>Sur chaque page, le bouton <b>Voir</b> ouvre le PDF ici même, au format des factures : à imprimer, télécharger ou envoyer sur WhatsApp.</span></div>';
    }
  };
})();
