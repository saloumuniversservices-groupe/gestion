/* Essai du relais (v959, v960) : la capture d'un transfert Wave où un vendeur nous envoie son avance est de l'argent REÇU, jamais une dépense ;
   on peut écrire sous la photo, ou envoyer la photo puis l'expliquer dans un vocal (wolof ou français) ou un message.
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
src += '\nexport const __T = { aiTeamIn, aiBossIn, fsVal, toFs, lotWord, capFill, capLink, bossOrder, bossOrder2 };\n';
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'relais-')), 'relais.mjs'); fs.writeFileSync(tmp, src);
globalThis.fetch = async u => { throw new Error('appel vers l\'extérieur interdit pendant l\'essai : ' + String(u && u.url || u).slice(0, 80)); };

let ok = 0, ko = 0; const vu = (nom, cond, detail) => { if (cond) ok++; else ko++; console.log((cond ? 'OK   ' : 'FAUX ') + nom + (cond ? '' : ' → ' + String(detail == null ? '' : detail).slice(0, 900))); };
(async () => {
  const { __T: R } = await import(pathToFileURL(tmp).href);
  const DB = {}, CONV = {}, said = [], boss = [], agent = []; let lu = null, nid = 0, lent = 0, dit = '', agit = null;
  const lot = (id, day, q) => ({ kind: 'lot', status: 'cours', pid: 'p1', pname: 'MANIOC', unit: 'sac', q, day, dest: 'Dakar', at: Date.parse(day), vend: [{ id: 'v-' + id, name: 'Vendeur Essai', tel: '70 000 00 09', key: '221700000009', q, com: 1000, garde: true }], ventes: [], pertes: [], frais: [], avances: [] });
  const zero = () => { Object.keys(DB).forEach(k => delete DB[k]); Object.keys(CONV).forEach(k => delete CONV[k]); said.length = boss.length = agent.length = 0; lent = 0; agit = null; DB.cultures = { l1: lot('l1', '2026-12-09', 44), l2: lot('l2', '2026-12-17', 58) }; DB.payments = {}; DB.expenses = {}; DB.sales = {}; DB.journal = {}; };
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
    aiCall: async () => { if (lent) await new Promise(r => setTimeout(r, lent)); return { ok: true, j: { content: [{ type: 'tool_use', name: 'depense', input: J(lu) }] } }; },
    aiMedia: async (e, m) => m.type === 'audio' ? { heard: dit, lang: 'wo', blocks: [] } : ({ kind: 'photo', blocks: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: Buffer.from('image').toString('base64') } }] }),
    aiReply: async (e, p, n, t) => { said.push(t); return true; }, aiSend: async (e, p, n, t) => { said.push(t); return true; },
    aiConv: async (e, k) => J(CONV[k] || { chat: [], seen: [], pends: [] }), aiSave: async (e, k, c) => { CONV[k] = J(c); },
    aiTasks: async () => J(Object.assign({ l: {}, seq: 0, chat: [], seen: [] }, CONV._taches || {})), aiTaskNew: async (e, C, T) => { boss.push(T); const K = CONV._taches = CONV._taches || { l: {}, seq: 0, chat: [], seen: [] }; K.l = K.l || {}; K.seq = (K.seq || 0) + 1; K.l[K.seq] = Object.assign(J(T), { id: K.seq, at: Date.now(), status: 'attente' }); return K.seq; },
    /* Le faux assistant fait ce que dit « agit » avec les vrais outils, comme run() du relais. */
    aiBossAgent: async (e, C, txt, w, v, ch, dry, who) => { agent.push(txt); if (!agit) return 'D\'accord.'; const [name, a] = agit; R.capFill(C.cap, name, a); const T = name === 'noter_depense' ? await R.bossOrder(e, name, a) : await R.bossOrder2(e, name, a, null, who); R.capLink(C.cap, T, a); if (!T.kind) return T.erreur || T.impossible; if (who) { who.pend = T; who.pends = [T]; } else await X.aiTaskNew(e, C, T); return ''; },
    teamWho: async () => ({ email: 'essai@exemple.test', tel: '221700000001', name: 'Essai', hold: '', read: false, agro: true, atelier: false, full: false, tools: ['noter_depense', 'chargement_agro', 'retirer_en_attente'] })
  };
  const env = { CAP_PAUSE: 15, MEDIA: { put: async () => {}, get: async () => null, delete: async () => {} } }, C = { boss: '221700000005' };
  const moi = '221700000001', photo = t => ({ id: 'm' + (++nid), from: moi, type: 'image', media: 'x', text: t }), ecrit = t => ({ id: 'm' + (++nid), from: moi, type: 'text', text: t }), vocal = t => { dit = t; return { id: 'm' + (++nid), from: moi, type: 'audio', media: 'v', text: '' }; }, pends = () => (CONV['team-' + moi] || {}).pends || [];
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

  /* ===== La capture, puis un vocal ou un message (v960) ===== */
  /* 10. Le numéro du chargement dit avec des mots, en français et en wolof. */
  [['le deuxième chargement', 2], ['chargement numéro deux', 2], ['chargement ñaar', 2], ['chargement bu ñaareel bi', 2], ['ñaareel bi', 2], ['chargement bu njëkk bi', 1], ['numéro un', 1], ['le premier', 1], ['chargement bu mujj bi', -1], ['chargement ñett', 3], ['deuxième avance de vendeur essai aujourd\'hui', 0], ['avance de vendeur essai', 0], ['chargement ñaar fukk', 0], ['un vendeur a remis son argent', 0]].forEach(([t, n]) => vu('« ' + t + ' » → ' + n, R.lotWord(t) === n, R.lotWord(t)));
  /* 11. Photo sans rien écrire (deux chargements) : la question ; puis le vocal en wolof, nom mal entendu. */
  zero(); lu = recu(); await eq(photo('')); vu('photo seule : question, par écrit ou en vocal', /Pour quel chargement/.test(last()) && /en vocal/.test(last()) && !pends().length, last());
  await eq(vocal('Lii avance Vendeur Essay la, chargement bu ñaareel bi')); vu('vocal en wolof : la bonne fiche', pends().length === 1 && pends()[0].payload.lot === 'l2' && pends()[0].payload.m === 240000 && !agent.length && /17\/12\/2026 \(58 sacs\)/.test(last()), last());
  vu('la photo et le numéro du reçu sont sur la fiche', pends()[0] && pends()[0].payload.files.length === 1 && pends()[0].payload.ref === 'T_ESSAI0001', JSON.stringify(pends()));
  await eq(vocal('Chargement bu njëkk bi la, avance Vendeur Essai')); vu('il se corrige en vocal : une seule fiche, le bon chargement', pends().length === 1 && pends()[0].payload.lot === 'l1' && /remplace la fiche n° 1/.test(last()), last());
  await eq(ecrit('oui')); vu('« oui » : un paiement avec la photo, sur le bon chargement', Object.values(DB.payments).length === 1 && Object.values(DB.payments)[0].files.length === 1 && DB.cultures.l1.avances.length === 1 && !DB.cultures.l2.avances.length, JSON.stringify(DB.payments));
  agent.length = 0; await eq(ecrit('merci')); vu('après le « oui », la capture est oubliée', agent[0] === 'merci', agent[0]);
  /* 12. Réponse très courte à la question. */
  zero(); await eq(photo('')); await eq(vocal('Numéro deux.')); vu('réponse courte en vocal : « numéro deux »', pends().length === 1 && pends()[0].payload.lot === 'l2', last());
  zero(); await eq(photo('')); await eq(ecrit('numero 2')); vu('réponse courte écrite : « numero 2 »', pends().length === 1 && pends()[0].payload.lot === 'l2', last());
  /* 13. Le vocal arrive pendant que la photo se lit encore : il attend, une seule fiche, pas de question inutile. */
  zero(); lent = 250; { const p1 = eq(photo('')); await new Promise(r => setTimeout(r, 60)); const p2 = eq(vocal('Avance de Vendeur Essai, chargement numéro 2')); await Promise.all([p1, p2]); }
  vu('vocal envoyé tout de suite après : une seule réponse, la bonne fiche', said.length === 1 && pends().length === 1 && pends()[0].payload.lot === 'l2', said.join(' || '));
  /* 14. Vocal pas si simple (les frais) : à l'assistant, avec ce qui est lu et la liste des chargements. */
  zero(); await eq(photo('')); agit = ['chargement_agro', { action: 'argent', vendeur: 'Vendeur Essai', montant: 237625, moyen: 'wave', numero: 2 }]; await eq(vocal('Avance de Vendeur Essai, chargement numéro 2, mais les frais c\'est à lui de les payer'));
  vu('les frais sont à lui : l\'assistant décide, avec les faits', agent.length === 1 && /argent REÇU/.test(agent[0]) && /2\) MANIOC → Dakar du 17\/12\/2026 \(58 sacs\)/.test(agent[0]) && /ñaar = 2/.test(agent[0]), agent[0]);
  vu('… et la photo est jointe quand même', pends().length === 1 && pends()[0].payload.m === 237625 && !pends()[0].payload.fee && pends()[0].payload.files.length === 1 && pends()[0].payload.ref === 'T_ESSAI0001', JSON.stringify(pends()));
  /* 15. Lue comme une dépense (numéros pas lisibles), « non », puis le vocal dit que c'est une avance. */
  zero(); lu = recu({ sens: 'sorti', transfert: undefined }); await eq(photo('')); vu('numéros illisibles : une dépense est préparée', pends().length === 1 && pends()[0].kind === 'depense', last());
  await eq(ecrit('non')); vu('« non » : la photo est gardée, il peut l\'expliquer', !pends().length && /en vocal/.test(last()), last());
  agit = ['chargement_agro', { action: 'argent', vendeur: 'Vendeur Essai', montant: 240000, moyen: 'wave', numero: 2 }]; await eq(vocal('Du dépense, xaalis bu ñëw la, avance Vendeur Essai ci chargement ñaar'));
  vu('le vocal dit « argent reçu » : la bonne fiche, avec la photo', pends().length === 1 && pends()[0].kind === 'lot' && pends()[0].payload.files.length === 1 && pends()[0].payload.ref === 'T_ESSAI0001' && /argent REÇU/.test(agent[0]), JSON.stringify(pends()) + ' ' + agent[0]);
  /* 16. Un vrai reçu, puis un vocal qui dit à quoi il a servi : une seule fiche, avec les lignes et la photo. */
  zero(); lu = recu({ sens: 'sorti', transfert: undefined, montant: 7500, mode: 'especes', numero: 'F-77', fournisseur: 'Boutique Essai', lignes: [{ designation: 'Huile', quantite: 1, montant: 7500 }] }); await eq(photo(''));
  agit = ['noter_depense', { montant: 7500, categorie: 'carburant', activite: 'agro', moyen: 'especes', jour: '2026-12-22', detail: 'Huile pour la motopompe' }]; await eq(vocal('Diwlin bi ngir motopompe bi la'));
  vu('reçu expliqué en vocal : la fiche est remplacée, avec ses lignes et la photo', pends().length === 1 && pends()[0].kind === 'depense' && /motopompe/.test(pends()[0].payload.note) && (pends()[0].payload.lines || []).length === 1 && pends()[0].payload.ref === 'F-77' && pends()[0].payload.files.length === 1 && /remplace la fiche/.test(last()), JSON.stringify(pends()) + last());
  /* 17. Un vocal qui parle d'autre chose : la fiche de la photo ne bouge pas. */
  zero(); lu = recu({ sens: 'sorti', transfert: undefined, montant: 7500, mode: 'especes', numero: 'F-78' }); await eq(photo('')); await eq(vocal('Combien de papayes en stock ?')); vu('autre question : réponse normale, la fiche reste', agent.length === 1 && pends().length === 1 && pends()[0].kind === 'depense', last());
  /* 18. Personne inconnue, rien d'écrit : une question simple, sans attendre l'assistant. */
  zero(); lu = recu({ transfert: Object.assign(recu().transfert, { expediteur: 'Personne X', expediteur_tel: '70 000 00 08' }) }); await eq(photo('')); vu('personne inconnue : « C\'est pour quoi ? »', !agent.length && /C'est pour quoi/.test(last()) && /wolof/.test(last()), last());
  await eq(vocal('Avance de Vendeur Essai pour le chargement numéro 1')); vu('… puis le vocal suffit', pends().length === 1 && pends()[0].payload.lot === 'l1', last());
  /* 19. Mandiaye : la même chose. */
  const mb = (type, t) => { if (type === 'audio') dit = t; return { id: 'b' + (++nid), from: C.boss, type, media: type === 'text' ? '' : 'x', text: type === 'audio' ? '' : t }; }, bo = x => R.aiBossIn(env, x, 'pid', C), T1 = () => Object.values((CONV._taches || {}).l || {});
  zero(); lu = recu(); await bo(mb('image', '')); vu('Mandiaye, photo seule : question', /Pour quel chargement/.test(last()) && !boss.length, last());
  await bo(mb('audio', 'Avance Vendeur Essai, chargement ñaar')); vu('Mandiaye, puis le vocal : la bonne fiche, montrée tout de suite', boss.length === 1 && boss[0].payload.lot === 'l2' && boss[0].payload.files.length === 1 && T1()[0].shown === true && /240.000 F/.test(last()), JSON.stringify(boss) + last());
  zero(); lu = recu({ sens: 'sorti', transfert: undefined }); await bo(mb('image', '')); vu('Mandiaye, numéros illisibles : dépense', T1().length === 1 && T1()[0].kind === 'depense', last());
  agit = ['chargement_agro', { action: 'argent', vendeur: 'Vendeur Essai', montant: 240000, moyen: 'wave', numero: 2 }]; await bo(mb('audio', 'Non ce n\'est pas une dépense, c\'est l\'avance de Vendeur Essai, chargement numéro 2'));
  vu('Mandiaye, le vocal corrige : l\'ancienne fiche est retirée', T1().length === 2 && T1()[0].status === 'annulee' && T1()[1].kind === 'lot' && T1()[1].status === 'attente' && T1()[1].payload.files.length === 1, JSON.stringify(T1()));
  console.log('\n' + ok + ' bons, ' + ko + ' faux'); process.exit(ko ? 1 : 0);
})().catch(e => { console.log('ERREUR ' + (e && e.stack || e)); process.exit(1); });
