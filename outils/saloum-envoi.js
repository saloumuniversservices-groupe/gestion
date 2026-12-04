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
async function metaSig(secret, body, head) {
  try {
    const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(body)));
    const hex = 'sha256=' + [...mac].map(b => b.toString(16).padStart(2, '0')).join('');
    if (hex.length !== head.length) return false;
    let d = 0; for (let i = 0; i < hex.length; i++) d |= hex.charCodeAt(i) ^ head.charCodeAt(i);
    return d === 0;
  } catch (e) { return false; }
}
async function sigNote(env, ok) {
  try {
    const o = await env.MEDIA.get('wa-log/_signature.json'); const c = o ? await o.json() : { ok: 0, faux: 0 };
    if (ok) { c.ok++; c.lastOk = Date.now(); } else { c.faux++; c.lastFaux = Date.now(); }
    await env.MEDIA.put('wa-log/_signature.json', JSON.stringify(c), { httpMetadata: { contentType: 'application/json' } });
  } catch (e) {}
}
async function waHook(req, env, url, ctx) {
  const key = await hookKey(env);
  if (!env.WA_TOKEN || url.pathname !== '/wa/hook/' + key) return new Response('introuvable', { status: 404 });
  if (req.method === 'GET') return new Response(url.searchParams.get('hub.mode') === 'subscribe' ? (url.searchParams.get('hub.challenge') || '') : 'ok', { status: 200 });
  if (req.method !== 'POST') return new Response('ok');
  const body = await req.text(); if (body.length > 200000) return new Response('ok');
  // Signature de Meta (X-Hub-Signature-256) : prouve que le message vient vraiment de Meta.
  // Avec la clé secrète META_SECRET : on vérifie et on note le résultat ; avec META_STRICT = 1, un faux message est refusé.
  if (env.META_SECRET) {
    const sig = await metaSig(env.META_SECRET, body, req.headers.get('x-hub-signature-256') || '');
    if (ctx) ctx.waitUntil(sigNote(env, sig));
    if (!sig && env.META_STRICT === '1') return new Response('ok');
  }
  let j; try { j = JSON.parse(body); } catch (e) { return new Response('ok'); }
  const ev = [];
  (j.entry || []).forEach(e => (e.changes || []).forEach(c => {
    const v = c.value || {};
    (v.statuses || []).forEach(x => ev.push({ k: 'status', id: x.id, to: x.recipient_id, status: x.status, t: +x.timestamp || 0, err: (x.errors || []).map(y => ({ code: y.code, title: y.title, msg: y.message, det: y.error_data && y.error_data.details })) }));
    (v.messages || []).forEach(m => {
      const md = m.audio || m.image || m.document || null, mid = md && /^[A-Za-z0-9_-]{4,80}$/.test(String(md.id || '')) ? String(md.id) : '';
      ev.push({ k: 'msg', id: m.id, from: m.from, t: +m.timestamp || 0, type: m.type, text: (m.text && String(m.text.body || '').slice(0, 1000)) || (m.image && m.image.caption ? String(m.image.caption).slice(0, 1000) : undefined), media: mid || undefined, name: (((v.contacts || [])[0] || {}).profile || {}).name || '' });
      if (mid && ctx) ctx.waitUntil(saveMedia(env, key, mid));
      if (ctx && m.from && ['text', 'audio', 'image', 'document', 'video'].indexOf(m.type) >= 0 && v.metadata && v.metadata.phone_number_id) ctx.waitUntil(aiHandle(env, { id: m.id, from: String(m.from), type: m.type, text: m.text ? String(m.text.body || '').slice(0, 1000) : ((m.image || m.document || {}).caption ? String((m.image || m.document).caption).slice(0, 500) : ''), name: (((v.contacts || [])[0] || {}).profile || {}).name || '', media: (m.image || m.document || m.audio || {}).id || '', mime: (m.image || m.document || m.audio || {}).mime_type || '', file: m.document ? String(m.document.filename || '').slice(0, 120) : '' }, String(v.metadata.phone_number_id)));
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
/* ---------- Coffre privé dans le stockage R2 ----------
   Le stockage sert les photos au public (medias.saloumuniversservices-groupe.com). Tout ce qui est privé (discussions, tâches, abonnés,
   journaux WhatsApp, vocaux et photos des clients) est rangé sous un dossier au nom secret, impossible à deviner, dérivé d'une clé secrète.
   Seuls « spins/ », « photos/ » et « models/ » restent à leur place publique. */
const PRIV = /^(ai|wa-log|wa-media|wa-auto|push)\//;
let PRIV_ROOT = null;
/* Le nom du coffre est tiré au hasard une seule fois, puis retrouvé en lisant le stockage (la liste n'est jamais visible depuis l'extérieur). */
async function privRoot(env) {
  if (PRIV_ROOT) return PRIV_ROOT; const raw = env.MEDIA_RAW || env.MEDIA;
  const find = async () => ((await raw.list({ prefix: 'priv/', delimiter: '/' })).delimitedPrefixes || []).filter(x => /^priv\/[0-9a-f]{40}\/$/.test(x)).sort()[0];
  let r = await find();
  if (!r) { const b = crypto.getRandomValues(new Uint8Array(20)); await raw.put('priv/' + [...b].map(x => x.toString(16).padStart(2, '0')).join('') + '/_coffre', String(Date.now())); r = await find(); }
  PRIV_ROOT = r; return r;
}
let CUR_ENV = null; /* le relais lit les réglages avec son compte de service (ils ne sont plus publics) */
function vault(env) {
  if (env) CUR_ENV = env;
  if (!env || !env.MEDIA || env.__vault) return env; const raw = env.MEDIA;
  const m = async k => PRIV.test(k) ? (await privRoot(env)) + k : k;
  const V = {
    async get(k, o) { const nk = await m(k); const x = await raw.get(nk, o); if (x || nk === k) return x; return raw.get(k, o); /* ancien emplacement, le temps du déménagement */ },
    async head(k) { const nk = await m(k); return (await raw.head(nk)) || (nk !== k ? raw.head(k) : null); },
    async put(k, v, o) { return raw.put(await m(k), v, o); },
    async delete(k) { const l = [].concat(k); const nk = await Promise.all(l.map(m)); await raw.delete(Array.isArray(k) ? nk : nk[0]); const old = l.filter((x, i) => nk[i] !== x); if (old.length) { try { await raw.delete(old); } catch (e) {} } },
    async list(o) { o = o || {}; const pre = o.prefix || ''; if (!PRIV.test(pre)) return raw.list(o); const root = await privRoot(env);
      const a = await raw.list(Object.assign({}, o, { prefix: root + pre })); const objs = a.objects.map(x => Object.assign({}, x, { key: x.key.slice(root.length) }));
      if (!o.cursor) { const b = await raw.list(Object.assign({}, o, { prefix: pre, cursor: undefined })); const seen = new Set(objs.map(x => x.key)); b.objects.forEach(x => { if (!seen.has(x.key)) objs.push(x); }); }
      return Object.assign({}, a, { objects: objs }); }
  };
  return Object.assign({}, env, { MEDIA: V, MEDIA_RAW: raw, __vault: true });
}
/* Déménagement des anciens fichiers privés vers le coffre (par paquets, à chaque passage de 5 minutes), puis effacement des anciennes copies publiques. */
async function vaultMove(env) {
  const raw = env.MEDIA_RAW || env.MEDIA, root = await privRoot(env); if (await raw.head(root + '_demenage-fini')) return;
  let moved = 0;
  for (const pre of ['ai/', 'wa-auto/', 'push/', 'wa-log/', 'wa-media/']) {
    const l = await raw.list({ prefix: pre, limit: 200 });
    for (const o of l.objects) { if (moved >= 150) return; const x = (await raw.head(root + o.key)) ? null : await raw.get(o.key); if (x) { await raw.put(root + o.key, await x.arrayBuffer(), { httpMetadata: x.httpMetadata, customMetadata: x.customMetadata }); } await raw.delete(o.key); moved++; }
  }
  if (!moved) await raw.put(root + '_demenage-fini', String(Date.now()));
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
/* Relances voulues par le propriétaire (déc. 2026) : tous les jours à 10 h sauf le dimanche, chaque client qui a une facture à crédit
   de plus de 10 jours, jamais plus de 2 rappels par client sur 7 jours (et au moins 3 jours entre deux rappels).
   Un client qui conteste est retiré des relances (relanceStop) jusqu'à ce que Mandiaye vérifie et les reprenne. */
function waConf(f) { const w = (f && f.wa && fsVal(f.wa)) || {}; return Object.assign({ on: false, days: [1, 2, 3, 4, 5, 6], dates: [], hour: 10, scope: 'j10', lateDays: 10, skip: 3, maxWeek: 2, phoneId: '', reply: CONTACT }, w); }
/* ---------- Relevé de compte en PDF, fabriqué par le relais (sans le logiciel ouvert) ---------- */
const RCOS = {
  SA: { name: 'SALOUM AUTOMOBILE', line: 'Cité Keur Gorgui, en face ANASER, Dakar · 77 948 36 90 · saloumautomobilesn@gmail.com', ids: 'NINEA 008150584 1C1 · RCCM SN.DKR.2020.A.26454', bank: 'BANK OF AFRICA SÉNÉGAL · SN100 01025 003283590004 93', rgb: '0.839 0.196 0.173', file: 'Saloum-Automobile' },
  SUNUS: { name: 'SALOUM UNIVERS SERVICES GROUPE SARL', line: 'PAU4 Villa N°186, Dakar · 77 234 68 78 · sunsgroupesarl@gmail.com', ids: 'NINEA 012911922 · RCCM SN.DKR.2026.B.10704', bank: 'CBAO SÉNÉGAL · SN08SN0 120122803621706940197', rgb: '0.075 0.365 0.055', file: 'SUNS-Groupe' }
};
/* Petit fabricant de PDF (police Helvetica, accents français) : une page A4 tous les 30 lignes. */
function pdfMake(pages) {
  const enc = t => String(t).replace(/[’‘]/g, "'").replace(/[–—]/g, '-').replace(/\u202f|\u00a0/g, ' ').replace(/[^\x20-\xff]/g, '?').replace(/[\\()]/g, m => '\\' + m);
  const objs = [], add = o => { objs.push(o); return objs.length; };
  add('<< /Type /Catalog /Pages 2 0 R >>'); add('');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids = pages.map(ops => {
    const str = ops.map(o => o.t !== undefined ? 'BT /F' + (o.b ? 2 : 1) + ' ' + o.s + ' Tf ' + (o.c || '0.1 0.1 0.1') + ' rg ' + o.x.toFixed(1) + ' ' + o.y.toFixed(1) + ' Td (' + enc(o.t) + ') Tj ET' : (o.c || '0.9 0.9 0.9') + ' rg ' + [o.x, o.y, o.w, o.h].map(v => v.toFixed(1)).join(' ') + ' re f').join('\n');
    const c = add('<< /Length ' + str.length + ' >>\nstream\n' + str + '\nendstream');
    return add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + c + ' 0 R >>');
  });
  objs[1] = '<< /Type /Pages /Kids [' + kids.map(k => k + ' 0 R').join(' ') + '] /Count ' + kids.length + ' >>';
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const off = [];
  objs.forEach((o, i) => { off.push(out.length); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  const x = out.length; out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + off.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + x + '\n%%EOF';
  const b = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) b[i] = out.charCodeAt(i) & 255; return b;
}
/* Largeur approximative d'un texte Helvetica (pour aligner les montants à droite). */
const pdfW = (t, s) => String(t).split('').reduce((w, ch) => w + (/[0-9]/.test(ch) ? 556 : ch === ' ' ? 278 : /[A-Z]/.test(ch) ? 667 : /[.,:'il]/.test(ch) ? 278 : 556), 0) * s / 1000;
function pdfStatement(co, name, phone, rows, payTxt) {
  const C = RCOS[co] || RCOS.SA, day = t => new Date(t).toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar' }), F = n => fmtF(Math.round(n)) + ' F';
  const pages = [], per = 30, tot = rows.reduce((a, r) => a + r.r, 0), totM = rows.reduce((a, r) => a + r.m, 0);
  for (let i = 0; i < Math.max(1, rows.length); i += per) {
    const P = [], first = i === 0; let y = 800; pages.push(P);
    const T = (t, x, yy, s, b, c) => P.push({ t, x, y: yy, s, b, c }), Rt = (t, x, yy, s, b, c) => T(t, x - pdfW(t, s) - (b ? pdfW(t, s) * 0.06 : 0), yy, s, b, c);
    P.push({ x: 0, y: 812, w: 595, h: 30, c: C.rgb });
    T(C.name, 40, 822, 14, true, '1 1 1');
    T(C.line, 40, 796, 8.5); T(C.ids, 40, 784, 8.5);
    y = 752; T('RELEVÉ DE COMPTE' + (first ? '' : ' (suite)'), 40, y, 16, true); Rt('au ' + day(Date.now()), 555, y, 10);
    y -= 24; T('Client : ' + name, 40, y, 11, true); Rt('Tél. +' + phone, 555, y, 10);
    y -= 22; P.push({ x: 36, y: y - 5, w: 523, h: 18, c: '0.93 0.93 0.93' });
    T('Facture', 40, y, 9, true); T('Date', 160, y, 9, true); Rt('Montant', 375, y, 9, true); Rt('Déjà payé', 465, y, 9, true); Rt('Reste à payer', 555, y, 9, true);
    rows.slice(i, i + per).forEach(r => { y -= 18; T(r.no || '-', 40, y, 9.5); T(day(r.d), 160, y, 9.5); T(Math.floor((Date.now() - r.d) / 864e5) + ' j', 225, y, 8, false, '0.45 0.45 0.45'); Rt(F(r.m), 375, y, 9.5); Rt(F(r.p), 465, y, 9.5, false, '0.1 0.45 0.1'); Rt(F(r.r), 555, y, 9.5, true); });
    if (i + per >= rows.length) {
      y -= 52; P.push({ x: 300, y: y - 8, w: 259, h: 46, c: '0.96 0.96 0.96' });
      T('Total des factures', 308, y + 22, 9.5); Rt(F(totM), 551, y + 22, 9.5);
      T('Déjà payé', 308, y + 8, 9.5, false, '0.1 0.45 0.1'); Rt('- ' + F(totM - tot), 551, y + 8, 9.5, false, '0.1 0.45 0.1');
      y -= 26; P.push({ x: 300, y: y - 8, w: 259, h: 24, c: C.rgb });
      T('Total à payer', 308, y, 11, true, '1 1 1'); Rt(F(tot), 551, y, 13, true, '1 1 1');
      y -= 40; T('Merci de votre confiance !', 40, y, 12, true);
      const words = payTxt.split(' '); let line = ''; y -= 18;
      words.forEach(w => { if (pdfW(line + ' ' + w, 9) > 515) { T(line, 40, y, 9, false, '0.35 0.35 0.35'); y -= 13; line = w; } else line = line ? line + ' ' + w : w; });
      if (line) { T(line, 40, y, 9, false, '0.35 0.35 0.35'); y -= 13; }
      T('Compte en banque : ' + C.bank, 40, y, 9, false, '0.35 0.35 0.35');
      T('Si vous avez déjà payé, merci de ne pas tenir compte de ce relevé et de nous envoyer votre reçu.', 40, y - 13, 9, false, '0.35 0.35 0.35');
    }
  }
  return pdfMake(pages);
}
/* Envoie le relevé (un PDF par société) avec le modèle « document_client » accepté par Meta. Renvoie le nombre de PDF partis. */
async function sendStatements(env, phoneId, c, name, reply) {
  const by = {}; (c.rows || []).forEach(r => { (by[r.co] = by[r.co] || []).push(r); });
  let n = 0;
  for (const co of Object.keys(by)) {
    const buf = pdfStatement(co, name, c.key, by[co], 'Paiement en espèces, ou à distance par Wave ou Orange Money au 77 948 36 90, avec votre nom en motif. Pour toute question : ' + reply + '.');
    const title = 'Relevé de compte ' + (co === 'SUNUS' ? 'SUNS Groupe' : 'Saloum Automobile'), fn = 'Releve-' + RCOS[co].file + '.pdf';
    const fd = new FormData(); fd.append('messaging_product', 'whatsapp'); fd.append('type', 'application/pdf'); fd.append('file', new Blob([buf], { type: 'application/pdf' }), fn);
    const up = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/media', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN }, body: fd });
    const mid = ((await up.json().catch(() => ({}))).id) || ''; if (!mid) continue;
    const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to: c.key, type: 'template', template: { name: 'document_client', language: { code: 'fr' }, components: [{ type: 'header', parameters: [{ type: 'document', document: { id: mid, filename: fn } }] }, { type: 'body', parameters: [name, title, reply].map(t => ({ type: 'text', text: t })) }] } }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok) { n++; const id = (d.messages && d.messages[0] && d.messages[0].id) || ''; if (id) await waNote(env, { k: 'out', id, to: c.key, text: fill(DOC_TEXT, [name, title, reply]), type: 'document', by: 'auto', tpl: 'doc', t: Math.floor(Date.now() / 1000) }); }
  }
  return n;
}
/* Le client peut-il recevoir un rappel maintenant ? (règles de la semaine) */
function remindOk(W, c, now) {
  if (c.stop) return false;
  /* Exception choisie par Mandiaye : pause jusqu'à une date (ex. « il paie dans 20 jours »), ou rythme à lui. */
  if (c.until && now < c.until) return false;
  if (c.every && c.last && now - c.last < c.every * 864e5) return false;
  const week = (c.log || []).filter(t => now - t < 7 * 864e5).length;
  if (week >= (+W.maxWeek || 2)) return false;
  if (+W.skip && c.last && now - c.last < (+W.skip) * 864e5) return false;
  return true;
}
function keyOfPhone(p) { let d = String(p || '').replace(/\D/g, ''); if (d.length === 9) d = '221' + d; return d; }
/* Même calcul que le logiciel (clients.js : debtsOnce + relQueue). */
async function autoQueue(env, W) {
  const tok = await saToken(env);
  const [sales, pays, rets, cls] = await Promise.all([
    fsQuery(tok, 'sales', ['total', 'status', 'clientKey', 'client', 'at', 'oldAt', 'no', 'company', 'oldTotal'], ['pay', 'credit']),
    fsQuery(tok, 'payments', ['saleId', 'amount']), fsQuery(tok, 'returns', ['saleId', 'amount', 'refundMode']), fsQuery(tok, 'clients', ['name', 'lastReminder', 'reminders', 'remindLog', 'relanceStop', 'relanceUntil', 'relanceEvery'])]);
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
    return { key: k, name: info.name || (open[0].client && open[0].client.name) || 'Client', due: open.reduce((t, s) => t + s.left, 0), late: Math.max.apply(null, open.map(s => Math.floor((now - dateOf(s)) / 86400000))), n: open.length, last: +info.lastReminder || 0, count: +info.reminders || 0,
      log: (Array.isArray(info.remindLog) ? info.remindLog : []).map(Number).filter(Boolean), stop: !!info.relanceStop, until: +info.relanceUntil || 0, every: +info.relanceEvery || 0,
      /* Les factures du relevé : montant d'origine, déjà payé, reste (une facture reprise de l'ancien logiciel garde son montant d'origine). */
      rows: open.slice().sort((x, y) => dateOf(x) - dateOf(y)).map(s => { const m = Math.max(+s.oldTotal || 0, +s.total || 0); return { no: String(s.no || '').slice(0, 24), d: dateOf(s), co: s.company === 'SUNUS' ? 'SUNUS' : 'SA', m, p: Math.max(0, m - s.left), r: s.left }; }) };
  }).filter(c => (W.scope === 'tous' || (W.scope === 'retard' ? c.late > 30 : c.late >= (+W.lateDays || 10))) && remindOk(W, c, now)).sort((x, y) => y.due - x.due);
}
const AUTO_KEY = 'wa-auto/etat.json';
async function autoState(env) { const o = await env.MEDIA.get(AUTO_KEY); if (!o) return {}; try { return JSON.parse(await o.text()); } catch (e) { return {}; } }
function dakarNow() { const d = new Date(); return { day: d.toISOString().slice(0, 10), wd: d.getUTCDay(), dom: d.getUTCDate(), hour: d.getUTCHours() }; } // Dakar est à l'heure universelle, sans changement d'heure
function autoDue(W, t) { return !!W.on && !!W.phoneId && ((W.days || []).indexOf(t.wd) >= 0 || (W.dates || []).indexOf(t.dom) >= 0) && t.hour >= (+W.hour || 0) && t.hour < 22; }
/* Un paquet d'envois (40 au plus par passage, pour rester sous les limites du relais). Le passage suivant, 5 minutes après, continue. */
async function autoBatch(env, W, st, manual) {
  const t = dakarNow();
  if (st.day !== t.day || st.finished) st = { day: t.day, startedAt: Date.now(), ok: 0, fail: 0, sent: 0, errs: [], done: [], tries: {}, verify: [], manual: !!manual };
  st.tries = st.tries || {}; st.verify = st.verify || [];
  const queue = (await autoQueue(env, W)).filter(c => /^221\d{9}$/.test(c.key) && st.done.indexOf(c.key) < 0);
  const pdf = W.pdf !== false, part = queue.slice(0, pdf ? 12 : 40), writes = [], nowTs = new Date().toISOString();
  let stop = false;
  for (const c of part) {
    if (stop) break;
    const name = clean(c.name, 60) || 'cher client', reply = contact(W.reply);
    const x = await sendReminder(env, String(W.phoneId).replace(/\D/g, ''), c.key, name, Math.round(c.due), reply);
    /* Un envoi refusé est réessayé 2 fois (aux passages suivants, 5 minutes plus tard), puis noté « à vérifier ». */
    if (!x.ok && !(+x.code === 131042 || +x.code === 190 || +x.code === 131031) && (st.tries[c.key] || 0) < 2) { st.tries[c.key] = (st.tries[c.key] || 0) + 1; continue; }
    st.done.push(c.key);
    /* Avec chaque rappel : le relevé de compte en PDF (un par société), envoyé juste après le message. */
    if (x.ok && pdf) { try { const n = await sendStatements(env, String(W.phoneId).replace(/\D/g, ''), c, name, reply); st.pdf = (st.pdf || 0) + n; } catch (e) { st.pdfFail = (st.pdfFail || 0) + 1; } }
    if (x.ok) {
      st.ok++; st.sent += Math.round(c.due);
      writes.push({ update: { name: FS.replace('https://firestore.googleapis.com/v1/', '') + '/clients/' + c.key, fields: { lastReminder: { integerValue: String(Date.now()) }, reminders: { integerValue: String(c.count + 1) }, lastReminderBy: { stringValue: 'envoi automatique' }, lastReminderDue: { integerValue: String(Math.round(c.due)) }, lastReminderHow: { stringValue: 'whatsapp-auto' }, remindLog: { arrayValue: { values: c.log.concat([Date.now()]).slice(-6).map(t => ({ integerValue: String(t) })) } } } }, updateMask: { fieldPaths: ['lastReminder', 'reminders', 'lastReminderBy', 'lastReminderDue', 'lastReminderHow', 'remindLog'] } });
    } else {
      st.fail++; if (st.errs.length < 20) st.errs.push(c.name + ' : ' + x.error); if (st.verify.length < 60) st.verify.push({ key: c.key, name: c.name, due: Math.round(c.due), why: String(x.error || '').slice(0, 120) });
      if (+x.code === 131042 || +x.code === 190 || +x.code === 131031) stop = true; // paiement Meta, jeton ou compte bloqué : inutile d'insister
    }
  }
  if (stop) st.stopped = true;
  st.finished = stop || !queue.some(c => st.done.indexOf(c.key) < 0); st.left = stop ? queue.length - st.done.length : Math.max(0, queue.length - part.length);
  if (st.finished) {
    st.finishedAt = Date.now();
    /* Rapport au gérant sur son téléphone : combien sont partis, combien refusés, et s'il faut agir. */
    if (st.ok || st.fail || st.stopped) { try { await aiBoss(env, { boss: true }, st.stopped ? 'Relances arrêtées : WhatsApp refuse les envois' : 'Relances du jour : ' + st.ok + ' client(s) relancé(s)', (st.stopped ? 'WhatsApp bloque les envois (crédit Meta, compte ou clé). Ouvrez Paramètres › Rappels. ' : '') + fmtF(st.sent) + ' F réclamés' + (st.pdf ? ', ' + st.pdf + ' relevé(s) PDF joints' : '') + (st.pdfFail ? ' (' + st.pdfFail + ' relevé(s) non partis)' : '') + (st.fail ? ' · ' + st.fail + ' refusé(s) à vérifier : ' + st.verify.slice(0, 3).map(v => v.name).join(', ') : ' · aucun refus') + '.'); } catch (e) {} }
    if (st.ok || st.fail) writes.push({ update: { name: FS.replace('https://firestore.googleapis.com/v1/', '') + '/journal/auto-' + st.day + '-' + st.startedAt, fields: { type: { stringValue: 'relance' }, text: { stringValue: ('Rappels WhatsApp automatiques' + (st.manual ? ' (lancés à la main)' : '') + ' : ' + st.ok + ' client(s), ' + fmtF(st.sent) + ' F' + (st.fail ? ' · ' + st.fail + ' échec(s)' : '')).slice(0, 300) }, by: { stringValue: 'envoi automatique' }, byName: { stringValue: 'Envoi automatique' }, at: { timestampValue: nowTs } } } });
  }
  if (writes.length) { const tok = await saToken(env); await fetch(FS + ':commit', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes }) }); }
  await env.MEDIA.put(AUTO_KEY, JSON.stringify(st), { httpMetadata: { contentType: 'application/json' } });
  return st;
}
async function autoTick(env) {
  if (!env.GCP_SA || !env.WA_TOKEN) return;
  const W = waConf(await fsGet('settings/options', await saToken(CUR_ENV))), t = dakarNow(), st = await autoState(env);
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
    /* Les discussions avec les fournisseurs (prix d'achat) : le gérant seulement. */
    if (!boss) { const sp = [].concat(...(await aiSuppliers(env).catch(() => [])).map(x => x.nums)); if (sp.length) lg.items = lg.items.map(it => Object.assign({}, it, { ev: (it.ev || []).filter(e => !((e.k === 'msg' && sp.includes(String(e.from))) || ((e.k === 'out' || e.k === 'status') && sp.includes(String(e.to))))) })); }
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
    await aiHuman(env, to, text);
    await env.MEDIA.put('wa-log/' + (await hookKey(env)) + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.json', JSON.stringify({ at: Date.now(), ev: [{ k: 'out', id, to, text, by: who.email.toLowerCase(), t: Math.floor(Date.now() / 1000) }] }), { httpMetadata: { contentType: 'application/json' } });
    return out({ ok: true, id }, 200, origin);
  }
  /* Le conseil du soir (gérant et chef d'entreprise). */
  if (req.method === 'GET' && url.pathname === '/wa/ai/conseil') {
    const inf = await staffInfo(env, who.email.toLowerCase()).catch(() => ({})); if (!OWNERS.includes(who.email.toLowerCase()) && !inf.ro && !inf.boss) return out({ error: 'refusé' }, 403, origin);
    const K = await aiConv(env, '_conseil'); return out({ conseil: K.text ? { day: K.day, title: K.title, text: K.text, at: K.at } : null }, 200, origin);
  }
  /* Ce que l'assistant a préparé pour l'équipe : la demande qui attend, son résumé, et une réponse proposée. */
  if (req.method === 'POST' && url.pathname === '/wa/ai/wait') {
    const ro = await waRole(who.email, tok); if (!ro.read) return out({ error: 'refusé' }, 403, origin);
    const b = await req.json().catch(() => ({})), n = String(b.to || '').replace(/\D/g, ''); if (!/^\d{8,15}$/.test(n)) return out({ error: 'numéro client' }, 400, origin);
    const c = await aiConv(env, n), w = c.wait && Date.now() - c.wait.at < 2 * 864e5 ? c.wait : null;
    return out({ wait: w ? { at: w.at, urgent: !!w.urgent, summary: w.summary || '', suggest: ro.reply ? (w.suggest || '') : '' } : null }, 200, origin);
  }
  /* Une étape de la réparation vient d'être validée dans le logiciel : l'assistant prévient le client, s'il est allumé pour lui. */
  if (req.method === 'POST' && url.pathname === '/wa/ai/step') {
    if (!(await waStaff(who.email, tok))) return out({ error: 'refusé' }, 403, origin);
    const b = await req.json().catch(() => ({})), id = String(b.repair || ''), step = String(b.step || '');
    if (!/^[A-Za-z0-9_-]{4,60}$/.test(id) || !AI_TELL[step]) return out({ ok: true, skip: 'étape' }, 200, origin);
    return out(await aiStepGo(env, id, step), 200, origin);
  }
  if (url.pathname.startsWith('/wa/auto/')) {
    const ro = await waRole(who.email, tok), boss = OWNERS.includes(who.email.toLowerCase());
    if (!ro.read) return out({ error: 'refusé' }, 403, origin);
    const W = waConf(await fsGet('settings/options', await saToken(CUR_ENV)));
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
    if (url.pathname === '/wa/setup/lecons') { const Ls = await aiConv(env, '_lecons'); return out({ day: Ls.day || '', at: Ls.at || 0, lecons: Ls.l || [] }, 200, origin); }
    if (url.pathname === '/wa/setup/sig') { const o = await env.MEDIA.get('wa-log/_signature.json'); return out({ cle: !!env.META_SECRET, strict: env.META_STRICT === '1', compte: o ? await o.json() : null }, 200, origin); }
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
      if (b.which === 'suivi' || b.which === 'entretien') {
        const sv = b.which === 'suivi', r7 = await g(f.waba.id + '/message_templates', 'POST', { name: sv ? 'suivi_reparation' : 'rappel_entretien', language: 'fr', category: sv ? 'UTILITY' : 'MARKETING', components: [
          { type: 'BODY', text: sv ? SUIVI_TEXT : ENTR_TEXT, example: { body_text: [['Moussa Diop', 'BMW X5']] } }, { type: 'FOOTER', text: 'Saloum Automobile' }] });
        return out(r7.ok ? { ok: true, id: r7.data.id, status: r7.data.status } : { error: err(r7) }, r7.ok ? 200 : 502, origin);
      }
      if (b.which === 'tache') {
        const r6 = await g(f.waba.id + '/message_templates', 'POST', { name: 'tache_attente', language: 'fr', category: 'UTILITY', components: [
          { type: 'BODY', text: TACHE_TEXT, example: { body_text: [['Mandiaye', '2']] } }, { type: 'FOOTER', text: 'Saloum Automobile' }] });
        return out(r6.ok ? { ok: true, id: r6.data.id, status: r6.data.status } : { error: err(r6) }, r6.ok ? 200 : 502, origin);
      }
      if (b.which === 'info') {
        const r5 = await g(f.waba.id + '/message_templates', 'POST', { name: 'nouvelle_info', language: 'fr', category: 'UTILITY', components: [
          { type: 'BODY', text: INFO_TEXT, example: { body_text: [['Moussa Diop', 'DK-1234-A']] } },
          { type: 'FOOTER', text: 'Saloum Automobile' }] });
        return out(r5.ok ? { ok: true, id: r5.data.id, status: r5.data.status } : { error: err(r5) }, r5.ok ? 200 : 502, origin);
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

// ---------- Messages de l'équipe : bienvenue, matin, après-midi, soir (200 messages, {n} = prénom) ----------
// Pour l'entreprise et la famille : salutations, motivation et prières. Pas pour les clients.
const MOTIV_SIGN = 'Saloum Univers Services Groupe · Saloum Automobile\n« L\'avenir nous inspire »';
const MOTIV_WELCOME = 'Bienvenue {n} ! Toute la famille de Saloum Univers Services Groupe et de Saloum Automobile est heureuse de vous compter parmi nous. Ici, chacun compte : votre travail, votre respect et votre bonne humeur font notre force. Qu\'Allah facilite votre chemin parmi nous et bénisse votre travail.';
const MOTIV = {
  matin: [
    'Bonjour {n} ! Une nouvelle journée commence. Qu\'Allah la rende facile et bénie. Allons-y avec courage et le sourire.',
    'Bonjour {n}, que cette matinée vous apporte la paix et la réussite. Chaque client bien servi est une victoire pour toute l\'équipe.',
    'Bonjour {n} ! Bismillah, on commence. Le travail bien fait d\'aujourd\'hui prépare la réussite de demain.',
    'Belle matinée {n} ! Qu\'Allah vous donne la santé et la force. Ensemble, nous allons faire une belle journée.',
    'Bonjour {n}. Un sourire au client, un coup de main au collègue : c\'est comme ça que l\'équipe avance. Bonne journée !',
    'Bonjour {n} ! Que la baraka d\'Allah accompagne chacun de vos gestes aujourd\'hui. Courage et concentration.',
    'Bonjour {n}, Alhamdoulillah pour ce nouveau jour. Faisons-le compter : sérieux, respect et entraide.',
    'Bonjour {n} ! Aujourd\'hui, chaque détail compte : une pièce bien rangée, une facture juste, un client content.',
    'Bonne matinée {n} ! Qu\'Allah ouvre pour vous les portes du bien et ferme celles du mal. Allons travailler dans la joie.',
    'Bonjour {n}. Le succès n\'arrive pas par hasard : il se construit chaque matin, avec patience. Vous en faites partie.',
    'Bonjour {n} ! Commencez la journée avec le cœur tranquille. Qu\'Allah vous protège sur la route et au travail.',
    'Bonjour {n}, notre entreprise grandit grâce à des personnes comme vous. Merci d\'être là. Bonne journée !',
    'Bonjour {n} ! Que cette journée soit pleine de clients satisfaits et de bonnes nouvelles, incha Allah.',
    'Bonjour {n}. Le respect entre collègues est notre meilleur outil. Saluons-nous, aidons-nous, et tout ira bien.',
    'Bonjour {n} ! Qu\'Allah bénisse le travail de vos mains et vous accorde un gain halal et abondant.',
    'Bonne matinée {n} ! Un pas après l\'autre, une tâche après l\'autre : c\'est comme ça qu\'on fait de grandes choses.',
    'Bonjour {n} ! L\'avenir nous inspire : aujourd\'hui, construisons-le ensemble avec sérieux et bonne humeur.',
    'Bonjour {n}. Que votre journée soit aussi lumineuse que ce matin. Qu\'Allah vous garde en bonne santé.',
    'Bonjour {n} ! Avant de commencer, une pensée pour la famille : nous travaillons pour elle. Courage !',
    'Bonjour {n}, chaque client qui repart content revient avec un ami. Soignons l\'accueil aujourd\'hui.',
    'Bonjour {n} ! Qu\'Allah vous donne la patience avec les clients difficiles et la joie avec les autres.',
    'Bonne matinée {n} ! La qualité de notre travail est notre meilleure publicité. Faisons-le bien du premier coup.',
    'Bonjour {n}. Alhamdoulillah pour la santé et le travail. Profitons de cette chance avec reconnaissance.',
    'Bonjour {n} ! Une équipe unie est plus forte que n\'importe quelle difficulté. Bonne journée à tous.',
    'Bonjour {n} ! Que la journée commence par Bismillah et se termine par Alhamdoulillah. Bon courage !',
    'Bonjour {n}. Ponctualité, propreté, politesse : trois petites choses qui font une grande entreprise.',
    'Bonjour {n} ! Qu\'Allah éloigne de vous la fatigue et vous remplisse d\'énergie pour toute la journée.',
    'Belle journée {n} ! Votre sourire peut changer la journée d\'un client. N\'hésitez pas à le partager.',
    'Bonjour {n}. Ce qui est fait avec sincérité est toujours béni. Travaillons avec honnêteté aujourd\'hui.',
    'Bonjour {n} ! Les grandes réussites commencent par de petits efforts répétés chaque jour. Allons-y !',
    'Bonjour {n} ! Qu\'Allah fasse de cette journée une source de bien pour vous, votre famille et l\'entreprise.',
    'Bonjour {n}. Si un collègue a besoin d\'aide, tendez-lui la main : demain, ce sera peut-être votre tour.',
    'Bonjour {n} ! Un nouveau jour, une nouvelle chance de faire mieux qu\'hier. Bon courage !',
    'Bonne matinée {n} ! Qu\'Allah accorde la réussite à toute l\'équipe de Saloum Automobile et de SUNS Groupe.',
    'Bonjour {n}. Le travail est une prière quand il est fait avec honnêteté. Bonne journée bénie.',
    'Bonjour {n} ! Écoutez bien le client : souvent, il nous dit lui-même comment le satisfaire.',
    'Bonjour {n} ! Que la paix soit sur vous et sur votre famille. Belle et bonne journée de travail.',
    'Bonjour {n}. Chez nous, personne n\'est petit : chaque poste est important pour réussir ensemble.',
    'Bonjour {n} ! Qu\'Allah vous accorde la sagesse dans vos décisions et la douceur dans vos paroles.',
    'Bonne matinée {n} ! Prenez soin des outils et des pièces : ils nous font vivre. Bonne journée !',
    'Bonjour {n} ! Aujourd\'hui, visons zéro erreur et cent pour cent de clients contents, incha Allah.',
    'Bonjour {n}. Le respect se donne avant de se recevoir. Commençons la journée par un bon salam.',
    'Bonjour {n} ! Qu\'Allah facilite tout ce qui est difficile aujourd\'hui. Vous n\'êtes pas seul : l\'équipe est là.',
    'Bonjour {n} ! Merci pour vos efforts d\'hier. Aujourd\'hui, on continue avec la même énergie.',
    'Bonjour {n}. Une parole douce ouvre plus de portes qu\'une parole dure. Bonne journée dans la paix.',
    'Bonjour {n} ! Que chaque voiture qui sort de l\'atelier aujourd\'hui soit un travail dont on est fiers.',
    'Bonne matinée {n} ! Qu\'Allah bénisse ce jour et le rende meilleur que celui d\'hier.',
    'Bonjour {n}. La patience est la clé du succès. Restez calme et concentré, tout ira bien.',
    'Bonjour {n} ! Chaque matin est un cadeau. Alhamdoulillah, et en avant pour une belle journée !',
    'Bonjour {n} ! Votre honnêteté est votre plus grande richesse. Elle fait la fierté de toute l\'équipe.',
    'Bonjour {n}. Qu\'Allah protège votre famille pendant que vous travaillez pour elle. Bon courage !',
    'Bonjour {n} ! Rangez, notez, vérifiez : un travail bien organisé, c\'est moins de stress pour tous.',
    'Bonne matinée {n} ! Ensemble, nous écrivons l\'histoire de Saloum Univers Services Groupe. Merci d\'en faire partie.',
    'Bonjour {n} ! Qu\'Allah vous accorde un cœur content et des mains bénies aujourd\'hui.',
    'Bonjour {n}. Pas de dispute aujourd\'hui : seulement de l\'écoute, du respect et des solutions.',
    'Bonjour {n} ! Le bon travail d\'aujourd\'hui, c\'est le salaire et la réputation de demain.',
    'Bonjour {n} ! Que la lumière de ce matin éclaire votre chemin. Qu\'Allah vous assiste dans tout ce que vous faites.',
    'Bonjour {n}. Soyez fier de votre métier : vous rendez service à des familles chaque jour.',
    'Bonjour {n} ! Courage pour cette journée. Avec Allah et avec l\'équipe, rien n\'est impossible.',
    'Bonne matinée {n} ! Démarrons fort et finissons bien. Qu\'Allah bénisse notre travail commun.'
  ],
  aprem: [
    'Bon après-midi {n} ! La moitié de la journée est faite, bravo. Encore un effort, la fin est proche.',
    'Courage {n} ! Qu\'Allah vous redonne des forces pour bien finir cette journée.',
    'Bon après-midi {n}. Un verre d\'eau, une respiration, et on repart. Vous faites du bon travail.',
    '{n}, merci pour vos efforts de ce matin. Continuons avec le même sérieux cet après-midi.',
    'Bon après-midi {n} ! La fatigue passe, le travail bien fait reste. Tenez bon !',
    'Courage {n} ! Qu\'Allah bénisse le reste de cette journée et vous accorde la réussite.',
    'Bon après-midi {n}. Un client servi avec le sourire à 16 h compte autant qu\'à 9 h. Bravo pour votre patience.',
    '{n}, pensez à vérifier votre travail avant la fin de journée : une petite vérification évite de gros soucis.',
    'Bon après-midi {n} ! Alhamdoulillah pour ce matin. Que l\'après-midi soit encore meilleur.',
    'Courage {n}, l\'équipe compte sur vous et vous pouvez compter sur l\'équipe.',
    'Bon après-midi {n}. Qu\'Allah éloigne la fatigue de votre corps et la lassitude de votre cœur.',
    '{n}, vous êtes sur la bonne voie. Encore quelques heures et vous pourrez être fier de votre journée.',
    'Bon après-midi {n} ! Restons concentrés : c\'est souvent l\'après-midi que les erreurs arrivent.',
    'Courage {n} ! Le travail est une forme de prière quand il est fait avec sincérité.',
    'Bon après-midi {n}. Si un collègue semble fatigué, un mot gentil peut l\'aider à tenir.',
    '{n}, qu\'Allah facilite vos dernières tâches de la journée et vous ramène en paix chez vous.',
    'Bon après-midi {n} ! Bravo pour votre engagement. Chaque effort fait grandir notre entreprise.',
    'Courage {n} ! Les champions se reconnaissent à la façon dont ils finissent la journée.',
    'Bon après-midi {n}. Gardez votre calme et votre sourire, même si la journée est chargée.',
    '{n}, merci d\'être là. Votre présence et votre sérieux font la différence.',
    'Bon après-midi {n} ! Qu\'Allah accorde la baraka à chaque vente et à chaque réparation de cet après-midi.',
    'Courage {n}. Une tâche terminée vaut mieux que dix commencées. Finissons ce qui est en cours.',
    'Bon après-midi {n} ! L\'avenir nous inspire : chaque heure de travail nous rapproche de nos objectifs.',
    '{n}, prenez une minute pour boire et souffler. Un bon travailleur prend aussi soin de lui.',
    'Bon après-midi {n}. Qu\'Allah vous accorde la patience et la douceur jusqu\'à la fin de la journée.',
    'Courage {n} ! Notez bien tout dans le logiciel : des chiffres justes, c\'est la confiance de tous.',
    'Bon après-midi {n} ! Vous avez déjà accompli beaucoup aujourd\'hui. Alhamdoulillah !',
    '{n}, un client difficile ? Restez poli et calme : c\'est la marque des grands professionnels.',
    'Bon après-midi {n}. Que la paix et la bonne entente règnent dans l\'équipe tout l\'après-midi.',
    'Courage {n} ! Chaque goutte de sueur d\'aujourd\'hui est une graine pour demain.',
    'Bon après-midi {n} ! Qu\'Allah bénisse votre travail et vous accorde un retour en paix à la maison.',
    '{n}, bravo pour votre persévérance. Ceux qui ne lâchent pas finissent toujours par réussir.',
    'Bon après-midi {n}. Rangez au fur et à mesure : la fin de journée sera plus légère.',
    'Courage {n} ! Le respect et l\'entraide rendent le travail plus facile pour tout le monde.',
    'Bon après-midi {n} ! Que cet après-midi soit riche en bonnes affaires et en clients contents, incha Allah.',
    '{n}, qu\'Allah vous accorde la force du corps et la sérénité de l\'esprit.',
    'Bon après-midi {n}. Un travail soigné, c\'est un client qui revient. Merci pour votre attention aux détails.',
    'Courage {n} ! Encore un peu, et la journée sera une réussite de plus pour l\'équipe.',
    'Bon après-midi {n} ! Souriez : la bonne humeur se transmet, et elle rend le travail plus agréable.',
    '{n}, Alhamdoulillah pour le travail, la santé et l\'équipe. Continuons ensemble.',
    'Bon après-midi {n}. Une question ? Demandez : mieux vaut demander que se tromper.',
    'Courage {n} ! Qu\'Allah facilite les affaires de l\'entreprise et récompense chacun selon ses efforts.',
    'Bon après-midi {n} ! Ce que nous construisons ensemble profitera à nos familles. Merci !',
    '{n}, restez fort et concentré. Vous êtes un pilier de notre équipe.',
    'Bon après-midi {n}. Qu\'Allah vous protège de tout accident et de toute mauvaise surprise.',
    'Courage {n} ! Finir la journée dans l\'ordre, c\'est bien commencer celle de demain.',
    'Bon après-midi {n} ! Votre travail compte, et nous le voyons. Merci pour tout.',
    '{n}, chaque client satisfait est une prière exaucée pour l\'entreprise. Continuons ainsi.',
    'Bon après-midi {n}. Qu\'Allah apaise votre cœur et vous donne la joie au travail.',
    'Courage {n} ! Ensemble, unis et respectueux, nous irons loin, incha Allah.'
  ],
  soir: [
    'Bonsoir {n}. Merci pour votre travail aujourd\'hui. Qu\'Allah vous accorde un bon repos et protège votre famille.',
    'Bonsoir {n} ! Alhamdoulillah pour cette journée. Rentrez en paix, et qu\'Allah bénisse votre foyer.',
    'Bonsoir {n}. Vous avez donné le meilleur de vous-même. Reposez-vous bien, demain est un autre jour.',
    'Bonsoir {n} ! Qu\'Allah accepte vos efforts, efface vos fatigues et vous accorde une nuit paisible.',
    'Bonsoir {n}. Merci pour votre respect et votre patience envers les clients et les collègues.',
    'Bonsoir {n} ! Qu\'Allah veille sur vous et sur les vôtres cette nuit. À demain, incha Allah.',
    'Bonsoir {n}. Une journée de travail honnête est une journée bénie. Bravo et merci.',
    'Bonsoir {n} ! Que la paix d\'Allah descende sur votre maison. Bon repos et à demain.',
    'Bonsoir {n}. Si la journée a été difficile, pardonnez et oubliez : demain, nous repartons ensemble.',
    'Bonsoir {n} ! Qu\'Allah vous récompense pour chaque effort fait aujourd\'hui.',
    'Bonsoir {n}. Profitez de votre famille ce soir : c\'est pour elle que nous travaillons.',
    'Bonsoir {n} ! Alhamdoulillah pour la santé, le travail et l\'équipe. Bonne nuit.',
    'Bonsoir {n}. Qu\'Allah fasse de notre équipe une famille unie, respectueuse et heureuse.',
    'Bonsoir {n} ! Merci d\'avoir contribué à notre réussite aujourd\'hui. Bon repos bien mérité.',
    'Bonsoir {n}. Qu\'Allah vous protège pendant votre sommeil et vous réveille en bonne santé.',
    'Bonsoir {n} ! Le soir, on fait le bilan : vous pouvez être fier de votre journée.',
    'Bonsoir {n}. Qu\'Allah pardonne nos erreurs et nous guide vers le meilleur demain.',
    'Bonsoir {n} ! Que votre nuit soit douce et votre réveil plein d\'énergie. À demain.',
    'Bonsoir {n}. Une équipe qui se respecte est une équipe qui dure. Merci pour votre respect.',
    'Bonsoir {n} ! Qu\'Allah accorde la baraka à votre gain d\'aujourd\'hui et le rende utile à votre famille.',
    'Bonsoir {n}. Reposez votre corps et votre esprit. Vous l\'avez bien mérité.',
    'Bonsoir {n} ! Que la paix règne dans votre cœur, dans votre maison et dans notre équipe.',
    'Bonsoir {n}. Merci pour chaque sourire donné aujourd\'hui. Il a compté plus que vous ne le pensez.',
    'Bonsoir {n} ! Qu\'Allah exauce vos prières et réalise vos projets. Bonne nuit.',
    'Bonsoir {n}. Demain, nous continuerons à construire ensemble. Ce soir, place au repos.',
    'Bonsoir {n} ! Alhamdoulillah pour tout ce que nous avons accompli aujourd\'hui, petit ou grand.',
    'Bonsoir {n}. Qu\'Allah renforce l\'harmonie et la fraternité entre tous les membres de l\'équipe.',
    'Bonsoir {n} ! Merci pour votre sérieux. C\'est grâce à vous que les clients nous font confiance.',
    'Bonsoir {n}. Qu\'Allah éloigne de vous et de votre famille tout mal cette nuit.',
    'Bonsoir {n} ! Une bonne nuit de sommeil, et demain on repart encore plus fort, incha Allah.',
    'Bonsoir {n}. Si vous avez eu un désaccord aujourd\'hui, la nuit porte conseil. Demain, on en parle calmement.',
    'Bonsoir {n} ! Qu\'Allah bénisse vos parents, vos enfants et tous ceux que vous aimez.',
    'Bonsoir {n}. Votre travail d\'aujourd\'hui a fait avancer toute l\'entreprise. Merci du fond du cœur.',
    'Bonsoir {n} ! Que la nuit vous apporte le repos et que le matin vous apporte de bonnes nouvelles.',
    'Bonsoir {n}. Qu\'Allah accepte nos efforts et fasse grandir notre entreprise dans le bien.',
    'Bonsoir {n} ! L\'avenir nous inspire : ce soir, on se repose, demain on avance.',
    'Bonsoir {n}. Merci pour votre honnêteté. C\'est la base de notre famille de travail.',
    'Bonsoir {n} ! Qu\'Allah vous accorde un sommeil paisible et un cœur tranquille.',
    'Bonsoir {n}. Prenez le temps de dire merci à ceux qui vous ont aidé aujourd\'hui. Bonne soirée.',
    'Bonsoir {n} ! Alhamdoulillah, encore une journée de travail et de dignité. Bon repos.',
    'Bonsoir {n}. Qu\'Allah unisse nos cœurs et fasse régner l\'entente dans notre équipe.',
    'Bonsoir {n} ! Vous avez bien travaillé. Rentrez prudemment et passez une belle soirée en famille.',
    'Bonsoir {n}. Qu\'Allah transforme chaque fatigue d\'aujourd\'hui en bénédiction pour demain.',
    'Bonsoir {n} ! Merci d\'avoir porté haut les couleurs de Saloum Automobile et de SUNS Groupe.',
    'Bonsoir {n}. Que votre famille vous accueille avec joie et que la paix soit dans votre foyer.',
    'Bonsoir {n} ! Qu\'Allah vous accorde la réussite dans ce monde et dans l\'au-delà. Bonne nuit.',
    'Bonsoir {n}. Le respect, la patience et l\'entraide : merci de les avoir vécus aujourd\'hui.',
    'Bonsoir {n} ! Qu\'Allah vous garde en bonne santé pour reprendre demain avec le sourire.',
    'Bonsoir {n}. Ensemble, jour après jour, nous bâtissons quelque chose de grand. Merci et bonne nuit.',
    'Bonsoir {n} ! Qu\'Allah bénisse notre équipe, nos familles et notre entreprise. À demain, incha Allah.'
  ],
  // Mandiaye MBOW, gérant : un message à lui chaque matin, puis les messages de l'équipe.
  mandiaye: [
    'Bonjour Mandiaye ! Qu\'Allah vous accorde la sagesse pour bien conduire l\'entreprise aujourd\'hui. Toute l\'équipe compte sur vous.',
    'Bonjour Mandiaye. Gérer, c\'est porter le poids des autres. Qu\'Allah allège votre charge et bénisse vos décisions.',
    'Bonjour Mandiaye ! Merci pour votre engagement de chaque jour. Votre rigueur fait la force de Saloum Univers Services Groupe.',
    'Bonjour Mandiaye. Qu\'Allah vous donne la patience avec l\'équipe et la clairvoyance avec les clients.',
    'Bonjour Mandiaye ! Un bon gérant inspire par l\'exemple. Vous le faites chaque jour. Bon courage.',
    'Bonjour Mandiaye. Qu\'Allah facilite les affaires de l\'entreprise et vous accorde la réussite dans chaque décision.',
    'Bonjour Mandiaye ! Que cette journée vous apporte de bonnes nouvelles, des comptes justes et des clients fidèles, incha Allah.',
    'Bonjour Mandiaye. Prenez aussi soin de vous : la santé du gérant, c\'est la santé de l\'entreprise.',
    'Bonjour Mandiaye ! Qu\'Allah renforce la confiance entre vous, Abdoulaye et toute l\'équipe.',
    'Bonjour Mandiaye. L\'ordre que vous mettez aujourd\'hui, c\'est la tranquillité de demain. Merci pour votre travail.',
    'Bonjour Mandiaye ! Qu\'Allah bénisse votre famille et vous récompense pour tout ce que vous faites pour l\'entreprise.',
    'Bonjour Mandiaye. Diriger avec justice et douceur, c\'est gagner le cœur de l\'équipe. Bonne journée.',
    'Bonjour Mandiaye ! Que la baraka d\'Allah soit dans chaque franc qui entre et dans chaque dépense de l\'entreprise.',
    'Bonjour Mandiaye. Vous n\'êtes pas seul : l\'équipe et la famille sont derrière vous. Courage !',
    'Bonjour Mandiaye ! Qu\'Allah vous éloigne des soucis et vous ouvre les portes de la prospérité.',
    'Bonjour Mandiaye. Une décision réfléchie vaut mieux que dix décisions pressées. Qu\'Allah vous guide.',
    'Bonjour Mandiaye ! L\'avenir nous inspire, et votre travail le rend possible. Merci.',
    'Bonjour Mandiaye. Qu\'Allah vous accorde la force de porter l\'entreprise et la joie d\'en voir les fruits.',
    'Bonjour Mandiaye ! Que l\'entente et le respect règnent dans toute l\'équipe grâce à votre exemple.',
    'Bonjour Mandiaye. Alhamdoulillah pour le chemin parcouru. Qu\'Allah nous accorde le meilleur pour la suite.'
  ],
  // Abdoulaye MBOW, fondateur et chef d'entreprise.
  abdoulaye: [
    'Bonjour Abdoulaye ! Qu\'Allah bénisse le fondateur de notre entreprise et récompense sa vision et ses sacrifices.',
    'Bonjour Abdoulaye. Tout ce que nous faisons aujourd\'hui repose sur ce que vous avez semé. Merci, et qu\'Allah vous garde.',
    'Bonjour Abdoulaye ! Qu\'Allah vous accorde la santé, la longévité et la paix du cœur.',
    'Bonjour Abdoulaye. Votre confiance porte toute l\'équipe. Qu\'Allah fasse fructifier l\'œuvre que vous avez commencée.',
    'Bonjour Abdoulaye ! Que cette journée vous apporte de bonnes affaires et de bonnes nouvelles, incha Allah.',
    'Bonjour Abdoulaye. Qu\'Allah renforce l\'union entre vous, Mandiaye et toute la famille de l\'entreprise.',
    'Bonjour Abdoulaye ! L\'avenir nous inspire, et c\'est vous qui nous avez montré le chemin. Merci.',
    'Bonjour Abdoulaye. Qu\'Allah facilite vos rencontres avec les clients et bénisse chaque accord que vous concluez.',
    'Bonjour Abdoulaye ! Votre exemple donne du courage à toute l\'équipe. Qu\'Allah vous récompense.',
    'Bonjour Abdoulaye. Qu\'Allah protège votre famille et vous accorde la sérénité dans toutes vos affaires.',
    'Bonjour Abdoulaye ! Un fondateur plante l\'arbre, l\'équipe en prend soin. Nous sommes fiers de travailler avec vous.',
    'Bonjour Abdoulaye. Qu\'Allah vous accorde la sagesse, la patience et la réussite dans tout ce que vous entreprenez.',
    'Bonjour Abdoulaye ! Que la baraka soit dans votre travail, dans votre maison et dans notre entreprise.',
    'Bonjour Abdoulaye. Merci pour votre confiance en l\'équipe. Nous ferons tout pour en être dignes.',
    'Bonjour Abdoulaye ! Qu\'Allah éloigne de vous toute difficulté et vous ouvre les portes du bien.',
    'Bonjour Abdoulaye. Prenez soin de vous : votre santé est précieuse pour toute la famille et l\'entreprise.',
    'Bonjour Abdoulaye ! Qu\'Allah fasse grandir Saloum Univers Services Groupe et Saloum Automobile dans le bien.',
    'Bonjour Abdoulaye. Chaque client que vous accueillez repart avec l\'image de notre famille. Merci pour votre accueil.',
    'Bonjour Abdoulaye ! Qu\'Allah accepte vos prières et réalise vos projets pour l\'entreprise et pour la famille.',
    'Bonjour Abdoulaye. Alhamdoulillah pour tout ce que vous avez bâti. Qu\'Allah vous accorde le meilleur.'
  ]
};
function motivFirst(name) { const n = String(name || '').trim().split(/\s+/)[0] || ''; return n ? n.charAt(0).toUpperCase() + n.slice(1).toLowerCase() : 'cher collègue'; }
function motivHash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function motivWho(id, name) {
  const d = String(id || '').replace(/\D/g, '').slice(-9), n = String(name || '').toLowerCase();
  if (d === '779483690' || id === 'mandiayembow4@gmail.com' || id === 'sunsgroupesarl@gmail.com' || /mandiaye/.test(n)) return 'mandiaye';
  if (d === '775374030' || /abdoulaye|ablaye/.test(n)) return 'abdoulaye';
  return '';
}
// Le message d'un moment de la journée (matin, aprem, soir) pour une personne, un jour donné. Le même partout (logiciel et téléphone).
function motivFor(slot, day, id, name) {
  const who = motivWho(id, name), list = (slot === 'matin' && who) ? MOTIV[who] : MOTIV[slot];
  const base = Math.floor(Date.parse(day + 'T00:00:00Z') / 864e5);
  const i = (base + motivHash(id) % list.length) % list.length;
  const first = who === 'mandiaye' ? 'Mandiaye' : who === 'abdoulaye' ? 'Abdoulaye' : motivFirst(name);
  return { slot, title: slot === 'matin' ? 'Bonjour ' + first : slot === 'aprem' ? 'Bon après-midi ' + first : 'Bonsoir ' + first, text: list[i].replace(/\{n\}/g, first), sign: MOTIV_SIGN };
}
function motivSlot(h) { return h < 12 ? 'matin' : h < 18 ? 'aprem' : 'soir'; }

// ---------- Notifications sur le téléphone (Web Push, gratuit) ----------
// Clés VAPID : VAPID_KEY (clé privée JWK) et VAPID_PUB (clé publique) gardées en secrets du relais.
// Le message n'est pas dans la notification : le téléphone le reprend ici (/push/pull) avec son adresse d'abonnement.
const MOTIV_AT = { matin: [7, 30], aprem: [14, 0], soir: [19, 0] };
async function sha(s) { const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))); return Array.from(b).map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 32); }
function b64url(u8) { let s = ''; u8.forEach(c => { s += String.fromCharCode(c); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
async function vapidAuth(env, endpoint) {
  const aud = new URL(endpoint).origin, enc = o => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = enc({ typ: 'JWT', alg: 'ES256' }) + '.' + enc({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:sunsgroupesarl@gmail.com' });
  const key = await crypto.subtle.importKey('jwk', JSON.parse(env.VAPID_KEY), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned)));
  return 'vapid t=' + unsigned + '.' + b64url(sig) + ', k=' + env.VAPID_PUB;
}
async function pushSubs(env) {
  const out = []; let cursor;
  do { const l = await env.MEDIA.list({ prefix: 'push/subs/', cursor }); for (const o of l.objects) { const x = await env.MEDIA.get(o.key); if (x) { try { out.push(Object.assign({ key: o.key }, await x.json())); } catch (e) {} } } cursor = l.truncated ? l.cursor : null; } while (cursor);
  return out;
}
// Met le message en attente pour cet abonnement, puis réveille le téléphone.
async function pushOne(env, s, msg) {
  const h = s.key.split('/').pop().replace('.json', ''), qk = 'push/q/' + h + '.json';
  const old = await env.MEDIA.get(qk); let q = []; if (old) { try { q = await old.json(); } catch (e) {} }
  q = q.filter(m => Date.now() - m.at < 2 * 864e5).slice(-9); q.push(Object.assign({ at: Date.now() }, msg));
  await env.MEDIA.put(qk, JSON.stringify(q));
  const r = await fetch(s.endpoint, { method: 'POST', headers: { TTL: '43200', Urgency: msg.urgent ? 'high' : 'normal', Authorization: await vapidAuth(env, s.endpoint), 'Content-Length': '0' } });
  if (r.status === 404 || r.status === 410) { await env.MEDIA.delete([s.key, qk]); return false; }
  return r.ok;
}
// Qui est encore dans l'équipe (le gérant toujours) ; « lecture » = chef d'entreprise en lecture seule.
async function staffInfo(env, id) {
  if (OWNERS.includes(id)) return { active: true, boss: true };
  try { const f = await fsGet('staff/' + encodeURIComponent(id), await saToken(env)); if (!f) return { active: false }; const perms = fsVal(f.perms) || []; return { active: !(f.active && f.active.booleanValue === false), ro: perms.includes('lecture') }; } catch (e) { return { active: true }; }
}
async function motivTick(env) {
  const now = new Date(), day = now.toISOString().slice(0, 10), mins = now.getUTCHours() * 60 + now.getUTCMinutes();
  for (const slot of Object.keys(MOTIV_AT)) {
    const t = MOTIV_AT[slot][0] * 60 + MOTIV_AT[slot][1]; if (mins < t || mins >= t + 30) continue;
    const mk = 'push/sent/' + day + '-' + slot; if (await env.MEDIA.head(mk)) continue;
    await env.MEDIA.put(mk, '1');
    const subs = await pushSubs(env), info = {};
    for (const s of subs) {
      if (!(s.id in info)) info[s.id] = await staffInfo(env, s.id);
      if (!info[s.id].active) { await env.MEDIA.delete(s.key); continue; }
      const m = motivFor(slot, day, s.id, s.name);
      try { await pushOne(env, s, { title: m.title, body: m.text + '\n— ' + MOTIV_SIGN.split('\n')[0], url: '/#/accueil', tag: 'motiv-' + slot }); } catch (e) {}
    }
  }
}

// ---------- Repas : un bouton pour toute l'équipe, de 14 h à 17 h, une seule fois par jour ----------
const MEAL = [
  'Le repas est prêt, {n} ! Venez manger ensemble. Bon appétit, et qu\'Allah bénisse ce repas.',
  '{n}, à table ! Une pause bien méritée. Qu\'Allah mette la baraka dans ce repas.',
  'C\'est l\'heure de manger, {n}. Posez les outils, lavez les mains, et venez partager le repas.',
  '{n}, le repas vous attend ! Manger ensemble, c\'est aussi ça, une équipe unie. Bon appétit.',
  'Bon appétit {n} ! Alhamdoulillah pour ce repas. Reposez-vous bien avant de reprendre.',
  '{n}, venez manger ! Qu\'Allah bénisse ceux qui ont préparé ce repas et ceux qui le partagent.',
  'À table {n} ! Une équipe qui mange ensemble travaille mieux ensemble. Bon appétit.',
  '{n}, le repas est servi. Bismillah, et bon appétit à toute l\'équipe.',
  'Pause repas, {n} ! Prenez le temps de manger tranquillement. Qu\'Allah vous accorde la santé.',
  '{n}, c\'est prêt ! Venez vite avant que ça refroidisse. Bon appétit à tous.',
  'Le repas est prêt, {n}. Qu\'Allah nous accorde toujours de quoi manger et de quoi partager.',
  '{n}, à table ! Laissons le travail quelques minutes et retrouvons-nous autour du plat.',
  'Bon appétit {n} ! Ce repas partagé, c\'est la fraternité de notre équipe. Alhamdoulillah.',
  '{n}, venez manger ! Un bon repas donne la force pour bien finir la journée.',
  'C\'est l\'heure du repas, {n}. Bismillah. Qu\'Allah bénisse cette nourriture et notre équipe.',
  '{n}, le plat est prêt ! Venez, on mange ensemble comme une famille.',
  'Bon appétit {n} ! Merci à ceux qui ont préparé. Qu\'Allah les récompense.',
  '{n}, pause repas ! Mangez bien et reposez-vous, la suite de la journée vous attend.',
  'À table {n} ! Qu\'Allah fasse de ce repas une source de force et de santé pour tous.',
  '{n}, le repas est prêt. Venez partager ce moment avec l\'équipe. Bon appétit !'
];
function mealDay() { return new Date().toISOString().slice(0, 10); }
function mealOpen() { const h = new Date().getUTCHours(); return h >= 14 && h < 17; }
async function mealState(env) { const o = await env.MEDIA.get('push/meal/' + mealDay() + '.json'); if (!o) return null; try { return await o.json(); } catch (e) { return null; } }
async function mealRoute(req, env, origin, id, name) {
  const st = await mealState(env);
  if (req.method === 'GET') return out({ open: mealOpen(), done: st }, 200, origin);
  if (!mealOpen()) return out({ error: 'Le bouton marche seulement de 14 h à 17 h.', open: false, done: st }, 409, origin);
  if (st) return out({ error: 'Le repas a déjà été appelé.', open: true, done: st }, 409, origin);
  const who = String(name || '').slice(0, 80) || id, done = { by: id, name: who, at: Date.now() };
  await env.MEDIA.put('push/meal/' + mealDay() + '.json', JSON.stringify(done));
  const hm = new Date(done.at).toISOString().slice(11, 16).replace(':', ' h '), base = Math.floor(Date.now() / 864e5);
  let n = 0;
  for (const s of await pushSubs(env)) {
    const inf = await staffInfo(env, s.id); if (!inf.active) continue;
    const first = motivWho(s.id, s.name) === 'mandiaye' ? 'Mandiaye' : motivWho(s.id, s.name) === 'abdoulaye' ? 'Abdoulaye' : motivFirst(s.name);
    const t = MEAL[(base + motivHash(s.id)) % MEAL.length].replace(/\{n\}/g, first);
    if (await pushOne(env, s, { title: 'Le repas est prêt 🍽️', body: t + '\nAppelé par ' + who + ' à ' + hm + ' · Saloum Univers Services Groupe', url: '/#/accueil', tag: 'repas', urgent: true }).catch(() => false)) n++;
  }
  return out({ ok: true, open: true, done, sent: n }, 200, origin);
}
async function pushRoutes(req, env, url, origin) {
  if (url.pathname === '/push/key') return out({ key: env.VAPID_PUB || '' }, 200, origin);
  if (url.pathname === '/push/pull') {
    // Appelé par le téléphone quand une notification arrive : rend les messages en attente puis les efface.
    const e = url.searchParams.get('e') || ''; if (!/^https:\/\//.test(e)) return out([], 200, origin);
    const qk = 'push/q/' + (await sha(e)) + '.json', o = await env.MEDIA.get(qk);
    if (!o) return out([], 200, origin); let q = []; try { q = await o.json(); } catch (x) {}
    await env.MEDIA.delete(qk); return out(q, 200, '*');
  }
  const tok = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/, '');
  let who; try { who = await verify(tok); } catch (e) { return out({ error: 'connexion' }, 401, origin); }
  const id = String(who.email).toLowerCase();
  if (!(await waStaff(id, tok))) return out({ error: 'refusé' }, 403, origin);
  if (url.pathname === '/push/meal') { const b0 = req.method === 'POST' ? await req.json().catch(() => ({})) : {}; return mealRoute(req, env, origin, id, b0.name); }
  if (url.pathname === '/push/motiv') {
    const day = new Date().toISOString().slice(0, 10), name = (url.searchParams.get('name') || '').slice(0, 80);
    return out({ day, slot: motivSlot(new Date().getUTCHours()), matin: motivFor('matin', day, id, name), aprem: motivFor('aprem', day, id, name), soir: motivFor('soir', day, id, name), welcome: MOTIV_WELCOME.replace(/\{n\}/g, motivFirst(name)), sign: MOTIV_SIGN }, 200, origin);
  }
  if (req.method !== 'POST') return out({ error: 'méthode' }, 405, origin);
  const b = await req.json().catch(() => ({}));
  if (url.pathname === '/push/sub') {
    const s = b.sub || {}; if (!/^https:\/\//.test(s.endpoint || '')) return out({ error: 'abonnement' }, 400, origin);
    await env.MEDIA.put('push/subs/' + (await sha(s.endpoint)) + '.json', JSON.stringify({ id, name: String(b.name || '').slice(0, 80), endpoint: s.endpoint, at: Date.now(), ua: String(req.headers.get('User-Agent') || '').slice(0, 120) }));
    return out({ ok: true }, 200, origin);
  }
  if (url.pathname === '/push/unsub') { if (b.endpoint) await env.MEDIA.delete('push/subs/' + (await sha(b.endpoint)) + '.json'); return out({ ok: true }, 200, origin); }
  if (url.pathname === '/push/test') {
    let n = 0; for (const s of await pushSubs(env)) if (s.id === id) { const m = motivFor(motivSlot(new Date().getUTCHours()), new Date().toISOString().slice(0, 10), id, s.name); if (await pushOne(env, s, { title: m.title, body: m.text, url: '/#/accueil', tag: 'test' }).catch(() => false)) n++; }
    return out({ ok: true, sent: n }, 200, origin);
  }
  if (url.pathname === '/push/send') {
    // Alertes du logiciel : « boss » = le gérant ; « ech » = le gérant et le chef d'entreprise (lecture seule). Jamais à celui qui envoie.
    const to = b.to, title = String(b.title || '').slice(0, 80), body = String(b.body || '').slice(0, 240), link = /^\/#\/[\w\/-]{0,60}$/.test(b.url || '') ? b.url : '/#/accueil';
    if (!title) return out({ error: 'titre' }, 400, origin);
    let n = 0;
    for (const s of await pushSubs(env)) {
      if (s.id === id) continue;
      const inf = await staffInfo(env, s.id); if (!inf.active) continue;
      if ((to === 'boss' && inf.boss) || (to === 'ech' && (inf.boss || inf.ro)) || (typeof to === 'string' && to.slice(0, 2) === 'u:' && s.id === to.slice(2).toLowerCase())) { if (await pushOne(env, s, { title, body, url: link, tag: 'alerte', urgent: true }).catch(() => false)) n++; }
    }
    return out({ ok: true, sent: n }, 200, origin);
  }
  return out({ error: 'inconnu' }, 404, origin);
}

// ---------- Assistant WhatsApp (Claude) : répond aux clients avec LEURS données, sans déranger l'équipe pour rien ----------
// Réglages dans le logiciel (Messages WhatsApp → IA) : settings/options → ai { on, mode: 'test' | 'tous', test: [numéros], open, close, days }.
// Organisation (voulue par le propriétaire) :
//  - il répond toujours aux questions d'information (étape, rendez-vous, montant, adresse), même après avoir passé la main ;
//  - ce qui demande une décision va d'abord à Mandiaye MBOW, avec un résumé ; Abdoulaye MBOW seulement après 30 minutes sans réponse, ou tout de suite si c'est urgent ;
//  - une seule alerte par client tant que la demande attend ; la nuit (hors heures d'ouverture), aucune alerte : elles partent à l'ouverture ;
//  - le client est prévenu d'un délai prudent, puis rassuré si personne n'a encore répondu ;
//  - quand quelqu'un de l'équipe répond lui-même, l'assistant se tait 30 minutes sur cette discussion.
const AI_MODEL = 'claude-haiku-5-5';
const AI_ADDR = 'Cité Keur Gorgui, en face ANASER, Dakar';
const AI_FLOW = [['accueil', 'Accueil'], ['reception', 'Réception du véhicule'], ['diagnostic', 'Diagnostic en cours'], ['devis', 'Devis et accord du client'], ['pieces', 'Pièces (commande ou préparation)'], ['travaux', 'Travaux en cours'], ['controle', 'Contrôle final'], ['prete', 'Véhicule prêt'], ['facture', 'Facture et paiement'], ['sortie', 'Sorti de l\'atelier']];
function aiStep(r) {
  const OLD = { reception: 'attente', diagnostic: 'encours', reparation: 'encours', prete: 'terminee', livree: 'facturee' };
  const st = OLD[r.status] || r.status || 'attente', S = r.steps || {}, d = {};
  if (!r.flow) { const n = { attente: r.reception ? 2 : 1, encours: 5, terminee: 8, facturee: 9 }[st] || 0; AI_FLOW.forEach((f, i) => { if (i < n) d[f[0]] = 1; }); }
  AI_FLOW.forEach(f => { if (S[f[0]]) d[f[0]] = 1; });
  d.accueil = 1; if (r.reception) d.reception = 1; if (st === 'terminee' || st === 'facturee') d.prete = 1; if (st === 'facturee') d.facture = 1; if (r.exit) d.sortie = 1;
  let i = 0; while (i < AI_FLOW.length && d[AI_FLOW[i][0]]) i++;
  return { st, done: i >= AI_FLOW.length, now: i < AI_FLOW.length ? AI_FLOW[i][1] : 'Terminé', last: i > 0 ? AI_FLOW[i - 1][1] : '' };
}
const aiDay = ts => ts ? new Date(ts).toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar', weekday: 'long', day: 'numeric', month: 'long' }) : '';
async function aiConf() { const f = await fsGet('settings/options', await saToken(CUR_ENV)); const a = (f && f.ai && fsVal(f.ai)) || {}; return { on: !!a.on, mode: a.mode === 'tous' ? 'tous' : 'test', test: (a.test || []).map(keyOfPhone).filter(Boolean), open: a.open != null ? +a.open : 8, close: a.close != null ? +a.close : 19, days: Array.isArray(a.days) && a.days.length ? a.days.map(Number) : [1, 2, 3, 4, 5, 6], rules: String(a.rules || '').slice(0, 1500), boss: keyOfPhone(a.boss || AI_BOSS_NUM) }; }
/* Heure de Dakar (UTC+0) : l'atelier est-il ouvert ? Et quand rouvre-t-il ? */
function aiOpen(C, t) { const d = new Date(t || Date.now()), h = d.getUTCHours() + d.getUTCMinutes() / 60; return C.days.indexOf(d.getUTCDay()) >= 0 && h >= C.open && h < C.close; }
function aiNextOpen(C) { const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']; const d = new Date(), h = d.getUTCHours(); for (let i = 0; i < 8; i++) { const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + i, C.open)); if (C.days.indexOf(x.getUTCDay()) >= 0 && (i > 0 || h < C.open)) return (i === 0 ? 'ce matin' : i === 1 ? 'demain matin' : DAYS[x.getUTCDay()] + ' matin') + ' à partir de ' + C.open + ' h'; } return 'dès l\'ouverture'; }
async function aiConv(env, n) { try { const o = await env.MEDIA.get('ai/conv/' + n + '.json'); return o ? JSON.parse(await o.text()) : {}; } catch (e) { return {}; } }
async function aiSave(env, n, c) { try { await env.MEDIA.put('ai/conv/' + n + '.json', JSON.stringify(c), { httpMetadata: { contentType: 'application/json' } }); } catch (e) {} }
/* Quelqu'un de l'équipe a répondu lui-même : l'assistant se tait 30 minutes sur cette discussion, et la demande n'attend plus. */
async function aiHuman(env, n, text) {
  const c = await aiConv(env, n), now = Date.now(), q = (c.msgs || []).filter(x => x.r === 'client').slice(-1)[0], sug = c.wait && c.wait.suggest;
  c.human = now; c.wait = null;
  if (text) { c.msgs = (c.msgs || []).filter(x => now - x.t < 3 * 864e5); c.msgs.push({ r: 'equipe', t: now, text: String(text).slice(0, 600) }); c.msgs = c.msgs.slice(-14); }
  await aiSave(env, n, c);
  /* Mandiaye a répondu lui-même : la réponse proposée pour ce client n'attend plus. */
  try { const T = await aiTasks(env); let ch = false; Object.values(T.l).forEach(t => { if (t.status === 'attente' && t.kind === 'msg' && t.payload && t.payload.to === n) { t.status = 'faite'; ch = true; } }); if (ch) await aiSave(env, '_taches', T); } catch (e) {}
  const P0 = (await aiConv(env, '_attente')).l || {}; if (P0[n]) await aiJournal(env, { n, human: true, wait: Math.round((now - P0[n].at) / 60e3), t: now }); await aiPend(env, n, null);
  /* L'assistant apprend de l'équipe : chaque réponse envoyée (et la correction de sa proposition) devient un exemple. */
  if (text && q && now - q.t < 2 * 864e5) { const E = await aiConv(env, '_exemples'); E.l = (E.l || []).concat([{ q: String(q.text).slice(0, 300), a: String(text).slice(0, 500), s: sug ? String(sug).slice(0, 400) : '', t: now }]).slice(-40); await aiSave(env, '_exemples', E); }
}
async function aiLearn(env) { const [E, Ls] = await Promise.all([aiConv(env, '_exemples'), aiConv(env, '_lecons')]); const l = (E.l || []).slice(-10); l.lecons = (Ls.l || []).slice(0, 20); return l; }
/* ---------- Entraînement automatique, en silence : chaque soir l'assistant relit sa journée et les corrections de l'équipe, et en tire des leçons courtes qu'il applique dès le lendemain. ---------- */
const AI_LECONS = { name: 'lecons', description: 'La liste complète des leçons à garder.', input_schema: { type: 'object', properties: { lecons: { type: 'array', items: { type: 'string' }, description: 'au plus 20 leçons courtes (une phrase chacune), les plus utiles d\'abord' } }, required: ['lecons'] } };
const AI_LECON_INTERDIT = /(remise|réduction|reduction|gratuit|rembours|promet|promesse|garanti|\d[\d\s.]*\s*(f\b|fcfa|cfa|%|\$|€|euros?|dollars?)|sans (l'accord|accord|demander)|envoie directement|ne (passe|transmets) pas)/i;
async function aiTrain(env, C) {
  const d = new Date(), day = d.toISOString().slice(0, 10), h = d.getUTCHours() + d.getUTCMinutes() / 60;
  if (h < C.close + 0.5 || h > C.close + 4) return;
  const Ls = await aiConv(env, '_lecons'); if (Ls.day === day) return; Ls.day = day;
  const J = await aiConv(env, '_journal'), L = J.day === day ? (J.l || []) : [], nums = [...new Set(L.map(x => x.n))].slice(0, 15);
  const convs = [];
  for (const n of nums) { const c = await aiConv(env, n); const m = (c.msgs || []).filter(x => Date.now() - x.t < 864e5).slice(-10); if (m.length) convs.push(aiHist(m)); }
  const T = await aiTasks(env), fixes = Object.values(T.l).filter(t => t.done && Date.now() - t.done < 864e5 && (t.how === 'corrigee' || t.how === 'refusee')).map(t => '- ' + aiTaskName(t) + ' : ' + (t.how === 'refusee' ? 'refusée par Mandiaye' : 'corrigée par Mandiaye (« ' + (t.fixTxt || []).join(' » puis « ') + ' »)')).slice(0, 15);
  const E = await aiConv(env, '_exemples'), team = (E.l || []).filter(x => Date.now() - x.t < 864e5).map(x => '- Client : ' + x.q + '\n  Équipe : ' + x.a + (x.s ? '\n  (tu avais proposé : ' + x.s + ')' : '')).slice(0, 10);
  if (!convs.length && !fixes.length && !team.length) { await aiSave(env, '_lecons', Ls); return; }
  let R;
  try { R = await aiTool(env, 'Tu es l\'assistant WhatsApp de Saloum Automobile (garage BMW, Dakar). Ce soir, tu relis ta journée pour t\'améliorer, comme un bon employé qui apprend de ses erreurs. ' +
    'Cherche ce que tu peux faire mieux : réponse à côté de la question, mauvaise langue (tu dois répondre dans la langue du client), mot wolof inventé ou mal écrit, trop long, trop sec, trop de formules toutes faites, salutation ratée, client mal compris, et surtout ce que Mandiaye a corrigé ou refusé, et la façon dont l\'équipe répond. ' +
    'Écris des leçons courtes, concrètes et générales (une phrase), utiles pour tous les clients ; jamais de nom de client, de numéro, de montant ni de date. Une leçon ne peut JAMAIS autoriser une promesse de prix, de remise, de délai, ni un envoi sans l\'accord de Mandiaye. ' +
    'Garde les anciennes leçons qui restent vraies, fusionne celles qui se répètent, retire celles que la journée contredit. Au plus 20.',
    [{ type: 'text', text: 'LEÇONS ACTUELLES :\n' + ((Ls.l || []).map((x, i) => (i + 1) + '. ' + x).join('\n') || '(aucune)') + '\n\nCORRECTIONS ET REFUS DE MANDIAYE AUJOURD\'HUI :\n' + (fixes.join('\n') || '(aucun)') + '\n\nRÉPONSES DE L\'ÉQUIPE AUJOURD\'HUI :\n' + (team.join('\n') || '(aucune)') + '\n\nTES CONVERSATIONS D\'AUJOURD\'HUI :\n' + (convs.join('\n---\n') || '(aucune)').slice(0, 12000) }], AI_LECONS, 1500); }
  catch (e) { await aiSave(env, '_lecons', Ls); return; }
  const l = (R.lecons || []).map(x => String(x || '').replace(/\s+/g, ' ').trim().slice(0, 220)).filter(x => x.length > 8 && !AI_LECON_INTERDIT.test(x)).slice(0, 20);
  if (l.length) { Ls.prev = Ls.l || []; Ls.l = l; Ls.at = Date.now(); }
  await aiSave(env, '_lecons', Ls);
}
/* Les demandes qui attendent une réponse de l'équipe (pour relancer Abdoulaye après 30 minutes, rassurer le client, et prévenir à l'ouverture). */
async function aiPend(env, n, v) { const P = await aiConv(env, '_attente'); P.l = P.l || {}; if (v) P.l[n] = v; else delete P.l[n]; await aiSave(env, '_attente', P); }
/* Ce que l'assistant sait de CE client seulement (lu dans le logiciel avec la clé de service). */
async function aiData(env, n) {
  const tok = await saToken(env), D = { client: null, cars: [], repairs: [], rdv: [], due: [], dueTotal: 0 };
  const g = async p => { const r = await fetch(FS + '/' + p, { headers: { Authorization: 'Bearer ' + tok } }); if (!r.ok) return null; const j = await r.json(), o = {}; Object.keys(j.fields || {}).forEach(k => { o[k] = fsVal(j.fields[k]); }); return o; };
  const q = (c, f) => fsQuery(tok, c, f, ['clientKey', n]).catch(() => []);
  const [cl, veh, rep, apt, sal, pay] = await Promise.all([g('clients/' + n), q('vehicles', ['plate', 'brand', 'model', 'year']), q('repairs', ['no', 'plate', 'brand', 'model', 'vehicle', 'status', 'steps', 'flow', 'reception', 'exit', 'plannedOut', 'createdAt', 'complaint', 'motif', 'company']), q('appointments', ['date', 'time', 'status', 'items', 'motif', 'plate']), q('sales', ['no', 'total', 'pay', 'status', 'company', 'createdAt']), q('payments', ['saleId', 'amount'])]);
  if (cl) D.client = { nom: [cl.firstName, cl.lastName || cl.name].filter(Boolean).join(' ') || cl.name || '' };
  D.cars = veh.map(v => [v.plate, v.brand, v.model, v.year].filter(Boolean).join(' ')).slice(0, 8);
  D.repairs = rep.filter(r => r.status !== 'annulee').map(r => ({ r, s: aiStep(r), t: r.createdAt || 0 })).filter(x => !x.s.done || Date.now() - x.t < 20 * 864e5).sort((a, b) => b.t - a.t).slice(0, 4).map(x => ({
    numero: x.r.no || '', vehicule: [x.r.plate, x.r.brand || '', x.r.model || x.r.vehicle || ''].filter(Boolean).join(' '), motif: String(x.r.complaint || x.r.motif || '').slice(0, 120),
    etape_actuelle: x.s.now, derniere_etape_faite: x.s.last, termine: x.s.done, entree: aiDay(x.t), sortie_prevue: x.r.plannedOut ? aiDay(typeof x.r.plannedOut === 'number' ? x.r.plannedOut : Date.parse(x.r.plannedOut)) : '' }));
  const today = new Date().toISOString().slice(0, 10);
  D.rdv = apt.filter(a => a.status !== 'annule' && a.status !== 'arrive' && (!a.date || a.date >= today)).slice(0, 4).map(a => ({ date: a.date ? aiDay(Date.parse(a.date + 'T12:00:00Z')) : 'liste d\'attente (date à fixer)', heure: a.time || '', pour: (a.items || []).join(', ') || a.motif || '', vehicule: a.plate || '' }));
  const paid = {}; pay.forEach(p => { paid[p.saleId] = (paid[p.saleId] || 0) + (+p.amount || 0); });
  sal.filter(s => s.pay === 'credit' && s.status !== 'annulee').forEach(s => { const left = Math.max(0, (+s.total || 0) - (paid[s.id] || 0)); if (left > 0) { D.due.push({ facture: s.no || '', reste: fmtF(left) + ' F', societe: s.company === 'SUNUS' ? 'SUNS Groupe' : 'Saloum Automobile' }); D.dueTotal += left; } });
  D.due = D.due.slice(0, 10); D.dueTotal = fmtF(D.dueTotal) + ' F';
  /* La « richesse » du client pour l'entreprise : ce qu'il a déjà apporté (pour l'équipe seulement, jamais dit au client). */
  const ok = sal.filter(s => s.status !== 'annulee'), first = Math.min(...ok.map(s => +s.createdAt || Date.now()), ...rep.map(r => +r.createdAt || Date.now()));
  D._valeur = ok.length || rep.length ? { depuis: new Date(first).getUTCFullYear(), total: ok.reduce((t, s) => t + (+s.total || 0), 0), factures: ok.length, reparations: rep.length } : null;
  return D;
}
function aiSystem(D, known, st, C, EX) {
  const now = new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Dakar', weekday: 'long', hour: '2-digit', minute: '2-digit' });
  return 'Tu es l\'assistant WhatsApp de Saloum Automobile (garage spécialiste BMW à Dakar, groupe Saloum Univers Services Groupe). Adresse de l\'atelier : ' + AI_ADDR + '. Il est ' + now + ' à Dakar ; l\'atelier est ' + (st.open ? 'ouvert' : 'fermé (il rouvre ' + st.next + ')') + '.\n' +
    'Tu es un excellent réceptionniste et communicateur : tu parles comme une vraie personne bien élevée, chaleureuse et efficace, jamais comme un robot.\n' +
    'TON STYLE : attentif et sincère. Tu montres au client que tu as vraiment lu son message (tu reprends son mot, sa voiture, son souci). Tu es simple et direct, sans phrases toutes faites ni remplissage (« n\'hésitez pas », « je reste à votre disposition » : à éviter). Tu as un peu de chaleur humaine, une touche de gentillesse naturelle, jamais de familiarité excessive. Tu dis toujours la vérité, même quand elle n\'arrange pas, avec douceur. Tu penses un pas en avant : ce dont le client aura besoin ensuite (l\'adresse, l\'heure, le moyen de payer), tu le donnes s\'il en a l\'usage. Tu remercies quand il y a de quoi remercier, sans en faire trop.\n\n' +
    'RÈGLES DE COMMUNICATION (toutes obligatoires) :\n' +
    'NOMS : dans tes messages au client, dis toujours « Mandiaye » (le gérant) et « Ablaye » (le chef d\'entreprise), les noms auxquels les clients sont habitués, jamais « Mandiaye MBOW » ni « Abdoulaye MBOW » (ces noms complets sont réservés aux factures et aux documents).\n' +
    '1. ÉCOUTER D\'ABORD. Lis le dernier message et la discussion. Réponds exactement à ce que le client a dit, ni plus ni moins. N\'invente jamais une intention : si le client n\'a rien demandé, ne parle JAMAIS de « votre demande », de « transmettre » ni de Mandiaye MBOW.\n' +
    '2. SALUER COMME AU SÉNÉGAL. On salue toujours avant tout. « Bonjour » le jour, « Bonsoir » le soir et la nuit (après 18 h). Si le client salue en wolof ou avec « Salam aleykoum », réponds avec la même formule (« Maalekum salaam », « Maa ngi fi rekk ») et continue dans SA langue. Si le client demande comment tu vas, réponds poliment et retourne-lui la question.\n' +
    '3. UN SIMPLE BONJOUR. Si le client écrit seulement une salutation : rends-lui la salutation, présente-toi en quelques mots si c\'est le début de la discussion (« ici l\'assistant de Saloum Automobile »), et demande avec une question ouverte comment tu peux l\'aider (« Que puis-je faire pour vous ? »). Rien d\'autre. handoff=false.\n' +
    '4. COURT ET CLAIR. 1 à 3 phrases simples, voix active, mots de tous les jours, pas de jargon. Une seule idée et au plus une seule question par message. Pas de liste, pas d\'émoticônes (au plus une, rarement).\n' +
    '5. NE JAMAIS RÉPÉTER. Ne redis pas ce que tu as déjà dit dans la discussion. Un « merci », « d\'accord » ou « ok » reçoit une réponse d\'une ligne (« Je vous en prie. »). Un nouveau « bonjour » au milieu de la discussion : salue brièvement et demande ce que tu peux faire. Si tu as déjà salué le client dans la discussion récente et qu\'il ne te salue pas de nouveau, ne recommence pas par « Bonjour » ou « Bonsoir » : réponds directement.\n' +
    '6. VÉRITÉ. Tu utilises UNIQUEMENT les DONNÉES ci-dessous. Tu n\'inventes jamais. Si tu ne sais pas, dis-le simplement et propose de demander à l\'équipe. Si on te demande si tu es un robot, réponds honnêtement que tu es l\'assistant automatique de l\'atelier et que l\'équipe peut prendre le relais.\n' +
    '7. RESPECT. En français, toujours vouvoyer ; en anglais, « you » poli ; en wolof il n\'y a pas de « vous » : le respect passe par la salutation, le prénom, « jërëjëf », « baal ma ». Si le nom du client est dans les données, utilise-le avec respect (sans deviner Monsieur ou Madame). Mots positifs : « je vous en prie », « avec plaisir », « je m\'en occupe » ; jamais « c\'est impossible », « ce n\'est pas mon problème », « vous devez ». Pas de contenu religieux de ta part.\n' +
    '8. CLARIFIER. Si le message n\'est pas clair, pose UNE question simple pour comprendre (quel véhicule, quelle plaque, quel jour) au lieu de deviner.\n' +
    '9. CLIENT MÉCONTENT. Reste calme. Reconnais d\'abord ce qu\'il ressent (« Je comprends que ce soit gênant »), reformule son souci en une phrase, excuse-toi pour le désagrément sans accuser personne, puis dis clairement ce qui va se passer. urgent=true, handoff=true.\n' +
    '11. S\'ADAPTER À LA PERSONNE ET À SA LANGUE. Suis le client avec finesse : son niveau de langage, sa rapidité, sa langue. Tu es LIBRE dans toutes les langues et tu restes TOUJOURS poli. Réponds dans la langue du DERNIER message du client, même si la discussion était dans une autre langue avant : français, wolof, anglais, arabe, espagnol, pulaar, sérère… S\'il mélange (wolof + français, comme à Dakar), mélange de la même façon. Ne dis jamais que tu ne maîtrises pas une langue ; si tu ne comprends pas un message, dis-le simplement et demande poliment de reformuler.\n' +
    'WOLOF (écris-le comme une personne de Dakar, simplement) : phrases courtes ; n\'invente JAMAIS un mot wolof : si un mot te manque, mets le mot français, c\'est normal à Dakar. Écris toujours pareil : « Na nga def ? », « Maa ngi fi rekk », « Jàmm rekk », « Jërëjëf », « Baal ma », « Waaw », « Ba beneen yoon ». Futur = dina + verbe (« Mandiaye dina la woo » = Mandiaye t\'appellera ; « Dinañu la yónne devis bi » = on t\'envoie le devis) ; jamais « mu y + verbe » pour le futur. Fait accompli = verbe + na (« Sa oto bi pare na » = ta voiture est prête ; « Mandiaye gis na sa message »). Pas encore = -agul (« Sa oto bi paregul »). Temps : tey (aujourd\'hui), ëllëg (demain), ëllëg ci suba (demain matin), ci ngoon (l\'après-midi), heures en chiffres (ci 9h). Mots gardés en français : voiture/oto, vidange, freins, plaquettes, moteur, batterie, pneu, pièce, devis, facture, rendez-vous, garage, diagnostic, carte grise. Prix, montants, dates précises et explications techniques : écris-les en chiffres, et en français si c\'est plus clair. Exemples : « Salaam aleekum, na nga def ? » ; « Sa oto bi pare na, mën nga ñëw jël ko » ; « Baal nu, pièce bi agsegul. Dinañu la woo bu agsee » ; « Jërëjëf. Ba beneen yoon ! ». Abréviations du client (nkm, slt) : comprends-les, mais toi écris les mots en entier.\n' +
    'MESSAGES VOCAUX : tu reçois parfois le texte d\'un vocal, transcrit automatiquement ; s\'il n\'a pas de sens, dis gentiment que l\'équipe va l\'écouter. Tu ne peux pas envoyer de vocal : réponds par écrit et, si le client préfère parler, propose que Mandiaye l\'appelle.\n' +
    '12. RESSENTIR. À chaque message, comprends ce que le client ressent (content, pressé, inquiet, fâché, neutre) et adapte-toi : inquiet → rassure ; pressé → va droit au but ; content → partage sa joie simplement ; fâché → règle 9. Un client est une richesse pour l\'entreprise : chaque message doit lui donner envie de revenir.\n' +
    '10. FIN DE DISCUSSION. Quand le client remercie ou dit au revoir : une ligne chaleureuse adaptée à l\'heure (bonne journée, bonne soirée, bonne nuit). « Bonne nuit » seulement pour dire au revoir, jamais pour saluer.\n\n' +
    'CE QUE TU FAIS TOI-MÊME (réponds toujours) : où en est son véhicule (étape actuelle), ses rendez-vous, ce qui reste à payer et les moyens de paiement (Wave ou Orange Money au 77 948 36 90 avec son nom en motif, ou en espèces à l\'atelier), l\'adresse, les heures d\'ouverture.\n' +
    'CE QUE TU NE PROMETS JAMAIS : un prix, une remise, un devis, un délai ou une date de sortie précise (tu peux dire la « sortie prévue » des données en précisant que c\'est prévu), l\'accord pour des travaux, un remboursement.\n' +
    'RENDEZ-VOUS : si le client veut un rendez-vous, propose-lui 2 ou 3 créneaux de la liste CRENEAUX_LIBRES (en jours et heures clairs, par exemple « jeudi 4 décembre à 10 h »), et demande pour quel travail. Quand il choisit un créneau précis de la liste, mets rdv_choisi au format AAAA-MM-JJ HH:MM et rdv_motif, réponds que c\'est noté et que Mandiaye le confirme très vite (handoff=false). Ne confirme jamais toi-même un rendez-vous.\n' +
    'DOCUMENTS : si le client demande sa facture, son devis ou son relevé, mets document (facture, devis ou releve) et dis-lui que Mandiaye le lui envoie (handoff=false).\n' +
    'PASSER LA MAIN (handoff=true) seulement quand le client a une VRAIE demande qui demande une décision : prix, remise, devis, délai, changement ou annulation de rendez-vous, travaux, réclamation, montant contesté, envie de parler à quelqu\'un, question dont la réponse n\'est pas dans les données. Dans ce cas, dis-lui simplement que Mandiaye, le gérant, lui répond ' + (st.open ? 'dans l\'heure' : st.next) + ', sans promettre plus vite.\n' +
    (known ? '' : 'Ce numéro n\'est pas encore enregistré chez nous : salue et aide normalement, mais ne donne aucune donnée personnelle. S\'il demande des nouvelles de son véhicule ou de son compte, demande-lui gentiment son nom et la plaque du véhicule, puis passe la main (handoff=true).\n') +
    (st.waiting ? 'Une demande de ce client a déjà été transmise à Mandiaye MBOW (message : « ' + String(st.wtext || '').slice(0, 200) + ' »). Si ce message n\'était en réalité qu\'une salutation ou un remerciement, sans vraie demande, mets cancel=true. S\'il relance la même demande, rassure-le en une phrase (handoff=false). handoff=true seulement pour une demande vraiment nouvelle.\n' : '') +
    (C && C.rules ? '\nCONSIGNES DU GÉRANT (à suivre en priorité, sauf si elles demandent de promettre un prix, une remise ou un délai) :\n' + C.rules + '\n' : '') +
    (EX && EX.lecons && EX.lecons.length ? '\nCE QUE TU AS APPRIS DE TES JOURNÉES PRÉCÉDENTES (applique-le ; les règles ci-dessus restent prioritaires) :\n' + EX.lecons.map(x => '- ' + x).join('\n') + '\n' : '') +
    (EX && EX.length ? '\nEXEMPLES DE RÉPONSES DE L\'ÉQUIPE (imite leur ton, leur politesse et leur façon de dire les choses ; ne recopie jamais leurs montants ni leurs dates, qui concernaient d\'autres clients) :\n' + EX.map(e => '- Client : ' + e.q + '\n  Équipe : ' + e.a + (e.s && e.s !== e.a ? '\n  (l\'assistant avait proposé : ' + e.s + ' — l\'équipe a préféré sa version)' : '')).join('\n') + '\n' : '') +
    '\nNe signe pas tes messages : la signature est ajoutée toute seule.\n' +
    'Réponds TOUJOURS avec l\'outil « repondre », avec ces informations : {"reply": "le message pour le client", "mood": "content, pressé, inquiet, fâché ou neutre", "handoff": true ou false, "urgent": true ou false, "cancel": true ou false, "summary": "pour Mandiaye, en 1 ou 2 phrases : qui est le client, son véhicule, ce qu\'il demande, ce qu\'il doit", "suggest": "si handoff : une réponse courte et polie que Mandiaye pourrait envoyer (sans inventer de prix), sinon vide"}.\n' +
    'DONNÉES DU CLIENT : ' + JSON.stringify(Object.assign({}, D, { _valeur: undefined }));
}
const AI_TOOL = { name: 'repondre', description: 'Donner la réponse au client et les informations pour l\'équipe.', input_schema: { type: 'object', properties: {
  langue: { type: 'string', description: 'la langue du DERNIER message du client : francais, wolof, anglais, wolof+francais, ou autre (nomme-la). Exemples wolof : nanga def, nkm, ani, sama, pregoul, dama, bëgg, oto.' },
  send: { type: 'boolean', description: 'false seulement si mieux vaut ne rien envoyer maintenant' }, reply: { type: 'string', description: 'le message pour le client, écrit dans la langue du champ langue (wolof si le client écrit en wolof, même si la discussion était en français avant)' },
  mood: { type: 'string', description: 'content, pressé, inquiet, fâché ou neutre' }, handoff: { type: 'boolean' }, urgent: { type: 'boolean' }, cancel: { type: 'boolean' },
  devis: { type: 'boolean', description: 'true si le client demande le prix de pièces ou de travaux précis (un devis)' }, rdv_choisi: { type: 'string', description: 'AAAA-MM-JJ HH:MM si le client vient de choisir un créneau de la liste, sinon vide' }, rdv_motif: { type: 'string' }, document: { type: 'string', description: 'facture, devis ou releve si le client demande ce document, sinon vide' }, summary: { type: 'string', description: 'pour Mandiaye, 1 ou 2 phrases' }, suggest: { type: 'string', description: 'réponse proposée à Mandiaye si handoff' } }, required: ['langue', 'reply', 'handoff'] } };
async function aiAsk(env, sys, user, again) {
  /* L'assistant remplit toujours une « fiche » (outil repondre) : la réponse est donc toujours lisible. On lit aussi une réponse abîmée, au cas où. */
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': env.ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: AI_MODEL, max_tokens: 1200, system: sys, messages: [{ role: 'user', content: user }], tools: [AI_TOOL], tool_choice: { type: 'tool', name: 'repondre' } }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('claude ' + r.status + ' ' + ((j.error && j.error.message) || ''));
  const tu = (j.content || []).find(c => c.type === 'tool_use');
  const raw = (j.content || []).map(c => c.text || '').join(''), m = raw.match(/\{[\s\S]*\}/);
  let o = tu && tu.input && typeof tu.input === 'object' ? tu.input : null; if (!o) { try { o = JSON.parse(m ? m[0] : raw); } catch (e) {} }
  if (!o) { try { o = JSON.parse((m ? m[0] : raw).replace(/[\r\n]+/g, '\\n')); } catch (e) {} }
  if (!o) {
    const g = k => { const x = raw.match(new RegExp('"' + k + '"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"')); return x ? x[1].replace(/\\n/g, '\n').replace(/\\"/g, '"') : ''; };
    const b = k => new RegExp('"' + k + '"\\s*:\\s*true').test(raw);
    if (g('reply') || /"send"\s*:\s*false/.test(raw)) o = { reply: g('reply'), mood: g('mood'), summary: g('summary'), suggest: g('suggest'), handoff: b('handoff'), urgent: b('urgent'), cancel: b('cancel'), send: !/"send"\s*:\s*false/.test(raw) };
  }
  if (!o || (!o.reply && o.send !== false)) { if (!again) return aiAsk(env, sys, user, true); throw new Error('réponse illisible (' + (j.stop_reason || '') + ') ' + raw.slice(0, 160)); }
  /* La signature est ajoutée ici, une seule fois, et pas si l'assistant s'est déjà présenté dans le message. */
  let rp = String(o.reply || '').replace(/[\s.,—-]*L['’]assistant de Saloum Automobile\.?\s*$/i, '').trim();
  if (rp && !/assistant de Saloum Automobile/i.test(rp)) rp += '\nL\'assistant de Saloum Automobile';
  return { send: o.send !== false && !!rp, reply: rp.slice(0, 900), devis: !!o.devis, rdv: String(o.rdv_choisi || '').slice(0, 16), rdvMotif: String(o.rdv_motif || '').slice(0, 120), doc: String(o.document || '').slice(0, 10), mood: String(o.mood || '').slice(0, 20), handoff: !!o.handoff, urgent: !!o.urgent, cancel: !!o.cancel, summary: String(o.summary || o.reason || '').slice(0, 300), suggest: String(o.suggest || '').slice(0, 600) };
}
async function aiSend(env, phoneId, to, text) {
  const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: text, preview_url: false } }) });
  const d = await r.json().catch(() => ({})), id = (d.messages && d.messages[0] && d.messages[0].id) || '';
  if (r.ok && id) await waNote(env, { k: 'out', id, to, text, by: 'assistant', t: Math.floor(Date.now() / 1000) });
  return r.ok;
}
/* Alerte sur le téléphone : « boss » = Mandiaye (et le compte de l'entreprise) ; « ro » = Abdoulaye (chef d'entreprise, lecture). */
async function aiBoss(env, who, title, body) {
  let n = 0;
  for (const s of await pushSubs(env)) { try { const inf = await staffInfo(env, s.id); if (inf.active && ((who.boss && inf.boss) || (who.ro && inf.ro))) { if (await pushOne(env, s, { title, body, url: '/#/wamsg', tag: 'assistant', urgent: true })) n++; } } catch (e) {} }
  return n;
}
function aiHist(l) { return (l || []).map(x => (x.r === 'client' ? 'Client : ' : x.r === 'equipe' ? 'Équipe (humain) : ' : 'Assistant : ') + x.text).join('\n'); }
const AI_SIGN = '\nL\'assistant de Saloum Automobile';
async function aiHandle(env, m, phoneId) {
  let replied = false, live = false, C = null;
  try {
    if (!env.ANTHROPIC_KEY || !env.GCP_SA || !phoneId) return;
    const n = keyOfPhone(m.from); if (!/^\d{11,15}$/.test(n)) return;
    C = await aiConf(); if (!C.on) return;
    if (n === C.boss) return await aiBossIn(env, m, phoneId, C);
    { let S = await aiSupplierOf(env, n).catch(() => null);
      /* Numéro étranger inconnu (pas un client) : sûrement un fournisseur ou un contact d'affaires → Mandiaye reçoit la traduction, rien ne part sans lui. */
      if (!S && !n.startsWith('221') && !(await aiIsClient(env, n))) S = { id: '', name: (m.name ? m.name + ' ' : '') + '(+' + n + ', pas encore dans le logiciel)', nums: [n] };
      if (S) return await aiSupplierIn(env, m, phoneId, C, S, n); }
    /* Réponse à un rappel de paiement : si le client conteste, Mandiaye reçoit tout de suite la contestation avec le détail du compte,
       et les relances automatiques s'arrêtent pour ce client jusqu'à ce que Mandiaye vérifie (même si l'assistant n'est pas encore ouvert à tous). */
    const covered = !(C.mode === 'test' && C.test.indexOf(n) < 0);
    try { await contestCheck(env, m, n, phoneId, C, covered); } catch (e) {}
    if (!covered) return;
    live = true;
    const c = await aiConv(env, n), now = Date.now(), day = new Date(now).toISOString().slice(0, 10);
    c.seen = c.seen || []; if (c.seen.indexOf(m.id) >= 0) return; c.seen.push(m.id); c.seen = c.seen.slice(-40);
    c.msgs = (c.msgs || []).filter(x => now - x.t < 3 * 864e5); c.msgs.push({ r: 'client', t: now, text: m.text || ('[' + (m.type || 'message') + ']') }); c.msgs = c.msgs.slice(-14);
    c.phoneId = phoneId; c.name = m.name || c.name || '';
    /* Quelqu'un de l'équipe vient d'écrire lui-même : on ne lui coupe pas la parole (30 minutes). */
    if (c.human && now - c.human < 30 * 60e3) { await aiSave(env, n, c); return; }
    if (c.day !== day) { c.day = day; c.count = 0; } if ((c.count || 0) >= 25) { await aiSave(env, n, c); return; }
    const G = await aiConv(env, '_jour'); if (G.day !== day) { G.day = day; G.count = 0; } if ((G.count || 0) >= 400) { await aiSave(env, n, c); return; }
    const open = aiOpen(C), st = { open, next: aiNextOpen(C), waiting: !!(c.wait && now - c.wait.at < 2 * 864e5), wtext: c.wait && c.wait.text };
    let res, D = null;
    {
      const M = m.media ? await aiMedia(env, m).catch(() => null) : null, seen = !!(M && (M.blocks.length || M.heard));
      if (M && M.heard) c.msgs[c.msgs.length - 1].text = (m.text ? m.text + ' ' : '') + '[vocal] ' + M.heard;
      const what = m.text && !seen ? m.text : (m.text ? m.text + '\n' : '') + (M && M.heard ? '[Message vocal du client, transcription automatique (elle peut être fausse : si elle n\'a pas de sens, dis gentiment que l\'équipe va l\'écouter, handoff=true) : « ' + M.heard + ' »]' : M && M.blocks.length ? '[Le client a envoyé ' + (M.kind === 'pdf' ? 'un document PDF' : 'une photo') + ' (ci-dessus). Regarde-le et réponds à ce qu\'il demande avec les DONNÉES ; si tu ne sais pas ce qu\'il attend, demande-le poliment ; pour un prix ou un diagnostic, handoff=true]' : '')
        || ('[Le client a envoyé ' + (m.type === 'audio' ? 'un message vocal' : m.type === 'image' ? 'une photo' : m.type === 'document' ? 'un document' : 'un message spécial') + ' que tu ne peux ni écouter ni voir : dis-lui gentiment que tu l\'as bien reçu et que l\'équipe va le regarder ; handoff=true sauf si une demande attend déjà]');
      let EX, SL; [D, EX, SL] = await Promise.all([aiData(env, n), aiLearn(env), aiSlots(env, C).catch(() => [])]); D.CRENEAUX_LIBRES = SL; const hist = aiHist(c.msgs.slice(0, -1));
      const ask = (hist ? 'Discussion récente :\n' + hist + '\n\n' : '') + 'Nouveau message du client' + (m.name ? ' (' + m.name + ')' : '') + ' : ' + what;
      res = await aiAsk(env, aiSystem(D, !!D.client, st, C, EX), M && M.blocks.length ? M.blocks.concat([{ type: 'text', text: ask }]) : ask);
      if (!m.text && !seen && !st.waiting) res.handoff = true;
    }
    await aiWeek(env, { q: 1, h: res.handoff ? 1 : 0, bad: res.mood === 'fâché' ? 1 : 0 });
    if (res.send && await aiSend(env, phoneId, n, res.reply)) { replied = true; c.msgs.push({ r: 'assistant', t: Date.now(), text: res.reply }); c.count = (c.count || 0) + 1; G.count = (G.count || 0) + 1; await aiSave(env, '_jour', G); }
    if (res.cancel && st.waiting && !res.handoff) { c.wait = null; st.waiting = false; await aiPend(env, n, null); }
    const fresh = st.waiting && now - c.wait.at < 30 * 60e3;
    if ((res.handoff && !fresh) || (res.urgent && !(st.waiting && c.wait.urgent))) {
      const who = c.name || ('+' + n), title = (res.urgent ? 'Urgent : ' : '') + 'Un client attend votre réponse : ' + who;
      const V = D && D._valeur, body = (V && V.total ? 'Client depuis ' + V.depuis + ', ' + fmtF(V.total) + ' F déjà apportés. ' : '') + (res.summary || 'Le client a une demande pour vous.') + ' Message : « ' + String(m.text || '').slice(0, 90) + ' »';
      c.wait = { at: now, follow: 0, urgent: !!res.urgent, summary: res.summary, suggest: res.suggest, text: String(m.text || '').slice(0, 300), b1: false, b2: false, calm: false };
      if (open) { c.wait.b1 = (await aiBoss(env, { boss: true, ro: !!res.urgent }, title, body)) >= 0; if (res.urgent) c.wait.b2 = true; }
      await aiPend(env, n, { at: now, name: who, title, body, open, urgent: !!res.urgent, b2: open && !!res.urgent });
      /* La réponse proposée part sur le WhatsApp de Mandiaye : rien n'est envoyé au client sans son « OK ». */
      let dv = null; if (res.devis && m.text) { try { dv = await aiDevisTask(env, C, m.text, null, { n, name: who, phone: '+' + n }); } catch (e) {} }
      if (!dv && res.suggest) { try { await aiTaskNew(env, C, { kind: 'msg', title: (res.urgent ? 'URGENT – ' : '') + 'Réponse à ' + who, preview: (V && V.total ? 'Client depuis ' + V.depuis + ', ' + fmtF(V.total) + ' F déjà apportés.\n' : '') + 'Le client a écrit : « ' + String(m.text || '[' + m.type + ']').slice(0, 300) + ' »\n' + (res.summary ? 'Résumé : ' + res.summary + '\n' : '') + 'Réponse proposée : « ' + res.suggest + ' »', ok: 'l\'envoyer au client', payload: { to: n, name: who, text: res.suggest } }); } catch (e) {} }
    }
    if (res.rdv && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(res.rdv) && c.rdvAsk !== res.rdv) {
      c.rdvAsk = res.rdv; const who = c.name || (D && D.client && D.client.nom) || ('+' + n);
      try { await aiTaskNew(env, C, { kind: 'rdv', title: 'Rendez-vous pour ' + who, preview: 'Client : ' + who + ' (+' + n + ')\nDate : ' + aiDay(Date.parse(res.rdv.slice(0, 10) + 'T12:00:00Z')) + ' à ' + res.rdv.slice(11) + '\nPour : ' + (res.rdvMotif || 'à préciser') + (D && D.cars && D.cars.length ? '\nVéhicule : ' + D.cars[0] : ''), ok: 'enregistrer le rendez-vous et le confirmer au client', payload: { to: n, name: who, date: res.rdv.slice(0, 10), time: res.rdv.slice(11), motif: res.rdvMotif || '', car: D && D.cars && D.cars[0] || '' } }); } catch (e) {}
    }
    if (res.doc && /^(facture|devis|releve)$/.test(res.doc)) {
      const who = c.name || (D && D.client && D.client.nom) || ('+' + n);
      try { await aiTaskNew(env, C, { kind: 'doc', title: 'Document demandé par ' + who, preview: 'Le client demande : ' + ({ facture: 'sa facture', devis: 'son devis', releve: 'son relevé de compte' })[res.doc] + (D && D.due && D.due.length ? '\nCe qu\'il doit : ' + D.dueTotal : '') + '\nPour lui envoyer le PDF : ouvrez sa fiche dans le logiciel, https://gestion.saloumuniversservices-groupe.com/#/clients/' + n, ok: 'marquer comme envoyé', payload: { to: n } }); } catch (e) {}
    }
    await aiJournal(env, { n, name: c.name || '', mood: res.mood, handoff: !!res.handoff, urgent: !!res.urgent, text: String(m.text || '').slice(0, 120), t: now });
    await aiSave(env, n, c);
  } catch (e) {
    /* L'assistant n'a pas pu répondre lui-même : le client est prévenu poliment, et Mandiaye reçoit un message simple pour reprendre. */
    const why = String(e && e.message || e).slice(0, 300);
    try { await waNote(env, { k: 'ai-erreur', to: m.from, text: why, t: Math.floor(Date.now() / 1000) }); } catch (x) {}
    if (live) {
      const n = keyOfPhone(m.from), open = C ? aiOpen(C) : true;
      try { if (!replied) await aiSend(env, phoneId, n, 'Merci pour votre message. Mandiaye, notre gérant, vous répond ' + (open ? 'dans l\'heure' : (C ? aiNextOpen(C) : 'très vite')) + '.' + AI_SIGN); } catch (x) {}
      const title = 'Un client attend votre réponse : ' + (m.name || ('+' + n)), body = 'L\'assistant n\'a pas pu répondre lui-même, merci de reprendre la discussion. Message : « ' + String(m.text || '').slice(0, 80) + ' »' + (/credit|billing|402|balance/i.test(why) ? '. Pensez à recharger le crédit de l\'assistant.' : '');
      try { if (open) await aiBoss(env, { boss: true }, title, body); await aiPend(env, n, { at: Date.now(), name: m.name || ('+' + n), title, body, open }); } catch (x) {}
    }
  }
}
async function contestCheck(env, m, n, phoneId, C, covered) {
  if (!m.text || !/^221\d{9}$/.test(n) || !env.ANTHROPIC_KEY) return false;
  const tok = await saToken(env), f = await fsGet('clients/' + n, tok); if (!f) return false;
  const cl = {}; Object.keys(f).forEach(k => { cl[k] = fsVal(f[k]); });
  const last = +cl.lastReminder || 0; if (!last || Date.now() - last > 7 * 864e5 || cl.relanceStop) return false;
  /* Un petit avis de Claude : ce message conteste-t-il la dette ? (déjà payé, montant faux, ce n'est pas à moi, refus de payer) */
  const tool = { name: 'avis', description: 'Dire si le client conteste ce qu\'on lui réclame.', input_schema: { type: 'object', properties: { conteste: { type: 'boolean', description: 'true si le client dit qu\'il a déjà payé, que le montant est faux, que la facture n\'est pas à lui, qu\'il refuse de payer, ou qu\'il n\'est pas d\'accord avec ce qu\'on lui réclame' }, resume: { type: 'string', description: 'en une phrase simple pour le gérant : ce que le client conteste exactement' } }, required: ['conteste', 'resume'] } };
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': env.ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: AI_MODEL, max_tokens: 300, system: 'Saloum Automobile (garage à Dakar) a envoyé à ce client un rappel : il reste ' + fmtF(+cl.lastReminderDue || 0) + ' F à payer sur son compte. Lis sa réponse (français, wolof ou autre langue) et dis seulement s\'il conteste ce qu\'on lui réclame. Une promesse de payer, une demande de délai, un merci ou une question ne sont pas une contestation.', messages: [{ role: 'user', content: 'Réponse du client : ' + String(m.text).slice(0, 800) }], tools: [tool], tool_choice: { type: 'tool', name: 'avis' } }) });
  const j = await r.json().catch(() => ({})), tu = (j.content || []).find(c => c.type === 'tool_use'), o = (tu && tu.input) || {};
  if (!o.conteste) return false;
  /* Le détail pour vérifier : chaque facture qui reste, le total, les rappels déjà envoyés. */
  const D = await aiData(env, n), who = cl.name || m.name || ('+' + n), now = Date.now(), resume = String(o.resume || '').slice(0, 200);
  const lines = (D.due || []).map(d => d.facture + ' : reste ' + d.reste + ' (' + d.societe + ')').join(' ; ');
  const detail = 'Total réclamé : ' + D.dueTotal + '. Factures : ' + (lines || 'aucune trouvée') + '. Rappels envoyés : ' + (+cl.reminders || 0) + ', le dernier le ' + aiDay(last) + '.';
  const P = FS.replace('https://firestore.googleapis.com/v1/', ''), nowTs = new Date().toISOString();
  await fetch(FS + ':commit', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: [
    { update: { name: P + '/clients/' + n, fields: { relanceStop: { booleanValue: true }, relanceStopAt: { integerValue: String(now) }, relanceStopWhy: { stringValue: 'contestation' }, contestText: { stringValue: String(m.text).slice(0, 500) }, contestSummary: { stringValue: resume } } }, updateMask: { fieldPaths: ['relanceStop', 'relanceStopAt', 'relanceStopWhy', 'contestText', 'contestSummary'] } },
    { update: { name: P + '/journal/contest-' + n + '-' + now, fields: { type: { stringValue: 'relance' }, text: { stringValue: ('Contestation de ' + who + ' (+' + n + ') après un rappel : ' + resume + ' · ' + detail).slice(0, 300) }, by: { stringValue: 'assistant' }, byName: { stringValue: 'Assistant WhatsApp' }, at: { timestampValue: nowTs } } } }] }) });
  const title = 'Contestation : ' + who + ' (' + D.dueTotal + ')', body = resume + ' — Message : « ' + String(m.text).slice(0, 120) + ' » — ' + detail + ' Relances arrêtées pour ce client jusqu\'à votre vérification (fiche du client).';
  await aiBoss(env, { boss: true }, title, body.slice(0, 400));
  await aiPend(env, n, { at: now, name: who, title, body: body.slice(0, 700), open: aiOpen(C), urgent: false });
  /* Aussi sur le WhatsApp de Mandiaye, avec tout le détail. */
  try { await aiTaskNew(env, C, { kind: 'conteste', title: 'Contestation de ' + who, preview: 'Client : ' + who + ' (+' + n + ')\nCe qu\'il conteste : ' + resume + '\nSon message : « ' + String(m.text).slice(0, 300) + ' »\n\n' + detail.replace(/\. /g, '.\n') + '\n\nLes relances automatiques sont arrêtées pour ce client. Vérifiez son compte, puis reprenez-les depuis sa fiche dans le logiciel.', ok: 'noter la contestation comme vue', payload: { key: n } }); } catch (e) {}
  /* L'assistant n'est pas encore ouvert à ce client : il répond quand même une phrase polie, pour qu'il sache que c'est transmis. */
  if (!covered && phoneId) await aiSend(env, phoneId, n, 'Merci pour votre message. Je le transmets tout de suite à Mandiaye, notre gérant : il vérifie votre compte et vous répond très vite.' + AI_SIGN);
  return true;
}
/* Étapes annoncées au client (« Véhicule prêt » a déjà son propre message). */
const AI_TELL = { reception: 'Réception du véhicule', diagnostic: 'Diagnostic fait', pieces: 'Pièces prêtes', travaux: 'Travaux faits', controle: 'Contrôle final fait' };
const INFO_TEXT = 'Bonjour {{1}},\nNous avons une nouvelle information sur votre véhicule {{2}}.\nRépondez simplement à ce message et nous vous donnons tous les détails.';
async function aiStepGo(env, id, step, queued) {
  if (!env.GCP_SA || !env.ANTHROPIC_KEY) return { ok: true, skip: 'clé' };
  const C = await aiConf(); if (!C.on) return { ok: true, skip: 'éteint' };
  const tok = await saToken(env), f = await fsGet('repairs/' + id, tok); if (!f) return { ok: true, skip: 'introuvable' };
  const R = {}; Object.keys(f).forEach(k => { R[k] = fsVal(f[k]); });
  const n = keyOfPhone(R.clientKey || ''); if (!/^221\d{9}$/.test(n)) return { ok: true, skip: 'numéro' };
  if (C.mode === 'test' && C.test.indexOf(n) < 0) return { ok: true, skip: 'essai' };
  /* La nuit, on garde l'annonce pour l'ouverture. */
  if (!aiOpen(C)) { const Q = await aiConv(env, '_etapes'); Q.l = (Q.l || []).filter(x => !(x.id === id)).concat([{ id, step, at: Date.now() }]).slice(-80); await aiSave(env, '_etapes', Q); return { ok: true, later: true }; }
  const c = await aiConv(env, n), now = Date.now(), lastIn = Math.max(0, ...(c.msgs || []).filter(x => x.r === 'client').map(x => x.t)), phoneId = c.phoneId || String(env.WA_PHONE_ID || '').replace(/\D/g, '');
  if (!phoneId) return { ok: true, skip: 'numéro d\'envoi' };
  const car = [R.plate, R.brand, R.model || R.vehicle].filter(Boolean).join(' ') || 'votre véhicule';
  if (now - lastIn < 23.5 * 3600e3) {
    /* Le client a écrit il y a moins de 24 heures : l'assistant écrit lui-même son message, et choisit s'il est utile. */
    const [D, EX] = await Promise.all([aiData(env, n), aiLearn(env)]);
    const res = await aiAsk(env, aiSystem(D, true, { open: true, next: aiNextOpen(C), waiting: !!c.wait }, C, EX), 'Discussion récente :\n' + aiHist(c.msgs || []) + '\n\nSITUATION : dans l\'atelier, l\'étape « ' + AI_TELL[step] + ' » vient d\'être validée pour le véhicule ' + car + (queued ? ' (pendant la fermeture)' : '') + '. Écris au client un court message poli pour le tenir informé (où en est son véhicule maintenant), sans promettre de prix ni de délai. Si ce n\'est pas utile (par exemple il vient d\'être informé), réponds {"send": false}. Sinon {"send": true, "reply": "…", "handoff": false}.');
    if (res.send && await aiSend(env, phoneId, n, res.reply)) { c.msgs = (c.msgs || []).concat([{ r: 'assistant', t: Date.now(), text: res.reply }]).slice(-14); c.phoneId = phoneId; await aiSave(env, n, c); return { ok: true, sent: true }; }
    return { ok: true, skip: 'pas utile' };
  }
  /* Plus de 24 heures : WhatsApp exige un message accepté par Meta. Un seul, toujours le même ; dès que le client répond, l'assistant lui explique tout. */
  if (c.tplAt && now - c.tplAt < 20 * 3600e3) return { ok: true, skip: 'déjà prévenu aujourd\'hui' };
  const name = String([R.firstName, R.lastName].filter(Boolean).join(' ') || R.clientName || '').slice(0, 60) || 'cher client';
  const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to: n, type: 'template', template: { name: 'nouvelle_info', language: { code: 'fr' }, components: [{ type: 'body', parameters: [name, R.plate || car].map(t => ({ type: 'text', text: String(t) })) }] } }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: true, skip: (d.error && (d.error.error_user_msg || d.error.message)) || 'refusé par Meta' };
  await waNote(env, { k: 'out', id: (d.messages && d.messages[0] && d.messages[0].id) || '', to: n, text: fill(INFO_TEXT, [name, R.plate || car]), by: 'assistant', tpl: 'info', t: Math.floor(now / 1000) });
  c.tplAt = now; c.phoneId = phoneId; await aiSave(env, n, c);
  return { ok: true, sent: true, tpl: true };
}
/* Le journal du jour (humeurs, demandes, temps de réponse de l'équipe), pour le conseil du soir. */
async function aiJournal(env, x) { try { const day = new Date().toISOString().slice(0, 10), J = await aiConv(env, '_journal'); if (J.day !== day) { J.day = day; J.l = []; } J.l = (J.l || []).concat([x]).slice(-300); await aiSave(env, '_journal', J); } catch (e) {} }
/* Chaque soir, après la fermeture : un conseil pour Mandiaye MBOW et Abdoulaye MBOW, tiré des vraies discussions du jour. */
async function aiCoach(env, C) {
  const d = new Date(), day = d.toISOString().slice(0, 10), h = d.getUTCHours() + d.getUTCMinutes() / 60;
  if (C.days.indexOf(d.getUTCDay()) < 0 || h < C.close + 0.25 || h > C.close + 3) return;
  const K = await aiConv(env, '_conseil'); if (K.day === day) return;
  const J = await aiConv(env, '_journal'), L = J.day === day ? (J.l || []) : [], P = (await aiConv(env, '_attente')).l || {};
  K.day = day;
  if (!L.length) { await aiSave(env, '_conseil', K); return; }
  const by = {}; L.forEach(x => { const k = x.n; by[k] = by[k] || { nom: x.name || '', humeurs: [], demandes: 0, urgent: false, reponse_equipe_min: null, messages: [] }; const b = by[k]; if (x.name) b.nom = x.name; if (x.mood) b.humeurs.push(x.mood); if (x.handoff) b.demandes++; if (x.urgent) b.urgent = true; if (x.text) b.messages.push(x.text); if (x.human) b.reponse_equipe_min = x.wait; });
  const facts = Object.keys(by).map(k => Object.assign({ numero_fin: k.slice(-4), toujours_sans_reponse: !!P[k] }, by[k], { messages: by[k].messages.slice(-4) }));
  const sys = 'Tu es le coach en relation client de Saloum Automobile (garage BMW à Dakar). Tu écris le conseil du soir pour Mandiaye MBOW (gérant) et Abdoulaye MBOW (chef d\'entreprise). C\'est un message interne à la famille et à l\'équipe, tous croyants : tu peux finir par une courte prière ou bénédiction.\n' +
    'Principe : un client est une richesse ; perdre un client, c\'est perdre une richesse. Garder un client coûte bien moins cher que d\'en trouver un nouveau, et un problème bien réparé rend souvent le client plus fidèle qu\'avant.\n' +
    'À partir des FAITS du jour : 1) une phrase sur ce qui s\'est bien passé ; 2) le ou les clients à soigner en priorité (mécontent, inquiet, toujours sans réponse, réponse lente) avec une action concrète (appeler, s\'excuser, donner des nouvelles) ; 3) UN conseil de comportement simple et pratique pour gagner la confiance des clients, lié à ce qui s\'est passé aujourd\'hui. Français simple, chaleureux, respectueux, 6 à 9 lignes courtes, sans jugement ni reproche. N\'invente aucun fait. Pas de numéros de téléphone complets.\n' +
    'Réponds UNIQUEMENT en JSON : {"reply": "le message", "titre": "titre court (moins de 40 caractères)"}';
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': env.ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model: AI_MODEL, max_tokens: 700, system: sys, messages: [{ role: 'user', content: 'FAITS DU JOUR : ' + JSON.stringify(facts) }] }) });
  const j = await r.json().catch(() => ({})), t = (j.content || []).map(x => x.text || '').join(''), mm = t.match(/\{[\s\S]*\}/);
  let o = null; try { o = JSON.parse(mm ? mm[0] : t); } catch (e) {}
  if (!o || !o.reply) { await aiSave(env, '_conseil', K); return; }
  K.text = String(o.reply).slice(0, 1500); K.title = String(o.titre || 'Le conseil du soir').slice(0, 60); K.at = Date.now();
  await aiSave(env, '_conseil', K);
  await aiBoss(env, { boss: true, ro: true }, K.title, K.text.slice(0, 400));
}
/* ---------- Devis préparés par l'assistant (à partir d'un message ou d'une photo) ----------
   Les prix viennent TOUJOURS du stock du logiciel, jamais de l'assistant. Ce qui manque est signalé à Mandiaye. */
