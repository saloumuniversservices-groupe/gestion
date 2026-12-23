/* Essai du relais (v959) : la capture d'un transfert Wave où un vendeur nous envoie son avance est de l'argent REÇU, jamais une dépense.
   Tout le relais est chargé avec une fausse base, un faux WhatsApp et un faux Claude : rien n'est lu ni envoyé nulle part.
   Lancer : node outils/essai-recu.js outils/saloum-envoi.js */
const fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url');
let src = fs.readFileSync(process.argv[2], 'utf8');
/* Chaque outil qui sort du relais est remplacé par le sien dans globalThis.X (faux). */
['saToken', 'fsQuery', 'fsQueryIn', 'fsGet', 'fsCommitTx', 'fsTx', 'fsGetTx', 'aiCall', 'aiMedia', 'aiReply', 'aiSend', 'aiConv', 'aiSave', 'aiDown', 'teamWho', 'recuCats', 'autoFromBoss', 'aiTaskNew', 'aiBossAgent', 'aiTasks'].forEach(n => {
  const re = new RegExp('(^|\\n)((?:async )?function )' + n + '\\(');
  if (re.test(src)) src = src.replace(re, '$1$2' + n + '__vrai(') + '\nfunction ' + n + '(...a) { return globalThis.X.' + n + '(...a); }\n';
  else { const r2 = new RegExp('(^|\\n)const ' + n + ' = '); if (!r2.test(src)) throw new Error('outil introuvable dans le relais : ' + n); src = src.replace(r2, '$1const ' + n + '__vrai = ') + '\nfunction ' + n + '(...a) { return globalThis.X.' + n + '(...a); }\n'; }
});
src += '\nexport const __T = { aiTeamIn, aiBossIn, fsVal, toFs };\n';
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'relais-')), 'relais.mjs'); fs.writeFileSync(tmp, src);
globalThis.fetch = async u => { throw new Error('appel vers l\'extérieur interdit pendant l\'essai : ' + String(u && u.url || u).slice(0, 80)); };

