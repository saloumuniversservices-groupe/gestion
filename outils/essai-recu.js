/* Essai du relais (v959, v960, v966, v967) : la capture d'un transfert Wave où un vendeur nous envoie son avance est de l'argent REÇU, jamais une dépense ;
   on peut écrire sous la photo, ou envoyer la photo puis l'expliquer dans un vocal (wolof ou français) ou un message.
   Et (v966) une conversation pas finie : la réponse à une question de l'assistant est toujours lue avec la demande de départ.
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
src += '\nexport const __T = { aiTeamIn, aiBossIn, fsVal, toFs, lotWord, capFill, capLink, bossOrder, bossOrder2, EAU_BY, eauOrdre, aiBossAgent1, eauBridge, recuVente, recuVenteDit };\n';
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'relais-')), 'relais.mjs'); fs.writeFileSync(tmp, src);
/* Une écriture directe dans la base (« :commit ») va dans la fausse base ; tout autre appel est interdit. */
globalThis.fetch = async (u, o) => { if (/^https:\/\/firestore\.googleapis\.com\/.*:commit$/.test(String(u))) { await globalThis.X.fsCommitTx('', '', JSON.parse(o.body).writes || []); return new Response('{}', { status: 200 }); } throw new Error('appel vers l\'extérieur interdit pendant l\'essai : ' + String(u && u.url || u).slice(0, 80)); };