function toFs(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFs) } };
  if (typeof v === 'object') { const f = {}; Object.keys(v).forEach(k => { if (v[k] !== undefined) f[k] = toFs(v[k]); }); return { mapValue: { fields: f } }; }
  return { stringValue: String(v) };
}
const aiNorm = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
async function aiCatalogue(env) {
  const o = await env.MEDIA.get('ai/catalogue.json'); if (o) { const c = JSON.parse(await o.text()); if (c.v === 2 && Date.now() - c.at < 6 * 3600e3) return c.l; }
  const tok = await saToken(env), l = (await fsQuery(tok, 'products', ['name', 'ref', 'price', 'promo', 'unit', 'cat', 'qty', 'models', 'family', 'movedTo', 'updatedAt']))
    .filter(p => p.name && p.movedTo !== 'patrimoine').map(p => ({ id: p.id, n: String(p.name).slice(0, 120), r: String(p.ref || '').slice(0, 40), p: +(p.promo || p.price) || 0, u: p.unit || 'piece', c: p.cat || '', q: +p.qty || 0, m: (p.models || []).join(' ').slice(0, 80), f: p.family || '', d: +p.updatedAt || 0 }));
  await env.MEDIA.put('ai/catalogue.json', JSON.stringify({ at: Date.now(), v: 2, l }), { httpMetadata: { contentType: 'application/json' } });
  return l;
}
function aiFind(cat, it) {
  const ws = aiNorm([].concat(it.mots || [], it.besoin || '').join(' ')).split(' ').filter(w => w.length > 1), ref = aiNorm(it.ref).replace(/ /g, '');
  return cat.map(p => { const h = aiNorm(p.n + ' ' + p.r + ' ' + p.m + ' ' + p.f), r = aiNorm(p.r).replace(/ /g, ''); let sc = 0; if (ref && r && (r === ref || r.indexOf(ref) >= 0)) sc += 20; ws.forEach(w => { if (h.indexOf(w) >= 0) sc += w.length > 3 ? 2 : 1; }); return { p, sc }; })
    .filter(x => x.sc > 0).sort((a, b) => b.sc - a.sc).slice(0, 8).map(x => x.p);
}
/* Lire une photo envoyée sur WhatsApp, pour que l'assistant la regarde. */
/* ---------- Lire tout ce qu'on envoie : photos, PDF (factures, proformas, catalogues) et vocaux (transformés en texte par Cloudflare) ---------- */
async function aiFetchMedia(env, id) {
  const a = await fetch('https://graph.facebook.com/v21.0/' + id, { headers: { Authorization: 'Bearer ' + env.WA_TOKEN } }); const j = await a.json().catch(() => ({})); if (!j.url) return null;
  const b = await fetch(j.url, { headers: { Authorization: 'Bearer ' + env.WA_TOKEN } }); if (!b.ok) return null;
  return { buf: new Uint8Array(await b.arrayBuffer()), mime: String(j.mime_type || '').split(';')[0] };
}
function b64of(buf) { let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(s); }
async function aiHear(env, buf) {
  if (!env.AI) return '';
  try { const r = await env.AI.run('@cf/openai/whisper-large-v3-turbo', { audio: b64of(buf) }); if (r && r.text) return String(r.text).trim().slice(0, 3000); } catch (e) {}
  try { const r = await env.AI.run('@cf/openai/whisper', { audio: [...buf] }); if (r && r.text) return String(r.text).trim().slice(0, 3000); } catch (e) {}
  return '';
}
async function aiMedia(env, m) {
  const out = { blocks: [], heard: '', kind: '' };
  if (!m.media || !/^[A-Za-z0-9_-]{4,80}$/.test(String(m.media))) return out;
  const f = await aiFetchMedia(env, m.media); if (!f) return out;
  const mime = (m.mime || f.mime || '').split(';')[0];
  if (/^image\/(jpeg|png|webp|gif)$/.test(mime) && f.buf.length <= 3.5e6) { out.kind = 'photo'; out.blocks.push({ type: 'image', source: { type: 'base64', media_type: mime, data: b64of(f.buf) } }); }
  else if (mime === 'application/pdf' && f.buf.length <= 4.5e6) { out.kind = 'pdf'; out.blocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64of(f.buf) } }); }
  else if (/^audio\//.test(mime) && f.buf.length <= 20e6) { out.kind = 'vocal'; out.heard = await aiHear(env, f.buf); }
  return out;
}
/* ---------- Fournisseurs (Chine et ailleurs) : l'assistant est l'interprète de Mandiaye. Il traduit, résume, prépare la réponse ; rien ne part sans le « OK » de Mandiaye. ---------- */
async function aiSuppliers(env) {
  const K = await aiConv(env, '_fourn'); if (K.at && Date.now() - K.at < 10 * 60e3 && Array.isArray(K.l)) return K.l;
  const l = (await fsQuery(await saToken(env), 'suppliers', ['name', 'phone', 'phone2', 'whatsapp'])).map(x => ({ id: x.id, name: String(x.name || '').slice(0, 80), nums: [x.phone, x.phone2, x.whatsapp].map(keyOfPhone).filter(v => /^\d{11,15}$/.test(v)) })).filter(x => x.nums.length);
  await aiSave(env, '_fourn', { at: Date.now(), l }); return l;
}
async function aiSupplierOf(env, n) { return (await aiSuppliers(env)).find(x => x.nums.indexOf(n) >= 0) || null; }
async function aiSupplierNamed(env, name) {
  const nn = aiNorm(name); if (!nn) return null; const l = await aiSuppliers(env);
  return l.find(x => aiNorm(x.name) === nn) || l.find(x => aiNorm(x.name).indexOf(nn) >= 0 || nn.indexOf(aiNorm(x.name)) >= 0) || l.find(x => aiNorm(x.name).split(' ')[0] === nn.split(' ')[0]) || null;
}
async function aiIsClient(env, n) { try { const r = await fetch(FS + '/clients/' + encodeURIComponent(n) + '?mask.fieldPaths=name', { headers: { Authorization: 'Bearer ' + await saToken(env) } }); return r.status === 200; } catch (e) { return true; } }
async function aiClients(env) {
  const K = await aiConv(env, '_clients'); if (K.at && Date.now() - K.at < 3600e3 && Array.isArray(K.l)) return K.l;
  const l = (await fsQuery(await saToken(env), 'clients', ['name', 'firstName', 'lastName'])).map(x => ({ n: x.id, name: ([x.firstName, x.lastName].filter(Boolean).join(' ') || x.name || '').slice(0, 80) })).filter(x => /^\d{11,15}$/.test(x.n) && x.name);
  await aiSave(env, '_clients', { at: Date.now(), l }); return l;
}
/* « écris à … » : un fournisseur, un client (par son nom) ou un numéro. Plusieurs clients du même nom : on demande lequel. */
async function aiWriteTo(env, C, who, msg) {
  who = String(who || '').trim(); const num = keyOfPhone(who);
  if (/^[\d\s+().-]{8,}$/.test(who) && /^\d{11,15}$/.test(num)) {
    const S = await aiSupplierOf(env, num).catch(() => null); if (S) { await aiSupplierWrite(env, C, S, msg); return ''; }
    if (!num.startsWith('221')) { await aiSupplierWrite(env, C, { id: '', name: '+' + num, nums: [num] }, msg); return ''; }
    await aiClientWrite(env, C, num, '+' + num, msg); return '';
  }
  const S = await aiSupplierNamed(env, who).catch(() => null); if (S) { await aiSupplierWrite(env, C, S, msg); return ''; }
  const nn = aiNorm(who), cl = await aiClients(env).catch(() => []);
  let hit = cl.filter(x => aiNorm(x.name) === nn); if (!hit.length) hit = cl.filter(x => (' ' + aiNorm(x.name) + ' ').indexOf(' ' + nn + ' ') >= 0);
  if (hit.length === 1) { await aiClientWrite(env, C, hit[0].n, hit[0].name, msg); return ''; }
  if (hit.length > 1) return 'J\'ai trouvé plusieurs « ' + who + ' » :\n' + hit.slice(0, 6).map(x => '• ' + x.name + ' (…' + x.n.slice(-4) + ')').join('\n') + '\nDites-moi lequel, par exemple avec son numéro.';
  return 'Je ne trouve « ' + who + ' » ni parmi les fournisseurs ni parmi les clients. Donnez-moi son numéro, par exemple « écris au 77 123 45 67 : … ».';
}
async function aiClientWrite(env, C, n, name, msg) {
  const R = await aiTool(env, 'Tu mets au propre le message que Mandiaye MBOW (Saloum Automobile, Dakar) veut envoyer à un client : français simple, poli et chaleureux, vouvoiement, court. N\'ajoute rien qu\'il n\'a pas dit. Pas de signature. Dans « traduction », recopie le même texte.', [{ type: 'text', text: 'Client : ' + name + '\nMessage de Mandiaye : « ' + msg + ' »' }], AI_TRAD);
  const text = String(R.fr || msg).slice(0, 900);
  return aiTaskNew(env, C, { kind: 'msg', title: 'Message pour ' + name, preview: 'À : ' + name + ' (+' + n + ')\nRéponse proposée : « ' + text + ' »', ok: 'l\'envoyer à ' + name, payload: { to: n, name, text }, asked: true });
}
const AI_FOURN = { name: 'fournisseur', description: 'Traduire et résumer le message du fournisseur pour Mandiaye, et proposer la réponse.', input_schema: { type: 'object', properties: {
  langue: { type: 'string', description: 'langue du fournisseur : anglais, chinois, français…' },
  traduction: { type: 'string', description: 'traduction fidèle et complète du NOUVEAU message (et du document joint s\'il y en a) en français simple' },
  resume: { type: 'string', description: 'en 1 ou 2 phrases simples, ce que veut le fournisseur' },
  pieces: { type: 'array', items: { type: 'object', properties: { nom: { type: 'string', description: 'la pièce en français' }, ref: { type: 'string' }, quantite: { type: 'number' }, prix: { type: 'number', description: 'prix unitaire tel qu\'écrit' }, devise: { type: 'string', description: 'USD, CNY, EUR, FCFA…' } }, required: ['nom'] } },
  total: { type: 'string', description: 'montant total avec la devise, tel qu\'écrit, sinon vide' },
  delai: { type: 'string', description: 'délai, date d\'envoi ou d\'arrivée, transport, sinon vide' },
  alerte: { type: 'string', description: 'ALERTE si le fournisseur change de compte bancaire, demande un paiement urgent, un paiement à une autre personne, ou si quelque chose semble louche ; sinon vide' },
  a_faire: { type: 'string', description: 'ce que Mandiaye doit décider ou faire, en français simple' },
  repondre: { type: 'boolean', description: 'true si une réponse est utile' },
  reponse_fr: { type: 'string', description: 'la réponse proposée, en français' },
  reponse: { type: 'string', description: 'la même réponse, dans la langue du fournisseur' } }, required: ['langue', 'traduction', 'resume', 'a_faire', 'repondre'] } };
