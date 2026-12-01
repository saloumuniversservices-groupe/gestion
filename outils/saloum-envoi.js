// Saloum Univers Services Groupe : relais d'envoi des images vers R2 (bucket saloum-medias).
// Seuls le gérant, l'entreprise, le magasinier et le responsable agro, connectés au logiciel, peuvent envoyer ou effacer.
// Lecture publique des images : https://medias.saloumuniversservices-groupe.com/<chemin>
const PROJECT = 'suns-boutique';
const OWNERS = ['mandiayembow4@gmail.com', 'sunsgroupesarl@gmail.com'];
const ROLES = []; // photos des produits : propriétaires seulement
const ORIGINS = ['https://gestion.saloumuniversservices-groupe.com', 'https://saloumuniversservices-groupe.com'];
const SITE = 'https://saloumuniversservices-groupe.com';
const TYPES = ['image/jpeg', 'image/webp', 'image/png', 'model/gltf-binary', 'video/mp4'];
const MAX = 25 * 1024 * 1024;
const PREFIX = /^(spins|photos|models)\/[A-Za-z0-9_-]{1,80}\/[A-Za-z0-9._\/-]{1,120}$/;

let JWKS = null, JWKS_AT = 0;
async function keys() {
  if (JWKS && Date.now() - JWKS_AT < 3600e3) return JWKS;
  const r = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
  JWKS = (await r.json()).keys; JWKS_AT = Date.now();
  return JWKS;
}
function b64u(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), c => c.charCodeAt(0)); }
async function verify(tok) {
  const parts = (tok || '').split('.'); if (parts.length !== 3) throw new Error('jeton');
  const head = JSON.parse(new TextDecoder().decode(b64u(parts[0])));
  const pl = JSON.parse(new TextDecoder().decode(b64u(parts[1])));
  const jwk = (await keys()).find(k => k.kid === head.kid); if (!jwk) throw new Error('clé');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  const now = Date.now() / 1000;
  /* Connexion par téléphone : l'identifiant est le numéro (+221…), comme le nom de la fiche du personnel. */
  if (!pl.email && pl.phone_number) { pl.email = pl.phone_number; pl.email_verified = true; }
  if (!ok || pl.aud !== PROJECT || pl.iss !== 'https://securetoken.google.com/' + PROJECT || pl.exp < now || !pl.email || !pl.email_verified) throw new Error('jeton');
  return pl;
}
async function allowed(email, tok, path) {
  email = email.toLowerCase();
  if (OWNERS.includes(email)) return true;
  // Photos des pièces de l'atelier : aussi le chef d'atelier, les ouvriers et le comptable.
  const roles = /^photos\/rep-/.test(path || '') ? ROLES.concat(['atelier', 'ouvrier', 'comptable']) : ROLES;
  const r = await fetch('https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents/staff/' + encodeURIComponent(email), { headers: { Authorization: 'Bearer ' + tok } });
  if (!r.ok) return false;
  const f = (await r.json()).fields || {};
  const role = f.role && f.role.stringValue;
  if (role === 'direction') { // chef d'entreprise : ce que le gérant a coché
    if (f.active && f.active.booleanValue === false) return false;
    const P = ((f.perms && f.perms.arrayValue && f.perms.arrayValue.values) || []).map(function (v) { return v.stringValue; });
    return P.includes('patron') || (/^photos\/rep-/.test(path || '') && (P.includes('atelier') || P.includes('comptable')));
  }
  if ((f.active && f.active.booleanValue === false) || !roles.includes(role)) return false;
  // L'ouvrier : seulement le véhicule qu'on lui a confié (la base refuse la lecture sinon).
  if (role === 'ouvrier') {
    const m = /^photos\/rep-([A-Za-z0-9_-]{1,40})\//.exec(path || ''); if (!m) return false;
    const j = await fetch('https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents/jobs/' + m[1], { headers: { Authorization: 'Bearer ' + tok } });
    if (!j.ok) return false;
    const jf = (await j.json()).fields || {};
    return !!(jf.assignee && jf.assignee.stringValue === email);
  }
  return true;
}
function cors(origin) {
  const o = ORIGINS.includes(origin) ? origin : ORIGINS[0];
  return { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
}
function out(body, status, origin) { return new Response(JSON.stringify(body), { status, headers: Object.assign({ 'Content-Type': 'application/json' }, cors(origin)) }); }

// ---------- Paiement Wave automatique (clé WAVE_API_KEY gardée en secret dans ce relais) ----------
async function fsGet(path, tok) {
  const r = await fetch('https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents/' + path, tok ? { headers: { Authorization: 'Bearer ' + tok } } : {});
  if (!r.ok) return null;
  return (await r.json()).fields || {};
}
function num(f) { return f ? +(f.integerValue != null ? f.integerValue : (f.doubleValue || 0)) : 0; }
function txt(f) { return f && f.stringValue != null ? f.stringValue : ''; }
async function wave(env, method, path, body) {
  const raw = body ? JSON.stringify(body) : '';
  const h = { Authorization: 'Bearer ' + env.WAVE_API_KEY, 'Content-Type': 'application/json' };
  if (env.WAVE_SIGNING_SECRET && body) {
    const t = Math.floor(Date.now() / 1000);
    const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.WAVE_SIGNING_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(t + raw)))].map(b => b.toString(16).padStart(2, '0')).join('');
    h['Wave-Signature'] = 't=' + t + ',v1=' + sig;
  }
  const r = await fetch('https://api.wave.com' + path, { method, headers: h, body: body ? raw : undefined });
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) };
}
async function waveFind(env, ref) {
  const r = await wave(env, 'GET', '/v1/checkout/sessions/search?client_reference=' + encodeURIComponent(ref));
  if (!r.ok) throw new Error('wave ' + r.status);
  const list = (r.data && (r.data.result || r.data.results || r.data.data)) || (Array.isArray(r.data) ? r.data : []);
  return list || [];
}
async function waveSession(env, ref, amount) {
  const list = await waveFind(env, ref);
  const paid = list.filter(x => x.payment_status === 'succeeded');
  if (paid.length) return { paid: true };
  const open = list.find(x => x.checkout_status === 'open' && +x.amount === amount);
  if (open) return { url: open.wave_launch_url, id: open.id };
  const back = SITE + '/suivi.html#' + encodeURIComponent(ref);
  const r = await wave(env, 'POST', '/v1/checkout/sessions', { amount: String(Math.round(amount)), currency: 'XOF', success_url: back, error_url: back, client_reference: ref });
  if (!r.ok) throw new Error('wave ' + r.status);
  return { url: r.data.wave_launch_url, id: r.data.id };
}
async function payRoutes(req, env, url, origin) {
  if (!env.WAVE_API_KEY) return out({ error: 'non configuré' }, 503, origin);
  try {
    if (req.method === 'POST' && url.pathname === '/pay/wave/order') {
      // Commande du site : le montant est lu dans la commande, jamais envoyé par le navigateur.
      const b = await req.json().catch(() => ({})), no = String(b.no || '').slice(0, 20);
      if (!/^[A-Z0-9-]{6,20}$/.test(no)) return out({ error: 'commande' }, 400, origin);
      const t = await fsGet('track/' + no);
      if (!t || txt(t.status) === 'annulee' || !(num(t.total) > 0)) return out({ error: 'commande' }, 404, origin);
      return out(await waveSession(env, no, num(t.total)), 200, origin);
    }
    if (req.method === 'POST' && url.pathname === '/pay/wave/link') {
      // Lien envoyé par un gestionnaire (facture, dette) : il faut être connecté au logiciel.
      const tok = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/, '');
      let who; try { who = await verify(tok); } catch (e) { return out({ error: 'connexion' }, 401, origin); }
      const b = await req.json().catch(() => ({})), ref = String(b.ref || '').slice(0, 60), amount = Math.round(+b.amount || 0);
      if (!ref || !(amount > 0) || amount > 50000000) return out({ error: 'montant' }, 400, origin);
      if (b.sale) { const s = await fsGet('sales/' + encodeURIComponent(String(b.sale)), tok); if (!s || amount > num(s.total)) return out({ error: 'vente' }, 403, origin); }
      return out(await waveSession(env, ref, amount), 200, origin);
    }
    if (req.method === 'GET' && url.pathname === '/pay/wave/status') {
      const ref = (url.searchParams.get('ref') || '').slice(0, 60);
      if (!ref) return out({ error: 'ref' }, 400, origin);
      const list = await waveFind(env, ref), ok = list.filter(x => x.payment_status === 'succeeded');
      return out({ paid: ok.length > 0, amount: ok.reduce((t, x) => t + (+x.amount || 0), 0), at: ok.length ? ok[0].when_completed || '' : '' }, 200, origin);
    }
  } catch (e) { return out({ error: 'wave' }, 502, origin); }
  return out({ error: 'chemin' }, 404, origin);
}