let ok = 0, ko = 0; const vu = (nom, cond, detail) => { if (cond) ok++; else ko++; console.log((cond ? 'OK   ' : 'FAUX ') + nom + (cond ? '' : ' → ' + String(detail == null ? '' : detail).slice(0, 900))); };
(async () => {
  const { __T: R } = await import(pathToFileURL(tmp).href);
  const DB = {}, CONV = {}, said = [], boss = [], agent = []; let lu = null, nid = 0, lent = 0, dit = '', agit = null, dis = '', lentA = 0, asks = [], chats = [], pic = '';
  const lot = (id, day, q) => ({ kind: 'lot', status: 'cours', pid: 'p1', pname: 'MANIOC', unit: 'sac', q, day, dest: 'Dakar', at: Date.parse(day), vend: [{ id: 'v-' + id, name: 'Vendeur Essai', tel: '70 000 00 09', key: '221700000009', q, com: 1000, garde: true }], ventes: [], pertes: [], frais: [], avances: [] });
  const zero = () => { Object.keys(DB).forEach(k => delete DB[k]); Object.keys(CONV).forEach(k => delete CONV[k]); said.length = boss.length = agent.length = 0; lent = 0; agit = null; dis = ''; lentA = 0; asks.length = chats.length = 0; DB.prive = {}; DB.cultures = { l1: lot('l1', '2026-12-09', 44), l2: lot('l2', '2026-12-17', 58) }; DB.payments = {}; DB.expenses = {}; DB.sales = {}; DB.journal = {}; };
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
    aiCall: async (e, b) => { if (lent) await new Promise(r => setTimeout(r, lent)); if (!b.tools) return { ok: true, j: { content: [{ type: 'text', text: pic }] } }; if (b.tools[0].name !== 'depense') return { ok: true, j: { content: [{ type: 'tool_use', name: b.tools[0].name, input: { action: 'donnees' } }] } }; return { ok: true, j: { content: [{ type: 'tool_use', name: 'depense', input: J(lu) }] } }; },
    aiMedia: async (e, m) => m.type === 'audio' ? { heard: dit, lang: 'wo', blocks: [] } : ({ kind: 'photo', blocks: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: Buffer.from('image').toString('base64') } }] }),
    aiReply: async (e, p, n, t) => { said.push(t); return true; }, aiSend: async (e, p, n, t) => { said.push(t); return true; },
    aiConv: async (e, k) => J(CONV[k] || { chat: [], seen: [], pends: [] }), aiSave: async (e, k, c) => { CONV[k] = J(c); },
    aiTasks: async () => J(Object.assign({ l: {}, seq: 0, chat: [], seen: [] }, CONV._taches || {})), aiTaskNew: async (e, C, T) => { boss.push(T); const K = CONV._taches = CONV._taches || { l: {}, seq: 0, chat: [], seen: [] }; K.l = K.l || {}; K.seq = (K.seq || 0) + 1; K.l[K.seq] = Object.assign(J(T), { id: K.seq, at: Date.now(), status: 'attente' }); return K.seq; },
    /* Le faux assistant fait ce que dit « agit » avec les vrais outils, comme run() du relais. */
    aiBossAgent: async (e, C, txt, w, v, ch, dry, who) => { agent.push(txt); asks.push(C.ask || null); chats.push(J(ch || [])); if (lentA) await new Promise(r => setTimeout(r, lentA)); if (!agit) return dis || 'D\'accord.'; const [name, a] = agit; R.capFill(C.cap, name, a); const T = name === 'noter_depense' ? await R.bossOrder(e, name, a) : await R.bossOrder2(e, name, a, null, who); R.capLink(C.cap, T, a); if (!T.kind) return T.erreur || T.impossible; if (who) { who.pend = T; who.pends = [T]; } else await X.aiTaskNew(e, C, T); return ''; },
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
  /* ===== Une conversation pas finie (v966) : la réponse à la question de l'assistant n'est jamais prise pour autre chose ===== */
  const TC = { staff: 'essai@exemple.test', name: 'Cheikh Essai', n: R.EAU_BY }, ec = m => R.aiTeamIn(env, m, 'pid', C, R.EAU_BY, TC), pc = () => (CONV['team-' + R.EAU_BY] || {}).pends || [], cc = () => CONV['team-' + R.EAU_BY] || {};
  const Q1 = 'Je n\'ai pas de fiche « Baba Essai ». J\'ai trouvé Maitre Babacar Essai et Babacar Essai X5. Est-ce l\'un d\'eux ? Sinon, donnez-moi son numéro.', V1 = 'Vente de papaya client baba Essai paiement espèces 5 000f vendu par moi même.';
  const dep = ['noter_depense', { montant: 2000, categorie: 'autres', activite: 'agro', moyen: 'especes', jour: '2026-12-23', detail: 'Bec de gaz essai' }], eau = () => { DB.prive = { r1: { t: 'eau', k: 'robinet', name: 'Omar Essai', idx0: 100 }, r2: { t: 'eau', k: 'robinet', name: 'Aly Essai', phone: '221700000006', idx0: 0 } }; };
  /* 20. La capture du 23/12/2026, 19 h 36. */
  zero(); eau(); dis = Q1; await ec(ecrit(V1)); vu('la question est posée et gardée', last() === Q1 && cc().ask && cc().ask.src[0] === V1 && cc().ask.yn === true, JSON.stringify(cc().ask));
  agit = dep; await ec(ecrit('+221 70 000 00 07\nNouveau client')); vu('« numéro + Nouveau client » : à l\'assistant, avec toute la demande', agent.length === 2 && /Nouveau client/.test(agent[1]) && asks[1] && asks[1].src[0] === V1 && asks[1].q === Q1 && !/relevé Moussa Diop/.test(said.join(' ')), last());
  vu('… la fiche est prête, la question est finie', pc().length === 1 && /À faire \(n° 1\)/.test(last()) && !cc().ask, JSON.stringify(cc().ask));
  zero(); eau(); await ec(ecrit('+221 70 000 00 07 nouveau client')); vu('même sans question en attente, « nouveau client » n\'est pas un relevé d\'eau', agent.length === 1, last());
  /* 21. Deux questions de suite : tout ce qu'il a dit est gardé. */
  zero(); dis = Q1; await ec(ecrit(V1)); dis = 'D\'accord. C\'est payé en espèces ou en Wave ?'; await ec(ecrit('nouveau client')); dis = ''; await ec(ecrit('espèces')); vu('trois messages, une seule demande', asks[2] && asks[2].src.length === 2 && asks[2].src[0] === V1 && asks[2].src[1] === 'nouveau client', JSON.stringify(asks[2]));
  await ec(ecrit('Combien de papayes en stock ?')); vu('demande finie : la suivante repart à neuf', asks[3] === null, JSON.stringify(asks[3]));
  /* 22. « oui » à la question, avec une autre fiche qui attend. */
  zero(); agit = dep; await ec(ecrit('dépense 2000 bec de gaz')); agit = null; dis = 'C\'est bien Babacar Essai X5 ?'; await ec(ecrit('vente papaya 5000 babacar')); dis = ''; await ec(ecrit('oui'));
  vu('« oui » répond à la question, l\'autre fiche n\'est pas enregistrée', agent.length === 3 && agent[2] === 'oui' && asks[2] && !Object.keys(DB.expenses).length && pc().length === 1, last());
  dis = 'C\'est bien Babacar Essai X5 ?'; await ec(ecrit('la vente de babacar')); await ec(ecrit('oui 1')); vu('« oui 1 » enregistre bien la fiche n° 1', Object.keys(DB.expenses).length === 1 && !pc().length && /^Fait/.test(last()), last());
  zero(); agit = dep; await ec(ecrit('dépense 2000 bec de gaz')); await ec(ecrit('oui')); vu('fiche toute seule : « oui » l\'enregistre comme avant', Object.keys(DB.expenses).length === 1 && /^Fait/.test(last()), last());
  zero(); dis = Q1; await ec(ecrit(V1)); lu = recu({ sens: 'sorti', transfert: undefined, montant: 7500, mode: 'especes', numero: 'F-90' }); await ec(photo('')); await ec(ecrit('oui')); vu('un reçu envoyé après la question : « oui » est pour le reçu', Object.values(DB.expenses).length === 1 && Object.values(DB.expenses)[0].amount === 7500 && !!cc().ask, last());
  /* 23. Les relevés d'eau marchent toujours, et se suivent aussi. */
  zero(); eau(); await ec(ecrit('relevé Omar Essai 280')); vu('relevé d\'eau : la fiche', !agent.length && pc().length === 1 && pc()[0].kind === 'eaurel' && /Omar Essai/.test(last()), last());
  zero(); eau(); await ec(vocal('Relevé Omar Essai 280')); vu('relevé d\'eau en vocal : pareil', !agent.length && pc().length === 1 && pc()[0].kind === 'eaurel', last());
  zero(); eau(); dis = Q1; await ec(ecrit(V1)); await ec(ecrit('relevé Omar Essai 280')); vu('relevé au milieu d\'une vente : la fiche, et la vente attend toujours', agent.length === 1 && pc().length === 1 && !!cc().ask, last());
  zero(); eau(); await ec(ecrit('relevé Omar Essai')); const q0 = last(); await ec(ecrit('280')); vu('« relevé Omar » puis « 280 » : la fiche', /Omar Essai/.test(q0) && !agent.length && pc().length === 1 && pc()[0].payload.rid === 'r1', q0 + ' || ' + last());
  zero(); eau(); await ec(ecrit('relevé 12')); await ec(ecrit('Modou Essai')); vu('« relevé 12 » puis le nom : le nouveau client', !agent.length && pc().length === 1 && pc()[0].rob && pc()[0].rob.name === 'Modou Essai', last());
  await ec(ecrit('70 000 00 07')); vu('… puis son numéro tout seul : une seule fiche, avec le numéro', !agent.length && pc().length === 1 && /700000007$/.test(pc()[0].rob.phone), JSON.stringify(pc()));
  zero(); eau(); await ec(ecrit('relevé 12')); await ec(ecrit('merci')); vu('« merci » n\'est pas un nom', agent[0] === 'merci', last());
  zero(); eau(); await ec(ecrit('Envoie le relevé de Moussa Essai')); await ec(ecrit('relevé Moussa Essai')); await ec(ecrit('relevé de compte Omar Essai')); vu('relevé de compte d\'un client : à l\'assistant', agent.length === 3 && !pc().length, last());
  vu('« compteur 120000 » en réponse à une question sur un véhicule : pas un robinet', !R.eauOrdre([{ name: 'Omar Essai' }], 'compteur 120000', false, true) && !R.eauOrdre([{ name: 'Omar Essai' }], 'compteur 120000 km', false, false));
  vu('photo : la légende doit être le nom du client du robinet', R.eauOrdre([{ name: 'Omar Essai' }], 'Omar Essai 280 m3', true, false) && !R.eauOrdre([{ name: 'Omar Essai' }], 'avance Omar Essai 240000', true, false));
  /* 24. Deux messages envoyés à la suite : le 2e attend le 1er et connaît sa réponse. */
  zero(); dis = 'Quel est son numéro ?'; lentA = 120; { const p1 = ec(ecrit('vente papaya 5000 baba essai')); await new Promise(r => setTimeout(r, 40)); const p2 = ec(ecrit('nouveau client')); await Promise.all([p1, p2]); }
  vu('deux messages à la suite : lus l\'un après l\'autre', agent.length === 2 && asks[1] && /baba essai/.test(asks[1].src[0]) && chats[1].some(x => /Quel est son numéro/.test(x.text)) && (cc().chat || []).filter(x => x.r === 'M').length === 2, JSON.stringify(cc()));
  /* 25. Une photo en réponse à la question. */
  zero(); dis = 'Quel est son numéro ?'; await ec(ecrit('vente papaya 5000 baba essai')); dis = ''; lu = { lisible: false, montant: 0, sur: false }; pic = 'Contact : Baba Essai, 70 000 00 07'; await ec(photo('')); vu('photo du contact : lue, puis à l\'assistant', agent.length === 2 && /70 000 00 07/.test(agent[1]) && !!asks[1], agent[1] || last());
  zero(); await ec(photo('')); vu('photo sans question en attente : comme avant', !agent.length && /Je n'y vois pas de reçu/.test(last()), last()); lu = recu();
  /* 26. Mandiaye : la même chose. */
  zero(); agit = dep; await bo(mb('text', 'dépense 2000 bec de gaz')); vu('Mandiaye : la fiche attend', T1().length === 1 && T1()[0].status === 'attente', JSON.stringify(T1()));
  agit = null; dis = 'Combien de pièces, et pour quel client ?'; CONV._taches.bossIn = Date.now(); await bo(mb('text', 'vends des plaquettes f30')); dis = 'D\'accord. C\'est bien Moussa Essai ?'; const nA = agent.length; await bo(mb('text', '1 pièce, client moussa essai')); vu('Mandiaye : « 1 pièce » ne corrige pas la tâche 1', agent.length === nA + 1 && !!asks[nA] && T1()[0].preview.indexOf('moussa') < 0, last());
  dis = ''; await bo(mb('text', 'oui')); vu('Mandiaye : « oui » répond à la question', agent[agent.length - 1] === 'oui' && T1()[0].status === 'attente' && !Object.keys(DB.expenses).length && asks[asks.length - 1].src.length === 2, JSON.stringify(asks[asks.length - 1]) + last());
  /* ===== Le papier de ventes d'un vendeur n'est jamais une dépense (v967, captures du 24/12/2026) ===== */
  const PX = [[19000, 1], [16000, 2], [14000, 12], [13500, 4], [13000, 6], [12000, 10], [10000, 17], [9000, 6]], papier = o => Object.assign({ lisible: true, nature: 'ventes', montant: 695000, date: '', categorie: 'autres', activite: 'agro', mode: '', detail: '58 sacs à prix différents', fournisseur: '', numero: '', heure: '', sens: 'sorti', sur: false, lignes: PX.map(([p, q]) => ({ designation: p + ' x ' + q, quantite: q, unite: 'sac', pu: p, montant: p * q })) }, o || {});
  const LV = PX.map(([p, q]) => ({ quantite: q, prix: p })), v2 = (id, day, q, nom, tel) => { const L = lot(id, day, q); L.vend[0] = Object.assign(L.vend[0], { id: 'v-' + id, name: nom, tel, key: '221' + tel.replace(/ /g, '') }); return L; };
  const vente = () => pends()[0] && pends()[0].kind === 'lot' && pends()[0].payload.action === 'vendu' && pends()[0].payload.lignes.length === 8 && pends()[0].payload.lignes.reduce((t, l) => t + l.q * l.px, 0) === 695000;
  /* 29. La photo toute seule : un seul vendeur, un seul chargement où il reste 58 sacs. */
  zero(); DB.cultures.l2.avances = [{ id: 'a1', v: 'v-l2', m: 504600, used: 0, mode: 'wave', d: '2026-12-18' }]; lu = papier(); await eq(photo(''));
  vu('papier de ventes : pas une dépense, la vente du bon chargement', vente() && pends().length === 1 && pends()[0].payload.lot === 'l2' && /papier de ventes, pas une dépense/.test(last()) && !/Dépense :/.test(last()) && !agent.length, last());
  vu('le vendeur trouvé par le nombre de sacs est à vérifier', /Vérifiez/.test(last()), last());
  vu('la fiche dit les avances et ce qui reste vraiment', /à son nom : 637.000 F/.test(last()) && /− 504.600 F/.test(last()) && /encore vous remettre : 132.400 F/.test(last()), last());
  await eq(photo('')); vu('le même papier renvoyé : une seule fiche', pends().length === 1 && /attend déjà/.test(last()), last());
  await eq(vocal('Vente Vendeur Essai la, chargement du 17 décembre')); vu('puis le vocal : toujours une seule fiche, sans l\'assistant', vente() && pends().length === 1 && pends()[0].payload.lot === 'l2' && !agent.length && !/Vérifiez/.test(last()), last());
  /* 30. Un vocal long : l'assistant prépare la vente avec les lignes du papier, et la fiche de la photo est remplacée. */
  zero(); lu = papier(); await eq(photo('')); agit = ['chargement_agro', { action: 'vendu', vendeur: 'Vendeur Essai', numero: 2, lignes: LV }]; await eq(vocal('Waxal ne Vendeur Essai jaay na 58 sacs yi ci chargement bi mu yobbu, dafa jox xaalis bi ba noppi, sa commission mooy junni ci sac bu nekk'));
  vu('vocal long : une seule fiche, la vente', vente() && pends().length === 1 && /remplace la fiche/.test(last()), last()); vu('l\'assistant reçoit les lignes du papier', agent.length === 1 && /papier de VENTES/.test(agent[0]) && /"quantite":12,"prix":14000/.test(agent[0]) && /action vendu/.test(agent[0]), agent[0]);
  /* 31. Lu quand même comme une dépense (un nom d'article sur le papier) : le vocal la remplace. */
  zero(); lu = papier({ nature: 'depense', fournisseur: 'Boutique Essai', lignes: papier().lignes.map(l => Object.assign(l, { designation: 'Article ' + l.pu })) }); await eq(photo('')); vu('avec un magasin et des articles : dépense, comme avant', pends().length === 1 && pends()[0].kind === 'depense', last());
  agit = ['chargement_agro', { action: 'vendu', vendeur: 'Vendeur Essai', numero: 2, lignes: LV }]; await eq(vocal('Non, ce sont les ventes de Vendeur Essai, chargement numéro 2, pas une dépense')); vu('« oui » ne peut plus enregistrer les deux : la dépense est remplacée', vente() && pends().length === 1 && /"prix":14000/.test(agent[0]), JSON.stringify(pends().map(x => x.title)) + last());
  await eq(ecrit('non')); vu('« non » : plus rien en attente', !pends().length, last());
  /* 32. Plusieurs vendeurs : une question avec la liste, puis « numéro 2 » ou le nom. */
  const deux = () => { zero(); DB.cultures = { l1: v2('l1', '2026-12-09', 70, 'Awa Essai', '70 000 00 11'), l2: v2('l2', '2026-12-17', 90, 'Modou Exemple', '70 000 00 12') }; lu = papier(); };
  deux(); await eq(photo('')); vu('plusieurs vendeurs : question, rien de préparé', /quel vendeur/.test(last()) && /1\) Awa Essai/.test(last()) && /2\) Modou Exemple/.test(last()) && !pends().length, last());
  await eq(ecrit('numero 2')); vu('« numero 2 » : la vente de ce vendeur', vente() && pends()[0].payload.lot === 'l2' && !agent.length, last());
  deux(); await eq(photo('')); await eq(vocal('Awa Essay la')); vu('le nom dit en vocal : la vente de ce vendeur', vente() && pends()[0].payload.lot === 'l1' && !agent.length, last());
  deux(); await eq(photo('vente de Modou Exemple')); vu('le nom écrit sous la photo suffit', vente() && pends()[0].payload.lot === 'l2' && !/Vérifiez/.test(last()), last());
  deux(); await eq(photo('')); await eq(ecrit('merci')); vu('« merci » : pas la même question deux fois', agent[0].indexOf('merci') === 0 && !pends().length, last());
  /* 33. Il ne lui reste pas assez de sacs : on le dit, rien n'est préparé. */
  deux(); DB.cultures.l1.vend[0].q = 40; await eq(photo('ventes de Awa Essai')); vu('pas assez de sacs chez lui : refusé, avec la raison', !pends().length && /il ne reste que 40/.test(last()) && /pas une dépense/.test(last()), last());
  /* 34. « Oui » : la facture, pas de dépense ; ce qui est un achat reste une dépense. */
  zero(); lu = papier(); await eq(photo('')); await eq(ecrit('oui')); vu('« oui » : aucune dépense enregistrée', !Object.keys(DB.expenses).length, JSON.stringify(DB.expenses) + last());
  zero(); lu = papier(); await eq(photo('achat de sacs vides')); vu('écrit « achat » sous la photo : une dépense', pends().length === 1 && pends()[0].kind === 'depense', last());
  zero(); lu = papier({ fournisseur: 'Vendeur Essay' }); await eq(photo('')); vu('nom du vendeur écrit sur le papier : reconnu', vente() && !/Vérifiez/.test(last()), last());
  zero(); lu = papier({ montant: 700000 }); await eq(photo('')); vu('total qui ne correspond pas aux lignes : une question', !pends().length && /pas sûr de chaque ligne/.test(last()), last());
  /* 36. Rien ne dit si ce sont des ventes ou une dépense (« pour tout le logiciel il doit toujours distinguer les papiers de vente et dépense », 24/12/2026). */
  const flou = o => papier(Object.assign({ nature: 'doute' }, o || {}));
  zero(); lu = flou(); await eq(photo('')); vu('pas écrit, mais juste le nombre d\'un vendeur : la vente, à vérifier, avec la dépense possible', vente() && /ressemble à des ventes/.test(last()) && /Vérifiez\. Si c'est une dépense/.test(last()), last());
  const libre = () => { deux(); lu = flou(); }; libre(); await eq(photo('')); vu('sinon : « ventes ou dépense », rien de préparé', !pends().length && /ressemble à des ventes/.test(last()) && /1\) Awa Essai/.test(last()) && /Si c'est une dépense, dites-moi/.test(last()), last());
  agit = ['noter_depense', { montant: 695000, categorie: 'recolte', activite: 'agro', moyen: 'especes', detail: 'Journaliers de la récolte' }]; await eq(vocal('Non c\'est une dépense, les journaliers de la récolte')); vu('« c\'est une dépense » : la dépense, avec la photo', pends().length === 1 && pends()[0].kind === 'depense' && (pends()[0].payload.files || []).length === 1 && !/montrait des ventes/.test(last()), JSON.stringify(pends()) + last());
  vu('l\'assistant sait que ce n\'est pas dit', /des VENTES ou une DÉPENSE/.test(agent[0]) && /DÉPENSE \(journaliers payés/.test(agent[0]), agent[0]);
  zero(); DB.cultures = {}; lu = flou(); await eq(photo('')); vu('aucun chargement : la question toute simple', !pends().length && /Ce sont des ventes ou une dépense/.test(last()), last()); await eq(ecrit('Des ventes')); vu('« des ventes » : qui a vendu ?', !agent.length && /papier de ventes, pas une dépense/.test(last()) && /Qui a vendu/.test(last()), last());
  libre(); await eq(photo('')); await eq(ecrit('C\'est des ventes')); vu('« c\'est des ventes » : la liste des vendeurs', !agent.length && /C'est la vente de quel vendeur/.test(last()) && /papier de ventes, pas une dépense/.test(last()), last()); await eq(ecrit('numéro 1')); vu('… puis le numéro : la vente', vente() && pends()[0].payload.lot === 'l1', last());
  libre(); await eq(photo('récolte du manioc')); vu('un mot sous la photo : l\'assistant regarde ce qu\'il dit', agent.length === 1 && /récolte du manioc/.test(agent[0]) && /ventes ou une dépense/.test(agent[0]), JSON.stringify(agent) + last());
  zero(); lu = flou(); await eq(photo('journaliers')); vu('« journaliers » sous la photo : une dépense', pends().length === 1 && pends()[0].kind === 'depense', last());
  /* 37. Ventes de plusieurs articles, notre propre facture, ticket d'un magasin. */
  const jour = [{ designation: 'Papaye', quantite: 10, pu: 600, montant: 6000 }, { designation: 'Filtre à huile', quantite: 2, pu: 5000, montant: 10000 }];
  zero(); lu = papier({ montant: 16000, lignes: jour }); await eq(photo('')); vu('cahier de ventes avec des articles : pas une dépense', !pends().length && /papier de ventes, pas une dépense : 16.000 F/.test(last()) && /à qui/.test(last()), last());
  await eq(ecrit('C\'est pour Client Essai, payé en espèces')); vu('… et l\'assistant reçoit chaque article', /10 × Papaye = 6.000 F ; 2 × Filtre à huile = 10.000 F/.test(agent[0]) && /faire_vente/.test(agent[0]), agent[0]);
  zero(); lu = papier({ nature: 'depense', montant: 16000, lignes: jour, fournisseur: 'SALOUM AUTOMOBILE', numero: 'V2026-00074' }); await eq(photo('')); vu('notre propre facture : jamais une dépense', !pends().length && /notre propre facture V2026-00074/.test(last()), last());
  zero(); await eq(photo('Client Essai a payé')); vu('notre facture avec « a payé » : à l\'assistant, jamais une dépense', !pends().length && agent.length === 1 && /NOTRE propre facture V2026-00074/.test(agent[0]), JSON.stringify(agent) + last());
  const V = o => R.recuVente(papier(o), ''), tick = { fournisseur: 'QUINCAILLERIE ESSAI', numero: '000245', lignes: jour, montant: 16000 };
  vu('ticket numéroté d\'un magasin, même titré « vente » : une dépense', V(tick) === null && V(Object.assign({}, tick, { nature: 'depense' })) === null && V({ nature: 'depense', lignes: jour, montant: 16000 }) === null);
  vu('un achat ou des frais écrits sous la photo : une dépense', ['achat de sacs', 'frais de récolte', 'paiement ouvriers', 'commission vendeur', 'transport'].every(c => R.recuVente(flou(), c) === null) && R.recuVente(papier(), 'commission sur les ventes').sur === false);
  vu('ce que dit le logiciel', /papier de ventes, pas une dépense : 58 vendus pour 695.000 F/.test(R.recuVenteDit(V())) && /ressemble à des ventes/.test(R.recuVenteDit(V({ nature: 'doute' }))), R.recuVenteDit(V()));
  /* 35. Mandiaye : la même chose. */
  zero(); lu = papier(); await bo(mb('image', '')); vu('Mandiaye : la vente, pas une dépense', boss.length === 1 && boss[0].kind === 'lot' && boss[0].payload.action === 'vendu' && T1()[0].shown === true, JSON.stringify(boss) + last());
  deux(); await bo(mb('image', '')); vu('Mandiaye : question avec la liste', !boss.length && /1\) Awa Essai/.test(last()), last()); await bo(mb('audio', 'Numéro deux')); vu('Mandiaye : la réponse en vocal suffit', boss.length === 1 && boss[0].payload.lot === 'l2', JSON.stringify(boss) + last());
  /* 27. Ce que Claude reçoit vraiment, et le bon modèle. */
  { const vus = []; X.aiCall = async (e, b) => { vus.push({ fast: !!e.FAST, u: JSON.stringify(b.messages) }); return { ok: true, j: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'D\'accord.' }] } }; };
    const who = await X.teamWho(), chat = [{ r: 'M', t: Date.now(), text: V1 }, { r: 'A', t: Date.now(), text: Q1 }, { r: 'M', text: '+221 70 000 00 07 Nouveau client' }];
    await R.aiBossAgent1(env, Object.assign({}, C, { ask: { at: Date.now(), q: Q1, src: [V1], yn: true } }), '+221 70 000 00 07 Nouveau client', [], false, chat, null, who); await R.aiBossAgent1(env, C, '+221 70 000 00 07 Nouveau client', [], false, chat, null, who);
    vu('Claude reçoit la demande de départ, la question et la réponse', vus[0] && /CONVERSATION PAS FINIE/.test(vus[0].u) && /Vente de papaya client baba Essai/.test(vus[0].u) && /NOUVEAU MESSAGE DE ESSAI/.test(vus[0].u), vus[0] && vus[0].u.slice(-900));
    vu('une réponse courte à une vente garde le modèle des ventes', vus[0] && !vus[0].fast && vus[1] && vus[1].fast && !/CONVERSATION PAS FINIE/.test(vus[1].u), JSON.stringify(vus.map(x => x.fast))); }
  /* 27 bis. Le nouveau numéro d'un vendeur (Elhadji, 24/12/2026, v973) : la demande en vocal, puis le numéro tout seul → la fiche, jamais « je le dis à Mandiaye ». */
  { const vus = []; let tour = 0; X.aiCall = async (e, b) => { vus.push({ fast: !!e.FAST, s: JSON.stringify(b.system), u: JSON.stringify(b.messages), t: (b.tools || []).map(x => x.name) }); return tour++ ? { ok: true, j: { stop_reason: 'end_turn', content: [{ type: 'text', text: '' }] } } : { ok: true, j: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'numero_vendeur', input: { vendeur: 'Vendeur Essai', nouveau_telephone: '+221 70 000 00 52' } }] } }; };
    zero(); DB.clients = {}; const w0 = await X.teamWho(), who = Object.assign({}, w0, { tools: ['message_a_mandiaye', 'chargement_agro', 'modifier_chargement', 'numero_vendeur'], lastTxt: '+221 70 000 00 52' }), Q = 'Quel est son nouveau numéro ?', S = 'Change le numéro de Vendeur Essai et supprime l\'ancien';
    await R.aiBossAgent1(env, Object.assign({}, C, { ask: { at: Date.now(), q: Q, src: [S], yn: true } }), '+221 70 000 00 52', [], false, [{ r: 'M', t: Date.now(), text: S }, { r: 'A', t: Date.now(), text: Q }], null, who);
    vu('numéro d\'un vendeur : l\'assistant a l\'outil, la consigne et le bon modèle', vus[0] && vus[0].t.indexOf('numero_vendeur') >= 0 && /AVANT de dire que c'est Mandiaye/.test(vus[0].s) && !vus[0].fast && /CONVERSATION PAS FINIE/.test(vus[0].u), vus[0] && JSON.stringify([vus[0].t, vus[0].fast]));
    vu('numéro d\'un vendeur : la fiche est prête, pour ses deux chargements', !!who.pend && /70 000 00 09 → 70 000 00 52/.test(who.pend.preview) && /09\/12\/2026 ; MANIOC → Dakar du 17\/12\/2026/.test(who.pend.preview) && !who.relay, who.pend && who.pend.preview);
    const tw = X.teamWho; X.teamWho = async () => Object.assign(await tw(), { name: 'Elhadji Essai' }); dis = 'Waaw El Hadji, c\'est noté pour El Hadji Client.'; await eq(ecrit('merci')); X.teamWho = tw; vu('« Elhadji » en un seul mot, le nom d\'un client ne change pas', /^Waaw Elhadji, c'est noté pour El Hadji Client\./.test(last()), last()); dis = ''; }
  /* 28. Le numéro de l'eau (76 260 07 92) : même règle, et ce qui se fait sans l'assistant reste dans sa discussion. */
  { const R2 = {}, envoi = [], recus = []; let rep = ''; zero(); eau();
    const f0 = globalThis.fetch; globalThis.fetch = async (u, o) => { if (/^https:\/\/graph\.facebook\.com\//.test(String(u))) { const b = JSON.parse(o.body); if (b.text) envoi.push(b.text.body); return new Response(JSON.stringify({ messages: [{ id: 'w' + (++nid) }] }), { status: 200 }); } return f0(u, o); };
    const ee = { CAP_PAUSE: 15, WA_TOKEN: 'x', ANTHROPIC_KEY: 'x', GCP_SA: 'x', MEDIA: { get: async k => R2[k] ? { json: async () => JSON.parse(R2[k]), text: async () => R2[k] } : null, put: async (k, v) => { R2[k] = String(v); }, delete: async k => { delete R2[k]; }, list: async () => ({ objects: [], truncated: false }) } };
    X.aiCall = async (e, b) => { recus.push({ u: JSON.stringify(b.messages), fast: !!e.FAST }); return { ok: true, j: { content: [{ type: 'tool_use', name: 'reponse', input: { texte: rep } }] } }; };
    const dis2 = async t => { await R.eauBridge(ee, [{ id: 'e' + (++nid), from: R.EAU_BY, type: 'text', text: t }]); return envoi[envoi.length - 1] || ''; }, att = () => ((JSON.parse(R2['ai/eau-pont.json'] || '{}').rc || {}).pends || []);
    const a1 = await dis2('relevé Omar Essai 280'); vu('eau : le relevé direct marche comme avant', /Omar Essai/.test(a1) && att().length === 1 && !recus.length && (CONV['eau-boss'].msgs || []).length === 2, a1);
    rep = 'C\'est bien pour Aly Essai ?'; await dis2('il a payé 1000'); const a2 = await dis2('oui'); vu('eau : « oui » répond à la question, le relevé attend toujours', recus.length === 2 && att().length === 1 && /question attend encore/.test(recus[1].u), a2);
    rep = 'D\'accord.'; const a3 = await dis2('compteur 12'); vu('eau : message incomplet, à l\'assistant qui connaît la discussion', recus.length === 3 && a3 === 'D\'accord.', a3);
    const a4 = await dis2('non 1'); vu('eau : « non 1 » retire la fiche', !att().length && /laissé tomber/.test(a4), a4); globalThis.fetch = f0; }
  console.log('\n' + ok + ' bons, ' + ko + ' faux'); process.exit(ko ? 1 : 0);
})().catch(e => { console.log('ERREUR ' + (e && e.stack || e)); process.exit(1); });