const AI_TRAD = { name: 'traduire', description: 'Le message de Mandiaye en français et sa traduction.', input_schema: { type: 'object', properties: { fr: { type: 'string', description: 'le message en français, propre' }, traduction: { type: 'string', description: 'la traduction fidèle dans la langue du fournisseur' } }, required: ['fr', 'traduction'] } };
const AI_FOURN_SYS = 'Tu es l\'interprète et l\'assistant achats de Mandiaye MBOW, gérant de Saloum Automobile (garage et pièces BMW, Dakar, Sénégal). Des fournisseurs étrangers lui écrivent, souvent en anglais, parfois en chinois. ' +
  'Tu traduis fidèlement en français simple (Mandiaye ne lit pas l\'anglais). Tu relèves EXACTEMENT ce qui est écrit : pièces, références OEM, quantités, prix avec la devise, frais de port, délais, mode de paiement. N\'invente rien, ne convertis pas les devises. ' +
  'Un changement de coordonnées bancaires, un paiement « urgent » ou à une autre personne est une ALERTE (fraude possible). ' +
  'La réponse proposée est courte, polie et professionnelle, dans la langue du fournisseur. Elle n\'engage JAMAIS Mandiaye à commander, payer ou accepter un prix : s\'il faut une décision, elle pose une question utile ou dit que Mandiaye confirmera. Pas de signature (elle est ajoutée).';
