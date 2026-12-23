/* Essai du relais (v961) : l'assistant fait ce qui se fait dans le logiciel (SOFT_TOOLS, SOFT_RUN, softDo).
   Tout le relais est chargé avec une fausse base et un faux WhatsApp : rien n'est lu ni envoyé nulle part.
   Lancer : node outils/essai-logiciel.js outils/saloum-envoi.js */
const fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url');
let src = fs.readFileSync(process.argv[2], 'utf8');
['saToken', 'fsQuery', 'fsQueryIn', 'fsQueryCmp', 'fsGet', 'fsCommitTx', 'fsTx', 'fsGetTx', 'aiSend', 'aiConv', 'aiSave', 'aiHuman', 'rdvTpl'].forEach(n => {
  const re = new RegExp('(^|\\n)((?:async )?function )' + n + '\\(');
  if (re.test(src)) src = src.replace(re, '$1$2' + n + '__vrai(') + '\nfunction ' + n + '(...a) { return globalThis.X.' + n + '(...a); }\n';
  else { const r2 = new RegExp('(^|\\n)const ' + n + ' = '); if (!r2.test(src)) throw new Error('outil introuvable dans le relais : ' + n); src = src.replace(r2, '$1const ' + n + '__vrai = ') + '\nfunction ' + n + '(...a) { return globalThis.X.' + n + '(...a); }\n'; }
});
src += '\nexport const __T = { SOFT_RUN, SOFT_TOOLS, BOSS_TOOLS, aiTaskDo, teamDo, teamWho, fsVal, toFs };\n';
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'relais-')), 'relais.mjs'); fs.writeFileSync(tmp, src);
globalThis.fetch = async u => { throw new Error('appel vers l\'extérieur interdit pendant l\'essai : ' + String(u && u.url || u).slice(0, 80)); };

