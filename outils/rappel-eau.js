/* Rappels vocaux automatiques des clients de l'eau qui n'ont pas payé (Cheikh, 01/01/2027 : « il faut un rappel automatique pour tous les clients qui n'ont pas payé, chaque 3 jours, en vocal », v1058).
   Envoyé avec le relais (comme photo-recu.js) ; outils/saloum-envoi.js lui donne ses outils (E) : rien ici ne lit ni n'envoie tout seul, donc tout s'essaie sans rien envoyer (outils/essai-rappel.js).
   La règle :
   1) un client à qui il reste quelque chose à payer sur un reçu reçoit un rappel le 3e jour après le jour du relevé, puis tous les 4 jours (Cheikh, 01/01/2027 : « on peut le faire par 4 jours », v1061 ; avant, 3) ; payé, tout s'arrête tout seul. La date limite ne compte pas pour
      le départ (Cheikh, 01/01/2027 : « c'est à partir du troisième jour qui suit le jour du relevé », v1059 ; la v1058 attendait le lendemain de la date limite) : elle change seulement la phrase du vocal,
      « essayez de payer avant la date limite », puis « la date limite est passée » ;
   2) jamais : un client sans numéro, un client qui a payé quelque chose depuis moins de 4 jours, un client qui dit avoir déjà payé (7 jours, le temps de vérifier), un client que Cheikh a mis
      de côté, un des 4 responsables ; compte impossible à lire = aucun rappel ;
   3) jusqu'au paiement (Cheikh, 01/01/2027 : « rappel jusqu'à paiement », v1060 ; avant, 3 rappels par reçu) ; il peut choisir 3 ou 5 au plus par reçu : il est alors prévenu après le dernier ;
   4) WhatsApp ne laisse pas envoyer un vocal à quelqu'un qui n'a pas écrit depuis 24 heures (les messages modèles n'acceptent qu'une photo, une vidéo ou un document) : le client reçoit un message
      accepté par Meta, « rappel_eau », avec deux touches : « Écouter le message » (le vocal part tout de suite, sans l'assistant) et « J'ai déjà payé » (Cheikh est prévenu, les rappels attendent).
      S'il a écrit depuis moins de 24 heures, le vocal part directement ;
   5) à l'arrêt tant que Cheikh ne l'a pas mis en marche : il écoute le vocal d'abord.
   Suivi : R2 ai/eau-rappels.json { on, max (0 = jusqu'au paiement), mv, jour, tm (nom du modèle), st (son état), ex (exemple déjà envoyé à Cheikh : numéro du vocal), c: { <robinet>: { cle, n, last, stop, fin } }, hold: { <numéro>: jusqu'à } }. */