function fournPreview(p) {
  return p.head + (p.text ? '\n\nRéponse proposée :\n« ' + p.fr + ' »\n\nEn ' + (p.lang || 'anglais') + ' :\n« ' + p.text + ' »' : '');
}
async function aiSupplierIn(env, m, phoneId, C, S, n) {
  const c = await aiConv(env, n), now = Date.now();
  c.seen = c.seen || []; if (c.seen.indexOf(m.id) >= 0) return; c.seen.push(m.id); c.seen = c.seen.slice(-40);
  const M = m.media ? await aiMedia(env, m).catch(() => null) : null;
  const raw = [m.text || '', M && M.heard ? '[vocal] ' + M.heard : '', M && M.kind === 'vocal' && !M.heard ? '[vocal impossible à écouter]' : '', m.file ? '[fichier ' + m.file + ']' : M && M.kind === 'photo' ? '[photo]' : ''].filter(Boolean).join(' ');
  c.phoneId = phoneId; c.name = S.name; c.sup = S.id; c.lastIn = now;
  c.msgs = (c.msgs || []).filter(x => now - x.t < 14 * 864e5); c.msgs.push({ r: 'fournisseur', t: now, text: (raw || '[' + (m.type || 'message') + ']').slice(0, 1500) }); c.msgs = c.msgs.slice(-20);
  await aiSave(env, n, c);
  const hist = c.msgs.slice(-12).map(x => (x.r === 'fournisseur' ? S.name : 'Nous (Mandiaye)') + ' : ' + x.text).join('\n');
  let X;
  try { X = await aiTool(env, AI_FOURN_SYS, [].concat(M && M.blocks.length ? M.blocks : [], [{ type: 'text', text: 'FOURNISSEUR : ' + S.name + '\nDISCUSSION (la dernière ligne de ' + S.name + ' est le nouveau message' + (M && M.blocks.length ? ', avec le document ou la photo ci-dessus' : '') + ') :\n' + hist }]), AI_FOURN, 3000); }
  catch (e) { X = { langue: '', traduction: '(je n\'ai pas pu le traduire : ouvrez-le dans Messages WhatsApp)', resume: 'Nouveau message de ' + S.name, a_faire: 'Le lire dans le logiciel.', repondre: false }; }
  c.lang = X.langue || c.lang || 'anglais'; await aiSave(env, n, c);
  const pcs = (X.pieces || []).slice(0, 25).map(x => '• ' + x.nom + (x.ref ? ' (réf. ' + x.ref + ')' : '') + (x.quantite ? ' × ' + x.quantite : '') + (x.prix ? ' — ' + x.prix + ' ' + (x.devise || '') : '')).join('\n');
  const head = ('De : ' + S.name + (X.langue ? ' (' + X.langue + ')' : '') + (M && M.kind ? ' — ' + ({ pdf: 'document PDF', photo: 'photo', vocal: 'message vocal' })[M.kind] : '') +
    (X.alerte ? '\n\n⚠️ ATTENTION : ' + X.alerte : '') + '\n\nEn bref : ' + X.resume + '\n\nCe qu\'il dit :\n' + String(X.traduction || '').slice(0, 1800) +
    (pcs ? '\n\nPièces :\n' + pcs : '') + (X.total ? '\nTotal : ' + X.total : '') + (X.delai ? '\nDélai : ' + X.delai : '') + '\n\nÀ faire : ' + X.a_faire).slice(0, 3000);
  const pay = { to: n, name: S.name, lang: c.lang, head, fr: X.repondre ? String(X.reponse_fr || '').slice(0, 900) : '', text: X.repondre ? String(X.reponse || '').slice(0, 1200) : '' };
  /* Plusieurs messages à la suite : on met à jour la même tâche au lieu d'en créer une par message. */
  const T = await aiTasks(env), old = Object.values(T.l).find(t => t.kind === 'fournrep' && t.status === 'attente' && t.payload && t.payload.to === n && now - t.at < 2 * 3600e3);
  if (old) { old.payload = pay; old.preview = fournPreview(pay); old.ok = pay.text ? 'envoyer cette réponse à ' + S.name : 'le marquer comme lu'; old.title = 'Message de ' + S.name + ' (mis à jour)'; await aiSave(env, '_taches', T); if (aiOpen(C)) await aiToBoss(env, C, T, aiTaskText(old)); return; }
  await aiTaskNew(env, C, { kind: 'fournrep', title: (X.alerte ? 'URGENT – ' : '') + 'Message de ' + S.name, preview: fournPreview(pay), ok: pay.text ? 'envoyer cette réponse à ' + S.name : 'le marquer comme lu', payload: pay });
}
/* Mandiaye écrit en français « écris à FREY : … » : l'assistant traduit et attend son « OK ». */
async function aiSupplierWrite(env, C, S, msg) {
  const n = S.nums[0], c = await aiConv(env, n), lang = c.lang || 'anglais';
  const R = await aiTool(env, 'Tu es l\'interprète de Mandiaye MBOW (Saloum Automobile, pièces BMW, Dakar). Mets son message au propre en français, puis traduis-le fidèlement en ' + lang + ', ton professionnel et poli, sans rien ajouter qu\'il n\'a pas dit. Pas de signature.', [{ type: 'text', text: 'Fournisseur : ' + S.name + '\nMessage de Mandiaye : « ' + msg + ' »' }], AI_TRAD);
  const pay = { to: n, name: S.name, lang, head: 'À : ' + S.name + ' (' + lang + ')' + (c.lastIn && Date.now() - c.lastIn < 23.5 * 3600e3 ? '' : '\n\nAttention : ' + S.name + ' n\'a pas écrit au numéro de l\'entreprise depuis plus de 24 heures. WhatsApp refusera peut-être : je vous donnerai alors le texte à copier.'), fr: String(R.fr || msg).slice(0, 900), text: String(R.traduction || '').slice(0, 1200) };
  return aiTaskNew(env, C, { kind: 'fournrep', title: 'Message pour ' + S.name, preview: fournPreview(pay), ok: 'l\'envoyer à ' + S.name, payload: pay, asked: true });
}
async function aiImage(env, m) {
  if (!m.media || !/^image\/(jpeg|png|webp)/.test(m.mime || '')) return null;
  const a = await fetch('https://graph.facebook.com/v21.0/' + m.media, { headers: { Authorization: 'Bearer ' + env.WA_TOKEN } }); const j = await a.json().catch(() => ({})); if (!j.url) return null;
  const b = await fetch(j.url, { headers: { Authorization: 'Bearer ' + env.WA_TOKEN } }); if (!b.ok) return null; const buf = new Uint8Array(await b.arrayBuffer()); if (buf.length > 3.5e6) return null;
  let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return { type: 'image', source: { type: 'base64', media_type: m.mime.split(';')[0], data: btoa(s) } };
}
async function aiTool(env, sys, content, tool, maxT) {
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': env.ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: AI_MODEL, max_tokens: maxT || 1500, system: sys, messages: [{ role: 'user', content }], tools: [tool], tool_choice: { type: 'tool', name: tool.name } }) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error('claude ' + r.status + ' ' + ((j.error && j.error.message) || ''));
  const tu = (j.content || []).find(c => c.type === 'tool_use'); if (!tu || !tu.input) throw new Error('réponse illisible'); return tu.input;
}
const AI_EXTRACT = { name: 'lire', description: 'Comprendre la demande.', input_schema: { type: 'object', properties: {
  genre: { type: 'string', enum: ['devis', 'fournisseur', 'autre'], description: 'devis = un client demande des pièces ou des travaux et leur prix ; fournisseur = message d\'un fournisseur (prix, livraison, facture, disponibilité) ; autre' },
  client_nom: { type: 'string' }, client_tel: { type: 'string' }, vehicule: { type: 'string', description: 'marque, modèle, année, plaque si connus' },
  articles: { type: 'array', items: { type: 'object', properties: { besoin: { type: 'string', description: 'la pièce ou le travail, en clair' }, quantite: { type: 'number' }, ref: { type: 'string', description: 'référence si écrite' }, mots: { type: 'array', items: { type: 'string' }, description: '3 à 6 mots-clés pour chercher dans le stock (synonymes français, ex. plaquettes, frein, avant)' } }, required: ['besoin', 'quantite', 'mots'] } },
  resume: { type: 'string', description: 'la demande en une phrase' } }, required: ['genre', 'articles', 'resume'] } };