// ---------- Rappels WhatsApp automatiques (jeton WA_TOKEN gardé en secret dans ce relais) ----------
// Le logiciel calcule qui doit combien ; le relais envoie le modèle validé par Meta. Le jeton n'est jamais dans le navigateur.
async function waAllowed(email, tok) {
  email = email.toLowerCase();
  if (OWNERS.includes(email)) return true;
  const f = await fsGet('staff/' + encodeURIComponent(email), tok);
  return !!f && !(f.active && f.active.booleanValue === false) && txt(f.role) === 'comptable';
}
// Rapports de Meta (message livré, lu, refusé) et messages reçus des clients.
// L'adresse contient une clé longue, tirée du jeton gardé en secret : elle ne se devine pas. Les rapports sont rangés sous cette même clé.
async function hookKey(env) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('hook:' + (env.WA_TOKEN || '')));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
}
/* Vocaux et photos des clients : on en garde une copie 30 jours (l'identifiant de Meta s'éteint après 7 jours), pour les écouter et les voir dans le logiciel. */
async function saveMedia(env, key, mid) {
  try {
    const a = await fetch('https://graph.facebook.com/v21.0/' + mid, { headers: { Authorization: 'Bearer ' + env.WA_TOKEN } }); const j = await a.json().catch(() => ({}));
    if (!j.url || (+j.file_size || 0) > 16e6) return;
    const f = await fetch(j.url, { headers: { Authorization: 'Bearer ' + env.WA_TOKEN } }); if (!f.ok) return;
    await env.MEDIA.put('wa-media/' + key + '/' + mid, f.body, { httpMetadata: { contentType: String(j.mime_type || 'application/octet-stream').split(';')[0] } });
  } catch (e) {}
}
async function waHook(req, env, url, ctx) {
  const key = await hookKey(env);
  if (!env.WA_TOKEN || url.pathname !== '/wa/hook/' + key) return new Response('introuvable', { status: 404 });
  if (req.method === 'GET') return new Response(url.searchParams.get('hub.mode') === 'subscribe' ? (url.searchParams.get('hub.challenge') || '') : 'ok', { status: 200 });
  if (req.method !== 'POST') return new Response('ok');
  const body = await req.text(); if (body.length > 200000) return new Response('ok');
  let j; try { j = JSON.parse(body); } catch (e) { return new Response('ok'); }
  const ev = [];
  (j.entry || []).forEach(e => (e.changes || []).forEach(c => {
    const v = c.value || {};
    (v.statuses || []).forEach(x => ev.push({ k: 'status', id: x.id, to: x.recipient_id, status: x.status, t: +x.timestamp || 0, err: (x.errors || []).map(y => ({ code: y.code, title: y.title, msg: y.message, det: y.error_data && y.error_data.details })) }));
    (v.messages || []).forEach(m => {
      const md = m.audio || m.image || null, mid = md && /^[A-Za-z0-9_-]{4,80}$/.test(String(md.id || '')) ? String(md.id) : '';
      ev.push({ k: 'msg', id: m.id, from: m.from, t: +m.timestamp || 0, type: m.type, text: (m.text && String(m.text.body || '').slice(0, 1000)) || (m.image && m.image.caption ? String(m.image.caption).slice(0, 1000) : undefined), media: mid || undefined, name: (((v.contacts || [])[0] || {}).profile || {}).name || '' });
      if (mid && ctx) ctx.waitUntil(saveMedia(env, key, mid));
    });
    if (!v.statuses && !v.messages) ev.push({ k: String(c.field || 'autre'), v: JSON.stringify(v).slice(0, 600) });
  }));
  if (ev.length) await env.MEDIA.put('wa-log/' + key + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.json', JSON.stringify({ at: Date.now(), ev }), { httpMetadata: { contentType: 'application/json' } });
  return new Response('ok');
}
/* Deuxième texte, plus court : envoyé à Meta en plus du premier. Le premier des deux qui est accepté sert. */
const RDV2_TEXT = 'Bonjour {{1}},\nNous vous confirmons votre rendez-vous à l\'atelier {{2}}, pour {{3}}.\nNous serons prêts à vous recevoir.\nAdresse : {{4}}.\nEn cas d\'empêchement, écrivez-nous ici et nous trouverons un autre moment.\nMerci pour votre confiance.';
const RDV_NAMES = ['rdv_accueil', 'rdv_confirmation'];
/* Messages que l'équipe fait partir du numéro de l'entreprise, sans jamais écrire elle-même au client. */
const PRET_TEXT = 'Bonjour {{1}},\nBonne nouvelle : votre véhicule {{2}} est prêt. Vous pouvez venir le récupérer à l\'atelier.\nAdresse : {{3}}.\nMerci pour votre confiance.';
const DOC_TEXT = 'Bonjour {{1}},\nVoici votre document : {{2}}.\nPour toute question : {{3}}.\nMerci pour votre confiance.';
/* Petit PDF d'exemple, demandé par Meta pour accepter un message qui contient un document. */
const SAMPLE_PDF = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 144]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 52>>stream\nBT /F1 14 Tf 20 70 Td (Facture F-0001 exemple) Tj ET\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';
const RDV_TEXT = 'Bonjour {{1}},\nC\'est noté, nous vous attendons avec plaisir {{2}} à l\'atelier, pour {{3}}.\nNotre équipe sera prête à vous accueillir et à bien s\'occuper de votre voiture.\nAdresse : {{4}}.\nUn empêchement ? Dites-le-nous simplement, nous trouverons un autre moment ensemble.\nÀ très bientôt, et merci pour votre confiance.';
// Toute personne de l'équipe encore active peut envoyer le message d'accueil d'un rendez-vous qu'elle vient d'enregistrer.
async function waStaff(email, tok) {
  email = email.toLowerCase();
  if (OWNERS.includes(email)) return true;
  const f = await fsGet('staff/' + encodeURIComponent(email), tok);
  return !!f && !(f.active && f.active.booleanValue === false);
}
// Qui peut lire les messages : le gérant, le comptable, et ceux que le gérant a choisis (Équipe). Qui peut répondre : le gérant et ceux qu'il a choisis.
/* Messages WhatsApp : le gérant, et seulement ceux qu'il a autorisés un par un (staff.waReply). Sans cela, le personnel n'écrit pas aux clients de l'entreprise et ne lit pas leurs messages. */
async function waRole(email, tok) {
  email = String(email || '').toLowerCase();
  if (OWNERS.includes(email)) return { read: true, reply: true };
  const f = await fsGet('staff/' + encodeURIComponent(email), tok);
  const ok = !!(f && !(f.active && f.active.booleanValue === false) && f.waReply && f.waReply.booleanValue === true);
  return { read: ok, reply: ok };
}
// Les 400 derniers rapports de 30 jours ; les plus vieux sont effacés.
async function waLog(env) {
  const prefix = 'wa-log/' + (await hookKey(env)) + '/', l = await env.MEDIA.list({ prefix, limit: 1000 });
  const objs = l.objects.sort((x, y) => (x.key < y.key ? 1 : -1)), old = objs.filter(o => Date.now() - new Date(o.uploaded).getTime() > 30 * 864e5).map(o => o.key);
  if (old.length) await env.MEDIA.delete(old.slice(0, 500));
  /* Les vocaux et photos gardés plus de 30 jours partent aussi. */
  try { const ml = await env.MEDIA.list({ prefix: 'wa-media/' + (await hookKey(env)) + '/', limit: 1000 }), mo = ml.objects.filter(o => Date.now() - new Date(o.uploaded).getTime() > 30 * 864e5).map(o => o.key); if (mo.length) await env.MEDIA.delete(mo.slice(0, 500)); } catch (e) {}
  const items = [], pick = objs.filter(o => Date.now() - new Date(o.uploaded).getTime() <= 30 * 864e5).slice(0, 400);
  for (let i = 0; i < pick.length; i += 25) {
    const part = await Promise.all(pick.slice(i, i + 25).map(o => env.MEDIA.get(o.key).then(x => x ? x.text() : '').catch(() => '')));
    part.forEach(t => { if (t) { try { items.push(JSON.parse(t)); } catch (e) {} } });
  }
  return { n: objs.length, items };
}
const clean = (v, n) => String(v || '').replace(/[\n\r\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, n);
// ---------- Qui a le droit d'écrire au numéro de l'entreprise ----------
// Les clients enregistrés dans le logiciel, le personnel (fiches de paie), et ceux à qui l'entreprise a écrit en premier.
// Les autres sont des « inconnus » : seul le gérant voit leurs messages, pour les enregistrer comme clients ou les bloquer.
// Le relais garde ce qu'il sait dans wa-auto/connus.json, pour ne pas relire la base à chaque fois.
async function knownLoad(env) { try { const o = await env.MEDIA.get('wa-auto/connus.json'); return o ? JSON.parse(await o.text()) : {}; } catch (e) { return {}; } }
async function knownOf(env, nums, firstIn, firstOut) {
  const known = new Set(), todo = [];
  let C = await knownLoad(env), dirty = false; C.n = C.n || {}; C.staff = C.staff || { at: 0, l: [] };
  if (env.GCP_SA && Date.now() - C.staff.at > 3600e3) {
    try { const tok = await saToken(env); C.staff = { at: Date.now(), l: (await fsQuery(tok, 'payStaff', ['phone'])).map(x => keyOfPhone(x.phone)).filter(x => x.length >= 11) }; dirty = true; } catch (e) {}
  }
  nums.forEach(n => {
    if (firstOut && firstOut[n] && (!firstIn || !firstIn[n] || firstOut[n] < firstIn[n])) return known.add(n);
    if (C.staff.l.includes(n)) return known.add(n);
    const c = C.n[n]; if (c && Date.now() - c.t < (c.k ? 24 * 3600e3 : 5 * 60e3)) { if (c.k) known.add(n); return; }
    todo.push(n);
  });
  if (todo.length && env.GCP_SA) {
    try {
      const tok = await saToken(env);
      await Promise.all(todo.slice(0, 40).map(async n => { const r = await fetch(FS + '/clients/' + encodeURIComponent(n) + '?mask.fieldPaths=name', { headers: { Authorization: 'Bearer ' + tok } }); if (r.status !== 200 && r.status !== 404) return; C.n[n] = { k: r.status === 200, t: Date.now() }; dirty = true; if (r.status === 200) known.add(n); }));
    } catch (e) {}
  }
  if (dirty) { const ks = Object.keys(C.n); if (ks.length > 3000) ks.sort((x, y) => C.n[x].t - C.n[y].t).slice(0, ks.length - 2000).forEach(k => { delete C.n[k]; }); try { await env.MEDIA.put('wa-auto/connus.json', JSON.stringify(C), { httpMetadata: { contentType: 'application/json' } }); } catch (e) {} }
  return known;
}
/* Depuis les rapports : le premier message reçu de chaque numéro, et le premier message que l'entreprise lui a envoyé. */
function firsts(items) {
  const fin = {}, fout = {};
  (items || []).forEach(it => (it.ev || []).forEach(e => {
    const t = (e.t ? e.t * 1000 : it.at) || 0;
    if (e.k === 'msg' && e.from && String(e.from) !== '16465894168') { const k = String(e.from); if (!fin[k] || t < fin[k]) fin[k] = t; }
    else if ((e.k === 'out' || e.k === 'status') && e.to) { const k = String(e.to); if (!fout[k] || t < fout[k]) fout[k] = t; }
  }));
  return { fin, fout };
}
/* Un membre de l'équipe (pas le gérant) peut-il écrire à ce numéro ? Seulement si ce n'est pas un inconnu. */
async function mayWrite(env, email, to) {
  if (OWNERS.includes(email.toLowerCase())) return true;
  const f = firsts((await waLog(env)).items);
  return (await knownOf(env, [to], f.fin, f.fout)).has(to);
}
// ---------- Rappels automatiques à l'heure dite, sans ouvrir le logiciel ----------
// Le relais lit lui-même la base avec une clé de service Google (secret GCP_SA : le fichier JSON entier), refait le calcul
// « qui doit combien » exactement comme le logiciel, puis envoie. Réglages : settings/options → wa (jours, dates, heure, à qui, délai).
/* Garde une trace de ce que l'entreprise a envoyé (texte, qui, quand), pour l'afficher dans la page Messages comme une discussion. */
const REM_TEXT = 'Bonjour {{1}},\nPetit rappel amical : il reste {{2}} F à régler sur votre compte chez nous. Votre paiement nous aide à continuer à bien vous servir.\nPour toute question : {{3}}.\nMerci pour votre confiance.';
const fill = (t, a) => t.replace(/\{\{(\d)\}\}/g, (m, i) => a[+i - 1] || '');
async function waNote(env, ev) {
  try { await env.MEDIA.put('wa-log/' + (await hookKey(env)) + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.json', JSON.stringify({ at: Date.now(), ev: [ev] }), { httpMetadata: { contentType: 'application/json' } }); } catch (e) {}
}
/* Qui appeler, écrit dans les messages aux clients : les deux noms et numéros que les clients connaissent. */
const CONTACT = 'Mandiaye MBOW 77 948 36 90 ou Abdoulaye MBOW 77 537 40 30';
const contact = v => clean(String(v || '').replace(/[^\dA-Za-zÀ-ÿ ,.'-]/g, ' '), 80) || CONTACT;
async function sendReminder(env, phoneId, to, name, amount, reply, by) {
  const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', {
    method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: env.WA_TEMPLATE || 'rappel_solde', language: { code: 'fr' },
      components: [{ type: 'body', parameters: [{ type: 'text', text: name }, { type: 'text', text: fmtF(amount) }, { type: 'text', text: reply }] }] } })
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, error: (d.error && (d.error.error_user_msg || d.error.message)) || 'whatsapp ' + r.status, code: d.error && d.error.code };
  const id = (d.messages && d.messages[0] && d.messages[0].id) || '';
  if (id) await waNote(env, { k: 'out', id, to, text: fill(REM_TEXT, [name, fmtF(amount), reply]), by: by || 'auto', tpl: 'rappel', t: Math.floor(Date.now() / 1000) });
  return { ok: true, id };
}
let SA_TOK = null, SA_EXP = 0;
async function saToken(env) {
  if (SA_TOK && Date.now() < SA_EXP - 60000) return SA_TOK;
  const sa = JSON.parse(env.GCP_SA), now = Math.floor(Date.now() / 1000);
  const enc = o => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unsigned = enc({ alg: 'RS256', typ: 'JWT' }) + '.' + enc({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });
  const der = Uint8Array.from(atob(String(sa.private_key).replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned)));
  let b = ''; sig.forEach(c => { b += String.fromCharCode(c); });
  const jwt = unsigned + '.' + btoa(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + jwt });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('clé Google refusée');
  SA_TOK = j.access_token; SA_EXP = Date.now() + (j.expires_in || 3600) * 1000;
  return SA_TOK;
}
const FS = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents';
function fsVal(v) {
  if (!v) return null;
  if (v.stringValue != null) return v.stringValue; if (v.integerValue != null) return +v.integerValue; if (v.doubleValue != null) return +v.doubleValue;
  if (v.booleanValue != null) return v.booleanValue; if (v.timestampValue != null) return Date.parse(v.timestampValue);
  if (v.mapValue) { const o = {}; Object.keys(v.mapValue.fields || {}).forEach(k => { o[k] = fsVal(v.mapValue.fields[k]); }); return o; }
  if (v.arrayValue) return (v.arrayValue.values || []).map(fsVal);
  return null;
}
async function fsQuery(tok, coll, fields, where) {
  const q = { from: [{ collectionId: coll }], select: { fields: fields.map(f => ({ fieldPath: f })) } };
  if (where) q.where = { fieldFilter: { field: { fieldPath: where[0] }, op: 'EQUAL', value: { stringValue: where[1] } } };
  const r = await fetch(FS + ':runQuery', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ structuredQuery: q }) });
  if (!r.ok) throw new Error('lecture ' + coll + ' ' + r.status);
  return (await r.json()).filter(x => x.document).map(x => { const o = { id: x.document.name.split('/').pop() }; Object.keys(x.document.fields || {}).forEach(k => { o[k] = fsVal(x.document.fields[k]); }); return o; });
}
function waConf(f) { const w = (f && f.wa && fsVal(f.wa)) || {}; return Object.assign({ on: false, days: [1], dates: [], hour: 10, scope: 'retard', skip: 7, phoneId: '', reply: CONTACT }, w); }
function keyOfPhone(p) { let d = String(p || '').replace(/\D/g, ''); if (d.length === 9) d = '221' + d; return d; }
/* Même calcul que le logiciel (clients.js : debtsOnce + relQueue). */
async function autoQueue(env, W) {
  const tok = await saToken(env);
  const [sales, pays, rets, cls] = await Promise.all([
    fsQuery(tok, 'sales', ['total', 'status', 'clientKey', 'client', 'at', 'oldAt'], ['pay', 'credit']),
    fsQuery(tok, 'payments', ['saleId', 'amount']), fsQuery(tok, 'returns', ['saleId', 'amount', 'refundMode']), fsQuery(tok, 'clients', ['name', 'lastReminder', 'reminders'])]);
  const paid = {}, back = {}, cl = {}, map = {}, now = Date.now();
  pays.forEach(p => { paid[p.saleId] = (paid[p.saleId] || 0) + (+p.amount || 0); });
  rets.forEach(x => { if (x.refundMode === 'avoir') back[x.saleId] = (back[x.saleId] || 0) + (+x.amount || 0); });
  cls.forEach(c => { cl[c.id] = c; });
  sales.forEach(s => {
    s.left = Math.max(0, (+s.total || 0) - (paid[s.id] || 0) - (back[s.id] || 0));
    if (s.status === 'annulee' || !(s.left > 0)) return;
    const k = s.clientKey || keyOfPhone(s.client && s.client.phone); if (!k || /^ancien-/.test(k) || k.length < 11) return;
    (map[k] = map[k] || []).push(s);
  });
  const dateOf = s => (s.oldAt ? new Date(s.oldAt).getTime() : (s.at || now));
  return Object.keys(map).map(k => {
    const open = map[k], info = cl[k] || {};
    return { key: k, name: info.name || (open[0].client && open[0].client.name) || 'Client', due: open.reduce((t, s) => t + s.left, 0), late: Math.max.apply(null, open.map(s => Math.floor((now - dateOf(s)) / 86400000))), n: open.length, last: +info.lastReminder || 0, count: +info.reminders || 0 };
  }).filter(c => (W.scope === 'tous' || c.late > 30) && (!(+W.skip) || !c.last || now - c.last > (+W.skip) * 86400000)).sort((x, y) => y.due - x.due);
}
const AUTO_KEY = 'wa-auto/etat.json';
async function autoState(env) { const o = await env.MEDIA.get(AUTO_KEY); if (!o) return {}; try { return JSON.parse(await o.text()); } catch (e) { return {}; } }
function dakarNow() { const d = new Date(); return { day: d.toISOString().slice(0, 10), wd: d.getUTCDay(), dom: d.getUTCDate(), hour: d.getUTCHours() }; } // Dakar est à l'heure universelle, sans changement d'heure
function autoDue(W, t) { return !!W.on && !!W.phoneId && ((W.days || []).indexOf(t.wd) >= 0 || (W.dates || []).indexOf(t.dom) >= 0) && t.hour >= (+W.hour || 0) && t.hour < 22; }
/* Un paquet d'envois (40 au plus par passage, pour rester sous les limites du relais). Le passage suivant, 5 minutes après, continue. */
async function autoBatch(env, W, st, manual) {
  const t = dakarNow();
  if (st.day !== t.day || st.finished) st = { day: t.day, startedAt: Date.now(), ok: 0, fail: 0, sent: 0, errs: [], done: [], manual: !!manual };
  const queue = (await autoQueue(env, W)).filter(c => /^221\d{9}$/.test(c.key) && st.done.indexOf(c.key) < 0);
  const part = queue.slice(0, 40), writes = [], nowTs = new Date().toISOString();
  let stop = false;
  for (const c of part) {
    if (stop) break;
    const name = clean(c.name, 60) || 'cher client', reply = contact(W.reply);
    const x = await sendReminder(env, String(W.phoneId).replace(/\D/g, ''), c.key, name, Math.round(c.due), reply);
    st.done.push(c.key);
    if (x.ok) {
      st.ok++; st.sent += Math.round(c.due);
      writes.push({ update: { name: FS.replace('https://firestore.googleapis.com/v1/', '') + '/clients/' + c.key, fields: { lastReminder: { integerValue: String(Date.now()) }, reminders: { integerValue: String(c.count + 1) }, lastReminderBy: { stringValue: 'envoi automatique' }, lastReminderDue: { integerValue: String(Math.round(c.due)) }, lastReminderHow: { stringValue: 'whatsapp-auto' } } }, updateMask: { fieldPaths: ['lastReminder', 'reminders', 'lastReminderBy', 'lastReminderDue', 'lastReminderHow'] } });
    } else {
      st.fail++; if (st.errs.length < 20) st.errs.push(c.name + ' : ' + x.error);
      if (+x.code === 131042 || +x.code === 190 || +x.code === 131031) stop = true; // paiement Meta, jeton ou compte bloqué : inutile d'insister
    }
  }
  st.finished = stop || queue.length <= part.length; st.left = stop ? queue.length - st.done.length : Math.max(0, queue.length - part.length);
  if (st.finished) {
    st.finishedAt = Date.now();
    if (st.ok || st.fail) writes.push({ update: { name: FS.replace('https://firestore.googleapis.com/v1/', '') + '/journal/auto-' + st.day + '-' + st.startedAt, fields: { type: { stringValue: 'relance' }, text: { stringValue: ('Rappels WhatsApp automatiques' + (st.manual ? ' (lancés à la main)' : '') + ' : ' + st.ok + ' client(s), ' + fmtF(st.sent) + ' F' + (st.fail ? ' · ' + st.fail + ' échec(s)' : '')).slice(0, 300) }, by: { stringValue: 'envoi automatique' }, byName: { stringValue: 'Envoi automatique' }, at: { timestampValue: nowTs } } } });
  }
  if (writes.length) { const tok = await saToken(env); await fetch(FS + ':commit', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes }) }); }
  await env.MEDIA.put(AUTO_KEY, JSON.stringify(st), { httpMetadata: { contentType: 'application/json' } });
  return st;
}
async function autoTick(env) {
  if (!env.GCP_SA || !env.WA_TOKEN) return;
  const W = waConf(await fsGet('settings/options')), t = dakarNow(), st = await autoState(env);
  if (st.day === t.day && st.finished && !st.manualOnly) return;           // déjà fait aujourd'hui
  if (!(st.day === t.day && !st.finished) && !autoDue(W, t)) return;        // ni en cours, ni l'heure
  try { await autoBatch(env, W, st.day === t.day ? st : {}, false); }
  catch (e) { await env.MEDIA.put(AUTO_KEY, JSON.stringify(Object.assign({}, st, { day: st.day || '', error: String(e.message || e).slice(0, 200), errorAt: Date.now() })), { httpMetadata: { contentType: 'application/json' } }); }
}
function fmtF(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
async function waRoutes(req, env, url, origin) {
  const tok = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/, '');
  let who; try { who = await verify(tok); } catch (e) { return out({ error: 'connexion' }, 401, origin); }
  if (req.method === 'GET' && url.pathname === '/wa/log') {
    const ro = await waRole(who.email, tok); if (!ro.read) return out({ error: 'refusé' }, 403, origin);
    const lg = await waLog(env), f = firsts(lg.items), nums = Object.keys(f.fin), known = await knownOf(env, nums, f.fin, f.fout), unknown = nums.filter(n => !known.has(n));
    const boss = OWNERS.includes(who.email.toLowerCase());
    /* Les messages des inconnus ne sortent du relais que pour le gérant. */
    if (!boss) lg.items = lg.items.map(it => Object.assign({}, it, { ev: (it.ev || []).filter(e => e.k !== 'ask' && e.k !== 'askdone') }));
    if (!boss && unknown.length) lg.items = lg.items.map(it => Object.assign({}, it, { ev: (it.ev || []).filter(e => !((e.k === 'msg' && unknown.includes(String(e.from))) || ((e.k === 'out' || e.k === 'status') && unknown.includes(String(e.to))))) }));
    return out(Object.assign(lg, { reply: ro.reply }, boss ? { unknown } : {}), 200, origin);
  }
  /* Écouter un vocal ou voir une photo gardés par le relais (mêmes personnes que pour lire les messages). */
  if (req.method === 'GET' && url.pathname.startsWith('/wa/media/')) {
    const ro = await waRole(who.email, tok); if (!ro.read) return out({ error: 'refusé' }, 403, origin);
    const mid = url.pathname.slice(10); if (!/^[A-Za-z0-9_-]{4,80}$/.test(mid)) return out({ error: 'chemin' }, 400, origin);
    const key = await hookKey(env); let o = await env.MEDIA.get('wa-media/' + key + '/' + mid);
    if (!o && env.WA_TOKEN && !/^out-/.test(mid)) { await saveMedia(env, key, mid); o = await env.MEDIA.get('wa-media/' + key + '/' + mid); }
    if (!o) return out({ error: 'introuvable' }, 404, origin);
    return new Response(o.body, { headers: Object.assign({ 'Content-Type': (o.httpMetadata && o.httpMetadata.contentType) || 'application/octet-stream', 'Cache-Control': 'private, max-age=3600' }, cors(origin)) });
  }
  /* Envoyer un message vocal (Ogg Opus, une seule voie) : même droit et même règle des 24 heures que pour répondre par écrit. */
  if (req.method === 'POST' && url.pathname === '/wa/voice') {
    const ro = await waRole(who.email, tok); if (!ro.reply) return out({ error: 'refusé' }, 403, origin);
    if (!env.WA_TOKEN) return out({ error: 'non configuré' }, 503, origin);
    const phoneId = String(url.searchParams.get('phoneId') || env.WA_PHONE_ID || '').replace(/\D/g, ''), to = String(url.searchParams.get('to') || '').replace(/\D/g, '');
    if (!/^\d{6,20}$/.test(phoneId)) return out({ error: 'numéro d\'envoi' }, 400, origin);
    if (!/^\d{8,15}$/.test(to)) return out({ error: 'numéro client' }, 400, origin);
    if ((req.headers.get('Content-Type') || '').split(';')[0] !== 'audio/ogg') return out({ error: 'type' }, 415, origin);
    if (!(await mayWrite(env, who.email, to))) return out({ error: 'numéro inconnu : réservé au gérant' }, 403, origin);
    const buf = await req.arrayBuffer(); if (buf.byteLength < 400) return out({ error: 'message vide' }, 400, origin); if (buf.byteLength > 3e6) return out({ error: 'trop long' }, 413, origin);
    if (new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'OggS') return out({ error: 'type' }, 415, origin);
    const fd = new FormData(); fd.append('messaging_product', 'whatsapp'); fd.append('type', 'audio/ogg'); fd.append('file', new Blob([buf], { type: 'audio/ogg' }), 'vocal.ogg');
    const up = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/media', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN }, body: fd });
    const uj = await up.json().catch(() => ({})); if (!uj.id) return out({ error: (uj.error && (uj.error.error_user_msg || uj.error.message)) || 'envoi du son refusé', code: uj.error && uj.error.code }, 502, origin);
    const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', {
      method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'audio', audio: { id: uj.id, voice: true } })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return out({ error: (d.error && (d.error.error_user_msg || d.error.message)) || 'whatsapp ' + r.status, code: d.error && d.error.code }, 502, origin);
    const id = (d.messages && d.messages[0] && d.messages[0].id) || '', name = 'out-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    await env.MEDIA.put('wa-media/' + (await hookKey(env)) + '/' + name, buf, { httpMetadata: { contentType: 'audio/ogg' } });
    await waNote(env, { k: 'out', id, to, text: '', type: 'audio', media: name, by: who.email.toLowerCase(), t: Math.floor(Date.now() / 1000) });
    return out({ ok: true, id, media: name }, 200, origin);
  }
  if (req.method === 'POST' && url.pathname === '/wa/reply') {
    const ro = await waRole(who.email, tok); if (!ro.reply) return out({ error: 'refusé' }, 403, origin);
    if (!env.WA_TOKEN) return out({ error: 'non configuré' }, 503, origin);
    const b = await req.json().catch(() => ({}));
    const phoneId = String(b.phoneId || env.WA_PHONE_ID || '').replace(/\D/g, ''), to = String(b.to || '').replace(/\D/g, '');
    const text = String(b.text || '').replace(/\r/g, '').trim().slice(0, 1000);
    if (!/^\d{6,20}$/.test(phoneId)) return out({ error: 'numéro d\'envoi' }, 400, origin);
    if (!/^\d{8,15}$/.test(to)) return out({ error: 'numéro client' }, 400, origin);
    if (text.length < 1) return out({ error: 'message vide' }, 400, origin);
    if (!(await mayWrite(env, who.email, to))) return out({ error: 'numéro inconnu : réservé au gérant' }, 403, origin);
    const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', {
      method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: text, preview_url: false } })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return out({ error: (d.error && (d.error.error_user_msg || d.error.message)) || 'whatsapp ' + r.status, code: d.error && d.error.code }, 502, origin);
    const id = (d.messages && d.messages[0] && d.messages[0].id) || '';
    await env.MEDIA.put('wa-log/' + (await hookKey(env)) + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.json', JSON.stringify({ at: Date.now(), ev: [{ k: 'out', id, to, text, by: who.email.toLowerCase(), t: Math.floor(Date.now() / 1000) }] }), { httpMetadata: { contentType: 'application/json' } });
    return out({ ok: true, id }, 200, origin);
  }
  if (url.pathname.startsWith('/wa/auto/')) {
    const ro = await waRole(who.email, tok), boss = OWNERS.includes(who.email.toLowerCase());
    if (!ro.read) return out({ error: 'refusé' }, 403, origin);
    const W = waConf(await fsGet('settings/options'));
    if (req.method === 'GET' && url.pathname === '/wa/auto/status') return out({ key: !!env.GCP_SA, on: !!W.on, state: await autoState(env) }, 200, origin);
    if (!boss) return out({ error: 'refusé' }, 403, origin);
    if (!env.GCP_SA) return out({ error: 'clé Google pas encore installée' }, 503, origin);
    try {
      if (req.method === 'POST' && url.pathname === '/wa/auto/preview') return out({ list: await autoQueue(env, W) }, 200, origin);
      if (req.method === 'POST' && url.pathname === '/wa/auto/run') {
        if (!W.phoneId) return out({ error: 'numéro d\'envoi' }, 400, origin);
        const t = dakarNow(), st = await autoState(env);
        return out({ state: await autoBatch(env, W, st.day === t.day && !st.finished ? st : {}, true) }, 200, origin);
      }
    } catch (e) { return out({ error: String(e.message || e).slice(0, 200) }, 502, origin); }
    return out({ error: 'chemin' }, 404, origin);
  }
  /* L'équipe fait prévenir un client depuis le numéro de l'entreprise : « véhicule prêt », ou un document (facture, devis, relevé).
     Elle ne choisit pas le texte. Si Meta n'a pas encore accepté le message, la demande attend chez le gérant (Messages WhatsApp). */
  if (req.method === 'POST' && url.pathname === '/wa/notify') {
    if (!(await waStaff(who.email, tok))) return out({ error: 'refusé' }, 403, origin);
    if (!env.WA_TOKEN) return out({ error: 'non configuré' }, 503, origin);
    const boss = OWNERS.includes(who.email.toLowerCase()), key = await hookKey(env);
    const isPdf = (req.headers.get('Content-Type') || '').split(';')[0] === 'application/pdf';
    let b = {}, buf = null;
    if (isPdf) { url.searchParams.forEach((v, k) => { b[k] = v; }); buf = await req.arrayBuffer(); if (buf.byteLength > 5e6) return out({ error: 'trop lourd' }, 413, origin); if (new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== '%PDF') return out({ error: 'type' }, 415, origin); }
    else b = await req.json().catch(() => ({}));
    /* Le gérant renvoie une demande en attente : on reprend ce qui avait été demandé. */
    if (b.ask) {
      if (!boss) return out({ error: 'refusé' }, 403, origin);
      const lg = await waLog(env); let A = null; lg.items.forEach(it => (it.ev || []).forEach(e => { if (e.k === 'ask' && e.id === b.ask) A = e; }));
      if (!A) return out({ error: 'demande introuvable' }, 404, origin);
      if (b.done) { await waNote(env, { k: 'askdone', id: A.id, by: who.email.toLowerCase(), t: Math.floor(Date.now() / 1000) }); return out({ ok: true }, 200, origin); }
      b = Object.assign({}, A, { ask: A.id });
      if (A.kind === 'doc' && A.media) { const o = await env.MEDIA.get('wa-media/' + key + '/' + A.media); if (!o) return out({ error: 'document plus disponible' }, 404, origin); buf = await o.arrayBuffer(); }
    }
    const kind = b.kind === 'doc' ? 'doc' : 'pret', phoneId = String(b.phoneId || env.WA_PHONE_ID || '').replace(/\D/g, ''), to = String(b.to || '').replace(/\D/g, '').replace(/^(\d{9})$/, '221$1');
    const name = clean(b.name, 60) || 'cher client', plate = clean(b.plate, 40) || 'votre véhicule', title = clean(b.title, 60) || 'votre document', addr = 'Cité Keur Gorgui rue 9 lot 14, Dakar. Pour appeler : ' + contact(b.contact);
    if (!/^\d{6,20}$/.test(phoneId)) return out({ error: 'numéro d\'envoi' }, 400, origin);
    if (!/^221\d{9}$/.test(to)) return out({ error: 'numéro client' }, 400, origin);
    if (kind === 'doc' && !buf) return out({ error: 'document manquant' }, 400, origin);
    let comps, tname, text, mid = '';
    if (kind === 'pret') { tname = 'vehicule_pret'; comps = [{ type: 'body', parameters: [name, plate, addr].map(t => ({ type: 'text', text: t })) }]; text = fill(PRET_TEXT, [name, plate, addr]); }
    else {
      const fd = new FormData(); fd.append('messaging_product', 'whatsapp'); fd.append('type', 'application/pdf'); fd.append('file', new Blob([buf], { type: 'application/pdf' }), (title.replace(/[^A-Za-z0-9_-]+/g, '-') || 'document') + '.pdf');
      const up = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/media', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN }, body: fd }); const uj = await up.json().catch(() => ({})); mid = uj.id || '';
      tname = 'document_client'; comps = [{ type: 'header', parameters: [{ type: 'document', document: { id: mid, filename: (title.replace(/[^A-Za-z0-9_-]+/g, '-') || 'document') + '.pdf' } }] }, { type: 'body', parameters: [name, title, contact(b.contact)].map(t => ({ type: 'text', text: t })) }];
      text = fill(DOC_TEXT, [name, title, contact(b.contact)]);
    }
    let r = null, d = {};
    if (kind === 'pret' || mid) {
      r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: tname, language: { code: 'fr' }, components: comps } }) });
      d = await r.json().catch(() => ({}));
    }
    if (r && r.ok) {
      const id = (d.messages && d.messages[0] && d.messages[0].id) || '';
      await waNote(env, { k: 'out', id, to, text, type: kind === 'doc' ? 'document' : 'text', by: who.email.toLowerCase(), tpl: kind, t: Math.floor(Date.now() / 1000) });
      if (b.ask) await waNote(env, { k: 'askdone', id: b.ask, by: who.email.toLowerCase(), t: Math.floor(Date.now() / 1000) });
      return out({ ok: true, sent: true }, 200, origin);
    }
    /* Pas encore possible (Meta n'a pas accepté le message, ou autre refus) : la demande attend chez le gérant. */
    const why = (d.error && (d.error.error_user_msg || d.error.message)) || (kind === 'doc' && !mid ? 'envoi du document refusé' : 'refusé');
    if (b.ask) return out({ error: why, code: d.error && d.error.code }, 502, origin);
    const askId = 'ask-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6); let media = '';
    if (kind === 'doc') { media = askId; await env.MEDIA.put('wa-media/' + key + '/' + askId, buf, { httpMetadata: { contentType: 'application/pdf' } }); }
    await waNote(env, { k: 'ask', id: askId, kind, to, name, plate: kind === 'pret' ? plate : undefined, title: kind === 'doc' ? title : undefined, media: media || undefined, text, why: String(why).slice(0, 160), by: who.email.toLowerCase(), byName: clean(b.byName, 60), t: Math.floor(Date.now() / 1000) });
    return out({ ok: true, queued: true }, 200, origin);
  }
  if (req.method === 'POST' && url.pathname === '/wa/rdv') {
    if (!(await waStaff(who.email, tok))) return out({ error: 'refusé' }, 403, origin);
    if (!env.WA_TOKEN) return out({ error: 'non configuré' }, 503, origin);
    const b = await req.json().catch(() => ({}));
    const phoneId = String(b.phoneId || env.WA_PHONE_ID || '').replace(/\D/g, ''), to = String(b.to || '').replace(/\D/g, '');
    const name = clean(b.name, 60) || 'cher client', when = clean(b.when, 60), what = clean(b.what, 120) || 'votre véhicule', addr = (clean(b.address, 120) || 'Cité Keur Gorgui, Dakar') + '. Pour appeler : ' + contact(b.contact);
    if (!/^\d{6,20}$/.test(phoneId)) return out({ error: 'numéro d\'envoi' }, 400, origin);
    if (!/^221\d{9}$/.test(to)) return out({ error: 'numéro client' }, 400, origin);
    if (when.length < 5) return out({ error: 'date' }, 400, origin);
    /* On essaie les modèles dans l'ordre : le premier que Meta a accepté part. */
    let r, d, used = '';
    for (const tn of RDV_NAMES) {
      r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', {
        method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: tn, language: { code: 'fr' },
          components: [{ type: 'body', parameters: [name, when, what, addr].map(t => ({ type: 'text', text: t })) }] } })
      });
      d = await r.json().catch(() => ({}));
      if (r.ok) { used = tn; break; }
    }
    if (!r.ok) return out({ error: (d.error && (d.error.error_user_msg || d.error.message)) || 'whatsapp ' + r.status, code: d.error && d.error.code }, 502, origin);
    const rid = (d.messages && d.messages[0] && d.messages[0].id) || '';
    if (rid) await waNote(env, { k: 'out', id: rid, to, text: fill(used === 'rdv_confirmation' ? RDV2_TEXT : RDV_TEXT, [name, when, what, addr]), by: who.email.toLowerCase(), tpl: 'rdv', t: Math.floor(Date.now() / 1000) });
    return out({ ok: true, id: rid, tpl: used }, 200, origin);
  }
  if (!(await waAllowed(who.email, tok))) return out({ error: 'refusé' }, 403, origin);
  if (req.method === 'GET' && url.pathname === '/wa/status') return out({ ready: !!env.WA_TOKEN, template: env.WA_TEMPLATE || 'rappel_solde' }, 200, origin);
  // Mise en place (gérant et entreprise seulement) : trouver le compte du numéro, l'enregistrer, soumettre le modèle.
  if (url.pathname.startsWith('/wa/setup/')) {
    if (!OWNERS.includes(who.email.toLowerCase())) return out({ error: 'refusé' }, 403, origin);
    if (!env.WA_TOKEN) return out({ error: 'non configuré' }, 503, origin);
    const g = async (path, method, body) => { const r = await fetch('https://graph.facebook.com/v21.0/' + path, { method: method || 'GET', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { ok: r.ok, data: await r.json().catch(() => ({})) }; };
    const b = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const phoneId = String(b.phoneId || url.searchParams.get('phoneId') || '').replace(/\D/g, '');
    const findWaba = async () => {
      const wid = String(b.wabaId || url.searchParams.get('wabaId') || env.WA_WABA_ID || '').replace(/\D/g, '');
      if (wid) { const p = await g(wid + '/phone_numbers?fields=id,display_phone_number,verified_name,name_status,code_verification_status,status,quality_rating'); const hit = p.ok && (p.data.data || []).find(x => x.id === phoneId); if (hit) return { waba: { id: wid }, phone: hit }; }
      const biz = String(b.businessId || url.searchParams.get('businessId') || env.WA_BUSINESS_ID || '1767650537626549').replace(/\D/g, '');
      const lists = [];
      for (const e of ['owned_whatsapp_business_accounts', 'client_whatsapp_business_accounts']) { const r = await g(biz + '/' + e + '?fields=id,name&limit=50'); if (r.ok) lists.push(...(r.data.data || [])); }
      for (const w of lists) { const p = await g(w.id + '/phone_numbers?fields=id,display_phone_number,verified_name,name_status,code_verification_status,status,quality_rating'); const hit = p.ok && (p.data.data || []).find(x => x.id === phoneId); if (hit) return { waba: w, phone: hit }; }
      return { accounts: lists.map(w => w.id + ' ' + w.name) };
    };
    if (url.pathname === '/wa/setup/graph') {
      // Lecture seule, pour vérifier la configuration chez Meta (jamais d'écriture ici).
      const p = String(url.searchParams.get('path') || ''); if (!/^[A-Za-z0-9_\/?=&,.{}()-]{1,300}$/.test(p) || /access_token/i.test(p)) return out({ error: 'chemin' }, 400, origin);
      const r = await g(p); return out(r.data, r.ok ? 200 : 502, origin);
    }
    if (url.pathname === '/wa/setup/hook') return out({ url: url.origin + '/wa/hook/' + (await hookKey(env)), verify: 'saloum' }, 200, origin);
    if (req.method === 'POST' && url.pathname === '/wa/setup/subscribe') {
      const wid = String(b.wabaId || env.WA_WABA_ID || '').replace(/\D/g, ''); if (!wid) return out({ error: 'compte' }, 400, origin);
      const r = await g(wid + '/subscribed_apps', 'POST'); const l = await g(wid + '/subscribed_apps');
      return out({ ok: r.ok, data: r.data, apps: l.data }, r.ok ? 200 : 502, origin);
    }
    if (url.pathname === '/wa/setup/log') return out(await waLog(env), 200, origin);
    if (url.pathname === '/wa/setup/info') {
      const f = await findWaba(); if (!f.waba) return out({ error: 'numéro introuvable', ...f }, 404, origin);
      const t = await g(f.waba.id + '/message_templates?fields=name,status,category,rejected_reason&limit=50');
      return out({ waba: f.waba, phone: f.phone, templates: t.ok ? t.data.data : t.data }, 200, origin);
    }
    const err = r => (r.data.error && (r.data.error.error_user_msg || r.data.error.message)) || 'refusé';
    /* Bloquer (ou débloquer) un inconnu chez Meta : il ne peut plus écrire au numéro. Et oublier ce que le relais savait d'un numéro (après l'avoir enregistré comme client). */
    if (req.method === 'POST' && url.pathname === '/wa/setup/block') {
      const user = String(b.user || '').replace(/\D/g, ''); if (!/^\d{8,15}$/.test(user) || !/^\d{6,20}$/.test(phoneId)) return out({ error: 'numéro' }, 400, origin);
      const r = await g(phoneId + '/block_users', b.undo ? 'DELETE' : 'POST', { messaging_product: 'whatsapp', block_users: [{ user: '+' + user }] });
      const bad = r.data && r.data.block_users && (r.data.block_users.failed_users || [])[0];
      return out(r.ok && !bad ? { ok: true } : { error: (bad && bad.errors && bad.errors[0] && (bad.errors[0].error_data && bad.errors[0].error_data.details || bad.errors[0].message)) || err(r) }, r.ok && !bad ? 200 : 502, origin);
    }
    if (url.pathname === '/wa/setup/blocked') { const r = await g(phoneId + '/block_users?limit=100'); return out(r.ok ? { list: (r.data.data || []).map(x => String(x.wa_id || x.user || '').replace(/\D/g, '')) } : { error: err(r) }, r.ok ? 200 : 502, origin); }
    if (req.method === 'POST' && url.pathname === '/wa/setup/forget') {
      const user = String(b.user || '').replace(/\D/g, ''), C = await knownLoad(env); if (C.n && C.n[user]) { delete C.n[user]; await env.MEDIA.put('wa-auto/connus.json', JSON.stringify(C), { httpMetadata: { contentType: 'application/json' } }); }
      return out({ ok: true }, 200, origin);
    }
    /* Profil que les clients voient sur WhatsApp : photo (le logo, pris sur notre propre site), présentation, adresse, site. */
    if (req.method === 'POST' && url.pathname === '/wa/setup/profile') {
      if (!/^\d{6,20}$/.test(phoneId)) return out({ error: 'numéro d\'envoi' }, 400, origin);
      const body = { messaging_product: 'whatsapp' };
      if (b.about) body.about = clean(b.about, 139);
      if (b.address) body.address = clean(b.address, 256);
      if (b.description) body.description = clean(b.description, 512);
      if (b.email) body.email = clean(b.email, 128);
      if (Array.isArray(b.websites)) body.websites = b.websites.slice(0, 2).map(x => clean(x, 256));
      if (b.vertical) body.vertical = clean(b.vertical, 30);
      if (b.logo) {
        const lu = String(b.logo);
        if (!/^https:\/\/gestion\.saloumuniversservices-groupe\.com\/img\/[a-z0-9.-]+\.(png|jpg)$/.test(lu)) return out({ error: 'image' }, 400, origin);
        const im = await fetch(lu); if (!im.ok) return out({ error: 'image introuvable' }, 502, origin);
        const buf = await im.arrayBuffer(), type = /\.png$/.test(lu) ? 'image/png' : 'image/jpeg';
        const app = await g('app'); if (!app.ok || !app.data.id) return out({ error: 'application', det: err(app) }, 502, origin);
        const up = await fetch('https://graph.facebook.com/v21.0/' + app.data.id + '/uploads?file_length=' + buf.byteLength + '&file_type=' + encodeURIComponent(type), { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN } });
        const uj = await up.json().catch(() => ({})); if (!uj.id) return out({ error: 'envoi image', det: (uj.error && uj.error.message) || '' }, 502, origin);
        const hr = await fetch('https://graph.facebook.com/v21.0/' + uj.id, { method: 'POST', headers: { Authorization: 'OAuth ' + env.WA_TOKEN, file_offset: '0' }, body: buf });
        const hj = await hr.json().catch(() => ({})); if (!hj.h) return out({ error: 'image refusée', det: (hj.error && hj.error.message) || '' }, 502, origin);
        body.profile_picture_handle = hj.h;
      }
      const r = await g(phoneId + '/whatsapp_business_profile', 'POST', body);
      return out(r.ok ? { ok: true, photo: !!body.profile_picture_handle } : { error: err(r) }, r.ok ? 200 : 502, origin);
    }
    if (req.method === 'POST' && url.pathname === '/wa/setup/addphone') {
      const wid = String(b.wabaId || '').replace(/\D/g, ''), num = String(b.number || '').replace(/\D/g, '');
      if (!wid || num.length !== 9) return out({ error: 'compte ou numéro' }, 400, origin);
      const r = await g(wid + '/phone_numbers', 'POST', { cc: '221', phone_number: num, verified_name: String(b.name || 'Saloum Univers Services Groupe').slice(0, 60) });
      return out(r.ok ? { ok: true, id: r.data.id } : { error: err(r) }, r.ok ? 200 : 502, origin);
    }
    if (req.method === 'POST' && url.pathname === '/wa/setup/code') {
      const r = await g(phoneId + '/request_code', 'POST', { code_method: b.method === 'VOICE' ? 'VOICE' : 'SMS', language: 'fr' });
      return out(r.ok ? { ok: true } : { error: err(r) }, r.ok ? 200 : 502, origin);
    }
    if (req.method === 'POST' && url.pathname === '/wa/setup/verify') {
      const r = await g(phoneId + '/verify_code', 'POST', { code: String(b.code || '').replace(/\D/g, '') });
      return out(r.ok ? { ok: true } : { error: err(r) }, r.ok ? 200 : 502, origin);
    }
    if (req.method === 'POST' && url.pathname === '/wa/setup/register') {
      const pin = String(b.pin || '').replace(/\D/g, ''); if (pin.length !== 6) return out({ error: 'code à 6 chiffres' }, 400, origin);
      const r = await g(phoneId + '/register', 'POST', { messaging_product: 'whatsapp', pin });
      return out(r.ok ? { ok: true } : { error: (r.data.error && (r.data.error.error_user_msg || r.data.error.message)) || 'refusé' }, r.ok ? 200 : 502, origin);
    }
    if (req.method === 'POST' && url.pathname === '/wa/setup/template') {
      const f = await findWaba(); if (!f.waba) return out({ error: 'numéro introuvable', ...f }, 404, origin);
      if (b.which === 'pret') {
        const r3 = await g(f.waba.id + '/message_templates', 'POST', { name: 'vehicule_pret', language: 'fr', category: 'UTILITY', components: [
          { type: 'BODY', text: PRET_TEXT, example: { body_text: [['Moussa Diop', 'DK-1234-A', 'Cité Keur Gorgui rue 9 lot 14, Dakar. Pour appeler : Mandiaye MBOW 77 948 36 90']] } },
          { type: 'FOOTER', text: 'Saloum Automobile' }] });
        return out(r3.ok ? { ok: true, id: r3.data.id, status: r3.data.status } : { error: err(r3) }, r3.ok ? 200 : 502, origin);
      }
      if (b.which === 'doc') {
        /* Meta demande un exemple de document : on l'envoie d'abord, puis on soumet le modèle. */
        const pdf = new TextEncoder().encode(SAMPLE_PDF), app = await g('app'); if (!app.ok || !app.data.id) return out({ error: 'application' }, 502, origin);
        const up = await fetch('https://graph.facebook.com/v21.0/' + app.data.id + '/uploads?file_length=' + pdf.byteLength + '&file_type=application%2Fpdf', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN } });
        const uj = await up.json().catch(() => ({})); if (!uj.id) return out({ error: 'exemple', det: (uj.error && uj.error.message) || '' }, 502, origin);
        const hr = await fetch('https://graph.facebook.com/v21.0/' + uj.id, { method: 'POST', headers: { Authorization: 'OAuth ' + env.WA_TOKEN, file_offset: '0' }, body: pdf });
        const hj = await hr.json().catch(() => ({})); if (!hj.h) return out({ error: 'exemple refusé', det: (hj.error && hj.error.message) || '' }, 502, origin);
        const r4 = await g(f.waba.id + '/message_templates', 'POST', { name: 'document_client', language: 'fr', category: 'UTILITY', components: [
          { type: 'HEADER', format: 'DOCUMENT', example: { header_handle: [hj.h] } },
          { type: 'BODY', text: DOC_TEXT, example: { body_text: [['Moussa Diop', 'Facture F-0001', 'Mandiaye MBOW 77 948 36 90 ou Abdoulaye MBOW 77 537 40 30']] } },
          { type: 'FOOTER', text: 'Saloum Univers Services Groupe' }] });
        return out(r4.ok ? { ok: true, id: r4.data.id, status: r4.data.status } : { error: err(r4) }, r4.ok ? 200 : 502, origin);
      }
      if (b.which === 'rdv' || b.which === 'rdv2') {
        const r2 = await g(f.waba.id + '/message_templates', 'POST', { name: b.which === 'rdv2' ? 'rdv_confirmation' : 'rdv_accueil', language: 'fr', category: 'UTILITY', components: [
          { type: 'BODY', text: b.which === 'rdv2' ? RDV2_TEXT : RDV_TEXT, example: { body_text: [['Moussa Diop', 'le 02/12/2026 à 10:00', 'votre véhicule DK-1234-A (vidange)', 'Cité Keur Gorgui, Dakar']] } },
          { type: 'FOOTER', text: 'Saloum Automobile' }] });
        return out(r2.ok ? { ok: true, id: r2.data.id, status: r2.data.status } : { error: (r2.data.error && (r2.data.error.error_user_msg || r2.data.error.message)) || 'refusé' }, r2.ok ? 200 : 502, origin);
      }
      const r = await g(f.waba.id + '/message_templates', 'POST', { name: env.WA_TEMPLATE || 'rappel_solde', language: 'fr', category: 'UTILITY', components: [
        { type: 'BODY', text: 'Bonjour {{1}},\nPetit rappel amical : il reste {{2}} F à régler sur votre compte chez nous. Votre paiement nous aide à continuer à bien vous servir.\nPour toute question : {{3}}.\nMerci pour votre confiance.', example: { body_text: [['Moussa Diop', '45 000', '77 948 36 90']] } },
        { type: 'FOOTER', text: 'Saloum Univers Services Groupe' }] });
      return out(r.ok ? { ok: true, id: r.data.id, status: r.data.status } : { error: (r.data.error && (r.data.error.error_user_msg || r.data.error.message)) || 'refusé' }, r.ok ? 200 : 502, origin);
    }
    return out({ error: 'chemin' }, 404, origin);
  }
  if (req.method === 'POST' && url.pathname === '/wa/send') {
    if (!env.WA_TOKEN) return out({ error: 'non configuré' }, 503, origin);
    const b = await req.json().catch(() => ({}));
    const phoneId = String(b.phoneId || env.WA_PHONE_ID || '').replace(/\D/g, ''), to = String(b.to || '').replace(/\D/g, '');
    const name = String(b.name || '').replace(/[\n\r\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 60) || 'cher client';
    const amount = Math.round(+b.amount || 0), reply = contact(b.reply);
    if (!/^\d{6,20}$/.test(phoneId)) return out({ error: 'numéro d\'envoi' }, 400, origin);
    if (!/^221\d{9}$/.test(to)) return out({ error: 'numéro client' }, 400, origin);
    if (!(amount > 0) || amount > 1e9) return out({ error: 'montant' }, 400, origin);
    const x = await sendReminder(env, phoneId, to, name, amount, reply, who.email.toLowerCase());
    if (!x.ok) return out({ error: x.error, code: x.code }, 502, origin);
    return out({ ok: true, id: x.id }, 200, origin);
  }
  return out({ error: 'chemin' }, 404, origin);
}