const K = 'ai/eau-rappels.json', J = 864e5;
/* DEB : le 1er rappel, tant de jours après le relevé ; PAS : puis un rappel tous les tant de jours. Les mêmes chiffres sont en haut de js/rappels.js : ils changent ensemble. */
export const DEB = 3, PAS = 4;
/* Le texte du modèle ou du vocal change : un nouveau nom (MODELE), un nouveau numéro (VOCAL) ; le modèle est redemandé à WhatsApp et Cheikh réécoute l'exemple. */
const VOCAL = 2;
export const MODELE = 'rappel_eau_releve', ECOUTE = 'Écouter le message', DEJA = 'J\'ai déjà payé';
export const MODELE_TXT = 'Bonjour {{1}},\nService de l\'eau : il vous reste {{2}} à payer. Date limite de paiement : {{3}}.\nTouchez « ' + ECOUTE + ' » pour entendre le message en wolof.\nPour payer ou pour toute question : {{4}}.\nMerci.';
/* Les 4 responsables (mêmes numéros que SU_CHIEFS) : jamais un rappel de créance (règle du 20/12/2026). */
const CHEFS = ['779483690', '777281699', '775374030', '775929199'];
const d9 = x => String(x || '').replace(/\D/g, '').slice(-9);
const plus = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * J).toISOString().slice(0, 10);
const ecart = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / J);
const jour = t => new Date(t).toISOString().slice(0, 10); /* Dakar = heure universelle */
const plat = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`]/g, '\'').toLowerCase().replace(/\s+/g, ' ').trim();
export const estEcoute = t => plat(t) === plat(ECOUTE), estDeja = t => plat(t) === plat(DEJA);
/* « J'ai payé », « déjà réglé », « fey naa », « fay naa ko »… : il dit avoir payé (jamais « je vais payer », « je n'ai pas payé »). */
export const ditPaye = t => { const s = plat(t); return !/\?|pas (encore )?(paye|regle)|vais|demain|dinaa|feyuma|fayuma/.test(s) && /j'?\s?ai (deja |tout |bien )*(paye|regle|envoye l'argent|verse)|deja (paye|regle)|c'est (paye|regle)|\b(fey|fay) ?naa?\b|\bfeyoon naa\b/.test(s); };

/* L'argent en wolof se compte en dërëm (1 dërëm = 5 F) : 3 500 F = juróom ñaari téeméer. */
const U = ['', 'benn', 'ñaar', 'ñett', 'ñeent', 'juróom', 'juróom benn', 'juróom ñaar', 'juróom ñett', 'juróom ñeent'];
export function nombreWo(n) {
  n = Math.floor(n); if (!(n > 0)) return ''; const L = [], m = Math.floor(n / 1000), c = Math.floor(n % 1000 / 100), d = Math.floor(n % 100 / 10), u = n % 10;
  if (m) L.push(m === 1 ? 'junni' : m === 10 ? 'fukki junni' : nombreWo(m).replace(/fanweer$/, 'fanweeri').replace(/([a-zñ])$/, (x, z) => /[iy]/.test(z) ? z : z + 'i') + ' junni');
  if (c) L.push(c === 1 ? 'téeméer' : U[c] + 'i téeméer');
  if (d) L.push(d === 1 ? 'fukk' : d === 3 ? 'fanweer' : U[d] + ' fukk');
  if (u) L.push(U[u]);
  return L.join(' ak ');
}
export const argentWo = f => { f = Math.round(+f || 0); return f % 5 ? f + ' francs' : nombreWo(f / 5); };
/* Ce que dit le vocal. tard = la date limite est passée. Cheikh a écouté les deux avant de mettre en marche. */
export const texteWo = (nom, f, tard) => 'Salaamaalekum ' + nom + '. Maa ngi lay nuyu ci turu Cheikh Mbow, ci sarwiisu ndox mi. Dama lay fàttali ne, am na lu des ci li nga wara fey ci ndox mi. Xaalis bi des mooy ' + argentWo(f) +
  (tard ? '. Bésu fey bi weesu na. Bu la neexee, jéemal ko fey ci lu gaaw.' : '. Bu la neexee, jéemal ko fey balaa bésu fey bi weesu.') + ' Bu fekkee ne fey nga ba noppi, wax nu ko fii. Jërëjëf.';
export const texteFr = (nom, f, tard) => 'Salam ' + nom + '. Je vous salue au nom de Cheikh Mbow, pour le service de l\'eau. Je vous rappelle qu\'il vous reste quelque chose à payer pour l\'eau. L\'argent qui reste est de ' + argent(f) +
  (tard ? '. La date limite est passée. S\'il vous plaît, essayez de payer vite.' : '. S\'il vous plaît, essayez de payer avant la date limite.') + ' Si vous avez déjà payé, dites-le-nous ici. Merci.';
const argent = f => String(Math.round(+f || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' F';

export async function lire(env) { const o = await env.MEDIA.get(K); let S = {}; if (o) { try { S = JSON.parse(await o.text()); } catch (e) { throw new Error('suivi des rappels illisible'); } } S.c = S.c || {}; S.hold = S.hold || {}; if (!S.mv) Object.assign(S, { max: 0, mv: 1 }); /* jusqu'au paiement (v1060) : remplace une fois le « 3 » d'avant */ if (S.tm !== MODELE) Object.assign(S, { tm: MODELE, st: '', why: '', tAt: 0, tn: 0 }); return S; }
const garder = (env, S) => env.MEDIA.put(K, JSON.stringify(S), { httpMetadata: { contentType: 'application/json' } });
/* Le suivi est relu juste avant chaque changement : une touche du logiciel et le passage automatique ne s'effacent pas. */
async function change(env, f) { const S = await lire(env); f(S); await garder(env, S); return S; }

/* Un client (robinet) : ce qu'on peut rappeler aujourd'hui (du : les reçus dont le relevé a 3 jours), tout ce qui reste, et le jour du premier rappel (deb). reste = ce qui reste sur chaque reçu (eauAcctOf du relais, le même calcul que js/prive.js). */
function compte(L, r, E, day) {
  const par = E.reste(L, r), B = L.filter(x => x.k === 'releve' && x.rid === r.id && par[x.id] && par[x.id].rest > 0).map(x => ({ id: x.id, rest: par[x.id].rest, due: x.due || plus(x.d || day, 31), deb: x.d ? plus(x.d, DEB) : x.due ? plus(x.due, 1) : day })).sort((a, b) => a.due < b.due ? -1 : 1);
  const P = B.filter(b => b.deb <= day), pays = L.filter(x => x.k === 'in' && x.rid === r.id).map(x => x.d || '').sort();
  return { du: P.reduce((t, b) => t + b.rest, 0), reste: B.reduce((t, b) => t + b.rest, 0), due: P.length ? P[0].due : B.length ? B[0].due : '', deb: B.map(b => b.deb).sort()[0] || '', tard: P.some(b => b.due < day), cle: P.length ? P[P.length - 1].id : '', dpay: pays[pays.length - 1] || '' };
}
/* Où en est ce client : { st, next }. go = un rappel part maintenant. */
export function decide(S, x, now) {
  const day = jour(now), c = S.c[x.rid] || {}, n = x.cle && c.cle === x.cle ? c.n || 0 : 0, R = (st, next) => ({ st, next: next || '', n });
  if (!x.reste) return R('ok'); if (x.chef) return R('chef'); if (!x.tels.length) return R('sans'); if (c.stop) return R('stop');
  if (!x.du) return R('avant', x.deb);
  const h = Math.max(0, ...x.tels.map(t => +S.hold[d9(t[0])] || 0)); if (h > now) return R('dit', jour(h));
  if (S.max && n >= S.max) return R('fini');
  const a = [c.last ? plus(jour(c.last), PAS) : '', x.dpay ? plus(x.dpay, PAS) : ''].sort().pop();
  return a > day ? R(x.dpay && plus(x.dpay, PAS) === a ? 'paye' : 'attend', a) : R('go', day);
}
export function clients(L, E, now) {
  const day = jour(now);
  return E.robs(L).map(r => { const T = E.dests(r), t = T.filter(z => CHEFS.indexOf(d9(z[0])) < 0); return Object.assign({ rid: r.id, name: r.name || '', tels: t, chef: !!T.length && !t.length }, compte(L, r, E, day)); });
}

/* Le vocal, fait une seule fois pour le même nom et le même montant (crédit de la voix) ; gardé dans le coffre privé, donc il s'écoute aussi dans « Messages des clients ». */
async function voix(env, E, nom, f, tard) {
  const txt = texteWo(nom, f, tard); let h = 5381; for (const ch of txt) h = (h * 33 ^ ch.codePointAt(0)) >>> 0;
  const id = 'out-rap-' + h.toString(36) + '-' + txt.length, k = 'ai/eau-media/' + id, o = await env.MEDIA.get(k); if (o) return { id, buf: new Uint8Array(await o.arrayBuffer()), txt };
  const b = await E.say(txt); if (!b || !(b.byteLength > 1000)) return { id: '', buf: null, txt }; const buf = new Uint8Array(b); await env.MEDIA.put(k, buf, { httpMetadata: { contentType: 'audio/mpeg' } }); return { id, buf, txt };
}
export const exemple = (env, E, tard) => voix(env, E, 'Moussa', 3500, tard);
const note = (env, e) => env.MEDIA.put('eau-log/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.json', JSON.stringify({ at: Date.now(), ev: [Object.assign({ k: 'out', t: Math.floor(Date.now() / 1000), by: 'rappel' }, e)] }), { httpMetadata: { contentType: 'application/json' } }).catch(() => {});
/* Le vocal chez un client ; pas de voix possible : le même message, écrit. */
async function vocal(env, E, to, nom, f, tard) {
  const v = await voix(env, E, nom, f, tard).catch(() => ({ buf: null, txt: texteWo(nom, f, tard) })); let r = null;
  if (v.buf) { r = await E.son(to, v.buf).catch(e => ({ ok: false, why: String(e && e.message || e) })); if (r.ok) { await note(env, { id: r.id, to, text: '', type: 'audio', media: v.id }); return r; } }
  const t = v.txt + '\n\n' + argent(f); r = await E.txt(to, t); if (r.ok) await note(env, { id: r.id, to, text: t }); return r;
}
async function message(env, E, to, nom, x) {
  const P = [nom || 'cher client', argent(x.du) + ' CFA', E.date(x.due), E.contact], r = await E.post({ to, type: 'template', template: { name: MODELE, language: { code: 'fr' }, components: [{ type: 'body', parameters: P.map(t => ({ type: 'text', text: t })) }] } });
  if (r.ok) await note(env, { id: r.id, to, text: MODELE_TXT.replace(/\{\{(\d)\}\}/g, (a, i) => P[i - 1]) + '\n[ ' + ECOUTE + ' ]  [ ' + DEJA + ' ]' }); return r;
}

/* Le passage du jour (le relais l'appelle toutes les 5 minutes) : une fois par jour, entre 10 h et 19 h. */
export async function passage(env, E, now) {
  now = now || Date.now(); const h = new Date(now).getUTCHours(), day = jour(now); let S = await lire(env);
  if (!S.on || S.jour === day || h < 10 || h >= 19) return null;
  const C = clients(await E.lignes(), E, now), fait = [], rate = [], fini = [];
  for (const x of C) {
    S = await lire(env); if (!S.on) break; /* arrêté pendant l'envoi : on s'arrête là */
    const D = decide(S, x, now);
    if (D.st === 'fini' && (S.c[x.rid] || {}).fin !== x.cle && ecart(jour(S.c[x.rid].last), day) >= PAS) { fini.push(x); await change(env, Z => { Z.c[x.rid].fin = x.cle; }); }
    if (D.st !== 'go') continue;
    /* Noté avant d'envoyer : une panne au milieu ne fait jamais partir deux rappels. */
    const av = S.c[x.rid]; await change(env, Z => { Z.c[x.rid] = Object.assign({}, Z.c[x.rid], { cle: x.cle, n: D.n + 1, last: now }); });
    let ok = 0, comment = '', why = '';
    for (const t of x.tels) {
      const nom = E.nom(t[1]), ici = await E.ici(t[0]).catch(() => false); let r;
      if (!ici && S.st !== 'APPROVED') { why = 'le message attend l\'accord de WhatsApp'; continue; }
      try { r = ici ? await vocal(env, E, t[0], nom, x.du, x.tard) : await message(env, E, t[0], nom, x); } catch (e) { r = { ok: false, why: String(e && e.message || e).slice(0, 120) }; }
      if (r.ok) { ok++; comment = ici ? 'vocal' : 'message avec la touche pour écouter'; } else why = r.why || 'refusé par WhatsApp';
    }
    if (ok) fait.push({ x, n: D.n + 1, comment }); else { rate.push({ x, why }); await change(env, Z => { if (av) Z.c[x.rid] = Object.assign({}, av, { stop: (Z.c[x.rid] || {}).stop }); else delete Z.c[x.rid]; }); }
  }
  await change(env, Z => { Z.jour = day; Object.keys(Z.hold).forEach(k => { if (Z.hold[k] < now) delete Z.hold[k]; }); });
  if (fait.length || rate.length || fini.length) {
    const nom = z => '• ' + z.x.name + ' : ' + argent(z.x.du);
    await E.dire((fait.length ? '🔔 Rappels de l\'eau partis aujourd\'hui :\n' + fait.map(z => nom(z) + ' (' + (z.n === 1 ? '1er' : z.n + 'e') + ' rappel, ' + z.comment + ')').join('\n') : '') +
      (rate.length ? (fait.length ? '\n\n' : '') + '⚠️ Pas partis :\n' + rate.map(z => nom(z) + ' (' + z.why + ')').join('\n') : '') +
      (fini.length ? (fait.length || rate.length ? '\n\n' : '') + '👉 Toujours pas payé après ' + S.max + ' rappels (je n\'en envoie plus pour ce reçu) :\n' + fini.map(x => nom({ x }) + (x.tard ? ', date limite passée' : ', à payer avant le ' + E.date(x.due))).join('\n') : '') +
      '\n\nUn client a payé ? Notez son paiement : ses rappels s\'arrêtent tout seuls.').catch(() => {});
  }
  return { fait: fait.length, rate: rate.length, fini: fini.length };
}

/* Le client a touché une des deux touches. Rend true si c'est fait ici. */
export async function touche(env, E, e, now) {
  const t = e && ['button', 'interactive'].indexOf(e.type) >= 0 ? String(e.text || '') : ''; if (!estEcoute(t) && !estDeja(t)) return false;
  now = now || Date.now(); const n = d9(e.from), C = clients(await E.lignes(), E, now).filter(x => x.tels.some(z => d9(z[0]) === n)), moi = C.length ? C[0].tels.find(z => d9(z[0]) === n)[1] : e.name || '', nom = E.nom(moi);
  const ecrit = async s => { const r = await E.txt(e.from, s); if (r.ok) await note(env, { id: r.id, to: e.from, text: s }); return r; };
  const du = C.reduce((s, x) => s + x.du, 0) || C.reduce((s, x) => s + x.reste, 0);
  if (estEcoute(t)) {
    if (!C.length || !du) { await ecrit((nom ? nom + ', t' : 'T') + 'out est payé, il ne vous reste rien à payer. Jërëjëf !'); return true; }
    const r = await vocal(env, E, e.from, nom, du, C.some(x => x.tard)); return !!r.ok;
  }
  await change(env, S => { S.hold[n] = now + 7 * J; });
  await ecrit('Merci' + (nom ? ' ' + nom : '') + '. Cheikh va vérifier votre paiement ; vous n\'aurez plus de rappel en attendant. Jërëjëf !');
  await E.passer(Object.assign({}, e, { type: 'text', text: DEJA + ' (il a touché cette touche sous le rappel' + (du ? ' de ' + argent(du) : '') + ')\n\n👉 Vérifiez, puis notez son paiement. Ses rappels attendent 7 jours.' }));
  return true;
}
/* Il l'écrit lui-même (« j'ai déjà payé », « fey naa ») : les rappels attendent aussi, l'assistant lui répond comme avant. */
export async function dit(env, e, now) { if (!ditPaye(e.text)) return false; await change(env, S => { S.hold[d9(e.from)] = (now || Date.now()) + 7 * J; }); return true; }

/* Pour la page du logiciel et l'assistant : tout l'état, sans rien envoyer. */
export async function etat(env, E, now) {
  now = now || Date.now(); const S = await lire(env), C = clients(await E.lignes(), E, now);
  return { on: !!S.on, max: S.max, modele: S.st || '', why: S.st === 'REJECTED' ? S.why || '' : '', clients: C.filter(x => x.reste > 0 || (S.c[x.rid] || {}).stop).map(x => { const D = decide(S, x, now), c = S.c[x.rid] || {}; return { rid: x.rid, name: x.name, du: x.du, reste: x.reste, due: x.due, st: D.st, next: D.next, n: D.n, last: D.n && c.last ? jour(c.last) : '', stop: !!c.stop }; })
    .sort((a, b) => (b.du > 0) - (a.du > 0) || b.du - a.du || (a.name < b.name ? -1 : 1)) };
}
/* Changer un réglage : { on }, { max: 3 | 5 | 0 (jusqu'au paiement) }, { rid, stop }. */
export async function regler(env, x) {
  return change(env, S => {
    if (typeof x.on === 'boolean') { if (x.on && !S.on) S.jour = ''; S.on = x.on; }
    if ([0, 3, 5].indexOf(x.max) >= 0) S.max = x.max;
    if (x.rid && typeof x.stop === 'boolean' && /^[\w-]{1,60}$/.test(x.rid)) S.c[x.rid] = Object.assign({}, S.c[x.rid], { stop: x.stop });
  });
}

/* Le message modèle chez Meta : demandé tout seul une fois (3 essais au plus), puis son état est relu de temps en temps. */
export async function modele(env, E, now) {
  now = now || Date.now(); const S = await lire(env), ago = now - (S.tAt || 0); if (S.st && ago < (S.st === 'APPROVED' ? J : S.st === 'REJECTED' ? 6 * 36e5 : 24e4)) return S.st; if (!S.st && S.tn && (S.tn >= 3 || ago < 36e5)) return '';
  const l = await E.meta('GET', 'message_templates?name=' + MODELE + '&fields=name,status,rejected_reason'); if (!l.ok) return S.st || '';
  const t = ((l.j && l.j.data) || []).find(x => x.name === MODELE); let st = '', why = '';
  if (t) { st = String(t.status || ''); why = st === 'REJECTED' ? String(t.rejected_reason || '').slice(0, 120) : ''; }
  else {
    const r = await E.meta('POST', 'message_templates', { name: MODELE, language: 'fr', category: 'UTILITY', components: [{ type: 'BODY', text: MODELE_TXT, example: { body_text: [['Moussa', '3 500 F CFA', '15/01/2027', E.contact]] } },
      { type: 'FOOTER', text: 'Saloum Univers Services Groupe' }, { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: ECOUTE }, { type: 'QUICK_REPLY', text: DEJA }] }] });
    st = r.ok ? String((r.j && r.j.status) || 'PENDING') : ''; why = r.ok ? '' : String(r.why || 'refusé par Meta').slice(0, 200);
  }
  await change(env, Z => { Z.st = st; Z.why = why; Z.tAt = now; if (!t) Z.tn = (Z.tn || 0) + 1; });
  if ((st === 'REJECTED' && S.st !== 'REJECTED') || (!st && (S.tn || 0) + 1 >= 3)) await E.dire('WhatsApp n\'a pas accepté le message du rappel de l\'eau' + (why && why !== 'NONE' ? ' (' + why + ')' : '') + '. Les rappels partent seulement aux clients qui ont écrit depuis moins de 24 heures.').catch(() => {});
  return st;
}
/* Les deux vocaux (avant et après la date limite) chez Cheikh, pour qu'il les écoute. */
export async function exemples(env, E) { let ok = 0; for (const tard of [false, true]) { const v = await exemple(env, E, tard); if (v.buf && (await E.son(E.cheikh, v.buf)).ok) ok++; } return ok === 2; }
export const exemplesFr = () => 'Le premier, avant la date limite : « ' + texteFr('Moussa', 3500) + ' »\n\nLe deuxième, quand la date limite est passée, dit : « La date limite est passée. S\'il vous plaît, essayez de payer vite. »';
/* Une seule fois par texte du vocal : les exemples chez Cheikh (seulement s'il a écrit au 76 260 07 92 depuis moins de 24 heures). */
export async function presente(env, E) {
  const S = await lire(env); if (S.ex === VOCAL || !(await E.iciCheikh())) return false;
  for (const tard of [false, true]) if (!(await exemple(env, E, tard).catch(() => ({}))).buf) return false; /* la voix ne répond pas : plus tard */
  await change(env, Z => { Z.ex = VOCAL; }); if (!(await exemples(env, E).catch(() => false))) return false; /* noté avant : jamais deux fois */
  await E.txt(E.cheikh, '🔔 Voici les rappels vocaux pour les clients de l\'eau qui n\'ont pas payé (exemple : Moussa, 3 500 F).\n\n' + exemplesFr() + '\n\nIls partent ' + DEB + ' jours après le relevé, puis tous les ' + PAS + ' jours.\n\n' + (S.on ? 'Les rappels sont en marche. Pour les arrêter : « arrête les rappels ».' : 'Ils ne sont pas encore en marche : aucun client ne les a reçus. S\'ils sont bons, écrivez-moi « mets les rappels en marche », ou touchez « Mettre en marche » dans Mon espace privé › Rappels vocaux.')); return true;
}