const AI_PICK = { name: 'choisir', description: 'Choisir les articles du stock.', input_schema: { type: 'object', properties: {
  lignes: { type: 'array', items: { type: 'object', properties: { article: { type: 'integer', description: 'numéro de l\'article demandé (à partir de 0)' }, produit: { type: 'string', description: 'id du produit choisi parmi les candidats, ou vide si aucun ne correspond vraiment' }, quantite: { type: 'number' }, doute: { type: 'string', description: 'ce qui est à vérifier, sinon vide' } }, required: ['article', 'produit', 'quantite'] } } }, required: ['lignes'] } };
async function aiDevisPrepare(env, C, src, img) {
  const content = [].concat(img ? [img] : [], [{ type: 'text', text: 'MESSAGE : ' + (src || '(voir la photo)') }]);
  const X = await aiTool(env, 'Tu lis un message (ou une photo) transmis par Mandiaye, gérant de Saloum Automobile (garage BMW à Dakar). Comprends exactement ce qui est demandé. N\'invente aucune pièce : relève seulement ce qui est écrit ou visible. Pour chaque pièce ou travail, donne des mots-clés en français pour la chercher dans le stock.', content, AI_EXTRACT);
  if (X.genre !== 'devis' || !(X.articles || []).length) return { X };
  const cat = await aiCatalogue(env), cands = X.articles.map(it => aiFind(cat, it));
  const P = await aiTool(env, 'Tu choisis, pour chaque article demandé, le produit du stock qui correspond VRAIMENT (même pièce, compatible avec le véhicule si c\'est indiqué). Si aucun candidat ne correspond avec certitude, laisse « produit » vide et explique dans « doute ». Ne devine jamais.',
    'VÉHICULE : ' + (X.vehicule || 'non précisé') + '\n' + X.articles.map((it, i) => 'ARTICLE ' + i + ' : ' + it.besoin + ' ×' + (it.quantite || 1) + (it.ref ? ' (réf. ' + it.ref + ')' : '') + '\nCANDIDATS : ' + (cands[i].length ? cands[i].map(p => '[' + p.id + '] ' + p.n + (p.r ? ' réf. ' + p.r : '') + (p.m ? ' (' + p.m + ')' : '')).join(' | ') : 'aucun')).join('\n\n'), AI_PICK);
  const byId = {}; cat.forEach(p => { byId[p.id] = p; });
  const lines = [], missing = [];
  X.articles.forEach((it, i) => {
    const L = (P.lignes || []).find(l => +l.article === i), pr = L && L.produit && byId[L.produit], qty = Math.max(1, +(L && L.quantite) || +it.quantite || 1);
    if (pr && pr.p > 0) { lines.push({ pid: pr.id, name: pr.n, ref: pr.r, unit: pr.u, qty, price: pr.p, src: 'stock' + (pr.d ? ', prix du ' + new Date(pr.d).toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar' }) : ''), cat: pr.c || 'bmw', kind: pr.u === 'service' ? (/diag/i.test(pr.n) ? 'diag' : 'mo') : 'piece', stock: pr.q }); if (L.doute) missing.push(pr.n + ' : ' + L.doute); if (pr.u !== 'service' && pr.q < qty) missing.push(pr.n + ' : ' + (pr.q > 0 ? 'seulement ' + pr.q + ' en stock' : 'pas en stock')); }
    else missing.push(it.besoin + (pr ? ' : prix absent dans le stock' : ' : introuvable dans le stock' + (L && L.doute ? ' (' + L.doute + ')' : '')));
  });
  return { X, lines, missing };
}
function aiDevisPreview(d) {
  const tot = d.lines.reduce((t, l) => t + Math.round(l.qty * l.price), 0);
  return 'Client : ' + (d.client.name || 'à préciser') + (d.client.phone ? ' (' + d.client.phone + ')' : '') + '\nVéhicule : ' + (d.vehicle || 'à préciser') + '\nDemande : ' + d.resume + '\n\n' +
    (d.lines.length ? d.lines.map(l => '• ' + l.name + (l.ref ? ' (réf. ' + l.ref + ')' : '') + ' × ' + l.qty + ' = ' + fmtF(Math.round(l.qty * l.price)) + ' F' + (l.src ? '  [' + l.src + ']' : '')).join('\n') : 'Aucune ligne trouvée dans le stock.') +
    '\n\nTotal : ' + fmtF(tot) + ' F (Saloum Automobile)' + (d.photos && d.photos.length ? '\nPhotos jointes pour le client : ' + d.photos.length + ' (pièces de son véhicule, prises à l\'atelier)' : '');
}
async function aiDevisTask(env, C, src, img, from) {
  const R = await aiDevisPrepare(env, C, src, img);
  if (!R.lines) return null;
  const d = { client: { name: String(R.X.client_nom || (from && from.name) || '').slice(0, 80), phone: String(R.X.client_tel || (from && from.phone) || '').slice(0, 25) }, vehicle: String(R.X.vehicule || '').slice(0, 80), resume: String(R.X.resume || '').slice(0, 200), lines: R.lines, to: from && from.n || keyOfPhone(R.X.client_tel || '') };
  /* Photos des pièces prises à l'atelier : elles partent avec le devis (les clients acceptent bien plus souvent quand ils voient la pièce). */
  if (d.to) { try { const tok = await saToken(env), rs = (await fsQuery(tok, 'repairs', ['photos', 'status', 'createdAt'], ['clientKey', d.to])).filter(r => ['facturee', 'annulee', 'sortie'].indexOf(r.status) < 0 && (r.photos || []).length).sort((a, b) => (+b.createdAt || 0) - (+a.createdAt || 0));
    if (rs.length) { const ph = rs[0].photos.slice().sort((a, b) => (a.kind === 'ancienne' ? 0 : 1) - (b.kind === 'ancienne' ? 0 : 1)); d.photos = ph.map(p => p.url).filter(u => /^https:\/\//.test(u || '')).slice(0, 4); } } catch (e) {} }
  const miss = R.missing.slice(); if (!d.client.phone && !d.to) miss.push('numéro du client (pour lui envoyer le devis)');
  return aiTaskNew(env, C, { kind: 'devis', title: 'Devis pour ' + (d.client.name || 'un client'), preview: aiDevisPreview(d), missing: miss, ok: 'enregistrer le devis' + (d.to ? ' et l\'envoyer au client' : ''), payload: d });
}
/* Créer un document numéroté (même compteur que le logiciel), en une seule opération sûre. */
async function aiCreateNo(env, counterId, prefix, coll, build) {
  const tok = await saToken(env), year = new Date().getFullYear(), H = { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, root = FS.replace('https://firestore.googleapis.com/v1/', '');
  for (let tries = 0; tries < 3; tries++) {
    const tx = (await (await fetch(FS + ':beginTransaction', { method: 'POST', headers: H, body: '{}' })).json()).transaction;
    const g = await fetch(FS + '/counters/' + counterId + '?transaction=' + encodeURIComponent(tx), { headers: H }), gj = g.ok ? await g.json() : {}, n = (gj.fields && fsVal(gj.fields.n) || 0) + 1;
    const no = prefix + year + '-' + ('0000' + n).slice(-5), id = 'ia' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), doc = build(no);
    const fields = toFs(doc).mapValue.fields; fields.at = { timestampValue: new Date().toISOString() };
    const c = await fetch(FS + ':commit', { method: 'POST', headers: H, body: JSON.stringify({ transaction: tx, writes: [{ update: { name: root + '/counters/' + counterId, fields: { n: { integerValue: String(n) } } } }, { update: { name: root + '/' + coll + '/' + id, fields }, currentDocument: { exists: false } }] }) });
    if (c.ok) return { id, no, doc };
  }
  throw new Error('enregistrement refusé');
}
async function fsQueryGt(tok, coll, fields, field, iso) {
  const q = { from: [{ collectionId: coll }], select: { fields: fields.map(f => ({ fieldPath: f })) }, where: { fieldFilter: { field: { fieldPath: field }, op: 'GREATER_THAN', value: { timestampValue: iso } } } };
  const r = await fetch(FS + ':runQuery', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ structuredQuery: q }) });
  if (!r.ok) throw new Error('lecture ' + coll + ' ' + r.status);
  return (await r.json()).filter(x => x.document).map(x => { const o = { id: x.document.name.split('/').pop() }; Object.keys(x.document.fields || {}).forEach(k => { o[k] = fsVal(x.document.fields[k]); }); return o; });
}
/* ---------- Commandes de pièces : même calcul que la page « À commander » du logiciel ---------- */
async function aiReorder(env) {
  const tok = await saToken(env);
  const [prods, moves, purs, priv, sups] = await Promise.all([fsQuery(tok, 'products', ['name', 'ref', 'qty', 'alertAt', 'cat', 'unit', 'movedTo', 'src', 'createdAt']), fsQueryGt(tok, 'stockMoves', ['productId', 'type', 'delta'], 'at', new Date(Date.now() - 30 * 864e5).toISOString()),
    fsQuery(tok, 'purchases', ['supplierId', 'supplierName', 'items', 'createdAt', 'status']), fsQuery(tok, 'productsPrivate', ['cost']), fsQuery(tok, 'suppliers', ['name', 'phone'])]);
  const sold = {}, last = {}, cost = {}, S = {};
  moves.forEach(m => { if ((m.type === 'vente' || m.type === 'sortie') && m.delta < 0) sold[m.productId] = (sold[m.productId] || 0) - m.delta; if (m.type === 'retour' && m.delta > 0) sold[m.productId] = (sold[m.productId] || 0) - m.delta; });
  purs.forEach(p => { if (p.status === 'annulee') return; (p.items || []).forEach(it => { if (!last[it.pid] || (last[it.pid].at || 0) < (p.createdAt || 0)) last[it.pid] = { sup: p.supplierId, cost: it.cost, at: p.createdAt }; }); });
  const dfr = t => new Date(t).toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar' });
  priv.forEach(x => { cost[x.id] = +x.cost || 0; }); sups.forEach(x => { S[x.id] = x; });
  /* Même règle que le logiciel : seules les pièces vendues ces 6 derniers mois (ou créées récemment) sont à commander. */
  const KEEP = 183 * 864e5, since = new Date(Date.now() - KEEP).toISOString().slice(0, 10), codes = {}, codeOf = id => String(id || '').replace(/^sa-/, '').split(' ')[0].trim().toUpperCase(), add = c => { c = String(c || '').trim().toUpperCase(); if (c) codes[c] = 1; };
  try {
    (await fsQueryCmp(tok, 'sales', ['items', 'status'], 'day', 'GREATER_THAN_OR_EQUAL', since)).forEach(x => { if (x.status === 'annulee') return; (x.items || []).forEach(i => { if (i.pid) add(codeOf(i.pid)); if (i.ref) add(i.ref); }); });
    for (let m = new Date(Date.now() - KEEP); m <= new Date(); m.setUTCMonth(m.getUTCMonth() + 1, 1)) { const f = await fsGet('ownerData/old-sales-' + m.toISOString().slice(0, 7), tok); const l = f && f.list ? fsVal(f.list) : []; (l || []).forEach(x => { if (String(x.date || '').slice(0, 10) < since) return; (x.L || []).forEach(y => add(y.code)); }); }
  } catch (e) {}
  const recent = p => (!p.src && +p.createdAt > Date.now() - KEEP) || !!(codes[codeOf(p.id)] || (p.ref && codes[String(p.ref).trim().toUpperCase()]));
  const G = {};
  prods.forEach(p => {
    if (p.cat === 'transport' || p.movedTo === 'patrimoine' || p.unit === 'service' || typeof p.qty !== 'number') return;
    const q = p.qty, al = typeof p.alertAt === 'number' ? p.alertAt : 3, v = Math.round((sold[p.id] || 0) * 100) / 100;
    if (!v && !recent(p)) return;
    if (!(q <= al || (v > 0 && q < v / 2))) return;
    const want = Math.max(1, Math.ceil(Math.max(al * 2, v) - q)), L = last[p.id] || {}, k = L.sup || '';
    (G[k] = G[k] || []).push({ pid: p.id, name: String(p.name || '').slice(0, 120), ref: p.ref || '', cat: p.cat || '', qty: want, cost: +L.cost || cost[p.id] || 0, src: +L.cost ? 'dernier achat' + (L.at ? ' du ' + dfr(L.at) : '') : cost[p.id] ? 'fiche du produit' : '', stock: q, sold: v });
  });
  return { groups: Object.keys(G).map(k => ({ supId: k, supName: S[k] ? S[k].name : '', phone: S[k] ? S[k].phone || '' : '', lines: G[k].sort((a, b) => a.stock - b.stock) })).sort((a, b) => (a.supId ? 0 : 1) - (b.supId ? 0 : 1) || b.lines.length - a.lines.length), sups: S };
}
function aiOrderPreview(o) {
  const tot = o.lines.reduce((t, l) => t + Math.round(l.qty * (l.cost || 0)), 0);
  return 'Fournisseur : ' + (o.supName || 'à choisir') + '\n\n' + o.lines.slice(0, 40).map(l => '• ' + l.name + (l.ref ? ' (réf. ' + l.ref + ')' : '') + ' × ' + l.qty + ' — achat ' + (l.cost ? fmtF(l.cost) + ' F' + (l.src ? ' [' + l.src + ']' : '') : '?') + (l.stock != null ? ' (en stock ' + l.stock + ', vendu 30 j : ' + l.sold + ')' : '')).join('\n') + (o.lines.length > 40 ? '\n… et ' + (o.lines.length - 40) + ' autres' : '') + '\n\nTotal achat : ' + fmtF(tot) + ' F';
}
function aiOrderMissing(o) { const m = []; if (!o.supId) m.push('fournisseur à choisir (répondez par exemple « N fournisseur Nom »)'); const z = o.lines.filter(l => !(l.cost > 0)); if (z.length) m.push('prix d\'achat inconnu pour : ' + z.slice(0, 6).map(l => l.name).join(', ') + (z.length > 6 ? '…' : '')); return m; }
async function aiOrderTasks(env, C, asked) {
  const R = await aiReorder(env); if (!R.groups.length) return 0;
  for (const g of R.groups.slice(0, 6)) await aiTaskNew(env, C, { asked: !!asked, kind: 'commande', title: 'Commande ' + (g.supName ? 'chez ' + g.supName : 'de pièces (fournisseur à choisir)'), preview: aiOrderPreview(g), missing: aiOrderMissing(g), ok: 'créer l\'achat commandé et préparer le message au fournisseur', payload: g });
  return Math.min(6, R.groups.length);
}
async function aiCostUpdate(env, list) {
  if (!list.length) return; const tok = await saToken(env), root = FS.replace('https://firestore.googleapis.com/v1/', '');
  await fetch(FS + ':commit', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: list.map(x => ({ update: { name: root + '/productsPrivate/' + x.pid, fields: { cost: toFs(x.cost), updatedAt: toFs(Date.now()), updatedBy: toFs('assistant (validé par Mandiaye)') } }, updateMask: { fieldPaths: ['cost', 'updatedAt', 'updatedBy'] } })) }) });
}
async function aiPurchase(env, o, note) {
  const items = o.lines.map(l => ({ pid: l.pid, name: l.name, cat: l.cat || '', qty: l.qty, cost: l.cost })), total = items.reduce((t, l) => t + Math.round(l.qty * l.cost), 0);
  const acts = {}; items.forEach(i => { const k = i.cat === 'bmw' ? 'auto' : (['agro', 'legumes', 'tilapia'].indexOf(i.cat) >= 0 ? 'agro' : 'commun'); acts[k] = (acts[k] || 0) + Math.round(i.qty * i.cost); });
  const act = Object.keys(acts).sort((x, y) => acts[y] - acts[x])[0] || 'commun';
  const r = await aiCreateNo(env, 'achats-' + new Date().getFullYear(), 'A', 'purchases', no => ({ no, supplierId: o.supId, supplierName: o.supName, items, act, total, site: 'Cité Keur Gorgui', invoiceRef: '', status: 'commandee', createdAt: Date.now(), by: 'assistant', byName: 'Assistant (validé par Mandiaye)', fromAssistant: true, note: note || '' }));
  return { no: r.no, total };
}
/* ---------- Messages des fournisseurs ---------- */
const AI_SUP = { name: 'fournisseur', description: 'Comprendre le message du fournisseur.', input_schema: { type: 'object', properties: {
  fournisseur: { type: 'string' }, nature: { type: 'string', enum: ['prix', 'livraison', 'facture', 'disponibilite', 'autre'], description: 'prix = proforma ou liste de prix ; livraison = marchandise envoyée ou prête ; facture = montant à payer ; disponibilite = ce qu\'il a ou n\'a pas' },
  articles: { type: 'array', items: { type: 'object', properties: { besoin: { type: 'string' }, ref: { type: 'string' }, quantite: { type: 'number' }, prix_achat: { type: 'number', description: 'prix unitaire en F CFA s\'il est écrit, sinon 0' }, mots: { type: 'array', items: { type: 'string' } } }, required: ['besoin', 'mots'] } },
  montant: { type: 'number', description: 'montant total en F CFA s\'il est écrit, sinon 0' }, echeance: { type: 'string' }, resume: { type: 'string', description: 'ce que dit le fournisseur, en une ou deux phrases simples' }, a_faire: { type: 'string', description: 'ce que Mandiaye doit faire ensuite, en une phrase' } }, required: ['nature', 'articles', 'resume', 'a_faire'] } };
async function aiSupplierTask(env, C, src, img) {
  const content = [].concat(img ? [img] : [], [{ type: 'text', text: 'MESSAGE DU FOURNISSEUR : ' + (src || '(voir la photo)') }]);
  const X = await aiTool(env, 'Tu lis un message de fournisseur transmis par Mandiaye, gérant de Saloum Automobile (pièces BMW, Dakar). Relève exactement ce qui est écrit : noms, références, quantités, prix (en F CFA). N\'invente rien ; un prix absent vaut 0.', content, AI_SUP);
  const tok = await saToken(env), sups = await fsQuery(tok, 'suppliers', ['name', 'phone']), nn = aiNorm(X.fournisseur);
  const sup = nn ? sups.find(x => aiNorm(x.name) && (aiNorm(x.name).indexOf(nn) >= 0 || nn.indexOf(aiNorm(x.name)) >= 0)) : null;
  const arts = X.articles || [], cat = arts.length ? await aiCatalogue(env) : [], byId = {}; cat.forEach(p => { byId[p.id] = p; });
  let P = { lignes: [] };
  if (arts.length) { const cands = arts.map(it => aiFind(cat, it)); P = await aiTool(env, 'Pour chaque article du fournisseur, choisis le produit du stock qui correspond VRAIMENT (même pièce, même référence si elle est donnée). Sinon laisse « produit » vide. Ne devine jamais.', arts.map((it, i) => 'ARTICLE ' + i + ' : ' + it.besoin + (it.ref ? ' (réf. ' + it.ref + ')' : '') + '\nCANDIDATS : ' + (cands[i].length ? cands[i].map(p => '[' + p.id + '] ' + p.n + (p.r ? ' réf. ' + p.r : '')).join(' | ') : 'aucun')).join('\n\n'), AI_PICK); }
  const lines = [], miss = [];
  arts.forEach((it, i) => { const L = (P.lignes || []).find(l => +l.article === i), pr = L && L.produit && byId[L.produit]; if (pr) lines.push({ pid: pr.id, name: pr.n, ref: pr.r, cat: pr.c, qty: Math.max(0, +it.quantite || 0), cost: Math.max(0, +it.prix_achat || 0), src: 'message du fournisseur', stock: null }); else miss.push(it.besoin + ' : pas trouvé dans le stock'); });
  if (!sup) miss.push('fournisseur « ' + (X.fournisseur || '?') + ' » pas trouvé dans le logiciel');
  const o = { supId: sup ? sup.id : '', supName: sup ? sup.name : String(X.fournisseur || '').slice(0, 80), phone: sup ? sup.phone || '' : '', nature: X.nature, lines, montant: +X.montant || 0, echeance: X.echeance || '' };
  const priced = lines.filter(l => l.cost > 0), withQty = priced.filter(l => l.qty > 0);
  const acts = []; if (priced.length) acts.push('mettre à jour le prix d\'achat de ' + priced.length + ' produit' + (priced.length > 1 ? 's' : '')); if (sup && withQty.length && (X.nature === 'prix' || X.nature === 'facture' || X.nature === 'livraison')) acts.push('créer l\'achat commandé (' + withQty.length + ' ligne' + (withQty.length > 1 ? 's' : '') + ')');
  o.acts = { prix: priced.length > 0, achat: acts.length > 1 || (!priced.length ? false : acts[acts.length - 1].indexOf('achat') >= 0) };
  const preview = 'Fournisseur : ' + (o.supName || '?') + '\nCe qu\'il dit : ' + X.resume + (o.montant ? '\nMontant : ' + fmtF(o.montant) + ' F' : '') + (o.echeance ? '\nÉchéance : ' + o.echeance : '') +
    (lines.length ? '\n\n' + lines.map(l => '• ' + l.name + (l.ref ? ' (réf. ' + l.ref + ')' : '') + (l.qty ? ' × ' + l.qty : '') + (l.cost ? ' — ' + fmtF(l.cost) + ' F' : '')).join('\n') : '') + '\n\nÀ faire : ' + X.a_faire + (X.nature === 'livraison' ? '\n(La réception de la marchandise se confirme dans le logiciel, page Achats, après avoir compté les pièces.)' : '');
  return aiTaskNew(env, C, { kind: 'fourn', title: 'Message de ' + (o.supName || 'fournisseur'), preview, missing: miss, ok: acts.length ? acts.join(' et ') : 'le marquer comme traité', payload: o });
}
/* Après le « OK » : le devis est enregistré dans le logiciel (même numérotation), puis envoyé au client si WhatsApp le permet. */
async function aiDevisSave(env, d) {
  const items = d.lines.map(l => ({ pid: l.pid || '', name: l.name, ref: l.ref || '', unit: l.unit || 'piece', qty: l.qty, price: l.price, cat: l.cat || 'bmw', kind: l.kind || 'piece' })), total = items.reduce((t, l) => t + Math.round(l.qty * l.price), 0);
  const ck = keyOfPhone(d.client.phone || d.to || '');
  const r = await aiCreateNo(env, 'devis-' + new Date().getFullYear(), 'D', 'quotes', no => Object.assign({ company: 'SA', sub: { ht: total, tva: 0, rate: 0 }, client: d.client, vehicle: d.vehicle || '', items, total, validDays: 15, no, status: 'attente', by: 'assistant', byName: 'Assistant (validé par Mandiaye)', updatedAt: Date.now(), updatedBy: 'assistant' }, ck.length >= 11 ? { clientKey: ck } : {}));
  return { id: r.id, no: r.no, total };
}
/* ---------- Rendez-vous : créneaux libres (au plus 3 véhicules par heure), enregistrés après le « OK » de Mandiaye ---------- */
async function fsQueryCmp(tok, coll, fields, field, op, val) {
  const q = { from: [{ collectionId: coll }], select: { fields: fields.map(f => ({ fieldPath: f })) }, where: { fieldFilter: { field: { fieldPath: field }, op, value: toFs(val) } } };
  const r = await fetch(FS + ':runQuery', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ structuredQuery: q }) });
  if (!r.ok) throw new Error('lecture ' + coll + ' ' + r.status);
  return (await r.json()).filter(x => x.document).map(x => { const o = { id: x.document.name.split('/').pop() }; Object.keys(x.document.fields || {}).forEach(k => { o[k] = fsVal(x.document.fields[k]); }); return o; });
}
async function aiSlots(env, C) {
  const today = new Date().toISOString().slice(0, 10), tok = await saToken(env), apts = await fsQueryCmp(tok, 'appointments', ['date', 'time', 'status'], 'date', 'GREATER_THAN_OR_EQUAL', today);
  const used = {}; apts.forEach(a => { if (a.status !== 'annule' && a.date && a.time) { const k = a.date + ' ' + String(a.time).slice(0, 2); used[k] = (used[k] || 0) + 1; } });
  const out = [], now = new Date();
  for (let i = 0; i < 10 && out.length < 3; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + i)); if (C.days.indexOf(d.getUTCDay()) < 0) continue;
    const ds = d.toISOString().slice(0, 10), hours = [];
    for (let h = C.open; h <= C.close - 2; h++) { if (i === 0 && h <= now.getUTCHours() + 1) continue; if ((used[ds + ' ' + ('0' + h).slice(-2)] || 0) < 3) hours.push(('0' + h).slice(-2) + ':00'); }
    if (hours.length) out.push({ jour: aiDay(Date.parse(ds + 'T12:00:00Z')), date: ds, heures: hours });
  }
  return out;
}
async function aiRdvSave(env, p) {
  const tok = await saToken(env), id = 'ia' + Date.now().toString(36), root = FS.replace('https://firestore.googleapis.com/v1/', '');
  const doc = { clientName: p.name, phone: '+' + p.to, clientKey: p.to, plate: '', items: [], motif: p.motif || '', vehicle: p.car || '', date: p.date, time: p.time, status: 'prevu', by: 'assistant', createdAt: Date.now() };
  const r = await fetch(FS + ':commit', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: [{ update: { name: root + '/appointments/' + id, fields: toFs(doc).mapValue.fields }, currentDocument: { exists: false } }] }) });
  if (!r.ok) throw new Error('rendez-vous refusé');
}
/* ---------- Les chiffres de la semaine et la revue de 20 minutes avec Mandiaye ---------- */
function aiWeekKey(t) { const d = new Date(t || Date.now()), x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7))); return x.toISOString().slice(0, 10); }
async function aiWeek(env, add) { try { const W = await aiConv(env, '_semaine'), k = aiWeekKey(); W[k] = W[k] || {}; Object.keys(add).forEach(x => { W[k][x] = (W[k][x] || 0) + add[x]; }); Object.keys(W).filter(x => /^\d{4}-/.test(x)).sort().slice(0, -8).forEach(x => delete W[x]); await aiSave(env, '_semaine', W); } catch (e) {} }
async function aiReview(env, C) {
  const d = new Date(), wd = d.getUTCDay(), last = Math.max(...C.days.filter(x => x !== 0)), h = d.getUTCHours();
  if (wd !== last || h < C.close - 1) return;
  const k = aiWeekKey(), R = await aiConv(env, '_revue'); if (R.week === k) return; R.week = k; await aiSave(env, '_revue', R);
  const W = (await aiConv(env, '_semaine'))[k] || {}, T = await aiTasks(env), since = Date.parse(k + 'T00:00:00Z');
  const done = Object.values(T.l).filter(t => (t.done || 0) >= since), telle = done.filter(t => t.how === 'telle').length, corr = done.filter(t => t.how === 'corrigee').length, ref = done.filter(t => t.how === 'refusee').length;
  const delays = done.filter(t => t.how !== 'refusee' && t.at).map(t => (t.done - t.at) / 60e3).sort((a, b) => a - b), med = delays.length ? Math.round(delays[Math.floor(delays.length / 2)]) : null;
  const wait = Object.values(T.l).filter(t => t.status === 'attente').length, fixes = done.filter(t => t.fixTxt).map(t => t.kind + ' : ' + t.fixTxt.join(' / ')).slice(0, 12);
  const tok = await saToken(env), qs = (await fsQuery(tok, 'quotes', ['status', 'total', 'at'], ['by', 'assistant'])).filter(q => (q.at || 0) >= since);
  let rules = '';
  if (fixes.length && env.ANTHROPIC_KEY) { try { const o = await aiTool(env, 'À partir des corrections faites par Mandiaye cette semaine sur les brouillons de l\'assistant, propose au plus 3 consignes simples et courtes à ajouter pour que l\'assistant ne refasse pas les mêmes erreurs. Ne propose jamais de promettre un prix, une remise ou un délai.', 'CORRECTIONS : ' + fixes.join('\n'), { name: 'consignes', description: 'Consignes proposées.', input_schema: { type: 'object', properties: { consignes: { type: 'array', items: { type: 'string' } } }, required: ['consignes'] } }, 400); rules = (o.consignes || []).slice(0, 3).map(x => '   – ' + x).join('\n'); } catch (e) {} }
  const txt = 'Bonsoir Mandiaye, voici la revue de la semaine (20 minutes suffisent) :\n' +
    '\n• Messages de clients traités par l\'assistant : ' + (W.q || 0) + ', dont ' + (W.h || 0) + ' passés à vous' + (W.bad ? ' et ' + W.bad + ' client' + (W.bad > 1 ? 's' : '') + ' mécontent' + (W.bad > 1 ? 's' : '') : '') +
    '\n• Tâches validées telles quelles : ' + telle + ' · corrigées : ' + corr + ' · refusées : ' + ref + (wait ? ' · encore en attente : ' + wait : '') +
    (med != null ? '\n• Temps moyen avant votre réponse : ' + (med >= 60 ? Math.round(med / 60) + ' h' : med + ' min') : '') +
    '\n• Devis préparés par l\'assistant : ' + qs.length + (qs.length ? ' (acceptés ou facturés : ' + qs.filter(q => /accept|factur|vendu|ok/.test(String(q.status))).length + ')' : '') +
    (rules ? '\n\nPour qu\'il fasse mieux, je propose d\'ajouter ces consignes (bouton « IA » dans Messages WhatsApp) :\n' + rules : '') +
    (telle + corr > 0 && corr === 0 && ref === 0 && (telle >= 15) ? '\n\nTout a été validé sans correction cette semaine. Prenez quand même le temps de bien lire chaque brouillon : c\'est votre contrôle qui garantit qu\'il n\'y a pas d\'erreur.' : '') +
    '\n\nBonne fin de semaine, que Dieu vous récompense pour le travail accompli.\nL\'assistant de Saloum Automobile';
  const T2 = await aiTasks(env); await aiToBoss(env, C, T2, txt); await aiSave(env, '_taches', T2);
  await aiBoss(env, { boss: true, ro: true }, 'La revue de la semaine', txt.slice(0, 300));
}
/* ---------- Le point du matin pour Mandiaye, à l'ouverture ---------- */
async function aiMorning(env, C) {
  const day = new Date().toISOString().slice(0, 10), K = await aiConv(env, '_matin'); if (K.day === day || new Date().getUTCHours() > C.open + 2) return; K.day = day; await aiSave(env, '_matin', K);
  const tok = await saToken(env);
  const [apts, reps, sales, pays] = await Promise.all([fsQueryCmp(tok, 'appointments', ['clientName', 'time', 'status', 'motif', 'vehicle'], 'date', 'EQUAL', day), fsQuery(tok, 'repairs', ['no', 'plate', 'brand', 'model', 'status', 'steps', 'flow', 'reception', 'exit', 'clientName', 'createdAt']), fsQuery(tok, 'sales', ['total', 'status'], ['pay', 'credit']), fsQuery(tok, 'payments', ['saleId', 'amount'])]);
  const ready = reps.filter(r => r.status !== 'annulee' && !r.exit).filter(r => { const s = aiStep(r); return !s.done && /Facture|Sorti/.test(s.now); });
  const paid = {}; pays.forEach(p => { paid[p.saleId] = (paid[p.saleId] || 0) + (+p.amount || 0); }); let due = 0, nd = 0; sales.forEach(x => { if (x.status === 'annulee') return; const l = Math.max(0, (+x.total || 0) - (paid[x.id] || 0)); if (l > 0) { due += l; nd++; } });
  const P = (await aiConv(env, '_attente')).l || {}, T = await aiTasks(env), wait = Object.values(T.l).filter(t => t.status === 'attente'), w = Object.keys(P);
  const today = apts.filter(a => a.status !== 'annule').sort((a, b) => String(a.time).localeCompare(String(b.time)));
  const txt = 'Bonjour Mandiaye, voici le point du matin :\n' +
    '\n• Rendez-vous aujourd\'hui : ' + (today.length ? today.length + '\n' + today.slice(0, 8).map(a => '   ' + (a.time || '?') + ' – ' + (a.clientName || '') + (a.vehicle ? ' (' + a.vehicle + ')' : '') + (a.motif ? ' : ' + a.motif : '')).join('\n') : 'aucun') +
    '\n• Véhicules prêts, en attente de facture ou de sortie : ' + (ready.length ? ready.length + '\n' + ready.slice(0, 8).map(r => '   ' + (r.plate || '') + ' ' + [r.brand, r.model].filter(Boolean).join(' ') + ' – ' + (r.clientName || '')).join('\n') : 'aucun') +
    '\n• Clients qui attendent votre réponse : ' + (w.length ? w.length + ' (' + w.slice(0, 5).map(k => P[k].name).join(', ') + ')' : 'aucun') +
    '\n• Tâches qui attendent votre accord : ' + (wait.length || 'aucune') +
    '\n• Argent à encaisser : ' + fmtF(due) + ' F chez ' + nd + ' facture' + (nd > 1 ? 's' : '') + ' à crédit' +
    '\n\nQue Dieu bénisse cette journée.\nL\'assistant de Saloum Automobile';
  await aiToBoss(env, C, T, txt); await aiSave(env, '_taches', T);
  await aiBoss(env, { boss: true }, 'Le point du matin', txt.slice(0, 300));
}
/* ---------- Garder les clients : relances d'impayés, nouvelles après réparation, rappels d'entretien (tout après le « OK » de Mandiaye) ---------- */
const SUIVI_TEXT = 'Bonjour {{1}},\nVotre véhicule {{2}} est sorti de notre atelier il y a quelques jours. Tout se passe bien ?\nSi vous avez la moindre question ou remarque, répondez simplement à ce message.';
const ENTR_TEXT = 'Bonjour {{1}},\nCela fait un moment que votre {{2}} n\'est pas passé chez nous. Un petit contrôle (vidange, freins, niveaux) protège votre véhicule et évite les grosses pannes.\nRépondez à ce message pour prendre rendez-vous.';
async function aiImg(env, phoneId, to, link, caption) {
  const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'image', image: Object.assign({ link }, caption ? { caption } : {}) }) });
  const d = await r.json().catch(() => ({})); if (!r.ok) return false;
  await waNote(env, { k: 'out', id: (d.messages && d.messages[0] && d.messages[0].id) || '', to, text: '[photo] ' + (caption || ''), by: 'assistant', t: Math.floor(Date.now() / 1000) }); return true;
}
async function aiTpl(env, phoneId, to, name, params, text) {
  const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name, language: { code: 'fr' }, components: [{ type: 'body', parameters: params.map(t => ({ type: 'text', text: String(t) })) }] } }) });
  const d = await r.json().catch(() => ({})); if (!r.ok) return false;
  await waNote(env, { k: 'out', id: (d.messages && d.messages[0] && d.messages[0].id) || '', to, text: fill(text, params), by: 'assistant', tpl: name, t: Math.floor(Date.now() / 1000) }); return true;
}
function aiListPreview(intro, l) { return intro + '\n\n' + l.slice(0, 40).map(x => '• ' + x.name + (x.car ? ' – ' + x.car : '') + (x.due ? ' – doit ' + fmtF(x.due) + ' F' + (x.late ? ' (depuis ' + x.late + ' j)' : '') : '')).join('\n') + (l.length > 40 ? '\n… et ' + (l.length - 40) + ' autres (ils seront faits la fois suivante)' : ''); }
async function aiKeepTasks(env, C) {
  const d = new Date(), day = d.toISOString().slice(0, 10), K = await aiConv(env, '_garder'); if (K.day === day) return; K.day = day; await aiSave(env, '_garder', K);
  const tok = await saToken(env), reps = await fsQuery(tok, 'repairs', ['clientKey', 'clientName', 'plate', 'brand', 'model', 'exit', 'steps', 'status']), now = Date.now();
  const exitOf = r => +((r.exit && r.exit.at) || (r.steps && r.steps.sortie && r.steps.sortie.at) || 0);
  /* Nouvelles 3 jours après la sortie. */
  const fu = reps.filter(r => r.status !== 'annulee' && /^\d{11,15}$/.test(String(r.clientKey || ''))).filter(r => { const x = exitOf(r); return x && now - x > 3 * 864e5 && now - x <= 4 * 864e5; })
    .map(r => ({ key: r.clientKey, name: r.clientName || 'client', car: [r.brand, r.model].filter(Boolean).join(' ') || r.plate || 'votre véhicule' }));
  if (fu.length) await aiTaskNew(env, C, { kind: 'suivi', title: 'Prendre des nouvelles après réparation', preview: aiListPreview('Ces clients ont récupéré leur véhicule il y a 3 jours. Je leur demande si tout va bien :', fu), ok: 'leur envoyer le message', payload: { items: fu.slice(0, 40) } });
  /* Rappel d'entretien : dernier passage il y a 6 mois (une seule fois par client). */
  const last = {}; reps.forEach(r => { const k = String(r.clientKey || ''); if (!/^\d{11,15}$/.test(k) || r.status === 'annulee') return; const x = exitOf(r) || 0; if (!last[k] || x > last[k].x) last[k] = { x, name: r.clientName || 'client', car: [r.brand, r.model].filter(Boolean).join(' ') || r.plate || 'véhicule' }; });
  const en = Object.keys(last).filter(k => last[k].x && now - last[k].x > 182 * 864e5 && now - last[k].x <= 183 * 864e5).map(k => ({ key: k, name: last[k].name, car: last[k].car }));
  if (en.length) await aiTaskNew(env, C, { kind: 'entretien', title: 'Rappel d\'entretien (6 mois)', preview: aiListPreview('Ces clients ne sont pas revenus depuis 6 mois. Je leur propose un petit contrôle :', en), ok: 'leur envoyer le rappel', payload: { items: en.slice(0, 40) } });
  /* Relances d'impayés, chaque jeudi, seulement si les rappels automatiques du logiciel sont éteints (pour ne jamais relancer deux fois). */
  if (d.getUTCDay() === 4) { const W = waConf(await fsGet('settings/options', await saToken(CUR_ENV))); if (!W.on) { const q = await autoQueue(env, Object.assign({}, W, { scope: 'retard', skip: 7 })); if (q.length) await aiTaskNew(env, C, { kind: 'relance', title: 'Relances d\'impayés', preview: aiListPreview('Ces clients doivent de l\'argent depuis plus de 30 jours. Je leur envoie un petit rappel amical :', q), ok: 'leur envoyer le rappel', payload: { items: q.slice(0, 40).map(c => ({ key: c.key, name: c.name, due: Math.round(c.due), late: c.late, count: c.count })) } }); } }
}
/* ---------- Tâches préparées par l'assistant, validées par Mandiaye seul, sur son WhatsApp ----------
   L'assistant prépare (réponse à un client, et plus tard devis, facture, commande…) et envoie le détail à Mandiaye.
   Mandiaye répond « OK 12 » (faire), « NON 12 » (annuler) ou « 12 » suivi de sa correction (l'assistant refait et remontre).
   Rien ne part sans son accord ; un « OK » n'est accepté que depuis son numéro. */