let ok = 0, ko = 0; const vu = (nom, cond, detail) => { if (cond) ok++; else ko++; console.log((cond ? 'OK   ' : 'FAUX ') + nom + (cond ? '' : ' → ' + String(detail == null ? '' : typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 900))); };
(async () => {
  const { __T: R } = await import(pathToFileURL(tmp).href);
  const today = new Date().toISOString().slice(0, 10), plus = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), J = x => JSON.parse(JSON.stringify(x));
  let DB = {}, sent = [];
  const at = p => { const i = p.indexOf('/documents/'), [c, d] = (i >= 0 ? p.slice(i + 11) : p).split('/'); return [c, decodeURIComponent(d || '')]; };
  const parts = p => (p.match(/`[^`]+`|[^.]+/g) || []).map(x => x.replace(/`/g, '')), val = (o, P) => P.reduce((x, k) => x == null ? undefined : x[k], o);
  const X = globalThis.X = {
    saToken: async () => 'jeton', fsTx: async () => 'tx',
    fsQuery: async (tok, c, f, w) => Object.entries(DB[c] || {}).filter(([, d]) => !w || d[w[0]] === w[1]).map(([id, d]) => Object.assign(J(d), { id })),
    fsQueryIn: async (tok, c, f, k, l) => Object.entries(DB[c] || {}).filter(([, d]) => l.indexOf(d[k]) >= 0).map(([id, d]) => Object.assign(J(d), { id })),
    fsQueryCmp: async (tok, c, f, k, op, v) => Object.entries(DB[c] || {}).filter(([, d]) => d[k] === v).map(([id, d]) => Object.assign(J(d), { id })),
    fsGet: async p => { const [c, d] = at(p), x = (DB[c] || {})[d]; return x ? R.toFs(x).mapValue.fields : null; }, fsGetTx: async (tok, p) => X.fsGet(p),
    fsCommitTx: async (tok, tx, W) => { for (const w of W) {
      if (w.update) { const [c, d] = at(w.update.name), o = {}; Object.keys(w.update.fields || {}).forEach(k => { o[k] = R.fsVal(w.update.fields[k]); }); DB[c] = DB[c] || {};
        if (w.currentDocument && w.currentDocument.exists === true && !DB[c][d]) throw new Error('document absent : ' + c + '/' + d);
        if (!w.updateMask) { DB[c][d] = o; continue; }
        const x = DB[c][d] = DB[c][d] || {}; w.updateMask.fieldPaths.forEach(fp => { const P = parts(fp), v = val(o, P); let y = x; P.slice(0, -1).forEach(k => { y = y[k] = y[k] || {}; }); if (v === undefined) delete y[P[P.length - 1]]; else y[P[P.length - 1]] = v; }); }
      if (w.transform) { const [c, d] = at(w.transform.document); w.transform.fieldTransforms.forEach(t => { if (t.appendMissingElements) { DB[c] = DB[c] || {}; const x = DB[c][d] = DB[c][d] || {}; x[t.fieldPath] = (x[t.fieldPath] || []).concat(t.appendMissingElements.values.map(R.fsVal)); } }); } } return true; },
    aiSend: async (e, p, n, t) => { sent.push([n, t]); return true; }, aiConv: async () => ({ msgs: [{ r: 'client', t: Date.now() }] }), aiSave: async () => {}, aiHuman: async () => {}, rdvTpl: async () => true
  };
  const env = { MEDIA: { get: async () => null, put: async () => {}, delete: async () => {} } }, C = { boss: '221700000005' };
  const elh = { email: 'agro@exemple.test', name: 'Agro Essai', tel: '221700000001', full: false, agro: true, tools: [] };
  const zero = () => { sent = []; DB = {
    sales: { s1: { no: 'V2026-00001', status: 'validee', total: 10000, items: [{ pid: 'p1', name: 'Filtre', qty: 2, price: 5000 }], site: 'Dépôt', client: { name: 'Personne Un' }, clientKey: '221700000011', act: 'auto', day: today }, s2: { no: 'FAC2026-00002', status: 'validee', total: 9000, items: [{ pid: 'p2', name: 'Papaya', qty: 30, price: 300 }], site: 'Ngayen Daour', client: { name: 'Personne Deux' }, act: 'agro', day: today } },
    products: { p1: { name: 'Filtre', ref: 'F-1', unit: 'piece', cat: 'bmw', stock: { 'Dépôt': 3 }, qty: 3, price: 5000 }, p2: { name: 'Papaya', unit: 'kg', cat: 'agro', own: true, stock: { 'Ngayen Daour': 20 }, qty: 20, price: 300 } },
    settings: { sites: { list: [{ name: 'Dépôt' }, { name: 'Ngayen Daour' }] } },
    expenses: { e1: { amount: 2000, date: today, cat: 'gaz', note: 'Bec de gaz', status: 'ok', act: 'agro', by: 'autre@exemple.test', byName: 'Autre' }, e2: { amount: 2000, date: plus(-1), cat: 'carburant', note: 'Essence moto', status: 'ok', act: 'auto', by: 'autre@exemple.test', byName: 'Autre' } },
    quotes: { q1: { no: 'D2026-00001', status: 'attente', total: 5000, items: [{ pid: 'p1', name: 'Filtre', qty: 1 }], client: { name: 'Personne Un' } }, q2: { no: 'D2026-00002', status: 'vendu', saleId: 's1', saleNo: 'V2026-00001', total: 7000, items: [{ pid: 'p9', name: 'Autre pièce', qty: 1 }], client: { name: 'Personne Trois' } }, q3: { no: 'D2026-00003', status: 'vendu', saleId: 's1', saleNo: 'V2026-00001', total: 10000, items: [{ pid: 'p1', name: 'Filtre', qty: 2 }], client: { name: 'Personne Un' } } },
    suppliers: { f1: { name: 'Fournisseur Un', orders: { 'A2026-00001': { no: 'A2026-00001', items: [{ pid: 'p1', name: 'Filtre', qty: 5, got: 0 }] } } } }, supplierPayments: {},
    echanges: { v1: { k: 'argent', vers: true, status: 'ouvert', amount: 50000, pay: 'wave', by: elh.email, byName: 'Agro Essai' } }, clients: { '221700000001': { staff: elh.email, team: 'agro' } },
    cultures: { c1: { kind: 'culture', status: 'cours', cropL: 'Oignon', variety: 'Violet', champName: 'Champ Un', pid: 'p2', plan: [{ k: 'a0', d: plus(-2), t: 'Désherbage de la pépinière' }, { k: 'a1', d: plus(3), t: 'Repiquage au champ' }], done: {} }, l1: { kind: 'lot', status: 'cours', pid: 'p2', pname: 'PAPAYA', unit: 'kg', q: 40, day: today, dest: 'Dakar', vend: [{ id: 'x', name: 'Vendeur Essai', q: 40 }], ventes: [], pertes: [], frais: [], avances: [], stk: { on: true, site: 'Ngayen Daour', q: 40 } } },
    appointments: { r1: { status: 'prevu', date: plus(2), time: '10:00', clientName: 'Personne Un', phone: '70 000 00 11', clientKey: '221700000011', plate: 'DK 0001 A', motif: 'vidange', remindSent: 5 } }, vehicles: {}, payments: {}, journal: {}, repairs: {}, accounts: {}, staff: {} }; };
  const run = (n, a, who) => R.SOFT_RUN[n](env, a, who || null), fait = async (T, who) => who ? R.teamDo(env, C, who, Object.assign(T, { who }), 'pid') : R.aiTaskDo(env, C, { l: {}, phoneId: 'pid' }, T);
  let T, r;

  vu('chaque outil a sa préparation, et chaque préparation son outil', R.SOFT_TOOLS.every(t => R.SOFT_RUN[t.name]) && Object.keys(R.SOFT_RUN).every(k => R.SOFT_TOOLS.some(t => t.name === k)) && R.SOFT_TOOLS.every(t => R.BOSS_TOOLS.indexOf(t) >= 0));
  vu('aucun outil en double', new Set(R.BOSS_TOOLS.map(t => t.name)).size === R.BOSS_TOOLS.length, R.BOSS_TOOLS.map(t => t.name).filter((x, i, l) => l.indexOf(x) !== i));
  /* Factures */
  zero(); T = await run('annuler_facture', { numero: 'v2026-00001' }); vu('facture : sans motif, il le demande', /MOTIF/.test(T.erreur), T);
  T = await run('annuler_facture', { numero: 'V2026-00001', motif: 'erreur de client' }); vu('facture : la fiche', T.kind === 'soft' && /Filtre × 2/.test(T.preview) && /erreur de client/.test(T.preview) && DB.sales.s1.status === 'validee', T);
  r = await fait(T); vu('facture : annulée, stock revenu, noté au journal', /^Fait/.test(r) && DB.sales.s1.status === 'annulee' && DB.sales.s1.cancelReason === 'erreur de client' && DB.products.p1.stock['Dépôt'] === 5 && Object.keys(DB.journal).length === 1, r + JSON.stringify(DB.sales.s1));
  zero(); T = await run('annuler_facture', { numero: 'V2026-00001', motif: 'erreur' }, elh); vu('facture auto : pas par le responsable agro', /pas de Saloum Agro/.test(T.impossible), T);
  T = await run('annuler_facture', { numero: 'FAC2026-00002', motif: 'client parti' }, elh); r = await fait(T, elh); vu('facture agro : par le responsable agro, à son nom', /^Fait/.test(r) && DB.sales.s2.status === 'annulee' && DB.sales.s2.cancelBy === elh.email, r);
  /* Dépenses */
  zero(); T = await run('annuler_depense', { montant: 2000, motif: 'notée deux fois' }); vu('dépense : deux du même montant, il demande laquelle', /plusieurs dépenses/.test(T.erreur) && /Bec de gaz/.test(T.erreur) && /Essence/.test(T.erreur), T);
  T = await run('annuler_depense', { montant: 2000, mots: 'gaz', motif: 'notée deux fois' }); r = await fait(T); vu('dépense : la bonne est annulée, l\'autre reste', /^Fait/.test(r) && DB.expenses.e1.status === 'annulee' && DB.expenses.e2.status === 'ok', r);
  zero(); T = await run('annuler_depense', { montant: 2000, motif: 'erreur' }, elh); vu('dépense : le responsable agro ne voit que l\'agro et les siennes', T.kind === 'soft' && T.payload.id === 'e1', T);
  T = await run('annuler_depense', { montant: 2000, mots: 'gaz' }); vu('dépense : motif demandé', /MOTIF/.test(T.erreur), T);
  /* Devis */
  zero(); T = await run('classer_devis', { numero: 'D2026-00001', action: 'annuler', motif: 'client ne veut plus' }); r = await fait(T); vu('devis annulé avec son motif', /^Fait/.test(r) && DB.quotes.q1.status === 'annule' && DB.quotes.q1.cancelReason === 'client ne veut plus', r);
  T = await run('classer_devis', { numero: 'D2026-00001', action: 'remettre_en_attente' }); r = await fait(T); vu('devis remis en attente', DB.quotes.q1.status === 'attente', r);
  T = await run('classer_devis', { numero: 'D2026-00002', action: 'remettre_en_attente' }); r = T.kind ? await fait(T) : ''; vu('devis relié à la vente d\'un autre : remis en attente et décroché', DB.quotes.q2.status === 'attente' && !DB.quotes.q2.saleNo, JSON.stringify(T) + r);
  T = await run('classer_devis', { numero: 'D2026-00003', action: 'remettre_en_attente' }); vu('devis vraiment vendu : annuler d\'abord la facture', /annule d'abord cette facture/.test(T.impossible), T);
  /* Commande fournisseur */
  zero(); T = await run('annuler_commande_fournisseur', { fournisseur: 'fournisseur un', motif: 'plus besoin' }); r = await fait(T); vu('commande annulée, ses lignes gardées', /^Fait/.test(r) && DB.suppliers.f1.orders['A2026-00001'].cancelled === true && DB.suppliers.f1.orders['A2026-00001'].closed === true && DB.suppliers.f1.orders['A2026-00001'].items.length === 1, r + JSON.stringify(DB.suppliers));
  zero(); DB.suppliers.f1.orders['A2026-00001'].items[0].got = 1; T = await run('annuler_commande_fournisseur', { fournisseur: 'Fournisseur Un', numero: '1', motif: 'plus besoin' }); vu('commande en partie reçue : refusé', /déjà reçue/.test(T.impossible), T);
  /* Versement */
  zero(); T = await run('confirmer_versement', { de: 'Agro' }, elh); vu('versement : seulement Mandiaye confirme', /Mandiaye/.test(T.impossible), T);
  T = await run('confirmer_versement', { de: 'Agro' }); r = await fait(T); vu('versement confirmé, la personne est prévenue', /^Fait/.test(r) && DB.echanges.v1.status === 'confirme' && DB.echanges.v1.paidAmount === 50000 && sent.length === 1 && sent[0][0] === '221700000001', r);
  /* Stock */
  zero(); T = await run('mouvement_stock', { produit: 'papaye', type: 'perte', quantite: 5, raison: 'pourri' }, elh); r = await fait(T, elh); vu('perte : le stock baisse avec la raison', /^Fait/.test(r) && DB.products.p2.stock['Ngayen Daour'] === 15 && Object.values(DB.stockMoves)[0].reason === 'Casse ou perte · Pourri ou abîmé', JSON.stringify(T) + r + JSON.stringify(DB.stockMoves));
  T = await run('mouvement_stock', { produit: 'Filtre', type: 'transfert', quantite: 2, vers: 'Ngayen' }); r = await fait(T); vu('transfert : sort d\'un lieu, entre dans l\'autre', DB.products.p1.stock['Dépôt'] === 1 && DB.products.p1.stock['Ngayen Daour'] === 2 && DB.products.p1.qty === 3, r + JSON.stringify(DB.products.p1));
  T = await run('mouvement_stock', { produit: 'Filtre', type: 'sortie', quantite: 9, lieu: 'Dépôt', raison: 'donné au garage' }); vu('jamais plus que le stock', /il n'y a que 1/.test(T.impossible), T);
  T = await run('mouvement_stock', { produit: 'Filtre', type: 'perte', quantite: 1 }, elh); vu('le responsable agro ne touche pas aux pièces auto', /aucun produit/.test(T.impossible), T);
  /* Cultures */
  zero(); T = await run('suivi_culture', { culture: 'oignon', action: 'etape_faite', etape: 'désherbage' }, elh); r = await fait(T, elh); vu('étape cochée', /^Fait/.test(r) && DB.cultures.c1.done.a0 && !DB.cultures.c1.done.a1, r + JSON.stringify(DB.cultures.c1));
  T = await run('suivi_culture', { culture: 'oignon', action: 'etape_faite' }); vu('sans la nommer : la prochaine étape', /Repiquage/.test(T.preview), T);
  T = await run('suivi_culture', { culture: 'oignon', action: 'travail', travail: 'Arrosage', detail: 'matin' }); await fait(T); vu('travail noté', DB.cultures.c1.works.length === 1 && DB.cultures.c1.works[0].cost === 0, DB.cultures.c1);
  T = await run('suivi_culture', { culture: 'oignon', action: 'recolte', quantite: 12, qualite: 'Extra' }); r = await fait(T); vu('récolte notée, le stock monte', DB.cultures.c1.harvests.length === 1 && DB.products.p2.stock['Ngayen Daour'] === 32, r);
  T = await run('suivi_culture', { culture: 'oignon', action: 'terminer' }); await fait(T); T = await run('suivi_culture', { culture: 'oignon', action: 'rouvrir' }); const fin = DB.cultures.c1.status; await fait(T); vu('terminée puis rouverte', fin === 'fin' && DB.cultures.c1.status === 'cours', fin);
  /* Chargements */
  zero(); T = await run('cloturer_chargement', { action: 'abandonner' }); vu('abandonner : motif demandé', /MOTIF/.test(T.erreur), T);
  T = await run('cloturer_chargement', { action: 'abandonner', motif: 'camion en panne' }); r = await fait(T); vu('abandonné : les sacs reviennent au stock', DB.cultures.l1.status === 'fini' && DB.cultures.l1.aband === true && DB.products.p2.stock['Ngayen Daour'] === 60 && DB.cultures.l1.stk.ab === 40, r);
  T = await run('cloturer_chargement', { action: 'rouvrir' }); r = await fait(T); vu('rouvert : ils ressortent', DB.cultures.l1.status === 'cours' && DB.products.p2.stock['Ngayen Daour'] === 20 && DB.cultures.l1.stk.q === 40, r);
  T = await run('cloturer_chargement', { action: 'terminer' }); vu('terminer : prévient de ce qui reste', /Il reste 40 chez les vendeurs/.test(T.preview), T); await fait(T); vu('terminé', DB.cultures.l1.status === 'fini' && !DB.cultures.l1.aband);
  /* Rendez-vous */
  zero(); T = await run('modifier_rendez_vous', { client: 'Personne Un', nouveau_jour: plus(4), nouvelle_heure: '9:30' }); r = await fait(T); vu('rendez-vous déplacé, le client est prévenu, le rappel repart', DB.appointments.r1.date === plus(4) && DB.appointments.r1.time === '09:30' && DB.appointments.r1.remindSent === 0 && sent.length === 1 && /déplacé/.test(sent[0][1]), r + JSON.stringify(sent));
  T = await run('modifier_rendez_vous', { client: '70 000 00 11', liste_attente: true }); r = await fait(T); vu('mis sur la liste d\'attente, rien n\'est envoyé', DB.appointments.r1.status === 'attente' && DB.appointments.r1.date === '' && sent.length === 1, r);
  zero(); T = await run('modifier_rendez_vous', { client: 'Personne Un', nouveau_jour: plus(4) }); DB.appointments.r1.time = '11:00'; r = await fait(T); vu('changé entre-temps : rien n\'est fait', /^Pas fait/.test(r) && DB.appointments.r1.date === plus(2), r);
  console.log('\n' + ok + ' bons, ' + ko + ' faux'); process.exit(ko ? 1 : 0);
})().catch(e => { console.log('ERREUR ' + (e && e.stack || e)); process.exit(1); });
