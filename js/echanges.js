/* Échanges entre le gérant (Mandiaye MBOW) et le chef d'entreprise (Abdoulaye MBOW).
   - « J'ai reçu de l'argent » : Abdoulaye signale un paiement reçu d'un client ; le gérant confirme, et le paiement s'enregistre sur les factures.
   - « Demander une facture » : Abdoulaye a trouvé un accord avec un client ; le gérant fait la facture dans la caisse.
   - Factures payées / pas payées : la même liste pour les deux, avec une discussion sur chaque facture.
   Collection « echanges » : k = 'msg' (message d'une discussion t), 'argent', 'facture'. Personne ne les efface. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  var PAYL = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Virement', cheque: 'Chèque', credit: 'À crédit' };
  var ST = { ouvert: ['À traiter', 'tv-due'], confirme: ['Confirmé', 'tv-ok'], fait: ['Facture faite', 'tv-ok'], refuse: ['Refusé', 'tv-late'], annule: ['Annulé', 'tv-late'] };
  function ms(t) { return t ? (typeof t === 'number' ? t : (t.toDate ? t.toDate().getTime() : +t)) : 0; }
  function when(t) { return t ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Dakar' }).format(new Date(ms(t))) : ''; }
  function frDay(k) { return k ? k.slice(8, 10) + '/' + k.slice(5, 7) + '/' + k.slice(0, 4) : ''; }
  /* Date d'une vente ; ventes de l'ancien logiciel sans date : « ancien logiciel ». */
  function keyOfSale(s) { var d = s.day || ''; if (d && !/^0000/.test(d)) return d; var o = s.oldAt; if (typeof o === 'number' && o > 0) return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date(o)); if (typeof o === 'string' && /^\d{4}-\d{2}-\d{2}/.test(o) && !/^0000/.test(o)) return o.slice(0, 10); return ''; }
  function dayOf(s) { var k = keyOfSale(s); return k ? frDay(k) : ''; }
  function boss() { var a = A(); return !!(a.OWNERS && a.OWNERS[a.S.email]); }
  function digits(p) { return String(p || '').replace(/\D/g, ''); }

  var E = { list: [], un: null, cbs: [] };
  function watch(cb) {
    var a = A(); if (cb) E.cbs.push(cb);
    var own = !(a.OWNERS && a.OWNERS[a.S.email]) && !a.S.ro; /* responsable agro : seulement ses versements (la base ne lui montre que les siens) */
    if (!E.un) E.un = (own ? a.db.collection('echanges').where('by', '==', a.S.email).limit(200) : a.db.collection('echanges').orderBy('at', 'desc').limit(400)).onSnapshot(function (q) {
      E.list = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; E.list.push(x); }); E.list.sort(function (x, y) { return ms(y.at) - ms(x.at); });
      E.cbs.forEach(function (f) { try { f(E.list); } catch (e) {} }); paintCount();
    }, function () {});
    else if (cb) cb(E.list);
  }
  function openAsks() { return E.list.filter(function (x) { return (x.k === 'argent' || x.k === 'facture') && waits(x); }); }
  /* À traiter par Mandiaye : pas encore confirmé, ou un versement confirmé dont la personne demande l'annulation (v976). */
  function waits(x) { return x.status === 'ouvert' || (x.status === 'confirme' && !!x.askX); }
  function paintCount() {
    var c = document.getElementById('mEch'); if (!c) return;
    var n = boss() ? openAsks().length : E.list.filter(function (x) { return x.k === 'msg' && x.by !== A().S.email && ms(x.at) > seen(); }).length;
    c.hidden = !n; c.textContent = n;
  }
  function seen() { try { return +localStorage.getItem('su_ech_seen') || 0; } catch (e) { return 0; } }
  function markSeen() { try { localStorage.setItem('su_ech_seen', Date.now()); } catch (e) {} paintCount(); }
  function post(d) {
    var a = A();
    return a.db.collection('echanges').add(Object.assign({ by: a.S.email, byName: a.myName(), at: a.TS() }, d));
  }
  /* Comptes de versement (SU_HOLDERS) et envois automatiques par le numéro WhatsApp de l'entreprise (demande du propriétaire, 06/12/2026).
     Chaque signalement et chaque confirmation part tout seul au WhatsApp personnel de l'autre, avec le PDF et un message qui en donne les détails. */
  function holder(em) { return (window.SU_HOLDERS || {})[String(em || (A().S || {}).email || '').toLowerCase()] || null; }
  function hName(em) { var h = holder(em); return h ? h.name : ''; }
  /* Où va l'argent versé : Saloum Agro pour l'agro, le compte Saloum Automobile pour l'atelier (Ablaye). */
  function destN(em) { var h = holder(em); return h && !h.agro ? 'Saloum Automobile' : 'Saloum Agro'; }
  function avis(title, name, rows, co) { return window.SU_DOCS.report({ title: title, name: name, period: when(Date.now()), company: co || 'SUNUS', head: ['Détail', ''], rows: rows }); }
  function salePdf(id) { return A().db.collection('sales').doc(id).get().then(function (d) { if (!d.exists) throw 0; return window.SU_DOCS.saleInvoice(Object.assign({ id: d.id }, d.data())); }); }
  function tell(to, mk, fname, info) {
    var F = window.SU_FIND; if (!to || !to.phone || !F || !F.pairSend || !window.SU_DOCS) return;
    mk().then(function (pdf) { return F.pairSend(pdf, fname, '', to, String(info).replace(/\s+/g, ' ').slice(0, 680)); }).catch(function () {});
  }
  function setStatus(x, status, extra) {
    var a = A();
    return a.db.collection('echanges').doc(x.id).update(Object.assign({ status: status, doneBy: a.S.email, doneByName: a.myName(), doneAt: Date.now() }, extra || {}));
  }

  /* Ventes : 90 derniers jours + tout ce qui reste à payer ; payé = espèces/Wave/OM au comptoir, ou crédit entièrement réglé. */
  function loadSales() {
    var a = A(), d = new Date(Date.now() - 90 * 864e5), k = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(d);
    var all = function (q) { var r = []; q.forEach(function (x) { var v = x.data(); v.id = x.id; r.push(v); }); return r; };
    return Promise.all([a.db.collection('sales').where('day', '>=', k).get(), window.SU_CLIENTS.debts()]).then(function (r) {
      var M = {}; all(r[0]).forEach(function (s) { M[s.id] = s; });
      r[1].sales.forEach(function (s) { if (s.left > 0 || M[s.id]) M[s.id] = s; });
      return Object.keys(M).map(function (id) { var s = M[id]; if (s.pay !== 'credit') { s.left = 0; s.paidSum = s.total || 0; } return s; })
        .filter(function (s) { return s.status !== 'annulee'; })
        .sort(function (x, y) { var a1 = keyOfSale(x), b1 = keyOfSale(y); return b1 < a1 ? -1 : b1 > a1 ? 1 : 0; });
    });
  }

  /* ---------- Formulaires d'Abdoulaye ---------- */
  function clientFields(c) {
    c = c || {};
    return '<div class="grid2f"><label class="field"><span>Nom du client *</span><input class="input" id="eN" maxlength="80" list="eCl" value="' + A().esc(c.name || '') + '"></label><label class="field"><span>Téléphone</span><input class="input" id="eP" maxlength="25" inputmode="tel" value="' + A().esc(c.phone || '') + '"></label></div><datalist id="eCl"></datalist>';
  }
  function fillClients(el) {
    var a = A(); a.db.collection('clients').get().then(function (q) {
      var dl = el.querySelector('#eCl'), map = {}; if (!dl) return;
      q.forEach(function (d) { var x = d.data(); if (x.mergedInto || !x.name) return; map[x.name] = x.phone || d.id; });
      dl.innerHTML = Object.keys(map).sort().slice(0, 2000).map(function (n) { return '<option value="' + a.esc(n) + '">'; }).join('');
      var N = el.querySelector('#eN'), P = el.querySelector('#eP');
      N.addEventListener('change', function () { if (map[N.value] && !P.value) P.value = map[N.value]; });
    }).catch(function () {});
  }
  function moneySheet(sale, done) {
    var a = A(), esc = a.esc;
    a.sheet('<h2>J\'ai reçu de l\'argent</h2><div class="note small">Mandiaye MBOW reçoit une alerte. Le paiement compte sur la facture seulement quand il a confirmé.</div>' +
      (sale ? '<div class="card list"><div class="item"><span class="grow">Facture ' + esc(sale.no) + ' · ' + esc((sale.client && sale.client.name) || '') + '</span><b>reste ' + a.fmt(sale.left || 0) + ' F</b></div></div>' : clientFields()) +
      '<label class="field"><span>Montant reçu (F) *</span><input class="input" id="eA" type="number" inputmode="numeric" value="' + (sale && sale.left ? sale.left : '') + '"></label>' +
      '<div class="field"><span>Reçu comment</span><div class="roles">' + ['wave', 'om', 'especes', 'virement', 'cheque'].map(function (k, i) { return '<label class="choice"><input type="radio" name="eM" value="' + k + '"' + (i === 0 ? ' checked' : '') + '><b>' + PAYL[k] + '</b></label>'; }).join('') + '</div></div>' +
      '<label class="field"><span>Précision (facultatif)</span><input class="input" id="eT" maxlength="300" placeholder="ex. reçu hier soir, pour la boîte de vitesses"></label>' +
      '<div id="eAtt"></div><button class="btn full" id="eGo">Envoyer à Mandiaye</button>', function (el, close) {
        if (!sale) fillClients(el); var AT = a.attach(el.querySelector('#eAtt'), 'echanges');
        el.querySelector('#eGo').onclick = function () {
          var amt = Math.round(+el.querySelector('#eA').value || 0), c = sale ? (sale.client || {}) : { name: el.querySelector('#eN').value.trim().slice(0, 80), phone: el.querySelector('#eP').value.trim().slice(0, 25) };
          if (!(amt > 0)) return a.toast('Écrivez le montant');
          if (!c.name) return a.toast('Écrivez le nom du client');
          if (AT.busy()) return a.toast('Attendez la fin de l\'envoi des pièces jointes');
          var b = this; b.disabled = true;
          var key = sale ? (sale.clientKey || '') : (window.SU_CLIENTS && c.phone ? window.SU_CLIENTS.keyOf(c.phone) : '');
          post({ k: 'argent', status: 'ouvert', files: AT.get(), client: c, clientKey: key || '', saleId: sale ? sale.id : '', saleNo: sale ? sale.no : '', amount: amt, pay: el.querySelector('input[name=eM]:checked').value, text: el.querySelector('#eT').value.trim().slice(0, 300) })
            .then(function () {
              var P = window.SU_PAIR || {}, mo = el.querySelector('input[name=eM]:checked').value, pr = el.querySelector('#eT').value.trim(), hn = hName();
              tell(P.boss, sale ? function () { return salePdf(sale.id); } : function () { return avis('AVIS', 'Argent reçu par ' + a.myName(), [['Client', c.name + (c.phone ? ' · ' + c.phone : '')], ['Montant reçu', a.fmt(amt) + ' F'], ['Reçu par', PAYL[mo] || mo], ['Précision', pr || '—'], ['État', 'À confirmer par Mandiaye']], 'SA'); },
                sale ? 'Facture-' + sale.no + '.pdf' : 'Avis-argent-recu.pdf',
                'Argent reçu par ' + a.myName() + ' : ' + a.fmt(amt) + ' F (' + (PAYL[mo] || mo) + ') · client ' + c.name + (c.phone ? ' (' + c.phone + ')' : '') + (sale ? ' · facture ' + sale.no + ' (reste ' + a.fmt(sale.left || 0) + ' F)' : '') + (pr ? ' · ' + pr : '') + ' · à confirmer dans le logiciel (Échanges)' + (hn ? ' : l\'argent reste dans le compte « ' + hn + ' » jusqu\'à votre confirmation, puis le virement se fait tout seul' : ''));
              a.log('argent', a.myName() + ' signale ' + a.fmt(amt) + ' F reçus de ' + c.name + ' (à confirmer par le gérant)'); if (window.SU_PUSH) window.SU_PUSH.send('boss', 'Argent reçu : ' + a.fmt(amt) + ' F', a.myName() + ' a reçu ' + a.fmt(amt) + ' F de ' + c.name + '. À confirmer.', '/#/echanges'); close(); a.toast('Envoyé à Mandiaye'); if (done) done(); })
            .catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  /* Versement (personnes de l'agro qui ont un compte de versement) : « J'ai versé de l'argent à Mandiaye ». L'argent reste dans son compte
     jusqu'à ce que Mandiaye confirme l'avoir reçu ; alors le virement vers le compte Saloum Agro se fait tout seul (js/caisses.js). */
  function versSheet() {
    var a = A(), hn = hName(), dn = destN(), src = (holder() || {}).agro ? 'Ventes Saloum Agro' : 'Factures de l\'atelier';
    a.sheet('<h2>J\'ai versé de l\'argent à Mandiaye</h2><div class="note small">L\'argent reste dans votre compte « ' + a.esc(hn) + ' » jusqu\'à ce que Mandiaye confirme l\'avoir reçu. Ensuite il passe tout seul dans le compte ' + a.esc(dn) + '.</div>' +
      '<label class="field"><span>Montant versé (F) *</span><input class="input" id="vA" type="number" inputmode="numeric"></label>' +
      '<div class="field"><span>Versé comment</span><div class="roles">' + ['especes', 'wave', 'om', 'virement'].map(function (k, i) { return '<label class="choice"><input type="radio" name="vM" value="' + k + '"' + (i === 0 ? ' checked' : '') + '><b>' + PAYL[k] + '</b></label>'; }).join('') + '</div></div>' +
      '<label class="field"><span>Mention (facultatif)</span><input class="input" id="vT" maxlength="300" placeholder="ex. référence Wave, remis en main propre, ventes de papayes de la semaine"></label>' +
      '<div class="small muted" style="margin:2px 2px 4px">Joignez le reçu (photo ou PDF) : il pourra aussi être ajouté plus tard, dans Saloum Agro › Versements.</div><div id="vAtt"></div><button class="btn full" id="vGo">Envoyer à Mandiaye</button>', function (el, close) {
        var AT = a.attach(el.querySelector('#vAtt'), 'versements', { on: function (n) { if (n) setTimeout(function () { FE.look(AT.get()); }, 0); } });
        /* Les frais de l'envoi (v1002) sortent de son compte de versement, avec l'argent qu'il a encore. */
        var FE = window.SU_FRAIS(el, { sel: 'vM', files: true, amt: function () { return Math.round(+el.querySelector('#vA').value || 0); }, act: (holder() || {}).agro ? 'agro' : 'auto', acct: (holder() || {}).acct || '', what: 'versement à Mandiaye' });
        el.querySelector('#vGo').onclick = function () {
          var amt = Math.round(+el.querySelector('#vA').value || 0), mo = el.querySelector('input[name=vM]:checked').value, pr = el.querySelector('#vT').value.trim().slice(0, 300);
          if (!(amt > 0)) return a.toast('Écrivez le montant');
          if (AT.busy()) return a.toast('Attendez la fin de l\'envoi des pièces jointes');
          var b = this; b.disabled = true;
          post({ k: 'argent', vers: true, status: 'ouvert', files: AT.get(), client: { name: a.myName() }, amount: amt, pay: mo, text: pr }).then(function () {
            var P = window.SU_PAIR || {};
            tell(P.boss, function () { return avis('AVIS DE VERSEMENT', 'Versement de ' + a.myName(), [['Montant versé', a.fmt(amt) + ' F'], ['Versé comment', PAYL[mo] || mo], ['Argent de', src], ['Précision', pr || '—'], ['État', 'À confirmer par Mandiaye']]); }, 'Avis-versement.pdf',
              'Versement de ' + a.myName() + ' : ' + a.fmt(amt) + ' F (' + (PAYL[mo] || mo) + ') · argent des ventes Saloum Agro' + (pr ? ' · ' + pr : '') + ' · à confirmer dans le logiciel (Échanges) : il reste dans le compte « ' + hn + ' » jusqu\'à votre confirmation, puis le virement vers ' + dn + ' se fait tout seul');
            a.log('argent', a.myName() + ' signale un versement de ' + a.fmt(amt) + ' F à Mandiaye (à confirmer)'); if (window.SU_PUSH) window.SU_PUSH.send('boss', 'Versement : ' + a.fmt(amt) + ' F', a.myName() + ' dit avoir versé ' + a.fmt(amt) + ' F. À confirmer.', '/#/echanges'); close(); a.toast('Envoyé à Mandiaye'); FE.save();
          }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  /* Annuler un versement fait par erreur, motif obligatoire (Cheikh, 25/12/2026, v976). Pas encore confirmé par Mandiaye : celui qui l'a noté l'annule, l'argent n'avait pas quitté son compte.
     Déjà confirmé : l'argent est passé chez Mandiaye, donc c'est lui qui annule (il revient alors tout seul dans le compte de la personne) ; la personne lui envoie sa demande.
     Tout passe par le relais (/wa/versement/annuler). Rien n'est effacé. */
  function canX(x) { var a = A(); return !!x && !!x.vers && (x.status === 'ouvert' || x.status === 'confirme') && (boss() || String(x.by || '').toLowerCase() === String(a.S.email || '').toLowerCase()); }
  function cancelVers(x, done, keep) {
    var a = A(), esc = a.esc, isB = boss(), ok = x.status === 'confirme', amt = Math.round(+(ok && x.paidAmount) || +x.amount || 0), dn = destN(x.by), ask = ok && !isB, go = keep ? 'Garder ce versement' : ask ? 'Demander l\'annulation à Mandiaye' : 'Annuler le versement', RC = window.SU_CLIENTS;
    a.sheet('<h2>' + go + '</h2><div class="card list"><div class="item"><div class="grow"><b>' + esc(x.byName || '') + ' → Mandiaye</b><div class="small muted">' + esc(when(x.at)) + ' · ' + esc(PAYL[x.pay] || x.pay || '') + (x.text ? ' · ' + esc(x.text) : '') + '</div></div><b>' + a.fmt(amt) + ' F</b></div></div>' +
      '<div class="note small">' + (keep ? 'Rien ne bouge. ' + esc(x.byName || '') + ' verra votre réponse.' : ask ? 'Mandiaye a déjà confirmé qu\'il a reçu cet argent : c\'est lui qui l\'annule. Votre demande lui part maintenant. S\'il accepte, ' + a.fmt(amt) + ' F reviennent tout seuls dans votre compte.' : ok ? a.fmt(amt) + ' F ressortent du compte ' + esc(dn) + ' et reviennent dans le compte de ' + esc(x.byName || '') + '.' : 'Mandiaye ne l\'a pas encore confirmé : l\'argent n\'a pas quitté le compte de ' + esc(x.byName || '') + ', son solde ne change pas.') + (keep ? '' : ' Le versement reste visible, marqué « annulé » avec le motif.') + '</div>' +
      '<label class="field"><span>' + (keep ? 'Pourquoi' : 'Motif') + ' (obligatoire)</span><textarea class="input" id="vxW" rows="2" maxlength="160" placeholder="' + (keep ? 'ex. j\'ai bien reçu cet argent' : 'ex. fait par erreur, mauvais montant, noté deux fois…') + '">' + (isB && x.askX && !keep ? esc(x.askXWhy || '') : '') + '</textarea></label>' +
      '<button class="btn ' + (keep ? '' : 'danger ') + 'full" id="vxGo">' + go + '</button>', function (el, close) {
        el.querySelector('#vxGo').onclick = function () {
          var i = el.querySelector('#vxW'), why = i.value.replace(/\s+/g, ' ').trim(); if (why.length < 3) { i.focus(); return a.toast('Écrivez ' + (keep ? 'pourquoi' : 'le motif de l\'annulation')); }
          if (!RC || !RC.waCall) return a.toast('Réessayez dans un instant'); var b = this; b.disabled = true;
          RC.waCall('/wa/versement/annuler', { id: x.id, why: why, name: a.myName(), keep: !!keep }).then(function (r) {
            var mt = a.fmt(r.amount || amt) + ' F', h = holder(x.by), mo = PAYL[x.pay] || x.pay || '', T = r.st === 'demande' ? ['Annulation demandée par ' + a.myName(), 'À décider par Mandiaye'] : r.st === 'garde' ? ['Versement gardé par ' + a.myName(), 'Confirmé, rien ne change'] : ['Versement annulé par ' + a.myName(), r.back ? 'Annulé · l\'argent est revenu dans le compte de ' + (x.byName || '') : 'Annulé · rien n\'avait encore bougé'];
            if (!r.deja) try { /* l'avis ne doit jamais faire croire que l'annulation a échoué */
              var pdf = function () { return avis('AVIS DE VERSEMENT', T[0], [['Versé par', x.byName || ''], ['Montant', mt], ['Versé comment', mo], ['Motif', why], ['État', T[1]]]); }, info = T[0] + ' : versement de ' + mt + ' (' + mo + ') de ' + (x.byName || '') + ' à Mandiaye · motif : ' + why + ' · ' + T[1];
              tell(isB ? (h && h.phone ? { phone: h.phone, short: h.short || (x.byName || '') } : null) : (window.SU_PAIR || {}).boss, pdf, 'Avis-versement-annulation.pdf', info);
              if (!isB && window.SU_PUSH) window.SU_PUSH.send('boss', T[0], mt + ' · ' + why, '/#/echanges');
            } catch (e) {}
            close(); a.toast(r.st === 'demande' ? 'Demande envoyée à Mandiaye' : r.st === 'garde' ? 'Versement gardé' : 'Versement annulé'); if (done) done(r);
          }).catch(function (e) { b.disabled = false; a.toast((e && (e.error || e.msg)) || 'Pas annulé : réessayez avec Internet'); });
        };
      });
  }
  /* Dans le détail d'un sous-compte de versement (Comptes de caisse › Versements Saloum Agro › la personne ; Cheikh, 25/12/2026, v977) : la touche est sur la ligne
     de chaque versement confirmé (`data-vl`), et les versements que Mandiaye n'a pas encore confirmés sont montrés en haut (`#fxW`), avec la leur. */
  function versBtn(x) {
    var isB = boss(); if (x.status === 'annule' || x.status === 'refuse') return '';
    if (x.askX && !isB) return '<span class="badge tv-late" style="margin-top:6px">Annulation demandée à Mandiaye</span>';
    if (!canX(x)) return '';
    return (x.askX ? '<div class="small" style="color:#a3281f;margin-top:4px">' + A().esc(x.byName || '') + ' demande de l\'annuler : ' + A().esc(x.askXWhy || '') + '</div>' : '') + '<div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap"><button type="button" class="btn sm ghost danger" data-vx="' + A().esc(x.id) + '">' + (x.status === 'confirme' && !isB ? 'Demander l\'annulation' : 'Annuler ce versement') + '</button>' +
      (x.askX ? '<button type="button" class="btn sm ghost" data-vk="' + A().esc(x.id) + '">Garder ce versement</button>' : '') + '</div>';
  }
  function versIn(sh, acct, done) {
    var a = A(), esc = a.esc, of = function (id) { return E.list.filter(function (y) { return y.id === id; })[0]; }, put = function (el, h) { if (el.__h !== h) { el.__h = h; el.innerHTML = h; } };
    watch(function () {
      if (!document.body.contains(sh)) return;
      sh.querySelectorAll('[data-vl]').forEach(function (el) { var x = of(el.dataset.vl); put(el, x ? versBtn(x) : ''); });
      var w = sh.querySelector('#fxW'), L = E.list.filter(function (x) { var h = holder(x.by || '-'); return x.k === 'argent' && x.vers && x.status === 'ouvert' && h && h.acct === acct; });
      if (w) put(w, L.length ? '<div class="at-sec">Pas encore confirmé par Mandiaye</div><div class="card list">' + L.map(function (x) { return '<div class="item"><span class="grow">Versement à Mandiaye<div class="small muted">' + esc(when(x.at)) + ' · ' + esc(PAYL[x.pay] || x.pay || '') + (x.text ? ' · ' + esc(x.text) : '') + ' · l\'argent est encore dans ce compte</div>' + versBtn(x) + '</span><b>' + a.fmt(x.amount) + ' F</b></div>'; }).join('') + '</div>' : '');
    });
    sh.addEventListener('click', function (e) { var b = e.target.closest('[data-vx],[data-vk]'); if (!b) return; var x = of(b.dataset.vx || b.dataset.vk); if (x) cancelVers(x, done, !!b.dataset.vk); }); /* par-dessus (règle du Retour) */
  }
  function confirmVers(x, done) {
    var a = A(), dn = destN(x.by);
    a.sheet('<h2>J\'ai reçu le versement</h2><div class="note small">' + a.esc(x.byName || '') + ' dit avoir versé ' + a.fmt(x.amount) + ' F (' + a.esc(PAYL[x.pay] || x.pay || '') + '). En confirmant, le virement de son compte vers ' + dn + ' se fait tout seul.</div>' +
      '<label class="field"><span>Montant reçu (F)</span><input class="input" id="cvA" type="number" inputmode="numeric" value="' + (x.amount || '') + '"></label><button class="btn full" id="cvOk">Confirmer : j\'ai reçu l\'argent</button>', function (el, close) {
        el.querySelector('#cvOk').onclick = function () {
          var amt = Math.round(+el.querySelector('#cvA').value || 0); if (!(amt > 0)) return a.toast('Écrivez le montant reçu');
          /* Déjà transféré à la main ? (v987 ; vu le 25/12/2026 : l'argent d'un versement transféré à la main, puis le versement attendait encore ; confirmé, il aurait compté deux fois) */
          var bt = this, nx = function () { bt.disabled = false; var W = bt._dup || ''; if (window.SU_VERIF && window.SU_VERIF.gate(bt, { lines: [{ m: x.pay || 'especes', a: amt }], noPlace: true, to: 'de ' + (x.byName || ''), what: 'Versement reçu', warn: W ? [W] : [] })) return; conf(); };
          if (bt._dup === undefined && window.SU_ACCT && window.SU_ACCT.lastXfer) { bt.disabled = true; return window.SU_ACCT.lastXfer((holder(x.by) || {}).acct, amt).then(function (t) { bt._dup = t ? '<b>Déjà transféré à la main ?</b> ' + a.fmt(amt) + ' F sont déjà sortis du compte de ' + a.esc(x.byName || '') + ' le ' + when(t) + ' (« Transférer »). Si c\'est le même argent, ne confirmez pas : il compterait deux fois.' : ''; nx(); }, function () { bt._dup = ''; nx(); }); }
          nx(); };
        var conf = function () { var amt = Math.round(+el.querySelector('#cvA').value || 0); el.querySelector('#cvOk').disabled = true;
          setStatus(x, 'confirme', { paidAmount: amt }).then(function () { return post({ k: 'msg', t: x.id, text: 'Confirmé : ' + a.fmt(amt) + ' F reçus. Virement automatique vers ' + dn + '.' }); })
            .then(function () {
              var h = holder(x.by); if (h && h.phone) tell({ phone: h.phone, short: h.short || (x.byName || '') }, function () { return avis('AVIS DE VERSEMENT', 'Versement confirmé par ' + a.myName(), [['Versé par', x.byName || ''], ['Montant confirmé', a.fmt(amt) + ' F'], ['Versé comment', PAYL[x.pay] || x.pay || ''], ['État', 'Confirmé · virement automatique vers ' + dn + '']]); }, 'Avis-versement-confirme.pdf',
                a.myName() + ' a confirmé votre versement : ' + a.fmt(amt) + ' F reçus (' + (PAYL[x.pay] || x.pay || '') + ') · virement automatique fait depuis votre compte « ' + h.name + ' » vers ' + dn + '');
              a.log('argent', a.myName() + ' confirme le versement de ' + a.fmt(amt) + ' F de ' + (x.byName || '') + ' (virement automatique vers ' + dn + ')'); close(); a.toast('Confirmé : virement fait'); if (done) done(); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  /* Après la confirmation de Mandiaye : Ablaye reçoit tout seul l'avis, avec le PDF. */
  function told(x, amt, mode) {
    var a = A(), P = window.SU_PAIR || {}, c = x.client || {}; if (!P.chef || x.by !== P.chef.email) return;
    var hn = hName(x.by);
    tell(P.chef, x.saleId ? function () { return salePdf(x.saleId); } : function () { return avis('AVIS', 'Argent confirmé par ' + a.myName(), [['Client', c.name || ''], ['Montant confirmé', a.fmt(amt) + ' F'], ['Reçu par', PAYL[mode] || mode || ''], ['État', 'Confirmé · virement automatique fait']], 'SA'); },
      x.saleNo ? 'Facture-' + x.saleNo + '.pdf' : 'Avis-confirmation.pdf',
      a.myName() + ' a confirmé : ' + a.fmt(amt) + ' F reçus (' + (PAYL[mode] || mode || '') + ') · client ' + (c.name || '') + (x.saleNo ? ' · facture ' + x.saleNo : '') + ' · virement automatique fait depuis votre compte « ' + hn + ' » vers le compte de la facture');
  }
  function invoiceSheet() {
    var a = A();
    a.sheet('<h2>Demander une facture</h2><div class="note small">Vous êtes tombés d\'accord avec un client. Mandiaye MBOW fait la facture dans la caisse.</div>' + clientFields() +
      '<label class="field"><span>Ce que le client prend *</span><textarea class="input" id="eT" rows="3" maxlength="600" placeholder="ex. 2 amortisseurs avant X5 E70 + pose"></textarea></label>' +
      '<label class="field"><span>Prix convenu (F, facultatif)</span><input class="input" id="eA" type="number" inputmode="numeric"></label>' +
      '<div class="field"><span>Société qui facture</span><div class="seg" id="eCo"><button type="button" data-co="SA" class="on">Saloum Auto<br><small>sans TVA</small></button><button type="button" data-co="SUNUS">Saloum Univers Services Groupe<br><small>TVA 18 %</small></button></div></div>' +
      '<div id="eAtt"></div><button class="btn full" id="eGo">Envoyer à Mandiaye</button>', function (el, close) {
        fillClients(el); var co = 'SA', AT = a.attach(el.querySelector('#eAtt'), 'echanges');
        el.querySelector('#eCo').onclick = function (e) { var b = e.target.closest('[data-co]'); if (!b) return; co = b.dataset.co; this.querySelectorAll('[data-co]').forEach(function (x) { x.classList.toggle('on', x === b); }); };
        el.querySelector('#eGo').onclick = function () {
          var c = { name: el.querySelector('#eN').value.trim().slice(0, 80), phone: el.querySelector('#eP').value.trim().slice(0, 25) }, t = el.querySelector('#eT').value.trim().slice(0, 600);
          if (!c.name) return a.toast('Écrivez le nom du client'); if (t.length < 3) return a.toast('Écrivez ce que le client prend');
          if (AT.busy()) return a.toast('Attendez la fin de l\'envoi des pièces jointes');
          var b = this; b.disabled = true;
          post({ k: 'facture', status: 'ouvert', files: AT.get(), client: c, clientKey: window.SU_CLIENTS && c.phone ? window.SU_CLIENTS.keyOf(c.phone) : '', text: t, amount: Math.round(+el.querySelector('#eA').value || 0), co: co })
            .then(function () { a.log('compta', a.myName() + ' demande une facture pour ' + c.name); if (window.SU_PUSH) window.SU_PUSH.send('boss', 'Facture demandée', a.myName() + ' demande une facture pour ' + c.name + ' : ' + t.slice(0, 120), '/#/echanges'); close(); a.toast('Demande envoyée à Mandiaye'); })
            .catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }

  /* ---------- Une discussion (demande ou facture) ---------- */
  function thread(t) { return E.list.filter(function (x) { return x.k === 'msg' && x.t === t; }).sort(function (x, y) { return ms(x.at) - ms(y.at); }); }
  function bubbles(t) {
    var a = A(), esc = a.esc, me = a.S.email, L = thread(t);
    return L.length ? L.map(function (m) { var mine = m.by === me; return '<div class="ech-b' + (mine ? ' me' : '') + '"><div>' + esc(m.text) + '</div><small>' + esc(m.byName || '') + ' · ' + esc(when(m.at)) + '</small></div>'; }).join('') : '<div class="small muted">Pas encore de message.</div>';
  }
  function chatBox(el, t, extra, url) {
    var a = A(), box = el.querySelector('#ecM');
    var paint = function () { if (!document.body.contains(box)) return; box.innerHTML = bubbles(t); box.scrollTop = box.scrollHeight; };
    paint(); watch(paint);
    el.querySelector('#ecS').onclick = function () {
      var i = el.querySelector('#ecT'), v = i.value.trim().slice(0, 1000); if (!v) return;
      var b = this; b.disabled = true;
      post(Object.assign({ k: 'msg', t: t, text: v }, extra || {})).then(function () { i.value = ''; b.disabled = false; markSeen(); if (window.SU_PUSH) window.SU_PUSH.send('ech', 'Message de ' + a.myName(), v.slice(0, 200), url || '/#/echanges'); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
    };
  }
  var CHAT = '<div class="card"><div class="card-h">Discussion</div><div class="ech-m" id="ecM"></div><div class="row" style="gap:8px;margin-top:8px"><input class="input grow" id="ecT" maxlength="1000" placeholder="Écrire un message…"><button class="btn" id="ecS">Envoyer</button></div></div>';

  function askSheet(x) {
    var a = A(), esc = a.esc, st = ST[x.status] || ST.ouvert, c = x.client || {}, isB = boss();
    a.sheet('<h2>' + (x.vers ? 'Versement de ' : x.k === 'argent' ? 'Argent reçu par ' : 'Facture demandée par ') + esc(x.byName || '') + '</h2>' +
      '<div class="card list"><div class="item"><span class="grow">Client</span><b>' + esc(c.name || '') + (c.phone ? ' · ' + esc(c.phone) : '') + '</b></div>' +
      (x.saleNo ? '<div class="item"><span class="grow">Facture</span><b>' + esc(x.saleNo) + '</b></div>' : '') +
      (x.amount ? '<div class="item"><span class="grow">' + (x.k === 'argent' ? 'Montant reçu' : 'Prix convenu') + '</span><b>' + a.fmt(x.amount) + ' F</b></div>' : '') +
      (x.pay ? '<div class="item"><span class="grow">Reçu par</span><b>' + esc(PAYL[x.pay] || x.pay) + '</b></div>' : '') +
      (x.co ? '<div class="item"><span class="grow">Société</span><b>' + (x.co === 'SUNUS' ? 'Saloum Univers Services Groupe (TVA 18 %)' : 'Saloum Auto (sans TVA)') + '</b></div>' : '') +
      (x.text ? '<div class="item"><span class="grow">' + esc(x.text) + '</span></div>' : '') +
      ((x.files || []).length ? '<div class="item"><span class="grow">Pièces jointes' + a.filesHTML(x.files) + '</span></div>' : '') +
      '<div class="item"><span class="grow small muted">' + esc(when(x.at)) + '</span><span class="badge ' + st[1] + '">' + st[0] + '</span></div>' +
      (x.doneByName && x.status !== 'ouvert' ? '<div class="item small muted">' + esc(x.status === 'annule' ? 'Confirmé' : st[0]) + ' par ' + esc(x.doneByName) + (x.doneNo ? ' · ' + esc(x.doneNo) : '') + (x.why ? ' · ' + esc(x.why) : '') + '</div>' : '') +
      (x.status === 'annule' ? '<div class="item small" style="color:#a3281f">Annulé par ' + esc(x.cancelByName || '') + (x.cancelAt ? ' le ' + esc(when(x.cancelAt)) : '') + ' · motif : ' + esc(x.cancelReason || '') + (x.wasOk ? ' · l\'argent est revenu dans son compte' : ' · rien n\'avait encore bougé') + '</div>' : '') +
      (x.status === 'confirme' && x.askX ? '<div class="item small" style="color:#a3281f">' + esc(x.byName || '') + ' demande d\'annuler ce versement : ' + esc(x.askXWhy || '') + '</div>' : '') + '</div>' +
      (isB && x.status === 'ouvert' ? '<div class="row" style="gap:8px;flex-wrap:wrap">' + (x.vers ? '<button class="btn" id="exOk">J\'ai reçu l\'argent</button>' : x.k === 'argent' ? '<button class="btn" id="exOk">Confirmer et enregistrer le paiement</button>' : '<button class="btn" id="exInv">Faire la facture</button>') + '<button class="btn ghost" id="exNo">Refuser</button></div>' : '') +
      (canX(x) && !(isB && x.status === 'ouvert') && !(x.askX && !isB) ? '<div class="row" style="gap:8px;flex-wrap:wrap"><button type="button" class="btn danger" id="exX">' + (x.status === 'confirme' && !isB ? 'Demander l\'annulation' : 'Annuler le versement') + '</button>' + (isB && x.askX ? '<button type="button" class="btn ghost" id="exK">Garder ce versement</button>' : '') + '</div>' : '') +
      CHAT, function (el, close) {
        chatBox(el, x.id);
        var ok = el.querySelector('#exOk'), inv = el.querySelector('#exInv'), no = el.querySelector('#exNo');
        if (ok) ok.onclick = function () { if (x.vers) return confirmVers(x, function () { close(); }); close(); confirmMoney(x); }; /* un versement : par-dessus (règle du Retour, v976) */
        var xb = el.querySelector('#exX'), kb = el.querySelector('#exK'); if (xb) xb.onclick = function () { cancelVers(x, function () { close(); }); }; if (kb) kb.onclick = function () { cancelVers(x, function () { close(); }, true); };
        if (inv) inv.onclick = function () { close(); window.SU_ASKFOR = x; location.hash = '#/caisse'; a.toast('Ajoutez les articles, puis Encaisser : le client est déjà rempli'); };
        if (no) no.onclick = function () {
          a.sheet('<h2>Refuser</h2><label class="field"><span>Pourquoi (Abdoulaye le verra) *</span><input class="input" id="rW" maxlength="200"></label><button class="btn full" id="rGo">Refuser</button>', function (e2, c2) {
            e2.querySelector('#rGo').onclick = function () { var w = e2.querySelector('#rW').value.trim().slice(0, 200); if (w.length < 3) return a.toast('Écrivez la raison'); this.disabled = true;
              setStatus(x, 'refuse', { why: w }).then(function () { return post({ k: 'msg', t: x.id, text: 'Refusé : ' + w }); }).then(function () { c2(); close(); a.toast('Refusé'); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
          });
        };
      });
  }
  /* Confirmation : on ouvre le paiement des factures de ce client (ou de la facture précise) avec le montant déjà rempli. */
  function confirmMoney(x) {
    var a = A(), C = window.SU_CLIENTS;
    C.debts().then(function (D) {
      var k = x.clientKey || (x.client && x.client.phone ? C.keyOf(x.client.phone) : ''), open = D.sales.filter(function (s) { return s.status !== 'annulee' && s.left > 0 && (x.saleId ? s.id === x.saleId : (k && (s.clientKey === k || C.keyOf((s.client || {}).phone) === k))); });
      if (!open.length) {
        a.sheet('<h2>Aucune facture à crédit trouvée</h2><div class="note">Ce client n\'a pas de facture à payer dans le logiciel' + (k ? '' : ' (pas de téléphone pour le retrouver)') + '. Si l\'argent correspond à une nouvelle vente, faites la vente dans la caisse. Sinon, notez simplement que c\'est vu.</div><button class="btn full" id="cfOk">C\'est vu, confirmé</button>', function (el, close) {
          el.querySelector('#cfOk').onclick = function () { this.disabled = true; setStatus(x, 'confirme', { note: 'sans facture' }).then(function () { told(x, x.amount, x.pay); return post({ k: 'msg', t: x.id, text: 'Vu et confirmé (aucune facture à crédit pour ce client).' }); }).then(close).catch(function () { a.toast('Refusé'); }); };
        });
        return;
      }
      C.paySheet(k || open[0].clientKey || '', (x.client && x.client.name) || 'Client', open, { amount: x.amount, mode: x.pay, files: x.files, /* le reçu joint par lui suit le paiement (v1000) */ note: 'Signalé par ' + (x.byName || 'Abdoulaye') + ' : ' + a.fmt(x.amount) + ' F', done: function (amt, mode) {
        setStatus(x, 'confirme', { paidAmount: amt }).then(function () { told(x, amt, mode); return post({ k: 'msg', t: x.id, text: 'Confirmé : ' + a.fmt(amt) + ' F enregistrés (' + (PAYL[mode] || mode) + ').' }); }).catch(function () {});
      } });
    }).catch(function () { a.toast('Lecture impossible pour le moment'); });
  }
  /* Appelé par la caisse quand la facture demandée est faite. */
  function invoiceDone(x, sale) {
    setStatus(x, 'fait', { doneNo: sale.no || '', saleId: sale.id || '' }).then(function () { return post({ k: 'msg', t: x.id, text: 'Facture faite : ' + (sale.no || '') + ' · ' + A().fmt(sale.total || 0) + ' F.' }); }).catch(function () {});
  }

  function saleSheet(s) {
    var a = A(), esc = a.esc, paid = !(s.left > 0), FD = window.SU_FIND && window.SU_DOCS && !s.legacy && (s.items || []).length ? window.SU_FIND : null;
    a.sheet('<h2>Facture ' + esc(s.no || '') + '</h2><div class="muted small">' + frDay(s.day) + ' · ' + esc((s.client && s.client.name) || 'Client au comptoir') + ' · ' + esc(PAYL[s.pay] || s.pay || '') + '</div>' +
      (FD ? FD.docBar(null, FD.canCancel && FD.canCancel(s)) : '') + /* + Annuler (13/12/2026) */
      '<div class="card list" style="margin-top:8px">' + (s.items || []).slice(0, 12).map(function (i) { return '<div class="item"><span class="grow">' + esc(i.name || '') + ' <span class="small muted">× ' + a.qty(i.qty) + '</span></span><b>' + a.fmt(Math.round(i.qty * i.price)) + ' F</b></div>'; }).join('') +
      '<div class="item"><b class="grow">Total</b><b>' + a.fmt(s.total || 0) + ' F</b></div><div class="item"><span class="grow">Déjà payé</span><b>' + a.fmt(s.paidSum || 0) + ' F</b></div>' +
      '<div class="item"><b class="grow">' + (paid ? 'Payée' : 'Reste à payer') + '</b><b style="color:' + (paid ? '#1f6f2a' : '#c1502a') + '">' + (paid ? '✓' : a.fmt(s.left) + ' F') + '</b></div></div>' +
      (A().S.ro && !paid ? '<button class="btn full" id="esMo">J\'ai reçu de l\'argent pour cette facture</button>' : '') + CHAT, function (el, close) {
        chatBox(el, 'sale:' + s.id, { saleId: s.id, saleNo: s.no || '' });
        if (FD) { var nm = (s.client && s.client.name) || '', C = window.SU_COMPANY || {}; FD.bindDocBar(el, function () { return window.SU_DOCS.saleInvoice(s); }, 'Facture-' + s.no + '.pdf', 'Bonjour' + (nm ? ' ' + nm : '') + ', voici votre facture ' + s.no + ' (' + a.fmt(s.total) + ' F). Merci de votre confiance.\n' + (C.name || 'Saloum Univers Services Groupe'), s.client && s.client.phone, function () { FD.cancelInv(s, function () { close(); }); }); } /* par-dessus (règle du Retour, v955) */
        var mo = el.querySelector('#esMo'); if (mo) mo.onclick = function () { moneySheet(s, function () { close(); }); };
      });
  }

  /* ---------- La page ---------- */
  var tab = 'todo', ff = 'nonpaye', sales = null, q = '';
  window.SU_VIEWS.echanges = function () {
    var a = A(), esc = a.esc, ro = !!a.S.ro, isB = boss();
    var hv = !!holder();
    if (!ro && !isB && !hv) { a.shell('echanges', '<div class="card"><div class="empty">Réservé au gérant et au chef d\'entreprise.</div></div>'); return; }
    a.shell('echanges', '<div class="stack"><div class="head"><div><h1>Échanges</h1><div class="muted">Mandiaye MBOW et Abdoulaye MBOW : l\'argent reçu, les factures demandées, et qui a payé ou pas.</div></div></div>' +
      (ro || hv ? '<div class="row" style="gap:8px;flex-wrap:wrap">' + (ro ? '<button class="btn" id="exMoney">J\'ai reçu de l\'argent</button>' : '') + (hv ? '<button class="btn" id="exVers">J\'ai versé de l\'argent à Mandiaye</button>' + (holder().agro ? '<button class="btn ghost" id="exDep">Noter une dépense agro</button>' : '') : '') + (ro ? '<button class="btn ghost" id="exInvoice">Demander une facture</button>' : '') + '</div>' : '') +
      '<div class="chips" id="exTabs">' + [['todo', 'À traiter'], ['all', 'Tout l\'historique'], ['fac', 'Payées / pas payées'], ['gen', 'Discussion']].map(function (t) { return '<button class="chip' + (t[0] === tab ? ' on' : '') + '" data-t="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<div id="exB"><div class="empty">Chargement…</div></div></div>');
    markSeen();
    var B = function () { return document.getElementById('exB'); }, xpf = null;
    var row = function (x) {
      var st = ST[x.status] || ST.ouvert, c = x.client || {};
      return '<button class="item tv-row" data-a="' + x.id + '"><div class="grow"><b>' + (x.vers ? 'Versement · ' + a.fmt(x.amount) + ' F' + (x.askX && x.status === 'confirme' ? ' · annulation demandée' : '') : x.k === 'argent' ? 'Argent reçu · ' + a.fmt(x.amount) + ' F' : 'Facture demandée') + '</b><div class="small muted">' + esc(c.name || '') + ' · ' + esc(x.byName || '') + ' · ' + esc(when(x.at)) + '</div>' + (x.text ? '<div class="small ellipsis">' + esc(x.text) + '</div>' : '') + '</div><span class="badge ' + st[1] + '">' + st[0] + '</span></button>';
    };
    var draw = function () {
      var el = B(); if (!el) return;
      if (tab === 'todo' || tab === 'all') {
        var L = E.list.filter(function (x) { return (x.k === 'argent' || x.k === 'facture') && (tab === 'all' || waits(x)); });
        el.innerHTML = '<div class="card list">' + (L.length ? L.map(row).join('') : '<div class="empty">' + (tab === 'todo' ? 'Rien à traiter.' : 'Aucun échange pour le moment.') + '</div>') + '</div>';
        return;
      }
      if (tab === 'gen') { el.innerHTML = CHAT; chatBox(el, 'gen'); return; }
      if (!sales) { el.innerHTML = '<div class="empty">Calcul des factures…</div>'; loadSales().then(function (l) { sales = l; draw(); }).catch(function () { el.innerHTML = '<div class="empty">Lecture impossible.</div>'; }); return; }
      var n = sales.filter(function (s) { return s.left > 0; }), qq = q.toLowerCase(), QR = window.SU_FIND && window.SU_FIND.qDate ? window.SU_FIND.qDate(qq) : null; if (QR) qq = '';
      var L2 = sales.filter(function (s) { return (!window.SU_FIND || !window.SU_FIND.dateOk || window.SU_FIND.dateOk('echanges', keyOfSale(s), QR)) && (ff === 'tous' || (ff === 'paye' ? !(s.left > 0) : s.left > 0)) && (!qq || (xpf ? xpf.hay({ cli: (s.client && s.client.name) || '', tel: (s.client && s.client.phone) || '', no: s.no || '' }) : (s.no || '') + ' ' + ((s.client && s.client.name) || '') + ' ' + ((s.client && s.client.phone) || '')).toLowerCase().indexOf(qq) >= 0); });
      var due = n.reduce(function (t, s) { return t + s.left; }, 0), talk = {}; E.list.forEach(function (m) { if (m.k === 'msg' && /^sale:/.test(m.t || '')) talk[m.t.slice(5)] = (talk[m.t.slice(5)] || 0) + 1; });
      el.innerHTML = '<div class="card list"><div class="item"><span class="grow">Pas encore payé (toutes les factures à crédit)</span><b style="color:#c1502a">' + a.fmt(due) + ' F · ' + n.length + '</b></div></div>' +
        '<div class="chips" data-liste="1" id="exF">' + [['nonpaye', 'Pas payées'], ['paye', 'Payées'], ['tous', 'Toutes']].map(function (t) { return '<button class="chip' + (t[0] === ff ? ' on' : '') + '" data-f="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
        '<label class="search">' + a.I.search + '<input id="exQ" type="search" placeholder="Client, téléphone, numéro de facture" value="' + esc(q) + '"></label>' +
        '<div class="card list">' + (L2.slice(0, 150).map(function (s) {
          var p = !(s.left > 0);
          return '<button class="item tv-row" data-s="' + s.id + '"><div class="grow"><b>' + esc(s.no || '') + '</b> · ' + esc((s.client && s.client.name) || 'Client au comptoir') + '<div class="small muted">' + dayOf(s) + ' · ' + a.fmt(s.total || 0) + ' F' + (talk[s.id] ? ' · 💬 ' + talk[s.id] : '') + '</div></div><span class="badge ' + (p ? 'tv-ok">Payée' : 'tv-late">Reste ' + a.fmt(s.left) + ' F') + '</span></button>';
        }).join('') || '<div class="empty">Aucune facture.</div>') + '</div>' + (L2.length > 150 ? '<div class="small muted">Les 150 premières. Cherchez un client pour voir les autres.</div>' : '');
      /* Petit filtre avant d'écrire : client, téléphone ou numéro de facture. */
      if (window.SU_FIND && window.SU_FIND.dateFilter) window.SU_FIND.dateFilter('exQ', 'echanges', function () { draw(); });
      xpf = window.SU_FIND ? window.SU_FIND.pageFilter('exQ', 'echanges', [['tout', 'Tout'], ['cli', 'Client', 'Nom du client'], ['tel', 'Téléphone', 'Téléphone du client'], ['no', 'Numéro', 'Numéro de facture']], function () { draw(); var n3 = B().querySelector('#exQ'); if (n3) n3.focus(); }) : null;
      var qi = el.querySelector('#exQ'); qi.oninput = function () { q = qi.value; var p = qi.selectionStart; draw(); var n2 = B().querySelector('#exQ'); n2.focus(); try { n2.setSelectionRange(p, p); } catch (e) {} };
    };
    watch(function () { if (tab !== 'gen' && tab !== 'fac') draw(); });
    draw();
    document.querySelector('main').addEventListener('click', function (e) {
      var t = e.target.closest('[data-t]'); if (t && t.closest('#exTabs')) { tab = t.dataset.t; document.querySelectorAll('#exTabs .chip').forEach(function (x) { x.classList.toggle('on', x === t); }); draw(); return; }
      var f = e.target.closest('[data-f]'); if (f && f.closest('#exF')) { ff = f.dataset.f; draw(); return; }
      var r = e.target.closest('[data-a]'); if (r) { var x = E.list.filter(function (y) { return y.id === r.dataset.a; })[0]; if (x) askSheet(x); return; }
      var s = e.target.closest('[data-s]'); if (s && sales) { var v = sales.filter(function (y) { return y.id === s.dataset.s; })[0]; if (v) saleSheet(v); return; }
      if (e.target.closest('#exMoney')) moneySheet(null);
      if (e.target.closest('#exInvoice')) invoiceSheet();
      if (e.target.closest('#exVers')) versSheet();
      if (e.target.closest('#exDep') && window.SU_PURCH && window.SU_PURCH.expense) window.SU_PURCH.expense({ agro: true });
    });
  };
  /* Alerte du tableau de bord pour le gérant : demandes à traiter. */
  function alert() {
    var C = A().db.collection('echanges'), all = function (qs, L) { qs.forEach(function (d) { var x = d.data(); x.id = d.id; if ((x.k === 'argent' || x.k === 'facture') && waits(x)) L.push(x); }); return L; };
    return Promise.all([C.where('status', '==', 'ouvert').get(), C.where('askX', '==', true).get().catch(function () { return []; })]).then(function (r) { var L = all(r[1], all(r[0], [])); return L.map(function (x) { return { k: 'ech', t: ms(x.askX && x.status === 'confirme' ? x.askXAt : x.at), title: (x.vers ? (x.status === 'confirme' ? 'Annulation demandée, versement de ' : 'Versement à confirmer : ') + A().fmt(x.amount) + ' F' : x.k === 'argent' ? 'Argent reçu : ' + A().fmt(x.amount) + ' F' : 'Facture demandée') + ' · ' + ((x.client || {}).name || ''), sub: 'par ' + (x.byName || ''), href: '#/echanges' }; }); }).catch(function () { return []; });
  }
  /* Discussion posée sur une autre page (ex. avis d'Ablaye sur un devis, t = 'devis:<id>'), même fil que dans Échanges. */
  function chat(el, t, url, title) { el.innerHTML = CHAT.replace('>Discussion<', '>' + A().esc(title || 'Discussion') + '<'); chatBox(el, t, null, url); }
  window.SU_ECH = { chat: chat, post: post, watch: watch, invoiceDone: invoiceDone, alert: alert, paintCount: paintCount, canX: canX, cancelVers: cancelVers, versIn: versIn };
})();