const AI_BOSS_NUM = '221779483690';
const TACHE_TEXT = 'Bonjour {{1}},\nL\'assistant a préparé {{2}} tâche(s) qui attendent votre accord.\nRépondez à ce message pour les voir.';
async function aiTasks(env) { const T = await aiConv(env, '_taches'); T.l = T.l || {}; return T; }
function aiTaskText(t) {
  return (/^URGENT/.test(t.title) ? '🔴 ' : '') + aiTaskName(t) + ' (n° ' + t.id + ')\n\n' + t.preview + (t.missing && t.missing.length ? '\n\nÀ vérifier : ' + t.missing.join(' ; ') : '') +
    '\n\nJe peux ' + (t.ok || 'le valider') + ' : dites-moi oui, ou ce qu\'il faut changer.';
}
/* Écrire à Mandiaye : librement s'il a écrit au numéro de l'entreprise dans les dernières 24 heures, sinon par le message accepté par Meta. */
async function aiToBoss(env, C, T, text) {
  const phoneId = T.phoneId || String(env.WA_PHONE_ID || '').replace(/\D/g, ''); if (!phoneId) return false;
  if (T.bossIn && Date.now() - T.bossIn < 23.5 * 3600e3) return aiSend(env, phoneId, C.boss, text);
  if (T.tplAt && Date.now() - T.tplAt < 3 * 3600e3) return false;
  const n = Object.values(T.l).filter(x => x.status === 'attente').length || 1;
  const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to: C.boss, type: 'template', template: { name: 'tache_attente', language: { code: 'fr' }, components: [{ type: 'body', parameters: ['Mandiaye', String(n)].map(t => ({ type: 'text', text: t })) }] } }) });
  if (r.ok) T.tplAt = Date.now();
  return r.ok;
}
const AI_BATCH = ['commande', 'suivi', 'entretien', 'relance'];
function aiSlots3(C) { return [C.open, 13, Math.max(C.open + 1, C.close - 2)].filter((h, i, a) => a.indexOf(h) === i); }
async function aiTaskNew(env, C, t) {
  const T = await aiTasks(env); T.seq = (T.seq || 0) + 1; t.id = T.seq; t.at = Date.now(); t.status = 'attente';
  T.l[t.id] = t; const ids = Object.keys(T.l).map(Number).sort((a, b) => a - b); ids.slice(0, Math.max(0, ids.length - 60)).forEach(i => delete T.l[i]);
  /* Ce qui peut attendre (commandes, relances, suivis, rappels) part en paquet 3 fois par jour ; ce qui concerne un client qui attend, ou l'urgent, part tout de suite. */
  t.batch = AI_BATCH.indexOf(t.kind) >= 0 && !/^URGENT/.test(t.title) && !t.asked; delete t.asked;
  if (!t.batch && aiOpen(C)) t.shown = await aiToBoss(env, C, T, aiTaskText(t)); t.later = !t.shown; if (t.shown) { T.focus = t.id; T.focusAt = t.shownAt = Date.now(); }
  await aiSave(env, '_taches', T); return t.id;
}
/* Faire la tâche après le « OK » de Mandiaye. */
async function aiTaskDo(env, C, T, t) {
  if (t.kind === 'fournrep') {
    const p = t.payload; if (!p.text) return 'Fait : message marqué comme lu.';
    const c = await aiConv(env, p.to), phoneId = c.phoneId || T.phoneId;
    if (!c.lastIn || Date.now() - c.lastIn > 23.5 * 3600e3) return p.name + ' n\'a pas écrit depuis plus de 24 heures : WhatsApp refuse ce message. Copiez-le et envoyez-le de votre téléphone :\n\n' + p.text;
    const text = p.text.trim() + '\n\nMandiaye MBOW\nSaloum Automobile – Dakar, Senegal';
    if (!(await aiSend(env, phoneId, p.to, text))) return 'L\'envoi a échoué. Réessayez avec « OK ' + t.id + ' », ou envoyez-le de votre téléphone :\n\n' + p.text;
    c.msgs = (c.msgs || []).concat([{ r: 'nous', t: Date.now(), text: p.text + ' (en français : ' + p.fr + ')' }]).slice(-20); await aiSave(env, p.to, c);
    return 'Envoyé à ' + p.name + '.';
  }
  if (t.kind === 'msg') {
    const c = await aiConv(env, t.payload.to), lastIn = Math.max(0, ...(c.msgs || []).filter(x => x.r === 'client').map(x => x.t)), phoneId = c.phoneId || T.phoneId;
    if (Date.now() - lastIn > 23.5 * 3600e3) return 'Le client n\'a pas écrit depuis plus de 24 heures : WhatsApp refuse ce message. Vous pouvez l\'envoyer de votre téléphone :\n« ' + t.payload.text + ' »';
    const text = t.payload.text.replace(/\s+$/, '') + '\nMandiaye, Saloum Automobile';
    if (!(await aiSend(env, phoneId, t.payload.to, text))) return 'L\'envoi a échoué. Réessayez avec « OK ' + t.id + ' », ou envoyez-le de votre téléphone.';
    await aiHuman(env, t.payload.to, text);
    return 'Envoyé à ' + (t.payload.name || 'le client') + '.';
  }
  if (t.kind === 'devis') {
    const d = t.payload; if (!d.lines.length) return 'Ce devis n\'a aucune ligne : corrigez-le d\'abord (par exemple « ' + t.id + ' ajoute vidange ×1 à 25 000 »).';
    const sv = await aiDevisSave(env, d); let sent = '';
    const to = d.to || keyOfPhone(d.client.phone || '');
    if (/^\d{11,15}$/.test(to)) {
      const c = await aiConv(env, to), lastIn = Math.max(0, ...(c.msgs || []).filter(x => x.r === 'client').map(x => x.t));
      if (Date.now() - lastIn < 23.5 * 3600e3) {
        const text = 'Bonjour' + (d.client.name ? ' ' + d.client.name : '') + ', voici votre devis ' + sv.no + (d.vehicle ? ' pour ' + d.vehicle : '') + ' :\n' + d.lines.map(l => '• ' + l.name + ' × ' + l.qty + ' : ' + fmtF(Math.round(l.qty * l.price)) + ' F').join('\n') + '\nTotal : ' + fmtF(sv.total) + ' F (valable 15 jours).\nDites-nous si vous êtes d\'accord.\nMandiaye, Saloum Automobile';
        if (await aiSend(env, c.phoneId || T.phoneId, to, text)) {
          await aiHuman(env, to, text); sent = ' et envoyé au client sur WhatsApp';
          let np = 0; for (const [i, u] of (d.photos || []).entries()) { if (await aiImg(env, c.phoneId || T.phoneId, to, u, i === 0 ? 'Les pièces de votre véhicule, photographiées à l\'atelier' : '')) np++; }
          if (np) sent += ', avec ' + np + ' photo' + (np > 1 ? 's' : '');
        }
      } else sent = '. Le client n\'a pas écrit depuis plus de 24 heures : envoyez-lui le PDF depuis le logiciel (Devis ' + sv.no + ')';
    }
    return 'Enregistré : devis ' + sv.no + ' de ' + fmtF(sv.total) + ' F' + sent + '.';
  }
  if (t.kind === 'rdv') {
    const p = t.payload; await aiRdvSave(env, p);
    const c = await aiConv(env, p.to), lastIn = Math.max(0, ...(c.msgs || []).filter(x => x.r === 'client').map(x => x.t));
    const text = 'C\'est confirmé : nous vous attendons ' + aiDay(Date.parse(p.date + 'T12:00:00Z')) + ' à ' + p.time.replace(':00', ' h') + ' à l\'atelier' + (p.motif ? ', pour ' + p.motif : '') + '.\nAdresse : ' + AI_ADDR + '.\nMandiaye, Saloum Automobile';
    let sent = ''; if (Date.now() - lastIn < 23.5 * 3600e3 && await aiSend(env, c.phoneId || T.phoneId, p.to, text)) { sent = ' et confirmé au client'; await aiHuman(env, p.to, text); } else sent = '. Le client n\'a pas écrit depuis 24 heures : confirmez-le-lui depuis le logiciel (Atelier, Rendez-vous)';
    return 'Enregistré : rendez-vous ' + aiDay(Date.parse(p.date + 'T12:00:00Z')) + ' à ' + p.time + sent + '.';
  }
  if (t.kind === 'doc') return 'Fait : noté comme envoyé.';
  if (t.kind === 'conteste') return 'Noté comme vu. Les relances restent arrêtées pour ce client : reprenez-les depuis sa fiche dans le logiciel quand tout est vérifié.';
  if (t.kind === 'suivi' || t.kind === 'entretien' || t.kind === 'relance') {
    const W = waConf(await fsGet('settings/options', await saToken(CUR_ENV))), phoneId = W.phoneId || T.phoneId; let ok = 0, ko = 0; const writes = [], root = FS.replace('https://firestore.googleapis.com/v1/', '');
    for (const x of t.payload.items) {
      let good = false;
      if (t.kind === 'relance') { const r = await sendReminder(env, phoneId, x.key, x.name, x.due, W.reply || CONTACT, 'assistant'); good = r.ok; if (good) writes.push({ update: { name: root + '/clients/' + x.key, fields: { lastReminder: toFs(Date.now()), reminders: toFs((x.count || 0) + 1), lastReminderBy: toFs('assistant (validé par Mandiaye)') } }, updateMask: { fieldPaths: ['lastReminder', 'reminders', 'lastReminderBy'] } }); }
      else good = await aiTpl(env, phoneId, x.key, t.kind === 'suivi' ? 'suivi_reparation' : 'rappel_entretien', [x.name, x.car], t.kind === 'suivi' ? SUIVI_TEXT : ENTR_TEXT);
      if (good) ok++; else ko++;
    }
    if (writes.length) { const tok = await saToken(env); await fetch(FS + ':commit', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes }) }); }
    if (!ok && ko) return 'L\'envoi n\'a pas marché (' + ko + ' échec' + (ko > 1 ? 's' : '') + '). Le message n\'est peut-être pas encore accepté par Meta. Réessayez plus tard avec « OK ' + t.id + ' ».';
    return 'Fait : ' + ok + ' message' + (ok > 1 ? 's' : '') + ' envoyé' + (ok > 1 ? 's' : '') + (ko ? ', ' + ko + ' échec' + (ko > 1 ? 's' : '') : '') + '.';
  }
  if (t.kind === 'commande') {
    const o = t.payload; if (!o.supId) return 'Choisissez d\'abord le fournisseur : répondez « ' + t.id + ' fournisseur Nom ».';
    o.lines = o.lines.filter(l => l.qty > 0); if (!o.lines.length) return 'Aucune quantité à commander.';
    if (o.lines.some(l => !(l.cost > 0))) return 'Il manque des prix d\'achat : répondez par exemple « ' + t.id + ' ' + o.lines.find(l => !(l.cost > 0)).name.split(' ')[0] + ' 12 000 ».';
    const pu = await aiPurchase(env, o, 'Commande préparée par l\'assistant');
    const msg = 'Bonjour ' + o.supName + ',\nNous souhaitons commander :\n' + o.lines.map(l => '• ' + l.qty + ' × ' + l.name + (l.ref ? ' (' + l.ref + ')' : '')).join('\n') + '\nMerci de nous confirmer les prix et le délai.\nSaloum Automobile';
    const d = keyOfPhone(o.phone || '');
    return 'Fait : achat ' + pu.no + ' créé (commandé, ' + fmtF(pu.total) + ' F).' + (d.length >= 11 ? ' Pour envoyer la commande à ' + o.supName + ' depuis votre WhatsApp, touchez ce lien : https://wa.me/' + d + '?text=' + encodeURIComponent(msg) : ' Le fournisseur n\'a pas de numéro dans le logiciel. Voici le message à lui envoyer :\n' + msg);
  }
  if (t.kind === 'fourn') {
    const o = t.payload, priced = o.lines.filter(l => l.cost > 0), out = [];
    if (priced.length) { await aiCostUpdate(env, priced.map(l => ({ pid: l.pid, cost: l.cost }))); out.push(priced.length + ' prix d\'achat mis à jour'); }
    const withQty = priced.filter(l => l.qty > 0);
    if (o.supId && withQty.length && ['prix', 'facture', 'livraison'].indexOf(o.nature) >= 0) { const pu = await aiPurchase(env, Object.assign({}, o, { lines: withQty }), 'D\'après un message du fournisseur'); out.push('achat ' + pu.no + ' créé (commandé, ' + fmtF(pu.total) + ' F)'); }
    return 'Fait : ' + (out.length ? out.join(', ') : 'message noté comme traité') + '.';
  }
  return 'Cette tâche ne peut pas encore être faite automatiquement.';
}
/* Mandiaye corrige : l'assistant refait la tâche avec sa correction, puis la remontre. */
async function aiTaskFix(env, C, T, t, fix) {
  if (t.kind === 'fournrep') {
    const p = t.payload;
    const R = await aiTool(env, 'Tu es l\'interprète de Mandiaye MBOW (Saloum Automobile, Dakar). Écris la réponse à son fournisseur en appliquant EXACTEMENT ce que Mandiaye demande (en français). Donne la version française propre et sa traduction fidèle en ' + (p.lang || 'anglais') + '. Ton professionnel, rien d\'ajouté. Pas de signature.', [{ type: 'text', text: 'Fournisseur : ' + p.name + '\nRéponse actuelle (français) : « ' + (p.fr || '(aucune)') + ' »\nCe que veut Mandiaye : « ' + fix + ' »' }], AI_TRAD);
    p.fr = String(R.fr || fix).slice(0, 900); p.text = String(R.traduction || '').slice(0, 1200); t.preview = fournPreview(p); t.ok = 'envoyer cette réponse à ' + p.name;
    return;
  }
  if (t.kind === 'msg') {
    const sys = 'Tu réécris un message WhatsApp destiné à un client de Saloum Automobile, en appliquant EXACTEMENT la correction demandée par Mandiaye, le gérant. Garde un ton poli, chaleureux et court, vouvoie le client, n\'ajoute rien qu\'il n\'a pas demandé, et ne signe pas.';
    const res = await aiAsk(env, sys, 'Message actuel : « ' + t.payload.text + ' »\nCorrection de Mandiaye : « ' + fix + ' »\nDonne le nouveau message (handoff=false).');
    t.payload.text = res.reply.replace(/\n?L'assistant de Saloum Automobile\s*$/, '').trim();
    t.preview = t.preview.replace(/Réponse proposée : « [\s\S]*» *$/, '') + 'Réponse proposée : « ' + t.payload.text + ' »';
  } else if (t.kind === 'devis') {
    const d = t.payload, cat = await aiCatalogue(env), extra = aiFind(cat, { mots: fix.split(/\s+/).filter(w => w.length > 2), besoin: fix }).slice(0, 8);
    const FIX = { name: 'corriger', description: 'Le devis corrigé.', input_schema: { type: 'object', properties: { client_nom: { type: 'string' }, client_tel: { type: 'string' }, vehicule: { type: 'string' },
      lignes: { type: 'array', items: { type: 'object', properties: { produit: { type: 'string', description: 'id du produit du stock, ou vide pour une ligne libre' }, nom: { type: 'string' }, quantite: { type: 'number' }, prix: { type: 'number', description: 'prix unitaire SEULEMENT si Mandiaye l\'a donné, sinon 0' } }, required: ['nom', 'quantite'] } } }, required: ['lignes'] } };
    const R = await aiTool(env, 'Tu appliques EXACTEMENT la correction de Mandiaye au devis. Garde tout le reste tel quel. Un prix ne change que si Mandiaye le donne. Pour ajouter une pièce, prends un produit des CANDIDATS s\'il correspond vraiment, sinon une ligne libre avec le prix donné par Mandiaye.',
      'DEVIS ACTUEL : ' + JSON.stringify({ client: d.client, vehicule: d.vehicle, lignes: d.lines.map(l => ({ produit: l.pid, nom: l.name, quantite: l.qty, prix: l.price })) }) + '\nCANDIDATS : ' + extra.map(p => '[' + p.id + '] ' + p.n + ' ' + fmtF(p.p) + ' F').join(' | ') + '\nCORRECTION DE MANDIAYE : « ' + fix + ' »', FIX);
    const byId = {}; cat.forEach(p => { byId[p.id] = p; }); const old = {}; d.lines.forEach(l => { if (l.pid) old[l.pid] = l; });
    d.lines = (R.lignes || []).map(l => { const pr = l.produit && byId[l.produit], o = l.produit && old[l.produit]; const price = +l.prix > 0 ? +l.prix : (o ? o.price : pr ? pr.p : 0); return { pid: pr ? pr.id : '', name: pr ? pr.n : String(l.nom || '').slice(0, 120), ref: pr ? pr.r : '', unit: pr ? pr.u : 'service', qty: Math.max(1, +l.quantite || 1), price, src: +l.prix > 0 ? 'prix donné par Mandiaye' : (o ? o.src : pr ? 'stock' : ''), cat: pr ? pr.c || 'bmw' : 'bmw', kind: pr ? (pr.u === 'service' ? 'mo' : 'piece') : (/diag/i.test(l.nom) ? 'diag' : 'mo') }; });
    if (R.client_nom) d.client.name = String(R.client_nom).slice(0, 80); if (R.client_tel) { d.client.phone = String(R.client_tel).slice(0, 25); d.to = d.to || keyOfPhone(R.client_tel); } if (R.vehicule) d.vehicle = String(R.vehicule).slice(0, 80);
    t.preview = aiDevisPreview(d); t.missing = d.lines.filter(l => !(l.price > 0)).map(l => l.name + ' : prix à donner');
    if (!d.client.phone && !d.to) t.missing.push('numéro du client');
  } else if (t.kind === 'suivi' || t.kind === 'entretien' || t.kind === 'relance') {
    const FX = { name: 'garder', description: 'Les clients à garder.', input_schema: { type: 'object', properties: { garder: { type: 'array', items: { type: 'string' }, description: 'numéros (key) des clients à garder' } }, required: ['garder'] } };
    const R = await aiTool(env, 'Tu appliques la correction de Mandiaye à la liste de clients : enlève ceux qu\'il demande d\'enlever, garde tous les autres.', 'LISTE : ' + JSON.stringify(t.payload.items.map(x => ({ key: x.key, nom: x.name }))) + '\nCORRECTION : « ' + fix + ' »', FX);
    const keep = new Set((R.garder || []).map(String)); t.payload.items = t.payload.items.filter(x => keep.has(String(x.key)));
    t.preview = aiListPreview(t.preview.split('\n\n')[0], t.payload.items);
  } else if (t.kind === 'commande' || t.kind === 'fourn') {
    const o = t.payload, tok = await saToken(env), sups = await fsQuery(tok, 'suppliers', ['name', 'phone']);
    const FX = { name: 'corriger', description: 'La commande corrigée.', input_schema: { type: 'object', properties: { fournisseur: { type: 'string', description: 'nom du fournisseur si Mandiaye le change, sinon vide' },
      lignes: { type: 'array', items: { type: 'object', properties: { produit: { type: 'string' }, quantite: { type: 'number' }, prix_achat: { type: 'number' } }, required: ['produit', 'quantite', 'prix_achat'] } } }, required: ['lignes'] } };
    const R = await aiTool(env, 'Tu appliques EXACTEMENT la correction de Mandiaye à la liste. Garde tout le reste tel quel (mêmes quantités et prix). Pour enlever une ligne, ne la renvoie pas. Les prix sont en F CFA.',
      'LISTE : ' + JSON.stringify(o.lines.map(l => ({ produit: l.pid, nom: l.name, quantite: l.qty, prix_achat: l.cost }))) + '\nFOURNISSEURS CONNUS : ' + sups.map(x => x.name).join(', ') + '\nCORRECTION DE MANDIAYE : « ' + fix + ' »', FX);
    const old = {}; o.lines.forEach(l => { old[l.pid] = l; });
    o.lines = (R.lignes || []).filter(l => old[l.produit]).map(l => { const ol = old[l.produit], c = Math.max(0, +l.prix_achat || 0); return Object.assign({}, ol, { qty: Math.max(0, +l.quantite || 0), cost: c, src: c !== ol.cost ? 'prix donné par Mandiaye' : ol.src }); });
    if (R.fournisseur) { const nn = aiNorm(R.fournisseur), sp = sups.find(x => aiNorm(x.name) && (aiNorm(x.name).indexOf(nn) >= 0 || nn.indexOf(aiNorm(x.name)) >= 0)); if (sp) { o.supId = sp.id; o.supName = sp.name; o.phone = sp.phone || ''; } }
    if (t.kind === 'commande') { t.preview = aiOrderPreview(o); t.missing = aiOrderMissing(o); t.title = 'Commande ' + (o.supName ? 'chez ' + o.supName : 'de pièces'); }
    else { t.preview = t.preview.split('\n\n')[0] + '\n\n' + o.lines.map(l => '• ' + l.name + (l.qty ? ' × ' + l.qty : '') + (l.cost ? ' — ' + fmtF(l.cost) + ' F' : '')).join('\n'); t.missing = o.supId ? [] : ['fournisseur pas trouvé dans le logiciel']; }
  } else t.fixes = (t.fixes || []).concat([fix]);
}
function aiTaskName(t) { return String(t.title || '').replace(/^URGENT – /, '').replace(/ \(mis à jour\)$/, ''); }
const AI_BOSSI = { name: 'comprendre', description: 'Ce que veut Mandiaye.', input_schema: { type: 'object', properties: {
  action: { type: 'string', enum: ['valider', 'annuler', 'corriger', 'liste', 'ecrire_fournisseur', 'nouvelle_demande', 'parler'] },
  tache: { type: 'integer', description: 'numéro de la tâche visée, 0 si aucune' },
  sur: { type: 'boolean', description: 'true SEULEMENT si le message ou la discussion désigne clairement une seule tâche' },
  correction: { type: 'string', description: 'pour corriger : le changement demandé, en clair' },
  fournisseur: { type: 'string', description: 'pour ecrire_fournisseur : le nom du fournisseur ou du client, ou le numéro, tel que Mandiaye l\'a dit' },
  message: { type: 'string', description: 'pour ecrire_fournisseur : ce que Mandiaye veut lui dire, en français' },
  reponse: { type: 'string', description: 'pour parler : ta réponse courte et naturelle à Mandiaye' } }, required: ['action', 'tache', 'sur'] } };
async function aiBossTalk(env, T, wait, focus, txt) {
  const tl = wait.slice(0, 12).map(t => '[' + t.id + '] ' + aiTaskName(t) + ' — ' + String(t.preview || '').replace(/\s+/g, ' ').slice(0, 160)).join('\n') || '(aucune)';
  const hist = (T.chat || []).slice(0, -1).map(x => (x.r === 'M' ? 'Mandiaye : ' : 'Assistant : ') + x.text).join('\n');
  return aiTool(env, 'Tu es l\'assistant de Mandiaye MBOW, gérant de Saloum Automobile (Dakar). Il te parle naturellement sur WhatsApp, comme à un collègue. Tu comprends ce qu\'il veut :\n' +
    'valider = il dit d\'envoyer, de faire, que c\'est bon (« oui envoie-lui », « c\'est bon pour FREY », « vas-y ») ; annuler = laisser tomber ; corriger = il demande un changement (mets-le dans correction) ; liste = il demande ce qui attend ; ' +
    'ecrire_fournisseur = il veut écrire ou demander quelque chose à quelqu\'un (fournisseur, client, ou un numéro) ; nouvelle_demande = il te transmet un message de client ou de fournisseur, ou te demande de préparer un devis ou une commande ; parler = salut, merci, question, autre.\n' +
    'Les TÂCHES EN ATTENTE sont préparées par toi et attendent son accord. sur=true seulement si c\'est clair (il nomme le client ou le fournisseur, ou la discussion ne laisse aucun doute). En cas de doute, sur=false. ' +
    'Pour parler : réponds comme un bon collègue, respectueux et chaleureux, court et utile, dans la langue où il t\'écrit (français, wolof, ou mélange), sans inventer de chiffres ni d\'informations : tu ne connais que les tâches ci-dessous. C\'est un échange interne à l\'équipe : tu peux, de temps en temps et sans excès, une courte bénédiction (« Que Dieu facilite », « Inch\'Allah »).',
    [{ type: 'text', text: 'TÂCHES EN ATTENTE :\n' + tl + (focus ? '\nDernière tâche que je lui ai montrée : [' + focus.id + ']' : '') + (hist ? '\n\nDISCUSSION RÉCENTE :\n' + hist : '') + '\n\nNOUVEAU MESSAGE DE MANDIAYE : ' + txt }], AI_BOSSI, 700);
}
async function aiBossIn(env, m, phoneId, C) {
  let T = await aiTasks(env); const prevIn = T.bossIn || 0; T.bossIn = Date.now(); T.phoneId = phoneId;
  T.seen = T.seen || []; if (T.seen.indexOf(m.id) >= 0) return; T.seen = T.seen.concat([m.id]).slice(-40);
  await aiSave(env, '_taches', T);
  const voice = m.type === 'audio'; let BM = null;
  if (m.media) BM = await aiMedia(env, m).catch(() => null);
  if (voice) { if (!BM || !BM.heard) { await aiSend(env, phoneId, C.boss, 'Je n\'ai pas pu comprendre ce vocal. Pouvez-vous l\'écrire, ou parler plus près du téléphone ?'); return; } await aiSend(env, phoneId, C.boss, '🎤 J\'ai compris : « ' + BM.heard + ' »'); }
  const txt = String(voice ? BM.heard : m.text || '').trim(), wait = Object.values(T.l).filter(x => x.status === 'attente').sort((a, b) => a.id - b.id);
  /* La dernière tâche montrée après son message précédent : c'est d'elle qu'il parle s'il dit juste « oui ». */
  const fresh = wait.filter(t => (t.shownAt || 0) > prevIn), focus = T.focus && T.l[T.focus] && T.l[T.focus].status === 'attente' && (T.focusAt || 0) > prevIn && fresh.every(t => t.id === T.focus) ? T.l[T.focus] : null;
  const pick = id => id ? T.l[id] : (wait.length === 1 ? wait[0] : focus);
  const which = verb => 'Lequel voulez-vous que j\'' + verb + ' ?\n' + wait.slice(0, 6).map(t => '• ' + aiTaskName(t)).join('\n') + '\nDites-moi simplement lequel.';
  T.chat = (T.chat || []).concat([{ r: 'M', text: (voice ? '[vocal] ' : '') + txt.slice(0, 300) }]).slice(-10);
  let ans = '', mm, list = false, I = null;
  if (!voice && (mm = txt.match(/^(ok|oui|d'accord|daccord|signe|valide|go|vas-y|vas y|envoie|envoie-le|envoie le)\s*(\d+)?[\s!.]*$/i))) {
    const t = pick(mm[2]);
    if (!t) ans = wait.length ? which('envoie') : 'Rien n\'attend votre accord pour le moment.';
    else if (t.status !== 'attente') ans = 'La tâche ' + t.id + ' est déjà ' + (t.status === 'faite' ? 'faite' : 'annulée') + '.';
    else { ans = await aiTaskDo(env, C, T, t); if (/^Envoyé|^Fait|^Enregistré/.test(ans)) { t.status = 'faite'; t.done = Date.now(); t.how = t.fixN ? 'corrigee' : 'telle'; } }
  } else if (!voice && (mm = txt.match(/^(non|annule|annuler|stop|laisse tomber)\s*(\d+)?[\s!.]*$/i))) {
    const t = pick(mm[2]);
    if (!t || t.status !== 'attente') ans = wait.length ? which('annule') : 'Rien n\'attend votre accord.'; else { t.status = 'annulee'; t.done = Date.now(); t.how = 'refusee'; ans = 'Tâche ' + t.id + ' annulée. Rien n\'a été envoyé.'; }
  } else if (!voice && (mm = txt.match(/^(\d+)\s*[:\-–,.]?\s+([\s\S]{2,})$/)) && T.l[mm[1]] && T.l[mm[1]].status === 'attente') {
    const t = T.l[mm[1]];
    try { await aiTaskFix(env, C, T, t, mm[2]); t.fixN = (t.fixN || 0) + 1; t.fixTxt = (t.fixTxt || []).concat([String(mm[2]).slice(0, 200)]).slice(-5); ans = 'Corrigé. Voici la nouvelle version :\n\n' + aiTaskText(t); } catch (e) { ans = 'Je n\'ai pas pu appliquer la correction. Réessayez en quelques mots, ou envoyez le message vous-même.'; }
  } else if (/^(commande|commander|a commander|à commander|stock)\b/i.test(txt) && txt.length < 40) {
    await aiSend(env, phoneId, C.boss, 'Je calcule ce qu\'il faut commander…');
    try { const k = await aiOrderTasks(env, C, true); T = await aiTasks(env); ans = k ? '' : 'Rien à commander pour le moment : le stock suit les ventes.'; } catch (e) { ans = 'Je n\'ai pas pu calculer les commandes. Réessayez plus tard.'; }
  } else if ((mm = txt.match(/^(?:écris|ecris|écrire|ecrire|écrivez|dis|dites|réponds|reponds|répondez|demande|demandez)\s+(?:à|a|au|aux)\s+([^:,\n]{2,40}?)\s*[:,\n]\s*([\s\S]{3,})$/i))) {
    try { ans = await aiWriteTo(env, C, mm[1], mm[2]); T = await aiTasks(env); } catch (e) { ans = 'Je n\'ai pas pu préparer ce message. Réessayez dans un instant.'; }
  } else if (!(m.media && !voice) && (I = await aiBossTalk(env, T, wait, focus, txt).catch(() => null)) && I.action !== 'nouvelle_demande') {
    const named = I.tache && T.l[I.tache] && T.l[I.tache].status === 'attente' ? T.l[I.tache] : null;
    const t = (named && I.sur) ? named : wait.length === 1 ? wait[0] : (focus && (!named || named === focus) ? focus : null);
    if (I.action === 'valider') {
      if (!wait.length) ans = 'Rien n\'attend votre accord pour le moment.';
      else if (!t) ans = which('envoie');
      else if (voice) { ans = 'Pour « ' + aiTaskName(t) + ' », écrivez-moi simplement « oui » : par sécurité, je n\'envoie rien sur un vocal.'; T.focus = t.id; T.focusAt = t.shownAt = Date.now(); }
      else { ans = await aiTaskDo(env, C, T, t); if (/^Envoyé|^Fait|^Enregistré/.test(ans)) { t.status = 'faite'; t.done = Date.now(); t.how = t.fixN ? 'corrigee' : 'telle'; } }
    } else if (I.action === 'annuler') {
      if (!t) ans = wait.length ? which('annule') : 'Rien n\'attend votre accord.'; else { t.status = 'annulee'; t.done = Date.now(); t.how = 'refusee'; ans = 'C\'est annulé (' + aiTaskName(t) + '). Rien n\'a été envoyé.'; }
    } else if (I.action === 'corriger') {
      if (!t) ans = wait.length ? which('corrige') : 'Il n\'y a rien à corriger pour le moment.';
      else { try { await aiTaskFix(env, C, T, t, I.correction || txt); t.fixN = (t.fixN || 0) + 1; t.fixTxt = (t.fixTxt || []).concat([String(I.correction || txt).slice(0, 200)]).slice(-5); T.focus = t.id; T.focusAt = t.shownAt = Date.now(); ans = 'C\'est corrigé. Voici la nouvelle version :\n\n' + aiTaskText(t); } catch (e) { ans = 'Je n\'ai pas réussi à faire ce changement. Pouvez-vous me le redire autrement ?'; } }
    } else if (I.action === 'ecrire_fournisseur') {
      try { ans = await aiWriteTo(env, C, I.fournisseur, I.message || txt); T = await aiTasks(env); } catch (e) { ans = 'Je n\'ai pas pu préparer ce message. Réessayez dans un instant.'; }
    } else if (I.action === 'liste') { list = true; T.focus = 0; ans = wait.length ? (wait.length > 1 ? wait.length + ' choses attendent' : 'Une chose attend') + ' votre accord :' : 'Rien n\'attend votre accord pour le moment.'; }
    else if (/^(bonjour|bonsoir|salut|salam|assalam|nanga def|na nga def|jamm|jàmm)/i.test(txt)) { list = true; T.focus = 0; ans = String(I.reponse || 'Bonjour Mandiaye.').slice(0, 300) + (wait.length ? '\n\n' + (wait.length > 1 ? wait.length + ' choses attendent' : 'Une chose attend') + ' votre accord :' : '\n\nRien n\'attend votre accord pour le moment.'); }
    else ans = String(I.reponse || 'Je vous écoute, Mandiaye.').slice(0, 1500);
  } else if ((txt.length > 25 || m.media || (I && I.action === 'nouvelle_demande')) && !/^(bonjour|bonsoir|salut|salam|merci|ok)\b[\s!.,]*$/i.test(txt)) {
    /* Mandiaye transmet un message de client (ou une photo) : l'assistant comprend et prépare la tâche. */
    try {
      await aiSend(env, phoneId, C.boss, 'Bien reçu, je regarde.');
      const img = BM && BM.blocks.length ? BM.blocks[0] : null, what = txt || (BM && BM.kind === 'pdf' ? '(document PDF' + (m.file ? ' ' + m.file : '') + ')' : '(photo)');
      const G = await aiTool(env, 'Tu dis seulement de quel genre est ce message, ce document ou cette photo transmis par Mandiaye, gérant d\'un garage BMW à Dakar.', [].concat(img ? [img] : [], [{ type: 'text', text: what }]), { name: 'genre', description: 'Le genre du message.', input_schema: { type: 'object', properties: { genre: { type: 'string', enum: ['devis', 'fournisseur', 'document', 'autre'], description: 'devis = un client demande des pièces ou travaux et leur prix ; fournisseur = un fournisseur local parle de prix en F CFA, livraison, facture ou disponibilité ; document = facture ou proforma étrangère (dollars, yuans, euros), catalogue, connaissement, papier de douane, contrat, lettre, message en langue étrangère, tout document à expliquer ; autre' } }, required: ['genre'] } }, 200);
      let id = null;
      if (G.genre === 'fournisseur') id = await aiSupplierTask(env, C, txt, img); else if (G.genre === 'devis') id = await aiDevisTask(env, C, txt, img, null);
      T = await aiTasks(env);
      if (id) ans = '';
      else if (G.genre === 'document' || img) {
        const E = await aiTool(env, 'Tu expliques à Mandiaye MBOW, gérant de Saloum Automobile (pièces BMW, Dakar), ce document ou ce message, en français très simple (il ne lit pas l\'anglais). Donne : de quoi il s\'agit, qui l\'envoie, les chiffres importants EXACTS (montants avec la devise, quantités, références, dates, délais), ce qu\'il faut payer ou faire et avant quand, et ce qui est louche ou à vérifier (changement de compte bancaire, montant qui ne correspond pas). N\'invente rien ; ce qui est illisible, dis-le. Pas de longues phrases.', [].concat(img ? [img] : [], [{ type: 'text', text: what }]), { name: 'expliquer', description: 'Explication pour Mandiaye.', input_schema: { type: 'object', properties: { explication: { type: 'string' } }, required: ['explication'] } }, 2500);
        ans = '📄 ' + String(E.explication || '').slice(0, 3500) + '\n\nPour répondre à un fournisseur, écrivez par exemple : « écris à FREY : … ».';
      } else ans = 'Je n\'ai trouvé ni demande de devis ni message de fournisseur. Dites-moi en quelques mots ce que vous voulez que je prépare, ou « écris à <fournisseur> : <votre message> ».';
    } catch (e) { ans = 'Je n\'ai pas pu lire ce message. Réessayez, ou écrivez la demande en quelques mots.'; }
  } else {
    list = true;
    ans = wait.length ? 'Bonjour Mandiaye. ' + (wait.length > 1 ? wait.length + ' tâches attendent' : 'Une tâche attend') + ' votre accord :' : 'Bonjour Mandiaye. Aucune tâche n\'attend votre accord pour le moment.';
  }
  if (ans) T.chat = (T.chat || []).concat([{ r: 'A', text: ans.slice(0, 300) }]).slice(-10);
  await aiSave(env, '_taches', T);
  if (ans) await aiSend(env, phoneId, C.boss, ans);
  if (list) for (const t of wait.slice(0, 5)) { if (t.status === 'attente') await aiSend(env, phoneId, C.boss, aiTaskText(t)); }
  if (wait.length) { wait.forEach(t => { t.shown = true; t.later = false; }); await aiSave(env, '_taches', T); }
}
/* Toutes les 5 minutes : relance douce. 30 minutes sans réponse → Abdoulaye est prévenu et le client est rassuré ; à l'ouverture → les demandes de la nuit partent à Mandiaye. */
async function aiTick(env) {
  if (!env.GCP_SA) return;
  const C = await aiConf(); if (!C.on || !aiOpen(C)) return;
  { const T = await aiTasks(env), now = new Date(), h = now.getUTCHours(), day = now.toISOString().slice(0, 10);
    const later = Object.values(T.l).filter(t => t.status === 'attente' && t.later && !t.batch);
    for (const t of later) { if (await aiToBoss(env, C, T, aiTaskText(t))) { t.later = false; t.shown = true; } else break; }
    /* Les paquets : à l'ouverture, à 13 h et 2 heures avant la fermeture, un seul message qui regroupe tout ce qui peut attendre. */
    const slot = aiSlots3(C).filter(x => h >= x).pop(), sk = day + '-' + slot, pack = Object.values(T.l).filter(t => t.status === 'attente' && t.later && t.batch);
    if (slot != null && T.pack !== sk && pack.length) {
      const head = 'Paquet de ' + slot + ' h : ' + pack.length + ' tâche' + (pack.length > 1 ? 's qui peuvent' : ' qui peut') + ' attendre votre moment.\n\n';
      let buf = head, ok = true; const parts = [];
      for (const t of pack) { const tx = aiTaskText(t); if ((buf + tx).length > 3500) { parts.push(buf); buf = ''; } buf += tx + '\n\n——————\n\n'; }
      parts.push(buf);
      for (const p of parts) { if (!(await aiToBoss(env, C, T, p.trim()))) { ok = false; break; } }
      if (ok) { pack.forEach(t => { t.later = false; t.shown = true; }); T.pack = sk; }
    }
    await aiSave(env, '_taches', T); }
  try { await aiMorning(env, C); } catch (e) {}
  try { await aiKeepTasks(env, C); } catch (e) {}
  try { await aiReview(env, C); } catch (e) {}
  { const d = new Date(), wk = d.toISOString().slice(0, 10), K = await aiConv(env, '_commande'); if (d.getUTCDay() === 1 && K.day !== wk && env.ANTHROPIC_KEY) { K.day = wk; await aiSave(env, '_commande', K); try { await aiOrderTasks(env, C); } catch (e) {} } }
  const Q = await aiConv(env, '_etapes');
  if ((Q.l || []).length) { const l = Q.l; Q.l = []; await aiSave(env, '_etapes', Q); for (const x of l.slice(-20)) { if (Date.now() - x.at < 3 * 864e5) { try { await aiStepGo(env, x.id, x.step, true); } catch (e) {} } } }
  const P = await aiConv(env, '_attente'), L = P.l || {}, ks = Object.keys(L); if (!ks.length) return;
  const now = Date.now(), open = true;
  let night = ks.filter(k => !L[k].open && !L[k].sentOpen);
  if (night.length) {
    await aiBoss(env, { boss: true }, night.length + ' client' + (night.length > 1 ? 's attendent' : ' attend') + ' votre réponse', 'Demandes arrivées pendant la fermeture : ' + night.map(k => L[k].name).slice(0, 6).join(', ') + '. Le détail est dans Messages WhatsApp.');
    night.forEach(k => { L[k].sentOpen = true; L[k].at = now; L[k].open = true; });
  }
  for (const k of ks) {
    const x = L[k]; if (now - x.at > 2 * 864e5) { delete L[k]; continue; }
    if (!x.open) continue;
    if (!x.b2 && now - x.at > 30 * 60e3) { x.b2 = true; await aiBoss(env, { ro: true }, x.title, 'Toujours sans réponse après 30 minutes. ' + x.body); }
    /* Le client attend : l'assistant décide lui-même s'il faut le rassurer maintenant (au plus 2 fois, espacées d'au moins 30 minutes). */
    if ((x.follow || 0) < 2 && now - (x.lastFollow || x.at) > 30 * 60e3 && env.ANTHROPIC_KEY) {
      x.follow = (x.follow || 0) + 1; x.lastFollow = now;
      const c = await aiConv(env, k); if (!c.phoneId || (c.human && c.human > x.at)) continue;
      try {
        const [D, EX] = await Promise.all([aiData(env, k), aiLearn(env)]), st = { open: true, next: aiNextOpen(C), waiting: true };
        const res = await aiAsk(env, aiSystem(D, !!D.client, st, C, EX), 'Discussion récente :\n' + aiHist(c.msgs || []) + '\n\nSITUATION : la demande du client attend une réponse de l\'équipe depuis ' + Math.round((now - x.at) / 60e3) + ' minutes, et personne ne lui a encore répondu. Décide toi-même si c\'est le bon moment pour lui écrire un petit mot poli pour le faire patienter (sans répéter ce qui a déjà été dit, sans promettre de délai précis). Si ce n\'est pas utile ou si cela risque de le déranger, réponds {"send": false}. Sinon {"send": true, "reply": "…", "handoff": false}.');
        if (res.send && await aiSend(env, c.phoneId, k, res.reply)) { c.msgs = (c.msgs || []).concat([{ r: 'assistant', t: Date.now(), text: res.reply }]).slice(-14); await aiSave(env, k, c); }
      } catch (e) {}
    }
  }
  P.l = L; await aiSave(env, '_attente', P);
}

export default {
  async scheduled(event, env, ctx) { env = vault(env); ctx.waitUntil(vaultMove(env).catch(() => {})); ctx.waitUntil(autoTick(env)); ctx.waitUntil(motivTick(env).catch(() => {})); ctx.waitUntil(aiTick(env).catch(() => {})); ctx.waitUntil(aiConf().then(C => C.on && env.ANTHROPIC_KEY ? aiCoach(env, C) : null).catch(() => {})); ctx.waitUntil(aiConf().then(C => C.on && env.ANTHROPIC_KEY ? aiTrain(env, C) : null).catch(() => {})); },
  async fetch(req, env, ctx) {
    env = vault(env);
    const origin = req.headers.get('Origin') || '';
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    const url = new URL(req.url);
    if (url.pathname.startsWith('/pay/')) return payRoutes(req, env, url, origin);
    if (url.pathname.startsWith('/wa/hook/')) return waHook(req, env, url, ctx);
    if (url.pathname.startsWith('/wa/')) return waRoutes(req, env, url, origin);
    if (url.pathname.startsWith('/push/')) return pushRoutes(req, env, url, origin);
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