let ok = 0, ko = 0; const vu = (nom, cond, detail) => { if (cond) ok++; else ko++; console.log((cond ? 'OK   ' : 'FAUX ') + nom + (cond ? '' : ' → ' + String(detail == null ? '' : detail).slice(0, 900))); };
(async () => {
  const { __T: R } = await import(pathToFileURL(tmp).href);
  const DB = {}, CONV = {}, said = [], boss = [], agent = []; let lu = null, nid = 0;
  const lot = (id, day, q) => ({ kind: 'lot', status: 'cours', pid: 'p1', pname: 'MANIOC', unit: 'sac', q, day, dest: 'Dakar', at: Date.parse(day), vend: [{ id: 'v-' + id, name: 'Vendeur Essai', tel: '70 000 00 09', key: '221700000009', q, com: 1000, garde: true }], ventes: [], pertes: [], frais: [], avances: [] });
  const zero = () => { Object.keys(DB).forEach(k => delete DB[k]); Object.keys(CONV).forEach(k => delete CONV[k]); said.length = boss.length = agent.length = 0; DB.cultures = { l1: lot('l1', '2026-12-09', 44), l2: lot('l2', '2026-12-17', 58) }; DB.payments = {}; DB.expenses = {}; DB.sales = {}; DB.journal = {}; };
  const J = x => JSON.parse(JSON.stringify(x)), at = p => { const i = p.indexOf('/documents/'), [c, d] = (i >= 0 ? p.slice(i + 11) : p).split('/'); return [c, d]; };
  const X = globalThis.X = {
    saToken: async () => 'jeton', aiDown: async () => false, recuCats: async () => [], autoFromBoss: async () => false,
    fsQuery: async (tok, c, f, w) => Object.entries(DB[c] || {}).filter(([, d]) => !w || d[w[0]] === w[1]).map(([id, d]) => Object.assign(J(d), { id })),
    fsQueryIn: async (tok, c, f, k, l) => Object.entries(DB[c] || {}).filter(([, d]) => l.indexOf(d[k]) >= 0).map(([id, d]) => Object.assign(J(d), { id })),
    fsGet: async p => { const [c, d] = at(p), x = (DB[c] || {})[decodeURIComponent(d || '')]; return x ? R.toFs(x).mapValue.fields : null; },
    fsTx: async () => 'tx', fsGetTx: async (tok, p) => X.fsGet(p),
    fsCommitTx: async (tok, tx, W) => { for (const w of W) {
      if (w.update) { const [c, d] = at(w.update.name), o = {}; Object.keys(w.update.fields || {}).forEach(k => { o[k] = R.fsVal(w.update.fields[k]); }); DB[c] = DB[c] || {}; DB[c][d] = Object.assign(w.updateMask ? DB[c][d] || {} : {}, o); }
      if (w.transform) { const [c, d] = at(w.transform.document); w.transform.fieldTransforms.forEach(t => { if (t.appendMissingElements) { DB[c] = DB[c] || {}; const x = DB[c][d] = DB[c][d] || {}; x[t.fieldPath] = (x[t.fieldPath] || []).concat(t.appendMissingElements.values.map(R.fsVal)); } }); } } return true; },
    aiCall: async () => ({ ok: true, j: { content: [{ type: 'tool_use', name: 'depense', input: J(lu) }] } }),
    aiMedia: async () => ({ kind: 'photo', blocks: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: Buffer.from('image').toString('base64') } }] }),
    aiReply: async (e, p, n, t) => { said.push(t); return true; }, aiSend: async (e, p, n, t) => { said.push(t); return true; },
    aiConv: async (e, k) => J(CONV[k] || { chat: [], seen: [], pends: [] }), aiSave: async (e, k, c) => { CONV[k] = J(c); },
    aiTasks: async () => J(Object.assign({ l: {}, seq: 0, chat: [], seen: [] }, CONV._taches || {})), aiTaskNew: async (e, C, T) => { boss.push(T); return 1; },
    aiBossAgent: async (e, C, txt) => { agent.push(txt); return 'D\'accord.'; },
    teamWho: async () => ({ email: 'essai@exemple.test', tel: '221700000001', name: 'Essai', hold: '', read: false, agro: true, atelier: false, full: false, tools: ['noter_depense', 'chargement_agro', 'retirer_en_attente'] })
  };
  const env = { MEDIA: { put: async () => {}, get: async () => null, delete: async () => {} } }, C = { boss: '221700000005' };
  const moi = '221700000001', photo = t => ({ id: 'm' + (++nid), from: moi, type: 'image', media: 'x', text: t }), ecrit = t => ({ id: 'm' + (++nid), from: moi, type: 'text', text: t });
  const eq = m => R.aiTeamIn(env, m, 'pid', C, moi, { staff: 'essai@exemple.test', name: 'Essai', n: moi }), last = () => said[said.length - 1] || '';
  const recu = o => Object.assign({ lisible: true, montant: 240000, date: '2026-12-22', categorie: 'autres', activite: 'agro', mode: 'wave', detail: 'Transfert Wave', fournisseur: '', numero: 'T_ESSAI0001', heure: '16:09', sens: 'recu', sur: true,
    transfert: { expediteur: 'Vendeur E', expediteur_tel: '70 000 00 09', destinataire: 'Entreprise', destinataire_tel: '76 628 96 24', envoye: 240000, recu: 237625, frais: 2375 }, lignes: [] }, o || {});

  /* 1. La capture avec « chargement numéro 2, avance … » écrit avec des fautes. */
  zero(); lu = recu(); await eq(photo('Cetseman nimero 2 avans vendeur essai'));
  vu('argent reçu, pas une dépense', /argent reçu, pas une dépense/.test(last()) && !/Dépense :/.test(last()), last());
  vu('le bon chargement (n° 2 = 17/12, 58 sacs)', /17\/12\/2026 \(58 sacs\)/.test(last()), last());
  vu('somme envoyée, frais et somme arrivée', /remet 240.000 F en Wave/.test(last()) && /2.375 F/.test(last()) && /237.625 F sont arrivés/.test(last()), last());
  vu('rien d\'écrit avant le « oui »', !Object.keys(DB.payments).length && !Object.keys(DB.expenses).length);
  vu('ce qu\'il a écrit reste dans la discussion', (CONV['team-' + moi].chat || []).some(x => /Cetseman nimero 2/.test(x.text)));
  /* la même capture renvoyée avant le « oui » : pas une 2e fiche */
  await eq(photo('Cetseman nimero 2 avans vendeur essai')); vu('renvoyée avant le « oui » : une seule fiche', (CONV['team-' + moi].pends || []).length === 1 && /attend déjà/.test(last()), last());
  /* 2. « oui » */
  await eq(ecrit('oui')); const P = Object.values(DB.payments), E = Object.values(DB.expenses);
  vu('« oui » : fait', /^Fait/.test(last()), last());
  vu('un seul paiement de 240 000 F, une avance, avec le numéro du reçu et la photo', P.length === 1 && P[0].amount === 240000 && P[0].avance === true && P[0].mode === 'wave' && P[0].act === 'agro' && P[0].ref === 'T_ESSAI0001' && (P[0].files || []).length === 1, JSON.stringify(P));
  vu('frais Wave : une dépense de 2 375 F (banque), reliée au chargement', E.length === 1 && E[0].amount === 2375 && E[0].cat === 'banque' && E[0].lot === 'l2' && E[0].mode === 'wave', JSON.stringify(E));
  vu('avance gardée dans le chargement n° 2 seulement', DB.cultures.l2.avances.length === 1 && DB.cultures.l2.avances[0].m === 240000 && !DB.cultures.l1.avances.length, JSON.stringify(DB.cultures));
  vu('plus rien en attente', !(CONV['team-' + moi].pends || []).length);
  /* 3. La même capture après : jamais deux fois. */
  await eq(photo('avance vendeur essai numero 2')); vu('déjà enregistrée : refusée', /déjà enregistré/.test(last()) && Object.keys(DB.payments).length === 1 && !(CONV['team-' + moi].pends || []).length, last());
  /* 4. Sans dire le chargement : une question avec la liste. */
  zero(); await eq(photo('avance vendeur essai')); vu('chargement pas dit : question avec la liste numérotée', /1\) MANIOC → Dakar du 09\/12\/2026 \(44 sacs\)/.test(last()) && /2\) MANIOC → Dakar du 17\/12\/2026 \(58 sacs\)/.test(last()) && !(CONV['team-' + moi].pends || []).length, last());
  /* 5. Sans rien écrire : reconnu par le numéro qui envoie ; par la date ou le nombre de sacs. */
  zero(); await eq(photo('le chargement de 44 sacs')); vu('vendeur reconnu par son numéro, chargement par ses sacs', /09\/12\/2026 \(44 sacs\)/.test(last()), last());
  zero(); await eq(photo('avance vendeur essai chargement du 17/12')); vu('chargement par sa date', /17\/12\/2026 \(58 sacs\)/.test(last()), last());
  /* 6. Déjà noté comme une dépense : on le dit. */
  zero(); DB.expenses.e1 = { amount: 240000, ref: 'T_ESSAI0001', status: 'ok', byName: 'Essai', date: '2026-12-22' }; await eq(photo('avance vendeur essai numero 2')); vu('la même capture déjà en dépense : prévenu', /aussi noté comme une DÉPENSE de 240.000 F/.test(last()), last());
  /* 7. Quelqu'un d'autre qui paie : l'assistant reçoit les faits, sans dépense. */
  zero(); lu = recu({ transfert: Object.assign(recu().transfert, { expediteur: 'Client X', expediteur_tel: '70 000 00 08' }) }); await eq(photo('il a payé sa facture')); vu('autre personne : à l\'assistant, avec les faits', agent.length === 1 && /argent REÇU, pas une dépense/.test(agent[0]) && /jamais noter_depense/.test(agent[0]) && /il a payé sa facture/.test(agent[0]), agent[0] || last());
  /* 8. Ce que nous envoyons reste une dépense, comme avant. */
  zero(); lu = recu({ sens: 'sorti', transfert: { expediteur: 'Entreprise', expediteur_tel: '76 628 96 24', destinataire: 'Ouvrier', destinataire_tel: '70 000 00 08', envoye: 5050, recu: 5000, frais: 50 }, montant: 5050 }); await eq(photo('payé le journalier')); vu('argent envoyé : dépense comme avant', /Dépense : 5.050 F/.test(last()), last());
  zero(); lu = recu({ sens: 'sorti', transfert: undefined, montant: 2500, mode: 'especes', numero: '12' }); await eq(photo('')); vu('ticket ordinaire : dépense comme avant', /Dépense : 2.500 F/.test(last()), last());
  /* 9. Mandiaye */
  zero(); lu = recu(); await R.aiBossIn(env, { id: 'b1', from: C.boss, type: 'image', media: 'x', text: 'avance vendeur essai chargement n° 2' }, 'pid', C); vu('Mandiaye : argent reçu, pas une dépense', boss.length === 1 && boss[0].kind === 'lot' && boss[0].payload.action === 'argent' && boss[0].payload.lot === 'l2' && boss[0].payload.m === 240000, JSON.stringify(boss) + ' ' + last());
  zero(); lu = recu({ sens: 'sorti', transfert: undefined, montant: 2500, mode: 'especes', numero: '12' }); await R.aiBossIn(env, { id: 'b2', from: C.boss, type: 'image', media: 'x', text: '' }, 'pid', C); vu('Mandiaye : ticket ordinaire, dépense comme avant', boss.length === 1 && boss[0].kind === 'depense' && boss[0].payload.amount === 2500, JSON.stringify(boss) + ' ' + last());
  console.log('\n' + ok + ' bons, ' + ko + ' faux'); process.exit(ko ? 1 : 0);
})().catch(e => { console.log('ERREUR ' + (e && e.stack || e)); process.exit(1); });
