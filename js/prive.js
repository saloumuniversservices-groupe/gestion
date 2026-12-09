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
    var mine = function () { return all.filter(function (x) { return x.t === tab && x.k !== 'robinet' && x.k !== 'reglage' && (!q || JSON.stringify([x.title, x.text, x.mode]).toLowerCase().indexOf(q) >= 0); }); };
    var draw = function () {
      var L = mine().sort(function (x, y) { return (y.d || '') + (y.at || 0) > (x.d || '') + (x.at || 0) ? 1 : -1; }), k = document.getElementById('pvK');
      if (true) { var tin = 0, tout = 0; all.filter(function (x) { return x.t === tab && (x.k === 'in' || x.k === 'out' || (x.k === 'panne' && x.amount)); }).forEach(function (x) { if (x.k === 'in') tin += +x.amount || 0; else tout += +x.amount || 0; });
        k.innerHTML = '<div class="grid2f"><div class="kpi"><div class="muted small">Entrées</div><b>' + a.fmt(tin) + ' F</b></div><div class="kpi"><div class="muted small">Sorties</div><b>' + a.fmt(tout) + ' F</b></div></div>' +
          '<div class="note">Reste en caisse : <b>' + a.fmt(tin - tout) + ' F</b></div>';
        if (tab === 'eau') { var due = all.filter(function (x) { return x.t === 'eau' && x.k === 'releve' && !x.paid; }).reduce(function (s, x) { return s + (+x.amount || 0); }, 0);
          k.innerHTML += (due ? '<div class="note">Factures d\'eau pas encore payées : <b>' + a.fmt(due) + ' F</b></div>' : '') +
            '<div class="row" style="gap:8px;flex-wrap:wrap;margin:6px 0"><button class="btn" id="eRel">Faire le relevé</button><button class="btn ghost" id="eRob">Robinets (' + robs().length + ')</button><button class="btn ghost" id="eReg">Prix de l\'eau</button></div>';
          document.getElementById('eRel').onclick = relSheet; document.getElementById('eRob').onclick = robList; document.getElementById('eReg').onclick = regSheet; } }
      document.getElementById('pvL').innerHTML = L.length ? L.map(function (x) {
        var KL = { releve: x.paid ? 'Facture d\'eau payée ✅' : 'Facture d\'eau à payer' }; KINDS.forEach(function (k) { KL[k[0]] = k[1]; }); if (x.k === 'releve') return '<button type="button" class="item" data-id="' + esc(x.id) + '"><div class="grow"><b>' + esc(x.name || '') + ' · ' + a.fmt(x.amount) + ' F</b><div class="small">' + esc(x.period || '') + ' · ' + esc(String(x.conso)) + ' ' + esc(x.unit || 'm³') + ' (index ' + esc(String(x.prev)) + ' → ' + esc(String(x.cur)) + ')</div><div class="small muted">' + fr(x.d) + ' · ' + KL.releve + (x.sent ? ' · facture envoyée' : '') + '</div></div></button>'; var sub =[esc(KL[x.k] || ''), x.amount ? (x.k === 'in' ? '+ ' : '− ') + a.fmt(x.amount) + ' F' + (x.mode ? ' · ' + esc(x.mode) : '') : ''].filter(Boolean).join(' · ');
        return '<button type="button" class="item" data-id="' + esc(x.id) + '"><div class="grow"><b>' + esc(x.title || x.what || '(sans titre)') + '</b>' +
          (x.text ? '<div class="small" style="white-space:pre-wrap">' + esc(String(x.text).slice(0, 220)) + '</div>' : '') +
          '<div class="small muted">' + [fr(x.d), sub].filter(Boolean).join(' · ') + ((x.files || []).length ? ' · 📎 ' + x.files.length : '') + '</div></div></button>';
      }).join('') : '<div class="empty">Rien pour l\'instant. Touchez « + Ajouter ».</div>';
      [].forEach.call(document.querySelectorAll('#pvL [data-id]'), function (b) { b.onclick = function () { var x = all.filter(function (z) { return z.id === b.dataset.id; })[0]; if (x && x.k === 'releve') relOpen(x); else edit(x); }; });
    };
    /* ---- Robinets d'eau : relevé des compteurs, calcul et facture envoyée au client (demande du 09/12/2026 : « faire le relevé à partir du logiciel,
       tout se calcule automatiquement, envoie la facture aux clients une fois enregistré »). ---- */
    var robs = function () { return all.filter(function (x) { return x.t === 'eau' && x.k === 'robinet' && !x.off; }).sort(function (x, y) { return String(x.name).localeCompare(String(y.name)); }); };
    var reg = function () { return all.filter(function (x) { return x.t === 'eau' && x.k === 'reglage'; })[0] || {}; };
    var lastIdx = function (r) { var L = all.filter(function (x) { return x.k === 'releve' && x.rid === r.id; }).sort(function (x, y) { return (y.at || 0) - (x.at || 0); }); return L.length ? +L[0].cur : (+r.idx0 || 0); };
    var calc = function (prev, cur) { var R = reg(), c = Math.max(0, Math.round((cur - prev) * 1000) / 1000); return { conso: c, amount: Math.round(c * (+R.prix || 0) + (+R.fixe || 0)) }; };
    function regSheet() {
      var R = reg();
      a.sheet('<h2>Prix de l\'eau</h2><div class="small muted">🔒 Vous seul le verrez. Le calcul de chaque facture se fait avec ces prix.</div>' +
        '<label class="field"><span>Nom sur la facture</span><input class="input" id="gN" maxlength="80" value="' + esc(R.nom || 'Robinets d\'eau de Ngayen Daour') + '"></label>' +
        '<div class="grid2f"><label class="field"><span>Prix par unité (F)</span><input class="input" id="gP" type="number" inputmode="decimal" min="0" step="any" value="' + esc(R.prix || '') + '"></label>' +
        '<label class="field"><span>Unité du compteur</span><select class="input" id="gU">' + ['m³', 'litre'].map(function (u) { return '<option' + (u === (R.unit || 'm³') ? ' selected' : '') + '>' + u + '</option>'; }).join('') + '</select></label></div>' +
        '<div class="grid2f"><label class="field"><span>Frais fixes par facture (F, facultatif)</span><input class="input" id="gF" type="number" inputmode="numeric" min="0" value="' + esc(R.fixe || '') + '"></label>' +
        '<label class="field"><span>Numéro à appeler (sur la facture)</span><input class="input" id="gC" maxlength="40" placeholder="ex. 77 000 00 00" value="' + esc(R.tel || '') + '"></label></div>' +
        '<button class="btn full" id="gGo">Enregistrer</button>', function (el, close) {
          el.querySelector('#gGo').onclick = function () { var d = { owner: PRIVE_OWNER, t: 'eau', k: 'reglage', nom: el.querySelector('#gN').value.trim(), prix: +String(el.querySelector('#gP').value).replace(',', '.') || 0, unit: el.querySelector('#gU').value, fixe: Math.round(+el.querySelector('#gF').value || 0), tel: el.querySelector('#gC').value.trim(), at: Date.now() };
            if (!(d.prix > 0)) return a.toast('Écrivez le prix'); (R.id ? col().doc(R.id).set(d) : col().add(d)).then(function () { close(); a.toast('Prix enregistré'); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
        });
    }
    function robList() {
      a.sheet('<h2>Robinets</h2><div class="small muted">Chaque robinet (ou compteur) et son client.</div><button class="btn full" id="rbN" style="margin:8px 0">+ Nouveau robinet</button><div class="list">' +
        (robs().length ? robs().map(function (r) { return '<button type="button" class="item" data-r="' + esc(r.id) + '"><div class="grow"><b>' + esc(r.name) + '</b><div class="small muted">' + esc([r.num ? 'Robinet ' + r.num : '', r.place, r.phone].filter(Boolean).join(' · ')) + ' · dernier index : ' + esc(String(lastIdx(r))) + '</div></div></button>'; }).join('') : '<div class="empty">Aucun robinet. Touchez « + Nouveau robinet ».</div>') + '</div>', function (el, close) {
          el.querySelector('#rbN').onclick = function () { close(); setTimeout(function () { robSheet(null); }, 250); };
          [].forEach.call(el.querySelectorAll('[data-r]'), function (b) { b.onclick = function () { close(); setTimeout(function () { robSheet(robs().filter(function (r) { return r.id === b.dataset.r; })[0]); }, 250); }; });
        });
    }
    function robSheet(r) {
      r = r || {};
      a.sheet('<h2>' + (r.id ? 'Modifier le robinet' : 'Nouveau robinet') + '</h2>' +
        '<label class="field"><span>Nom du client *</span><input class="input" id="rN" maxlength="80" value="' + esc(r.name || '') + '"></label>' +
        '<div class="grid2f"><label class="field"><span>Téléphone WhatsApp (pour la facture)</span><input class="input" id="rP" type="tel" inputmode="tel" maxlength="20" value="' + esc(r.phone || '') + '"></label>' +
        '<label class="field"><span>Numéro du robinet ou du compteur</span><input class="input" id="rM" maxlength="30" value="' + esc(r.num || '') + '"></label></div>' +
        '<div class="grid2f"><label class="field"><span>Lieu (quartier, maison…)</span><input class="input" id="rL" maxlength="80" value="' + esc(r.place || '') + '"></label>' +
        '<label class="field"><span>Index de départ du compteur</span><input class="input" id="rI" type="number" inputmode="decimal" min="0" step="any" value="' + esc(r.idx0 != null ? r.idx0 : '') + '"></label></div>' +
        '<button class="btn full" id="rGo">Enregistrer</button>' + (r.id ? '<button class="btn ghost full" id="rOff" style="margin-top:8px">Ce robinet n\'est plus utilisé</button>' : ''), function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); };
          $('rGo').onclick = function () { var d = Object.assign({}, r, { owner: PRIVE_OWNER, t: 'eau', k: 'robinet', name: $('rN').value.trim(), phone: $('rP').value.replace(/[^\d+]/g, ''), num: $('rM').value.trim(), place: $('rL').value.trim(), idx0: +String($('rI').value).replace(',', '.') || 0, at: r.at || Date.now() }); delete d.id;
            if (d.name.length < 2) return a.toast('Écrivez le nom du client');
            var same = robs().filter(function (x) { return x.id !== r.id && ((d.num && x.num === d.num) || x.name.toLowerCase() === d.name.toLowerCase()); })[0];
            if (same && this.dataset.sure !== '1') { this.dataset.sure = '1'; return a.toast('« ' + same.name + ' » existe déjà : touchez encore pour enregistrer quand même'); }
            (r.id ? col().doc(r.id).set(d) : col().add(d)).then(function () { close(); a.toast('Robinet enregistré'); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
          if ($('rOff')) $('rOff').onclick = function () { col().doc(r.id).update({ off: true }).then(function () { close(); a.toast('Retiré de la liste'); }); };
        });
    }
    function relSheet() {
      var R = reg(), L = robs();
      if (!(+R.prix > 0)) return regSheet();
      if (!L.length) return robSheet(null);
      var mo = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'Africa/Dakar' }).format(new Date());
      a.sheet('<h2>Relevé des compteurs</h2><div class="small muted">Écrivez le nouvel index de chaque robinet : la consommation et le montant se calculent tout seuls. Prix : ' + a.fmt(R.prix) + ' F par ' + esc(R.unit || 'm³') + (R.fixe ? ' + ' + a.fmt(R.fixe) + ' F de frais fixes' : '') + '.</div>' +
        '<label class="field"><span>Période</span><input class="input" id="lM" maxlength="40" value="' + esc(mo.charAt(0).toUpperCase() + mo.slice(1)) + '"></label>' +
        '<div class="list">' + L.map(function (r, i) { var p = lastIdx(r); return '<div class="item" style="flex-wrap:wrap"><div class="grow"><b>' + esc(r.name) + '</b><div class="small muted">' + esc([r.num ? 'Robinet ' + r.num : '', r.phone ? '📱 ' + r.phone : 'pas de numéro'].filter(Boolean).join(' · ')) + ' · ancien index : <b>' + esc(String(p)) + '</b></div><div class="small" id="lC' + i + '"></div></div>' +
          '<input class="input" data-i="' + i + '" type="number" inputmode="decimal" min="0" step="any" placeholder="Nouvel index" style="max-width:150px"></div>'; }).join('') + '</div>' +
        '<div class="note" id="lT">Total : 0 F</div><label class="row" style="gap:8px;align-items:center;margin:6px 0"><input type="checkbox" id="lS" checked> Envoyer la facture par WhatsApp à chaque client</label>' +
        '<button class="btn full" id="lGo">Enregistrer et envoyer les factures</button>', function (el, close) {
          var vals = {}, upd = function () { var tot = 0; L.forEach(function (r, i) { var v = vals[i], c = el.querySelector('#lC' + i); if (v == null) { c.innerHTML = ''; return; } var p = lastIdx(r); if (v < p) { c.innerHTML = '<b style="color:var(--rouge)">Le nouvel index est plus petit que l\'ancien</b>'; return; } var x = calc(p, v); tot += x.amount; c.innerHTML = 'Consommation : <b>' + x.conso + ' ' + esc(R.unit || 'm³') + '</b> · Montant : <b>' + a.fmt(x.amount) + ' F</b>'; }); el.querySelector('#lT').innerHTML = 'Total : <b>' + a.fmt(tot) + ' F</b>'; };
          [].forEach.call(el.querySelectorAll('[data-i]'), function (inp) { inp.oninput = function () { var v = String(this.value).replace(',', '.'); if (v === '') delete vals[this.dataset.i]; else vals[this.dataset.i] = +v; upd(); }; });
          el.querySelector('#lGo').onclick = function () {
            var b = this, per = el.querySelector('#lM').value.trim(), send = el.querySelector('#lS').checked, todo = [];
            L.forEach(function (r, i) { var v = vals[i]; if (v == null) return; var p = lastIdx(r); if (v < p) return; var x = calc(p, v); todo.push({ r: r, d: { owner: PRIVE_OWNER, t: 'eau', k: 'releve', rid: r.id, name: r.name, phone: r.phone || '', num: r.num || '', prev: p, cur: v, conso: x.conso, unit: R.unit || 'm³', prix: +R.prix, fixe: +R.fixe || 0, amount: x.amount, period: per, paid: false, d: day(), at: Date.now() } }); });
            if (!todo.length) return a.toast('Écrivez au moins un nouvel index');
            b.disabled = true; b.textContent = '⏳ Enregistrement…'; var ok = 0, sent = 0, miss = [];
            var next = function (i) { if (i >= todo.length) { close(); a.toast(ok + ' relevé(s) enregistré(s)' + (send ? ', ' + sent + ' facture(s) envoyée(s)' : '') + (miss.length ? '. Pas envoyée : ' + miss.join(', ') : '')); return; }
              var T = todo[i]; col().add(T.d).then(function (ref) { ok++; T.d.id = ref.id; if (!send) return; if (!T.d.phone) { miss.push(T.d.name + ' (pas de numéro)'); return; }
                return sendBill(T.d).then(function () { sent++; return col().doc(ref.id).update({ sent: Date.now() }); }).catch(function () { miss.push(T.d.name); }); })
                .catch(function (e) { miss.push(T.d.name + ' (' + (e.code || 'erreur') + ')'); }).then(function () { next(i + 1); }); };
            next(0);
          };
        });
    }
    var pdfLib = null;
    function jsPDF() { if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF); if (pdfLib) return pdfLib; pdfLib = new Promise(function (ok, ko) { var sc = document.createElement('script'); sc.src = 'js/vendor/jspdf.umd.min.js?v=4.2.1'; sc.onload = function () { ok(window.jspdf.jsPDF); }; sc.onerror = function () { pdfLib = null; ko(); }; document.head.appendChild(sc); }); return pdfLib; }
    function billPdf(x) {
      var R = reg(), T = function (v) { return String(v == null ? '' : v).replace(/[  ]/g, ' '); }, F = function (n) { return T(a.fmt(Math.round(n || 0))) + ' F'; };
      return jsPDF().then(function (J) {
        var doc = new J({ unit: 'mm', format: 'a5' }), y = 18, L = 12;
        doc.setFillColor(28, 110, 52); doc.rect(0, 0, 148, 10, 'F'); doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(28, 110, 52); doc.text(T(R.nom || 'Robinets d\'eau'), L, y);
        doc.setFontSize(11); doc.setTextColor(40); y += 8; doc.text('FACTURE D\'EAU · ' + T(x.period || ''), L, y);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10); y += 8; doc.text('Client : ' + T(x.name), L, y); if (x.num) { y += 6; doc.text('Robinet : ' + T(x.num), L, y); } y += 6; doc.text('Date du relevé : ' + fr(x.d), L, y);
        y += 10; var rows = [['Ancien index', T(String(x.prev))], ['Nouvel index', T(String(x.cur))], ['Consommation', T(x.conso + ' ' + (x.unit === 'm³' ? 'm3' : x.unit))], ['Prix par ' + (x.unit === 'm³' ? 'm3' : x.unit), F(x.prix)]];
        if (x.fixe) rows.push(['Frais fixes', F(x.fixe)]);
        rows.forEach(function (rw) { doc.setDrawColor(220); doc.line(L, y + 2, 136, y + 2); doc.text(rw[0], L, y); doc.text(rw[1], 136, y, { align: 'right' }); y += 8; });
        y += 2; doc.setFillColor(232, 243, 232); doc.rect(L - 2, y - 6, 128, 10, 'F'); doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text('Total à payer', L, y); doc.text(F(x.amount), 136, y, { align: 'right' });
        doc.setFont('helvetica', 'normal'); doc.setFontSize(9); y += 14; doc.text('Merci de payer rapidement. Pour toute question : ' + T(R.tel || ''), L, y);
        return doc.output('blob');
      });
    }
    function sendBill(x) {
      var W = ((window.SU_OPTS || {}).wa || {}), to = String(x.phone || '').replace(/\D/g, '').replace(/^00/, '').replace(/^(\d{9})$/, '221$1'), R = reg();
      if (!/^\d{10,15}$/.test(to) || !W.phoneId) return Promise.reject({ error: 'numéro' });
      return billPdf(x).then(function (blob) {
        var q = 'phoneId=' + encodeURIComponent(W.phoneId) + '&to=' + to + '&kind=doc&priv=1&name=' + encodeURIComponent(x.name || '') + '&title=' + encodeURIComponent('Facture d\'eau ' + (x.period || '') + ' : ' + a.fmt(x.amount) + ' F') + '&contact=' + encodeURIComponent(R.tel || '') + '&file=' + encodeURIComponent('facture-eau-' + (x.period || ''));
        return window.SU_CLIENTS.waRaw('/wa/notify?' + q, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: blob });
      }).then(function (r) { if (!r.ok) throw { error: 'refusé' }; return r; });
    }
    function relOpen(x) {
      a.sheet('<h2>Facture d\'eau · ' + esc(x.name) + '</h2><div class="small muted">' + esc(x.period || '') + ' · relevé du ' + fr(x.d) + '</div>' +
        '<div class="list">' + [['Ancien index', x.prev], ['Nouvel index', x.cur], ['Consommation', x.conso + ' ' + (x.unit || 'm³')], ['Prix', a.fmt(x.prix) + ' F'], x.fixe ? ['Frais fixes', a.fmt(x.fixe) + ' F'] : null, ['Total', a.fmt(x.amount) + ' F']].filter(Boolean).map(function (r) { return '<div class="item"><div class="grow">' + r[0] + '</div><b>' + esc(String(r[1])) + '</b></div>'; }).join('') + '</div>' +
        '<div class="note">' + (x.paid ? '✅ Payée le ' + fr(x.paidD) + ' (' + esc(x.paidMode || '') + ')' : 'Pas encore payée') + (x.sent ? ' · facture envoyée sur WhatsApp' : '') + '</div>' +
        (!x.paid ? '<label class="field"><span>Moyen de paiement</span><select class="input" id="oM">' + ['Espèces', 'Wave', 'Orange Money', 'Autre'].map(function (m) { return '<option>' + m + '</option>'; }).join('') + '</select></label><button class="btn full" id="oPay">Le client a payé</button>' : '') +
        '<div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn ghost" id="oPdf">Voir la facture</button>' + (x.phone ? '<button class="btn ghost" id="oSend">' + (x.sent ? 'Renvoyer' : 'Envoyer') + ' sur WhatsApp</button>' : '') + '<button class="btn ghost" id="oDel">Retirer</button></div>', function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); };
          if ($('oPay')) $('oPay').onclick = function () { var m = $('oM').value, b = this; b.disabled = true;
            col().add({ owner: PRIVE_OWNER, t: 'eau', k: 'in', title: 'Facture d\'eau ' + (x.period || '') + ' · ' + x.name, amount: x.amount, mode: m, d: day(), at: Date.now(), rel: x.id })
              .then(function () { return col().doc(x.id).update({ paid: true, paidD: day(), paidMode: m }); }).then(function () { close(); a.toast('Paiement noté : ' + a.fmt(x.amount) + ' F'); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
          $('oPdf').onclick = function () { billPdf(x).then(function (bl) { if (window.SU_FIND && SU_FIND.viewPdf) SU_FIND.viewPdf(bl, 'facture-eau'); else window.open(URL.createObjectURL(bl), '_blank'); }); };
          if ($('oSend')) $('oSend').onclick = function () { var b = this; b.disabled = true; sendBill(x).then(function () { col().doc(x.id).update({ sent: Date.now() }); a.toast('Facture envoyée sur WhatsApp'); close(); }).catch(function () { b.disabled = false; a.toast('Non envoyée (numéro ou WhatsApp)'); }); };
          $('oDel').onclick = function () { var b = this; if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Touchez encore pour retirer'; return; } col().doc(x.id).delete().then(function () { close(); a.toast('Retirée'); }); };
        });
    }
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