export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(autoTick(env)); },
  async fetch(req, env, ctx) {
    const origin = req.headers.get('Origin') || '';
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    const url = new URL(req.url);
    if (url.pathname.startsWith('/pay/')) return payRoutes(req, env, url, origin);
    if (url.pathname.startsWith('/wa/hook/')) return waHook(req, env, url, ctx);
    if (url.pathname.startsWith('/wa/')) return waRoutes(req, env, url, origin);
    // Lecture d'une photo de l'atelier avec CORS (pour la mettre dans un PDF ou la partager).
    if (req.method === 'GET' && url.pathname.startsWith('/p/')) {
      const p = decodeURIComponent(url.pathname.slice(3));
      if (!/^photos\/rep-[A-Za-z0-9_-]{1,40}\/[A-Za-z0-9._-]{1,80}$/.test(p)) return out({ error: 'chemin' }, 400, origin);
      const o = await env.MEDIA.get(p); if (!o) return out({ error: 'introuvable' }, 404, origin);
      return new Response(o.body, { headers: Object.assign({ 'Content-Type': (o.httpMetadata && o.httpMetadata.contentType) || 'image/jpeg', 'Cache-Control': 'public, max-age=86400' }, cors(origin)) });
    }
    const path = decodeURIComponent(url.pathname.replace(/^\/o\//, ''));
    if (!url.pathname.startsWith('/o/') || !PREFIX.test(path) || path.includes('..')) return out({ error: 'chemin' }, 400, origin);
    const tok = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/, '');
    let who;
    try { who = await verify(tok); } catch (e) { return out({ error: 'connexion' }, 401, origin); }
    if (!(await allowed(who.email, tok, path))) return out({ error: 'refusé' }, 403, origin);
    if (req.method === 'PUT') {
      const type = (req.headers.get('Content-Type') || '').split(';')[0];
      if (!TYPES.includes(type)) return out({ error: 'type' }, 415, origin);
      const len = +req.headers.get('Content-Length') || 0;
      if (len > MAX) return out({ error: 'trop lourd' }, 413, origin);
      await env.MEDIA.put(path, req.body, { httpMetadata: { contentType: type, cacheControl: 'public, max-age=31536000, immutable' }, customMetadata: { by: who.email } });
      return out({ ok: true, path }, 200, origin);
    }
    if (req.method === 'DELETE') {
      // Efface un fichier, ou tout un dossier si le chemin finit par « / ».
      if (path.endsWith('/')) {
        let n = 0, cursor;
        do { const l = await env.MEDIA.list({ prefix: path, cursor }); if (l.objects.length) { await env.MEDIA.delete(l.objects.map(o => o.key)); n += l.objects.length; } cursor = l.truncated ? l.cursor : null; } while (cursor);
        return out({ ok: true, deleted: n }, 200, origin);
      }
      await env.MEDIA.delete(path);
      return out({ ok: true }, 200, origin);
    }
    return out({ error: 'méthode' }, 405, origin);
  }
};
