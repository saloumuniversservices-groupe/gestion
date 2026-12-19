// Saloum Univers Services Groupe : relais d'envoi des images vers R2 (bucket saloum-medias).
// Seuls le gérant, l'entreprise, le magasinier et le responsable agro, connectés au logiciel, peuvent envoyer ou effacer.
// Lecture publique des images : https://medias.saloumuniversservices-groupe.com/<chemin>
const PROJECT = 'suns-boutique';
const OWNERS = ['mandiayembow4@gmail.com', 'sunsgroupesarl@gmail.com'];
const ROLES = []; // photos des produits : propriétaires seulement
const ORIGINS = ['https://gestion.saloumuniversservices-groupe.com', 'https://saloumuniversservices-groupe.com', 'https://tickets.saloumuniversservices-groupe.com'];
const SITE = 'https://saloumuniversservices-groupe.com';
const TYPES = ['image/jpeg', 'image/webp', 'image/png', 'model/gltf-binary', 'video/mp4', 'application/pdf']; // PDF : seulement les pièces jointes (pieces/)
const MAX = 25 * 1024 * 1024;
const PREFIX = /^(spins|photos|models|pieces)\/[A-Za-z0-9_-]{1,80}\/[A-Za-z0-9._\/-]{1,120}$/;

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
  const roles = /^photos\/rep-/.test(path || '') ? ROLES.concat(['atelier', 'ouvrier', 'comptable']) : /^photos\/p-/.test(path || '') ? ROLES.concat(['magasinier', 'direction', 'comptable']) : ROLES; /* photos des fiches produit (demande du propriétaire, 08/12/2026) */
  const r = await fetch('https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents/staff/' + encodeURIComponent(email), { headers: { Authorization: 'Bearer ' + tok } });
  if (!r.ok) return false;
  const f = (await r.json()).fields || {};
  const role = f.role && f.role.stringValue;
  /* Pièces jointes (factures en PDF, photos) des dépenses, versements et argent reçu (demande du propriétaire, 06/12/2026) :
     responsable agro, comptable, et le chef d'entreprise en lecture (Ablaye) ou avec l'agro. */
  if (/^pieces\//.test(path || '')) {
    if (f.active && f.active.booleanValue === false) return false;
    const P2 = ((f.perms && f.perms.arrayValue && f.perms.arrayValue.values) || []).map(v => v.stringValue);
    return ['agro', 'comptable'].includes(role) || (role === 'direction' && P2.some(p => ['lecture', 'agro', 'patron', 'comptable'].includes(p)));
  }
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
/* Vocaux et photos des clients : on en garde une copie pour toujours (l'identifiant de Meta s'éteint après 7 jours), pour les écouter et les voir dans le logiciel. */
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
/* Le texte d'un message reçu, quel que soit son genre (demande du propriétaire, 06/12/2026 : toutes les réponses des clients s'affichent dans Messages) :
   texte, légende d'une photo, vidéo ou document, touche de réponse rapide d'un modèle (« Oui », « OK »…), choix dans une liste, réaction, position, contact. */
function msgText(m) {
  const t = v => String(v || '').slice(0, 1000);
  if (m.text) return t(m.text.body);
  const md = m.image || m.video || m.document; if (md && (md.caption || md.filename)) return t(md.caption || md.filename);
  if (m.button) return t(m.button.text || m.button.payload);
  if (m.interactive) { const r = m.interactive.button_reply || m.interactive.list_reply || m.interactive.nfm_reply || {}; return t(r.title || r.body || r.description || 'Réponse'); }
  if (m.reaction) return m.reaction.emoji ? 'Réaction ' + m.reaction.emoji : 'Réaction retirée';
  if (m.location) { const l = m.location; return t('Position : ' + [l.name, l.address].filter(Boolean).join(', ') + (l.latitude != null ? ' (' + l.latitude + ', ' + l.longitude + ')' : '')); }
  if (m.contacts) return t('Contact : ' + m.contacts.map(c => [((c.name || {}).formatted_name), ((c.phones || [])[0] || {}).phone].filter(Boolean).join(' ')).join(' ; '));
  if (m.type === 'sticker') return 'Autocollant';
  if (m.type === 'order') return 'Commande envoyée depuis le catalogue';
  if (m.type === 'unsupported' || m.type === 'unknown') return 'Message que WhatsApp ne transmet pas';
  return undefined;
}
async function waHook(req, env, url, ctx) {
  const key = await hookKey(env);
  if (!env.WA_TOKEN || url.pathname !== '/wa/hook/' + key) return new Response('introuvable', { status: 404 });
  if (req.method === 'GET') return new Response(url.searchParams.get('hub.mode') === 'subscribe' ? (url.searchParams.get('hub.challenge') || '') : 'ok', { status: 200 });
  if (req.method !== 'POST') return new Response('ok');
  env.T0 = Date.now(); /* le travail lancé par ce message doit finir dans les 30 secondes (voir aiCall) */
  const body = await req.text(); if (body.length > 200000) return new Response('ok');
  // Signature de Meta (X-Hub-Signature-256) : prouve que le message vient vraiment de Meta.
  // Avec la clé secrète META_SECRET : on vérifie et on note le résultat ; avec META_STRICT = 1, un faux message est refusé.
  if (env.META_SECRET) {
    const sig = await metaSig(env.META_SECRET, body, req.headers.get('x-hub-signature-256') || '');
    if (ctx) ctx.waitUntil(sigNote(env, sig));
    if (!sig && env.META_STRICT === '1') return new Response('ok');
  }
  let j; try { j = JSON.parse(body); } catch (e) { return new Response('ok'); }
  const ev = [], evEau = [];
  (j.entry || []).forEach(e => (e.changes || []).forEach(c => {
    const v = c.value || {}, eauIn = !!(v.metadata && String(v.metadata.phone_number_id || '') === EAU_PID);
    (v.statuses || []).forEach(x => ev.push({ k: 'status', id: x.id, to: x.recipient_id, status: x.status, t: +x.timestamp || 0, err: (x.errors || []).map(y => ({ code: y.code, title: y.title, msg: y.message, det: y.error_data && y.error_data.details })) }));
    (v.messages || []).forEach(m => {
      /* Numéro de l'eau (76 260 07 92) : jamais dans Messages ni chez l'assistant (demande du propriétaire, 12/12/2026 : « personne, je réponds moi-même », « seulement dans Mon espace privé »). */
      if (eauIn) { evEau.push({ k: 'msg', id: m.id, from: String(m.from || ''), t: +m.timestamp || 0, type: m.type, text: String(msgText(m) || '').slice(0, 2000), name: (((v.contacts || [])[0] || {}).profile || {}).name || '', ctx: (m.context && m.context.id) || undefined }); return; }
      const md = m.audio || m.image || m.document || null, mid = md && /^[A-Za-z0-9_-]{4,80}$/.test(String(md.id || '')) ? String(md.id) : '';
      ev.push({ k: 'msg', id: m.id, from: m.from, t: +m.timestamp || 0, type: m.type, text: msgText(m), media: mid || undefined, name: (((v.contacts || [])[0] || {}).profile || {}).name || '' });
      if (mid && ctx) ctx.waitUntil(saveMedia(env, key, mid));
      if (ctx && m.from && ['text', 'audio', 'image', 'document', 'video', 'button', 'interactive'].indexOf(m.type) >= 0 && v.metadata && v.metadata.phone_number_id) ctx.waitUntil(aiLater(env, { id: m.id, from: String(m.from), type: m.type === 'button' || m.type === 'interactive' ? 'text' : m.type, text: m.text || m.button || m.interactive ? String(msgText(m) || '').slice(0, 1000) : ((m.image || m.document || {}).caption ? String((m.image || m.document).caption).slice(0, 500) : ''), name: (((v.contacts || [])[0] || {}).profile || {}).name || '', media: (m.image || m.document || m.audio || {}).id || '', mime: (m.image || m.document || m.audio || {}).mime_type || '', file: m.document ? String(m.document.filename || '').slice(0, 120) : '', ctx: (m.context && m.context.id) || '' }, String(v.metadata.phone_number_id)));
    });
    if (!v.statuses && !v.messages) ev.push({ k: String(c.field || 'autre'), v: JSON.stringify(v).slice(0, 600) });
  }));
  /* Les messages de Cheikh lui-même (pont avec son WhatsApp personnel) ne sont pas une discussion de client : seulement le pont les lit. */
  if (evEau.length) { const keep = evEau.filter(e => e.from !== EAU_BY);
    if (keep.length) await env.MEDIA.put('eau-log/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.json', JSON.stringify({ at: Date.now(), ev: keep }), { httpMetadata: { contentType: 'application/json' } });
    if (ctx) ctx.waitUntil(Promise.all([keep.length ? eauTell(env, keep) : null, eauBridge(env, evEau)]).catch(() => {})); }
  if (ev.length) await env.MEDIA.put('wa-log/' + key + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.json', JSON.stringify({ at: Date.now(), ev }), { httpMetadata: { contentType: 'application/json' } });
  return new Response('ok');
}
/* ---------- Rappel de rendez-vous, la veille (choix du propriétaire) ----------
   La veille, à partir de 17 h, chaque client qui a rendez-vous demain reçoit un rappel du numéro de l'entreprise (modèles déjà acceptés par Meta).
   Le rappel part toujours seul : jamais de relevé de compte avec. Un seul rappel par rendez-vous (remindSent), et rien pour un rendez-vous
   pris le jour même (le client vient de recevoir le message de rendez-vous). Réglage : wa.rdvVeille = false pour l'arrêter. */
async function rdvTick(env, force) {
  if (!env.GCP_SA || !env.WA_TOKEN) return { sent: 0 };
  const now = new Date(), h = now.getUTCHours(); if (!force && (h < 17 || h > 19)) return { sent: 0 };
  const tok = await saToken(env), W = waConf(await fsGet('settings/options', tok)); if (W.rdvVeille === false) return { sent: 0 };
  const phoneId = String(W.phoneId || env.WA_PHONE_ID || '').replace(/\D/g, ''); if (!/^\d{6,20}$/.test(phoneId)) return { sent: 0 };
  const today = now.toISOString().slice(0, 10), tom = new Date(now.getTime() + 864e5).toISOString().slice(0, 10);
  const apts = (await fsQuery(tok, 'appointments', ['date', 'time', 'status', 'clientName', 'phone', 'plate', 'items', 'motif', 'remindSent', 'createdAt', 'waSent'], ['date', tom]))
    /* Pas de rappel de la veille si le client a déjà reçu aujourd'hui la confirmation (rendez-vous pris ou modifié aujourd'hui) : le 06/12, M. DAF avait reçu les deux à 2 minutes d'écart. */
    .filter(a => (a.status || 'prevu') === 'prevu' && !a.remindSent && new Date(+a.createdAt || 0).toISOString().slice(0, 10) !== today && new Date(+a.waSent || 0).toISOString().slice(0, 10) !== today).slice(0, 30);
  const root = FS.replace('https://firestore.googleapis.com/v1/', ''), day = aiDay(Date.parse(tom + 'T12:00:00Z')); let sent = 0; const list = [];
  for (const a of apts) {
    const to = keyOfPhone(a.phone); if (!/^221\d{9}$/.test(to)) continue;
    const name = clean(a.clientName, 60) || 'cher client', when = 'demain ' + day + (a.time ? ' à ' + a.time : ''), what = clean('votre véhicule' + (a.plate ? ' ' + a.plate : '') + ((a.items || []).length ? ' (' + a.items.join(', ') + ')' : a.motif ? ' (' + a.motif + ')' : ''), 120), addr = AI_ADDR + '. Pour appeler : ' + contact(W.reply);
    list.push({ to, name, when, what }); if (force === 'voir') continue;
    let r, d, used = '';
    for (const tn of ['rdv_confirmation', 'rdv_accueil']) {
      r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: tn, language: { code: 'fr' }, components: [{ type: 'body', parameters: [name, when, what, addr].map(t => ({ type: 'text', text: t })) }] } }) });
      d = await r.json().catch(() => ({})); if (r.ok) { used = tn; break; }
    }
    if (!used) { await waNote(env, { k: 'out', to, text: fill(RDV_TEXT, [name, when, what, addr]), by: 'auto', tpl: 'rdv', fail: clean((d && d.error && (d.error.error_user_msg || d.error.message)) || 'refusé par Meta', 200), t: Math.floor(Date.now() / 1000) }); continue; }
    const rid = (d.messages && d.messages[0] && d.messages[0].id) || '';
    await fetch(FS + ':commit', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: [{ update: { name: root + '/appointments/' + a.id, fields: { remindSent: toFs(Date.now()), remindId: toFs(rid) } }, updateMask: { fieldPaths: ['remindSent', 'remindId'] }, currentDocument: { exists: true } }] }) });
    await waNote(env, { k: 'out', id: rid, to, text: fill(used === 'rdv_confirmation' ? RDV2_TEXT : RDV_TEXT, [name, when, what, addr]), by: 'auto', tpl: 'rdv', t: Math.floor(Date.now() / 1000) });
    sent++;
  }
  return { sent, list };
}
/* Deuxième texte, plus court : envoyé à Meta en plus du premier. Le premier des deux qui est accepté sert. */
const RDV2_TEXT = 'Bonjour {{1}},\nNous vous confirmons votre rendez-vous à l\'atelier {{2}}, pour {{3}}.\nNous serons prêts à vous recevoir.\nAdresse : {{4}}.\nEn cas d\'empêchement, écrivez-nous ici et nous trouverons un autre moment.\nMerci pour votre confiance.';
const RDV_NAMES = ['rdv_accueil', 'rdv_confirmation'];
/* Rendez-vous confirmé par un modèle accepté par Meta : marche même si le client n'a pas écrit depuis 24 heures (utilisé par l'assistant). */
async function rdvTpl(env, phoneId, to, name, when, what) {
  phoneId = String(phoneId || env.WA_PHONE_ID || '').replace(/\D/g, ''); to = String(to || '').replace(/\D/g, ''); if (!env.WA_TOKEN || !phoneId || !/^221\d{9}$/.test(to)) return false;
  const addr = AI_ADDR + '. Pour appeler : ' + contact(''), P = [String(name || 'cher client').slice(0, 60), String(when).slice(0, 60), String(what).slice(0, 120), addr];
  for (const tn of RDV_NAMES) {
    const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: tn, language: { code: 'fr' }, components: [{ type: 'body', parameters: P.map(t => ({ type: 'text', text: t })) }] } }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok) { const rid = (d.messages && d.messages[0] && d.messages[0].id) || ''; if (rid) await waNote(env, { k: 'out', id: rid, to, text: fill(tn === 'rdv_confirmation' ? RDV2_TEXT : RDV_TEXT, P), by: 'assistant', tpl: 'rdv', t: Math.floor(Date.now() / 1000) }); return true; }
  }
  return false;
}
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
// Tous les messages sont gardés (demande du propriétaire, 04/12/2026 : plus rien n'est effacé après 30 jours).
// Chaque message arrive dans son petit fichier ; après un jour, il est rangé dans le fichier de son mois (wa-arch/<clé>/AAAA-MM.json),
// puis le petit fichier est retiré (son contenu est déjà dans le mois). Les vocaux et photos sont gardés aussi.
async function waArchive(env, key, objs) {
  const old = objs.filter(o => Date.now() - new Date(o.uploaded).getTime() > 30 * 60e3).slice(-300); if (!old.length) return; /* rangés par mois après 30 minutes (avant : 1 jour), les plus anciens d'abord : le journal reste court et rien n'est oublié */
  const by = {};
  for (let i = 0; i < old.length; i += 25) {
    const part = await Promise.all(old.slice(i, i + 25).map(o => env.MEDIA.get(o.key).then(x => x ? x.text() : '').then(t => ({ o, t })).catch(() => ({ o, t: null }))));
    part.forEach(({ o, t }) => { if (t === null) return; let it = null; try { it = JSON.parse(t); } catch (e) {} const m = new Date((it && it.at) || new Date(o.uploaded).getTime()).toISOString().slice(0, 7); (by[m] = by[m] || { items: [], keys: [] }); if (it) by[m].items.push(it); by[m].keys.push(o.key); });
  }
  for (const m of Object.keys(by)) {
    const ak = 'wa-arch/' + key + '/' + m + '.json'; let arch = [];
    try { const a0 = await env.MEDIA.get(ak); if (a0) arch = JSON.parse(await a0.text()); } catch (e) { continue; } // archive illisible : on ne touche à rien
    arch = arch.concat(by[m].items).sort((x, y) => (+x.at || 0) - (+y.at || 0));
    await env.MEDIA.put(ak, JSON.stringify(arch), { httpMetadata: { contentType: 'application/json' } });
    const chk = await env.MEDIA.head(ak); if (chk) await env.MEDIA.delete(by[m].keys); // retiré seulement si le mois est bien écrit
  }
}
/* Toute la liste d'un dossier du stockage, page par page : R2 rend parfois moins de 1000 lignes par page (« truncated » + « cursor »).
   Avant, seule la 1re page était lue : le journal des messages s'arrêtait le 05/12/2026 à 10 h 07 (signalé par le propriétaire le 06/12). */
async function r2All(env, prefix, max = 30000) {
  const out = []; let cursor;
  do { const l = await env.MEDIA.list({ prefix, limit: 1000, cursor }); out.push(...l.objects); cursor = l.truncated ? l.cursor : undefined; } while (cursor && out.length < max);
  return out;
}
async function waLog(env) {
  const key = await hookKey(env), prefix = 'wa-log/' + key + '/';
  const objs = (await r2All(env, prefix)).sort((x, y) => (x.key < y.key ? 1 : -1));
  try { await waArchive(env, key, objs); } catch (e) {}
  const items = [], pick = (await r2All(env, prefix)).sort((x, y) => (x.key < y.key ? 1 : -1)).slice(0, 450);
  for (let i = 0; i < pick.length; i += 25) {
    const part = await Promise.all(pick.slice(i, i + 25).map(o => env.MEDIA.get(o.key).then(x => x ? x.text() : '').catch(() => '')));
    part.forEach(t => { if (t) { try { items.push(JSON.parse(t)); } catch (e) {} } });
  }
  /* Les mois rangés : tous, du plus ancien au plus récent. */
  try { const al = await r2All(env, 'wa-arch/' + key + '/'); for (const o of al) { try { const x = await env.MEDIA.get(o.key); if (x) JSON.parse(await x.text()).forEach(it => items.push(it)); } catch (e) {} } } catch (e) {}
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
  /* Tout message parti (ou essayé) a sa ligne dans la page Messages, même sans numéro de Meta (envoi refusé) : demande du propriétaire, 06/12/2026. */
  if (ev && ev.k === 'out' && !ev.id) ev.id = 'x-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
  try { await env.MEDIA.put('wa-log/' + (await hookKey(env)) + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.json', JSON.stringify({ at: Date.now(), ev: [ev] }), { httpMetadata: { contentType: 'application/json' } }); } catch (e) {}
}
/* ---------- Coffre privé dans le stockage R2 ----------
   Le stockage sert les photos au public (medias.saloumuniversservices-groupe.com). Tout ce qui est privé (discussions, tâches, abonnés,
   journaux WhatsApp, vocaux et photos des clients) est rangé sous un dossier au nom secret, impossible à deviner, dérivé d'une clé secrète.
   Seuls « spins/ », « photos/ » et « models/ » restent à leur place publique. */
const PRIV = /^(ai|wa-log|wa-arch|wa-media|wa-auto|push)\//;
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
/* Saloum Agro : les numéros à appeler sont ceux de Cheikh et d'Elhadji (demande du propriétaire, 12/12/2026). */
const AGRO_CONTACTS = [['Cheikh MBOW', '77 728 16 99'], ['Elhadji MBOW', '77 592 91 99']], AGRO_CONTACT = 'Cheikh MBOW 77 728 16 99 ou Elhadji MBOW 77 592 91 99';
const contact = v =>clean(String(v || '').replace(/[^\dA-Za-zÀ-ÿ ,.'-]/g, ' '), 80) || CONTACT;
/* Le rappel est signé au nom de la société de la facture (demande du propriétaire, 04/12/2026) :
   « Saloum Automobile » pour ses factures, « Saloum Univers Services Groupe » pour les siennes. Un client qui doit aux deux reçoit un rappel par société,
   chacun avec son montant et sa signature. Tant que Meta n'a pas validé les deux modèles signés, l'ancien modèle part (sans signature) : aucun rappel n'est perdu. */
const REM_TPL = { SA: 'rappel_solde_sa', SUNUS: 'rappel_solde_sunus' }, REM_SIGN = { SA: 'Saloum Automobile', SUNUS: 'Saloum Univers Services Groupe' };
async function remTpl(env, phoneId, to, tname, name, amount, reply) {
  const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', {
    method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: tname, language: { code: 'fr' },
      components: [{ type: 'body', parameters: [{ type: 'text', text: name }, { type: 'text', text: fmtF(amount) }, { type: 'text', text: reply }] }] } })
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, error: (d.error && (d.error.error_user_msg || d.error.message)) || 'whatsapp ' + r.status, code: d.error && d.error.code };
  return { ok: true, id: (d.messages && d.messages[0] && d.messages[0].id) || '' };
}
/* Ce que le client doit à chaque société (paiements et avoirs déduits, comme partout). */
async function dueByCo(env, key) {
  const tok = await saToken(env), keys = [key].concat(await alsoKeys(env, key)), q = (c, f) => Promise.all(keys.map(k => fsQuery(tok, c, f, ['clientKey', k]).catch(() => []))).then(a => [].concat.apply([], a));
  const [sal, pay, ret] = await Promise.all([q('sales', ['total', 'pay', 'status', 'company']), q('payments', ['saleId', 'amount']), q('returns', ['saleId', 'amount', 'refundMode'])]);
  const paid = {}, back = {}, out = {}; pay.forEach(p => { paid[p.saleId] = (paid[p.saleId] || 0) + (+p.amount || 0); }); ret.forEach(x => { if (x.refundMode === 'avoir') back[x.saleId] = (back[x.saleId] || 0) + (+x.amount || 0); });
  sal.forEach(s => { if (s.pay !== 'credit' || s.status === 'annulee') return; const l = Math.max(0, (+s.total || 0) - (paid[s.id] || 0) - (back[s.id] || 0)); if (l > 0) { const k = s.company === 'SUNUS' ? 'SUNUS' : 'SA'; out[k] = (out[k] || 0) + l; } });
  return out;
}
/* Jamais de rappel à un client qui vient de payer (demande du propriétaire, 09/12/2026 : « ça ne doit jamais arriver pour une entreprise qui aspire à être sérieuse »).
   Avant CHAQUE rappel (automatique, à la main, par l'assistant), on bloque si : un paiement de ce client a été noté ces 7 derniers jours ;
   un « J'ai reçu de l'argent » (Ablaye, Cheikh…) attend encore la confirmation de Mandiaye ; ou le client a écrit qu'il a payé ces 7 derniers jours.
   Dans le doute (lecture impossible), on ne relance pas. */
async function payGuard(env, to) {
  try {
    const tok = await saToken(env), keys = [to, to + '-e', to + '-p'].concat(await alsoKeys(env, to)), t9 = String(to).slice(-9), since = Date.now() - 7 * 864e5;
    const pays = [].concat.apply([], await Promise.all(keys.map(k => fsQuery(tok, 'payments', ['amount', 'at', 'clientKey'], ['clientKey', k]).catch(() => { throw new Error('lecture'); }))));
    const p = pays.filter(x => +x.at > since); if (p.length) return 'paiement de ' + fmtF(p.reduce((t, x) => t + (+x.amount || 0), 0)) + ' F noté ces 7 derniers jours';
    const ech = await fsQuery(tok, 'echanges', ['k', 'clientKey', 'client', 'amount', 'vers'], ['status', 'ouvert']);
    const e = ech.filter(x => x.k === 'argent' && !x.vers && (keys.indexOf(x.clientKey) >= 0 || (x.client && String(x.client.phone || '').replace(/\D/g, '').slice(-9) === t9)));
    if (e.length) return 'paiement de ' + fmtF(e[0].amount) + ' F signalé, en attente de la confirmation de Mandiaye';
    try { const conv = await aiConv(env, to), RX = /(j'?ai (d[eé]j[aà] )?(pay[eé]|r[eé]gl[eé]|sold[eé]|vers[eé]|envoy[eé])|d[eé]j[aà] (pay[eé]|r[eé]gl[eé])|c'?est pay[eé]|par wave|sur wave|fey naa|fay naa|feyy naa|yonnee naa)/i; if ((conv.msgs || []).some(m => m.r === 'client' && +m.t > since && RX.test(String(m.text || '')))) return 'le client a écrit qu\'il a payé (à vérifier)'; } catch (e2) {}
    return '';
  } catch (e) { return 'vérification des paiements impossible, rappel retenu par prudence'; }
}
async function sendReminder(env, phoneId, to, name, amount, reply, by, byCo) {
  const guard = await payGuard(env, to); if (guard) return { ok: false, skip: true, error: 'Pas de rappel : ' + guard };
  let parts = byCo || null;
  if (!parts) { try { const d = await dueByCo(env, to), ks = Object.keys(d); parts = ks.length === 1 ? { [ks[0]]: amount } : ks.length === 2 && Math.abs(d.SA + d.SUNUS - amount) < 2 ? d : null; } catch (e) { parts = null; } }
  const list = parts ? ['SA', 'SUNUS'].filter(k => +parts[k] > 0).map(k => [k, Math.round(+parts[k])]) : [];
  if (!list.length) list.push(['', Math.round(amount)]);
  let first = null, fail = null;
  for (const [co, amt] of list) {
    let x = co ? await remTpl(env, phoneId, to, REM_TPL[co], name, amt, reply) : { ok: false, code: 132001 }, signed = !!(co && x.ok);
    if (!x.ok && (+x.code === 132001 || +x.code === 132000 || +x.code === 132015 || /template/i.test(String(x.error || '')))) x = await remTpl(env, phoneId, to, env.WA_TEMPLATE || 'rappel_solde', name, amt, reply);
    if (!x.ok) { fail = fail || x; await waNote(env, { k: 'out', to, text: fill(REM_TEXT, [name, fmtF(amt), reply]), by: by || 'auto', tpl: 'rappel', fail: clean(x.error || 'refusé par Meta', 200), t: Math.floor(Date.now() / 1000) }); continue; }
    await waNote(env, { k: 'out', id: x.id, to, text: fill(REM_TEXT, [name, fmtF(amt), reply]) + (signed ? '\n' + REM_SIGN[co] : ''), by: by || 'auto', tpl: 'rappel', t: Math.floor(Date.now() / 1000) });
    first = first || x;
  }
  return first ? { ok: true, id: first.id, parts: list.length } : fail || { ok: false, error: 'rien envoyé' };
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
/* Lecture avec « IN » : les fiches dont le champ vaut une de ces valeurs (texte, 30 au plus). */
async function fsQueryIn(tok, coll, fields, field, values) {
  const q = { from: [{ collectionId: coll }], select: { fields: fields.map(f => ({ fieldPath: f })) }, where: { fieldFilter: { field: { fieldPath: field }, op: 'IN', value: { arrayValue: { values: values.slice(0, 30).map(v => ({ stringValue: String(v) })) } } } } };
  const r = await fetch(FS + ':runQuery', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ structuredQuery: q }) });
  if (!r.ok) throw new Error('lecture ' + coll + ' ' + r.status);
  return (await r.json()).filter(x => x.document).map(x => { const o = { id: x.document.name.split('/').pop() }; Object.keys(x.document.fields || {}).forEach(k => { o[k] = fsVal(x.document.fields[k]); }); return o; });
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
/* ---------- Relevé de compte en PDF, fabriqué par le relais (sans le logiciel ouvert) ----------
   Même format A4 que les factures et que le relevé du logiciel (js/docs.js : base(), statement(), openBlock(), finish()) :
   logo, bandeau de chaque facture, chaque article, chaque paiement, le reste par facture, le total, la publicité et le pied de page.
   Le plan gratuit du relais donne très peu de calcul par passage : ce petit fabricant de PDF est fait pour aller vite. */
const RCOS = {
  SA: { name: 'SALOUM AUTOMOBILE', address: 'Cité Keur Gorgui, en face ANASER, Dakar', contacts: [['Mandiaye MBOW', '77 948 36 90'], ['Abdoulaye MBOW', '77 537 40 30']], email: 'saloumautomobilesn@gmail.com', ninea: '008150584 1C1', rccm: 'SN.DKR.2020.A.26454', bank: 'BANK OF AFRICA SÉNÉGAL · SN100 01025 003283590004 93', color: [214, 50, 44], logo: 'SA', file: 'Saloum-Automobile' },
  SUNUS: { name: 'SALOUM UNIVERS SERVICES GROUPE SARL', address: 'PAU4 Villa N°186, Dakar', contacts: [['Contact', '77 234 68 78'], ['Contact', '70 897 24 26']], email: 'sunsgroupesarl@gmail.com', ninea: '012911922', rccm: 'SN.DKR.2026.B.10704', bank: 'CBAO SÉNÉGAL · SN08SN0 120122803621706940197', color: [19, 93, 14], logo: 'SUNUS', file: 'Saloum-Univers-Services-Groupe' }
};
const PDF_SITE = 'saloumuniversservices-groupe.com', PDF_SHOP = 'https://' + PDF_SITE + '/boutique-auto.html', PDF_WA = '76 628 96 24';
/* Formats de date préparés une seule fois (les fabriquer coûte du temps de calcul). */
const PDF_FMT = { long: new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Africa/Dakar' }), short: new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Africa/Dakar' }), iso: new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }) };
const PDF_BIN = {};
const PAYL = { especes: 'espèces', wave: 'Wave', om: 'Orange Money', credit: 'crédit', virement: 'virement', cheque: 'chèque', echange: 'échange' };
/* Largeurs des lettres Helvetica (normal et gras), pour aligner à droite et couper les lignes comme jsPDF. */
const HW = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const HB = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
function pdfDoc(PW = 210, PH = 297) { /* format en mm : A4 par défaut ; 80 mm de large pour les tickets */
  const k = 72 / 25.4, pages = [], imgs = {};
  let P = null, font = { f: 'F1', s: 10, c: [0, 0, 0] };
  const clean = t => String(t == null ? '' : t).replace(/\s*↩/g, ' (retour)').replace(/[  ]/g, ' ').replace(/[‘’]/g, "'").replace(/[–—]/g, '-');
  const cw = ch => { const c = ch.charCodeAt(0), T = font.f === 'F2' ? HB : HW; if (c >= 32 && c <= 126) return T[c - 32]; if (ch === '·') return 278; if (ch === '×') return 584; if (ch === '°') return 400; const b = ch.normalize('NFD')[0]; const cb = b.charCodeAt(0); return cb >= 32 && cb <= 126 ? T[cb - 32] : 556; };
  const D = {
    k, pages,
    addPage() { P = []; pages.push(P); },
    setPage(i) { P = pages[i]; },
    rgb: c => (c[0] / 255).toFixed(3) + ' ' + (c[1] / 255).toFixed(3) + ' ' + (c[2] / 255).toFixed(3),
    font(st, sz, c) { font = { f: st === 'bold' ? 'F2' : st === 'italic' ? 'F3' : 'F1', s: sz, c: c || [22, 22, 24] }; },
    width(t) { return clean(t).split('').reduce((w, ch) => w + cw(ch), 0) * font.s / 1000 / k; },
    split(t, w) { const out = []; let line = ''; clean(t).split(' ').forEach(word => { const tr = line ? line + ' ' + word : word; if (line && D.width(tr) > w) { out.push(line); line = word; } else line = tr; }); out.push(line); return out; },
    text(t, x, y, o) {
      const L = Array.isArray(t) ? t : [t], al = (o && o.align) || 'left';
      L.forEach((s, i) => { s = clean(s); const w = D.width(s), xx = al === 'right' ? x - w : al === 'center' ? x - w / 2 : x, yy = y + i * font.s * 1.15 / k;
        const e = s.replace(/[^\x20-\xff]/g, '?').replace(/[\\()]/g, m => '\\' + m);
        P.push('BT /' + font.f + ' ' + font.s + ' Tf ' + D.rgb(font.c) + ' rg ' + (xx * k).toFixed(2) + ' ' + ((PH - yy) * k).toFixed(2) + ' Td (' + e + ') Tj ET'); });
    },
    rect(x, y, w, h, fill, stroke, lw) { P.push((fill ? D.rgb(fill) + ' rg ' : '') + (stroke ? D.rgb(stroke) + ' RG ' + ((lw || 0.3) * k).toFixed(2) + ' w ' : '') + (x * k).toFixed(2) + ' ' + ((PH - y - h) * k).toFixed(2) + ' ' + (w * k).toFixed(2) + ' ' + (h * k).toFixed(2) + ' re ' + (fill && stroke ? 'B' : fill ? 'f' : 'S')); },
    rrect(x, y, w, h, r, fill, stroke, lw) {
      const c = r * 0.5523, X = v => (v * k).toFixed(2), Y = v => ((PH - v) * k).toFixed(2);
      P.push((fill ? D.rgb(fill) + ' rg ' : '') + (stroke ? D.rgb(stroke) + ' RG ' + ((lw || 0.3) * k).toFixed(2) + ' w ' : '') +
        X(x + r) + ' ' + Y(y) + ' m ' + X(x + w - r) + ' ' + Y(y) + ' l ' + X(x + w - r + c) + ' ' + Y(y) + ' ' + X(x + w) + ' ' + Y(y + r - c) + ' ' + X(x + w) + ' ' + Y(y + r) + ' c ' +
        X(x + w) + ' ' + Y(y + h - r) + ' l ' + X(x + w) + ' ' + Y(y + h - r + c) + ' ' + X(x + w - r + c) + ' ' + Y(y + h) + ' ' + X(x + w - r) + ' ' + Y(y + h) + ' c ' +
        X(x + r) + ' ' + Y(y + h) + ' l ' + X(x + r - c) + ' ' + Y(y + h) + ' ' + X(x) + ' ' + Y(y + h - r + c) + ' ' + X(x) + ' ' + Y(y + h - r) + ' c ' +
        X(x) + ' ' + Y(y + r) + ' l ' + X(x) + ' ' + Y(y + r - c) + ' ' + X(x + r - c) + ' ' + Y(y) + ' ' + X(x + r) + ' ' + Y(y) + ' c h ' + (fill && stroke ? 'B' : fill ? 'f' : 'S'));
    },
    line(x1, y1, x2, y2, c, lw) { P.push(D.rgb(c) + ' RG ' + (lw * k).toFixed(2) + ' w ' + (x1 * k).toFixed(2) + ' ' + ((PH - y1) * k).toFixed(2) + ' m ' + (x2 * k).toFixed(2) + ' ' + ((PH - y2) * k).toFixed(2) + ' l S'); },
    image(name, b64, pw, ph, x, y, w, h) { imgs[name] = { b64, pw, ph }; P.push('q ' + (w * k).toFixed(2) + ' 0 0 ' + (h * k).toFixed(2) + ' ' + (x * k).toFixed(2) + ' ' + ((PH - y - h) * k).toFixed(2) + ' cm /' + name + ' Do Q'); },
    output() {
      const objs = [], add = o => { objs.push(o); return objs.length; };
      add('<< /Type /Catalog /Pages 2 0 R >>'); add('');
      add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
      add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
      add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>');
      const xo = Object.keys(imgs).map(n => { const I = imgs[n], bin = PDF_BIN[n] || (PDF_BIN[n] = atob(I.b64)); return n + ' ' + add('<< /Type /XObject /Subtype /Image /Width ' + I.pw + ' /Height ' + I.ph + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + bin.length + ' >>\nstream\n' + bin + '\nendstream') + ' 0 R'; }).map(s => '/' + s).join(' ');
      const kids = pages.map(ops => { const str = ops.join('\n'); const c = add('<< /Length ' + str.length + ' >>\nstream\n' + str + '\nendstream');
        return add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + (PW * k).toFixed(2) + ' ' + (PH * k).toFixed(2) + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> /XObject << ' + xo + ' >> >> /Contents ' + c + ' 0 R >>'); });
      objs[1] = '<< /Type /Pages /Kids [' + kids.map(n => n + ' 0 R').join(' ') + '] /Count ' + kids.length + ' >>';
      let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const off = [];
      objs.forEach((o, i) => { off.push(out.length); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
      const x = out.length; out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + off.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + x + '\n%%EOF';
      const b = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) b[i] = out.charCodeAt(i) & 255; return b;
    }
  };
  D.addPage(); return D;
}
/* Les factures pas encore payées d'un client, avec leur détail : même calcul que buildOpen() dans js/docs.js. */
function buildOpenW(sales, pays, rets, info) {
  const out = [], fmt = n => fmtF(n), now = Date.now();
  sales.forEach(s => {
    if (s.pay !== 'credit' || s.status === 'annulee') return;
    const mp = pays.filter(p => p.saleId === s.id).sort((x, y) => (+x.at || 0) - (+y.at || 0));
    const av = rets.filter(x => x.saleId === s.id && x.refundMode === 'avoir').reduce((t, x) => t + (+x.amount || 0), 0);
    const left = Math.max(0, (+s.total || 0) - mp.reduce((t, p) => t + (+p.amount || 0), 0) - av); if (!(left > 0)) return;
    const d = s.oldAt ? new Date(s.oldAt) : new Date(+s.at || now), od = s.legacy && info.oldDet && info.oldDet[s.no];
    let lines;
    if (od) {
      lines = od.map(i => [i.n, String(i.q || '').replace(/\s+Par défaut$/i, '') + ' × ' + fmt(i.p), +i.t || 0]);
      const diff = Math.round((+s.oldTotal || +s.total) - od.reduce((t, i) => t + (+i.t || 0), 0)); if (diff) lines.push([diff < 0 ? 'Remise sur la facture' : 'Frais sur la facture', '', diff]);
    } else lines = (s.items || []).map(i => [i.name + (i.ref ? ' · ' + i.ref : ''), (+i.qty === Math.round(+i.qty) ? fmt(i.qty) : String(Math.round(+i.qty * 1000) / 1000).replace('.', ',')) + ' × ' + fmt(i.price), Math.round(i.qty * i.price)]);
    if (!od && +s.discount > 0) lines.push(['Remise sur la facture', '', -Math.round(+s.discount)]);
    const pl = mp.map(p => [new Date(+p.at || now), PAYL[p.mode] || p.mode || '', +p.amount || 0]); if (av) pl.push([new Date(), 'avoir', av]);
    out.push({ company: s.company === 'SUNUS' ? 'SUNUS' : 'SA', no: s.no, date: d, days: Math.floor((now - d) / 864e5), legacy: !!s.legacy && !od, lines, total: s.legacy ? (+s.oldTotal || +s.total) : +s.total, paidBefore: s.legacy ? (+s.oldPaid || 0) : 0, pays: pl, left });
  });
  return out.sort((x, y) => x.date - y.date);
}
/* Le relevé d'une société pour un client : la copie fidèle de statement() de js/docs.js. */
function pdfStatement(co, client, items, pay) {
  const CO = RCOS[co] || RCOS.SA, ACC = CO.color, INK = [22, 22, 24], MID = [95, 98, 104], SOFT = [246, 246, 247], LINE = [226, 227, 230], GREEN = [22, 128, 61], WHITE = [255, 255, 255], RED = [200, 16, 30];
  const LONG = d => PDF_FMT.long.format(d), SHORT = d => PDF_FMT.short.format(d);
  const doc = pdfDoc(), L = 14, R = 196, W = 182, F = n => fmtF(Math.round(n || 0)) + ' F', g = { y: 0 };
  const band = () => { doc.rect(0, 0, 210, 4, ACC); doc.rect(0, 4, 210, 1.2, INK); };
  const room = h => { if (g.y + h > 268) { doc.addPage(); band(); g.y = 18; } };
  /* Chaque article marqué « Payé » ou « Impayé » : même règle que g.payMarks dans js/docs.js. */
  const payMarks = (rows, paid, total) => {
    if (!(total > 0)) return rows.map(() => null);
    const pos = rows.reduce((t, x) => t + (x[2] > 0 ? x[2] : 0), 0), net = rows.reduce((t, x) => t + (x[2] || 0), 0), left = Math.max(0, total - (paid || 0));
    let pool = Math.max(0, Math.round(pos - left * (net > 0 ? net : total) / total));
    return rows.map(x => { if (!(x[2] > 0)) return null; if (pool >= x[2] - 0.5) { pool -= x[2]; return ['Payé', GREEN]; } if (pool > 0) { const m = ['Payé ' + F(pool) + ' · reste ' + F(x[2] - pool), [196, 90, 15]]; pool = 0; return m; } return ['Impayé', ACC]; });
  };
  const open = items.filter(x => x.left > 0), totalLeft = open.reduce((t, x) => t + x.left, 0);
  const ref = 'Relevé ' + PDF_FMT.iso.format(new Date()).replace(/-/g, '');
  // En-tête
  band(); let y = 14;
  /* En-tête compact, comme dans js/docs.js (04/12/2026) : même contenu, moins haut. */
  const lg = PDF_LOGO[CO.logo]; if (lg) { let lw = 46, lh = lw * lg.h / lg.w; if (lh > 17) { lh = 17; lw = lh * lg.w / lg.h; } doc.image('Im' + CO.logo, lg.d, lg.w, lg.h, L, y - 4, lw, lh); }
  doc.font('bold', 8.5, ACC); doc.text(PDF_SITE, L, y + 17.5);
  doc.font('bold', 17, ACC); doc.text('RELEVÉ DE CRÉANCES', R, y + 4, { align: 'right' });
  doc.font('normal', 8.5, MID); doc.text('au ' + LONG(new Date()), R, y + 10, { align: 'right' });
  const bt = open.length ? open.length + ' facture' + (open.length > 1 ? 's' : '') + ' à payer' : 'À JOUR';
  doc.font('bold', 8, WHITE); const bw0 = doc.width(bt) + 8; doc.rrect(R - bw0, y + 12.5, bw0, 6.2, 3.1, open.length ? ACC : GREEN); doc.text(bt, R - bw0 / 2, y + 16.8, { align: 'center' });
  // Client
  const ch = client.phone ? 23 : 20; g.y = 38; doc.rrect(L, g.y, W, ch, 2.5, SOFT, LINE, 0.3); doc.rect(L, g.y + 4, 1.2, 9, ACC);
  doc.font('bold', 7.5, MID); doc.text('CLIENT', L + 5, g.y + 7);
  let yy = g.y + 13.5; doc.font('bold', 11.5, INK); doc.text(doc.split(client.name || 'Client', W - 10)[0], L + 5, yy); yy += 5.6;
  if (client.phone) { doc.font('normal', 9, MID); doc.text('Tél. ' + client.phone, L + 5, yy); }
  g.y += ch + 6;
  if (!open.length) { doc.font('bold', 13, GREEN); doc.text('Aucun reste à payer. Merci de votre confiance !', L, g.y); g.y += 10; }
  else {
    const cQ = 140, cM = R - 3;
    open.forEach(x => {
      const need = 18 + (x.lines.length || 1) * 6 + (x.pays.length + (x.paidBefore ? 1 : 0)) * 5 + 14; room(Math.min(need, 34));
      doc.rrect(L, g.y - 5.5, W, 9, 1.5, INK); doc.font('bold', 9, WHITE); doc.text((x.pret ? 'Prêt ' : 'Facture ') + x.no + '  ·  ' + SHORT(x.date), L + 4, g.y);
      const dl = x.days <= 0 ? "aujourd'hui" : x.days === 1 ? '1 jour' : x.days + ' jours';
      doc.font('bold', 8, WHITE); const bw = doc.width(dl) + 7; doc.rrect(R - bw - 2, g.y - 4, bw, 6, 3, x.days > 30 ? ACC : [110, 112, 118]); doc.text(dl, R - 2 - bw / 2, g.y, { align: 'center' });
      g.y += 8;
      if (x.legacy) { doc.font('italic', 9, MID); doc.text('Aucun article enregistré pour cette facture', L + 4, g.y); g.y += 6; }
      else { const pm = payMarks(x.lines, x.total - x.left, x.total); x.lines.forEach((l, k2) => {
        doc.font('normal', 9.3, INK); const ls = doc.split(l[0], cQ - L - 40), h = ls.length * 4.3 + 2 + (pm[k2] ? 3.4 : 0);
        room(h); if (k2 % 2 === 0) doc.rect(L, g.y - 4.2, W, h, SOFT);
        doc.font('normal', 9.3, INK); doc.text(ls, L + 4, g.y); doc.font('normal', 8.8, MID); doc.text(l[1] || '', cQ, g.y, { align: 'right' }); doc.font('normal', 9.3, INK); doc.text((l[2] < 0 ? '- ' : '') + F(Math.abs(l[2])), cM, g.y, { align: 'right' });
        if (pm[k2]) { doc.font('bold', 7.6, pm[k2][1]); doc.text(pm[k2][0], cM, g.y + ls.length * 4.3 - 0.4, { align: 'right' }); }
        g.y += h;
      }); }
      room(12 + (x.pays.length + (x.paidBefore ? 1 : 0)) * 5);
      doc.line(L, g.y - 1.5, R, g.y - 1.5, LINE, 0.3); g.y += 3;
      doc.font('normal', 9.3, MID); doc.text(x.pret ? 'Montant prêté' : 'Total de la facture', L + 4, g.y); doc.font('bold', 9.8, INK); doc.text(F(x.total), cM, g.y, { align: 'right' }); g.y += 4.5;
      doc.font('normal', 9, GREEN);
      if (x.paidBefore) { doc.text('Déjà payé', L + 4, g.y); doc.text('- ' + F(x.paidBefore), cM, g.y, { align: 'right' }); g.y += 4.5; }
      x.pays.forEach(p => { doc.text('Payé le ' + SHORT(p[0]) + (p[1] ? ' · ' + p[1] : ''), L + 4, g.y); doc.text('- ' + F(p[2]), cM, g.y, { align: 'right' }); g.y += 4.5; });
      doc.rect(L, g.y - 4, W, 7, ACC.map(c => Math.round(255 - (255 - c) * 0.1)));
      doc.font('bold', 9.8, ACC); doc.text(x.pret ? 'Reste sur ce prêt' : 'Reste sur cette facture', L + 4, g.y + 0.6); doc.text(F(x.left), cM, g.y + 0.6, { align: 'right' });
      g.y += 8.5;
    });
    // Récapitulatif
    const totalInv = open.reduce((t, x) => t + x.total, 0), paidSum = totalInv - totalLeft;
    const ag = [[0, 30, 'Moins de 30 jours'], [31, 90, '1 à 3 mois'], [91, 99999, 'Plus de 3 mois']].map(b => [b[2], open.filter(x => x.days >= b[0] && x.days <= b[1]).reduce((t, x) => t + x.left, 0)]).filter(b => b[1] > 0);
    room(44); const y0 = g.y, bx = 112, bwr = R - bx;
    doc.rrect(bx, y0, bwr, 14, 2.5, SOFT, LINE, 0.3);
    doc.font('normal', 9.3, MID); doc.text('Total des factures', bx + 5, y0 + 6); doc.font('bold', 9.8, INK); doc.text(F(totalInv), R - 5, y0 + 6, { align: 'right' });
    doc.font('normal', 9.3, GREEN); doc.text('Déjà payé', bx + 5, y0 + 11); doc.text('- ' + F(paidSum), R - 5, y0 + 11, { align: 'right' });
    doc.rrect(bx, y0 + 17, bwr, 12, 2.5, ACC);
    doc.font('bold', 10.5, WHITE); doc.text('Total à payer aujourd\'hui', bx + 5, y0 + 24.6); doc.font('bold', 13, WHITE); doc.text(F(totalLeft), R - 5, y0 + 24.8, { align: 'right' });
    doc.font('bold', 12, INK); doc.text('Merci de votre confiance !', L, y0 + 6);
    doc.font('normal', 8.8, MID); doc.text(doc.split('Ce relevé reprend vos factures pas encore réglées à ce jour.', bx - L - 10), L, y0 + 12);
    let ya = y0 + 12 + 2 * 3.8 + 3;
    if (ag.length > 1) ag.forEach(b => { doc.font('normal', 8.4, MID); doc.text(b[0], L, ya); doc.font('bold', 8.6, INK); doc.text(F(b[1]), bx - 12, ya, { align: 'right' }); ya += 4.4; });
    const w = (pay && pay.wave) || '77 948 36 90', o = pay && pay.om;
    const pt = 'Paiement en espèces, ou à distance par Wave' + (o && o !== w ? ' au ' + w + ' ou Orange Money au ' + o : ' ou Orange Money au ' + w) + ', avec votre nom en motif. Pour toute question : ' + CO.contacts.map(c => c[0] + ' ' + c[1]).join(' ou ') + '. Sur WhatsApp : ' + PDF_WA + '.';
    doc.font('normal', 8.8, MID); const pl = doc.split(pt, W); g.y = Math.max(y0 + 33, ya + 1); doc.text(pl, L, g.y); g.y += pl.length * 3.9 + 1;
  }
  // Publicité, comme sur les factures (seulement s'il reste de la place)
  const py = 248;
  if (g.y <= 247.5) {
    doc.rrect(L, py, W, 20.5, 2.5, ACC.map(c => Math.round(255 - (255 - c) * 0.07)), ACC.map(c => Math.round(255 - (255 - c) * 0.25)), 0.3);
    doc.rect(L, py + 4, 1.4, 14, ACC);
    const n = PDF_QR.length, sz = 15.5, cell = sz / n, qx = R - sz - 3, qy = py + 2;
    doc.rect(qx - 0.8, qy - 0.8, sz + 1.6, sz + 1.6, WHITE);
    PDF_QR.forEach((row, r) => { for (let c = 0; c < n; c++) if (row[c] === '1') doc.rect(qx + c * cell, qy + r * cell, cell + 0.02, cell + 0.02, INK); });
    doc.font('normal', 7, MID); doc.text('Scannez-moi', qx - 2, py + 17, { align: 'right' });
    doc.font('bold', 10.5, INK); doc.text('Vos pièces BMW et l\'entretien de votre véhicule, aussi en ligne', L + 6, py + 7);
    doc.font('bold', 13, ACC); doc.text(PDF_SITE, L + 6, py + 13.5);
    doc.font('normal', 8.3, MID); doc.text('Boutique Saloum Automobile · Boutique Agro : fruits, légumes et poissons · livraison à Dakar et en région', L + 6, py + 18.5);
  }
  // Pied de page sur chaque feuille : toutes les coordonnées de la société
  const n = doc.pages.length, GR = [210, 210, 214];
  for (let i = 0; i < n; i++) {
    doc.setPage(i);
    doc.rect(0, 272, 210, 25, INK); doc.rect(0, 270.8, 210, 1.2, ACC);
    doc.font('bold', 9, WHITE); doc.text(CO.name, L, 278);
    doc.font('normal', 7.6, GR); doc.text([CO.address].concat(CO.contacts.map(c => c[0] + ' ' + c[1])).concat([CO.email]).filter(Boolean).join('   ·   '), L, 283);
    doc.text(['RC ' + CO.rccm, 'NINEA ' + CO.ninea].join('   ·   '), L, 287.5);
    doc.font('bold', 9, WHITE); doc.text('WhatsApp : ' + PDF_WA, R, 278, { align: 'right' });
    doc.font('normal', 7.6, GR); doc.text(['Banque : ' + CO.bank, PDF_SITE].join('   ·   '), L, 292);
    doc.text(ref + '  ·  page ' + (i + 1) + '/' + n, R, 292, { align: 'right' });
  }
  return doc.output();
}
/* Envoie le relevé (un PDF par société, au format des factures) avec le modèle « document_client » accepté par Meta. Renvoie le nombre de PDF partis. */
async function makeStatements(env, c, name, pay) {
  const tok = await saToken(env), P = FS.replace('https://firestore.googleapis.com/v1/', '');
  /* Une seule lecture pour toutes les factures du client et sa fiche (détail des anciennes factures). */
  const ids = (c.rows || []).map(r => r.id).filter(i => i && !/^loan:/.test(i));
  const r0 = await fetch(FS + ':batchGet', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ documents: ids.map(i => P + '/sales/' + i).concat([c.key].concat(c.src || []).map(k => P + '/clients/' + k)) }) });
  if (!r0.ok) throw new Error('lecture des factures ' + r0.status);
  const sales = [], info = {};
  (await r0.json()).forEach(x => { if (!x.found) return; const o = { id: x.found.name.split('/').pop() }; Object.keys(x.found.fields || {}).forEach(k => { o[k] = fsVal(x.found.fields[k]); }); if (/\/clients\//.test(x.found.name)) { const od = Object.assign({}, info.oldDet || {}, o.oldDet || {}); Object.assign(info, o); info.oldDet = od; } else sales.push(o); });
  const items = buildOpenW(sales, c.pays || [], c.rets || [], info).concat((c.loans || []).map(l => { const dd = l.due ? Date.parse(l.due + 'T12:00:00Z') : l.d;
    return { pret: true, company: l.co, no: l.no, date: new Date(l.d), days: Math.max(0, Math.floor((Date.now() - dd) / 864e5)), legacy: false, lines: [['Prêt' + (l.reason ? ' : ' + l.reason : '') + (l.due ? ' · à rembourser le ' + l.due.slice(8, 10) + '/' + l.due.slice(5, 7) + '/' + l.due.slice(0, 4) : ''), '', l.m]], total: l.m, paidBefore: l.before, pays: l.pays.map(p => [new Date(p[0]), PAYL[p[1]] || p[1], p[2]]), left: l.r }; })).sort((x, y) => x.date - y.date), by = {};
  items.forEach(x => { (by[x.company] = by[x.company] || []).push(x); });
  const phone = c.key.replace(/^221(\d{2})(\d{3})(\d{2})(\d{2})$/, '$1 $2 $3 $4');
  return ['SA', 'SUNUS'].filter(k => by[k]).map(co => ({ co, buf: pdfStatement(co, { name, phone }, by[co], pay), title: 'Relevé de compte ' + (co === 'SUNUS' ? 'Saloum Univers Services Groupe' : 'Saloum Automobile'), fn: 'Releve-' + RCOS[co].file + '.pdf' }));
}
/* Règle du propriétaire : le relevé de compte part TOUJOURS avec une relance. Jamais avec un message de rendez-vous.
   Renvoie le nombre de relevés partis (0 s'il ne doit rien, ou si l'envoi ne passe pas : le message principal, lui, est déjà parti).
   La liste des comptes est gardée une minute en mémoire : une relance en série ne la recalcule pas pour chaque client. */
let STMT_MEM = null;
async function stmtAfter(env, phoneId, key, name, W) {
  try {
    W = W || waConf(await fsGet('settings/options', await saToken(env)));
    if (!STMT_MEM || Date.now() - STMT_MEM.at > 60e3) STMT_MEM = { at: Date.now(), q: await autoQueue(env, Object.assign({}, W, { scope: 'tous', all: true })) };
    const c = STMT_MEM.q.find(x => x.key === String(key)); if (!c) return 0;
    let pay = null; try { const tk = await saToken(env), sh = await fsGet('settings/shop', tk), pv = sh && sh.pay ? fsVal(sh.pay) : {}; pay = { wave: (pv.wave && pv.wave.number) || '', om: pv.om && pv.om.number }; } catch (e) {}
    return await sendStatements(env, String(phoneId).replace(/\D/g, ''), c, clean(name || c.name, 60) || 'cher client', contact(W.reply), pay);
  } catch (e) { return 0; }
}
async function sendStatements(env, phoneId, c, name, reply, pay) {
  let n = 0;
  for (const { buf, title, fn } of await makeStatements(env, c, name, pay)) {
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
    fsQuery(tok, 'payments', ['saleId', 'amount', 'at', 'mode']), fsQuery(tok, 'returns', ['saleId', 'amount', 'refundMode']), fsQuery(tok, 'clients', ['name', 'lastReminder', 'reminders', 'remindLog', 'relanceStop', 'relanceUntil', 'relanceEvery', 'waPhone', 'mergedInto'])]);
  /* Emprunts et prêts (prets.js du logiciel) : lus à part, une erreur ici n'arrête jamais les relances des clients. */
  let loans = [], lpays = [];
  try { [loans, lpays] = await Promise.all([fsQuery(tok, 'loans', ['kind', 'name', 'phone', 'amount', 'date', 'dueDate', 'co', 'startPaid', 'status', 'no', 'reason', 'remindLog', 'lastReminder', 'reminders', 'relanceStop', 'months', 'rate', 'monthly', 'firstDue', 'startN']), fsQuery(tok, 'loanPays', ['loanId', 'amount', 'date', 'mode', 'interest'])]); } catch (e) {}
  const paid = {}, back = {}, cl = {}, map = {}, src = {}, noNum = { n: 0, due: 0, cl: {} }, now = Date.now();
  pays.forEach(p => { paid[p.saleId] = (paid[p.saleId] || 0) + (+p.amount || 0); });
  rets.forEach(x => { if (x.refundMode === 'avoir') back[x.saleId] = (back[x.saleId] || 0) + (+x.amount || 0); });
  cls.forEach(c => { cl[c.id] = c; });
  /* Sans numéro WhatsApp : pas de rappel possible, mais l'argent est dû quand même (compté par client, pour Mandiaye). */
  const nn = (k, left, d, name) => { noNum.n++; noNum.due += left; const o = noNum.cl[k] = noNum.cl[k] || { due: 0, n: 0, d: now, name: '' }; o.due += left; o.n++; if (d && d < o.d) o.d = d; if (name && !o.name) o.name = String(name).slice(0, 80); };
  sales.forEach(s => {
    s.left = Math.max(0, (+s.total || 0) - (paid[s.id] || 0) - (back[s.id] || 0));
    if (s.status === 'annulee' || !(s.left > 0)) return;
    let k = s.clientKey || keyOfPhone(s.client && s.client.phone); if (!k) return;
    /* Doublon fusionné dans le logiciel (mergedInto) : ses factures comptent avec la fiche gardée, comme sur la page Clients. */
    const chain = []; { let g = 0; while (cl[k] && cl[k].mergedInto && cl[cl[k].mergedInto] && g++ < 5) { chain.push(k); k = cl[k].mergedInto; } }
    /* Client de l'ancien logiciel sans téléphone : relancé dès que Mandiaye ajoute son numéro WhatsApp (waPhone) sur sa fiche,
       avec ses autres factures s'il a déjà une fiche à ce numéro (un seul rappel, un seul relevé). */
    if (!/^\d{11,15}$/.test(k)) { const wp = keyOfPhone(cl[k] && cl[k].waPhone); if (!/^221\d{9}$/.test(wp)) { nn(k, s.left, s.oldAt ? new Date(s.oldAt).getTime() : +s.at || 0, (cl[k] && cl[k].name) || (s.client && s.client.name)); return; } chain.push(k); k = wp; }
    chain.forEach(x => { (src[k] = src[k] || []).indexOf(x) < 0 && src[k].push(x); });
    (map[k] = map[k] || []).push(s);
  });
  /* Les personnes qui doivent un prêt ou une avance sont relancées comme les clients : même règle de retard (compté depuis la date
     promise), même relevé. Si elles sont aussi clientes (même numéro), un seul rappel pour tout. */
  const dayMs = k => Date.parse(String(k || '').slice(0, 10) + 'T12:00:00Z') || now, loanOnly = {}, bank = [];
  loans.forEach(l => {
    if (l.status === 'annule') return;
    const lp = lpays.filter(p => p.loanId === l.id).sort((x, y) => String(x.date).localeCompare(String(y.date)));
    if (l.kind === 'emprunt') {
      /* Emprunt à la banque : prochaine échéance, pour prévenir Mandiaye. */
      let rest = Math.max(0, (+l.amount || 0) - (+l.startPaid || 0)); const i = (+l.rate || 0) / 1200;
      lp.forEach(p => { const a = +p.amount || 0, it = p.interest != null ? +p.interest : Math.min(a, Math.round(rest * i)); rest -= Math.min(rest, a - it); });
      if (!(rest > 0)) return;
      const P = +l.amount || 0, n = +l.months || 0, mo = +l.monthly > 0 ? +l.monthly : !n ? 0 : !i ? Math.round(P / n) : Math.round(P * i / (1 - Math.pow(1 + i, -n)));
      const f = new Date(dayMs(l.firstDue || l.date)); if (!l.firstDue) f.setUTCMonth(f.getUTCMonth() + 1);
      f.setUTCMonth(f.getUTCMonth() + (+l.startN || 0) + lp.length);
      bank.push({ name: String(l.name || ''), no: l.no || '', monthly: mo, next: f.getTime(), left: rest }); return;
    }
    const left = Math.max(0, (+l.amount || 0) - (+l.startPaid || 0) - lp.reduce((t, p) => t + (+p.amount || 0), 0)); if (!(left > 0)) return;
    const k = keyOfPhone(l.phone); if (!/^221\d{9}$/.test(k)) { nn('loan-' + l.id, left, dayMs(l.dueDate || l.date), l.name); return; }
    if (!cl[k]) (loanOnly[k] = loanOnly[k] || []).push(l);
    (map[k] = map[k] || []).push({ id: 'loan:' + l.id, loan: l, lp, left, total: +l.amount || 0, no: l.no || 'Prêt', company: l.co, oldAt: dayMs(l.dueDate || l.date), client: { name: l.name } });
  });
  const dateOf = s => (s.oldAt ? new Date(s.oldAt).getTime() : (s.at || now));
  const out = Object.keys(map).map(k => {
    const open = map[k], S = (src[k] || []).map(x => cl[x] || {}).concat(loanOnly[k] || []), info = Object.assign({}, S[0] || {}, cl[k] || {});
    /* Les exceptions de Mandiaye et les contestations comptent aussi sur la fiche de l'ancien client. */
    S.forEach(x => { if (x.relanceStop) info.relanceStop = true; if (+x.relanceUntil > (+info.relanceUntil || 0)) info.relanceUntil = x.relanceUntil; if (+x.relanceEvery > (+info.relanceEvery || 0)) info.relanceEvery = x.relanceEvery; if (+x.lastReminder > (+info.lastReminder || 0)) { info.lastReminder = x.lastReminder; info.remindLog = (info.remindLog || []).concat(x.remindLog || []); } });
    return { key: k, src: src[k] || [], name: info.name || (open[0].client && open[0].client.name) || 'Client', due: open.reduce((t, s) => t + s.left, 0), late: Math.max.apply(null, open.map(s => Math.floor((now - dateOf(s)) / 86400000))), n: open.length, last: +info.lastReminder || 0, count: +info.reminders || 0,
      log: (Array.isArray(info.remindLog) ? info.remindLog : []).map(Number).filter(Boolean), stop: !!info.relanceStop, until: +info.relanceUntil || 0, every: +info.relanceEvery || 0,
      /* Les factures du relevé : montant d'origine, déjà payé, reste (une facture reprise de l'ancien logiciel garde son montant d'origine). */
      rows: open.slice().sort((x, y) => dateOf(x) - dateOf(y)).map(s => { const m = Math.max(+s.oldTotal || 0, +s.total || 0); return { id: s.id, no: String(s.no || '').slice(0, 24), d: dateOf(s), co: s.company === 'SUNUS' ? 'SUNUS' : 'SA', m, p: Math.max(0, m - s.left), r: s.left }; }),
      /* Les paiements et avoirs de ses factures ouvertes : pour le détail du relevé (« Payé le … »). */
      pays: pays.filter(p => open.some(s => s.id === p.saleId)).map(p => ({ saleId: p.saleId, amount: +p.amount || 0, at: +p.at || 0, mode: p.mode || '' })),
      rets: rets.filter(x => x.refundMode === 'avoir' && open.some(s => s.id === x.saleId)).map(x => ({ saleId: x.saleId, amount: +x.amount || 0, refundMode: 'avoir' })),
      /* Ses prêts (relevé) ; s'il n'est pas client, ses rappels sont notés sur ses prêts et pas dans la liste des clients. */
      loans: open.filter(s => s.loan).map(s => ({ id: s.loan.id, co: s.company === 'SUNUS' ? 'SUNUS' : 'SA', no: s.no, d: dayMs(s.loan.date), due: s.loan.dueDate || '', reason: String(s.loan.reason || '').slice(0, 80), m: s.total, before: +s.loan.startPaid || 0, pays: s.lp.map(p => [dayMs(p.date), p.mode || '', +p.amount || 0]), r: s.left })),
      loanOnly: !cl[k] && !(src[k] || []).length };
  }).filter(c => W.all || ((W.scope === 'tous' || (W.scope === 'retard' ? c.late > 30 : c.late >= (+W.lateDays || 10))) && remindOk(W, c, now))).sort((x, y) => y.due - x.due);
  out.noNum = { clients: Object.keys(noNum.cl).length, n: noNum.n, due: Math.round(noNum.due) };
  out.noNumTop = Object.keys(noNum.cl).map(k => ({ id: k, name: noNum.cl[k].name || 'Client', due: Math.round(noNum.cl[k].due), n: noNum.cl[k].n, late: Math.max(0, Math.floor((now - noNum.cl[k].d) / 86400000)) })).sort((x, y) => y.due - x.due).slice(0, 15);
  out.bank = bank.sort((x, y) => x.next - y.next);
  return out;
}
const AUTO_KEY = 'wa-auto/etat.json';
async function autoState(env) { const o = await env.MEDIA.get(AUTO_KEY); if (!o) return {}; try { return JSON.parse(await o.text()); } catch (e) { return {}; } }
function dakarNow() { const d = new Date(); return { day: d.toISOString().slice(0, 10), wd: d.getUTCDay(), dom: d.getUTCDate(), hour: d.getUTCHours() }; } // Dakar est à l'heure universelle, sans changement d'heure
/* L'envoi du jour ne démarre qu'entre l'heure choisie et 3 heures après (ex. 10 h – 13 h) : jamais de rappels le soir ;
   un envoi déjà commencé continue jusqu'au bout. */
function autoDue(W, t) { const h0 = +W.hour || 0; return !!W.on && !!W.phoneId && ((W.days || []).indexOf(t.wd) >= 0 || (W.dates || []).indexOf(t.dom) >= 0) && t.hour >= h0 && t.hour < Math.min(22, h0 + 3); }
/* Un paquet d'envois (40 au plus par passage, pour rester sous les limites du relais). Le passage suivant, 5 minutes après, continue. */
async function autoBatch(env, W, st, manual) {
  const t = dakarNow();
  if (st.day !== t.day || st.finished) st = { day: t.day, startedAt: Date.now(), ok: 0, fail: 0, sent: 0, errs: [], done: [], tries: {}, verify: [], manual: !!manual };
  st.tries = st.tries || {}; st.verify = st.verify || [];
  const all = await autoQueue(env, W), queue = all.filter(c => /^221\d{9}$/.test(c.key) && st.done.indexOf(c.key) < 0);
  if (all.noNum) st.noNum = all.noNum;
  /* Échéances des emprunts à la banque dans les 5 jours (ou en retard) : rappelées à Mandiaye dans le rapport. */
  st.bank = (all.bank || []).filter(b => b.next - Date.now() < 5 * 864e5).slice(0, 5).map(b => ({ name: b.name, no: b.no, monthly: b.monthly, next: b.next }));
  /* 40 clients par passage (plan payant du relais depuis le 04/12/2026) : les 105 clients partent en 3 passages, vers 10 h 10 (réglable : W.perPass). */
  const pdf = true /* le relevé part toujours avec le rappel (règle du propriétaire) */, part = queue.slice(0, Math.max(1, Math.min(40, +W.perPass || 40))), writes = [], nowTs = new Date().toISOString();
  let pay = null;
  if (pdf) { try { const tk = await saToken(env), sh = await fsGet('settings/shop', tk), pv = sh && sh.pay ? fsVal(sh.pay) : {}; pay = { wave: (pv.wave && pv.wave.number) || (sh && sh.wave && fsVal(sh.wave)) || '', om: pv.om && pv.om.number }; } catch (e) {} }
  let stop = false;
  for (const c of part) {
    if (stop) break;
    const name = clean(c.name, 60) || 'cher client', reply = contact(W.reply);
    const byCo = {}; (c.rows || []).forEach(r => { byCo[r.co] = (byCo[r.co] || 0) + (+r.r || 0); });
    const x = await sendReminder(env, String(W.phoneId).replace(/\D/g, ''), c.key, name, Math.round(c.due), reply, '', Object.keys(byCo).length ? byCo : null);
    /* Client qui vient de payer (payGuard) : pas de rappel, ni erreur ni nouvel essai ; Mandiaye le voit dans le rapport. */
    if (x.skip) { st.done.push(c.key); st.skipped = (st.skipped || []).concat([{ key: c.key, name: c.name, due: Math.round(c.due), why: String(x.error || '').slice(0, 140) }]).slice(-60); continue; }
    /* Un envoi refusé est réessayé 2 fois (aux passages suivants, 5 minutes plus tard), puis noté « à vérifier ». */
    if (!x.ok && !(+x.code === 131042 || +x.code === 190 || +x.code === 131031) && (st.tries[c.key] || 0) < 2) { st.tries[c.key] = (st.tries[c.key] || 0) + 1; continue; }
    st.done.push(c.key);
    if (x.ok) {
      st.ok++; st.sent += Math.round(c.due);
      /* Noté tout de suite (fiche du client + état du jour), avant le PDF : même si le relais s'arrête, ce client ne sera jamais relancé deux fois. */
      const w1 = [{ update: { name: FS.replace('https://firestore.googleapis.com/v1/', '') + '/clients/' + c.key, fields: { lastReminder: { integerValue: String(Date.now()) }, reminders: { integerValue: String(c.count + 1) }, lastReminderBy: { stringValue: 'envoi automatique' }, lastReminderDue: { integerValue: String(Math.round(c.due)) }, lastReminderHow: { stringValue: 'whatsapp-auto' }, remindLog: { arrayValue: { values: c.log.concat([Date.now()]).slice(-6).map(t => ({ integerValue: String(t) })) } } } }, updateMask: { fieldPaths: ['lastReminder', 'reminders', 'lastReminderBy', 'lastReminderDue', 'lastReminderHow', 'remindLog'] } }];
      /* Une personne qui doit seulement un prêt (pas cliente) : noté sur ses prêts, pour ne pas créer de fiche client. */
      if (c.loanOnly) { const f = w1[0].update.fields, m = w1[0].updateMask; w1.length = 0; (c.loans || []).forEach(l => w1.push({ update: { name: FS.replace('https://firestore.googleapis.com/v1/', '') + '/loans/' + l.id, fields: f }, updateMask: m, currentDocument: { exists: true } })); }
      else if ((c.loans || []).length) (c.loans || []).forEach(l => w1.push({ update: { name: FS.replace('https://firestore.googleapis.com/v1/', '') + '/loans/' + l.id, fields: w1[0].update.fields }, updateMask: w1[0].updateMask, currentDocument: { exists: true } }));
      try { const tk = await saToken(env); await fetch(FS + ':commit', { method: 'POST', headers: { Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: w1 }) }); } catch (e) { w1.forEach(w => writes.push(w)); }
      await env.MEDIA.put(AUTO_KEY, JSON.stringify(st), { httpMetadata: { contentType: 'application/json' } });
      /* Puis le relevé de compte en PDF (un par société), juste après le message. */
      if (pdf) { try { const n = await sendStatements(env, String(W.phoneId).replace(/\D/g, ''), c, name, reply, pay); st.pdf = (st.pdf || 0) + n; } catch (e) { st.pdfFail = (st.pdfFail || 0) + 1; } }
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
    if (st.ok || st.fail || st.stopped || (st.skipped || []).length) { try { await aiBoss(env, { boss: true }, st.stopped ? 'Relances arrêtées : WhatsApp refuse les envois' : 'Relances du jour : ' + st.ok + ' client(s) relancé(s)', (st.stopped ? 'WhatsApp bloque les envois (crédit Meta, compte ou clé). Ouvrez Paramètres › Rappels. ' : '') + fmtF(st.sent) + ' F réclamés' + (st.pdf ? ', ' + st.pdf + ' relevé(s) PDF joints' : '') + (st.pdfFail ? ' (' + st.pdfFail + ' relevé(s) non partis)' : '') + ((st.skipped || []).length ? ' · ' + st.skipped.length + ' pas relancé(s) car ils viennent de payer ou l\'ont signalé : ' + st.skipped.slice(0, 4).map(v => v.name).join(', ') : '') + (st.fail ? ' · ' + st.fail + ' refusé(s) à vérifier : ' + st.verify.slice(0, 3).map(v => v.name).join(', ') : ' · aucun refus') + '.' + (st.noNum && st.noNum.clients ? ' Sans numéro WhatsApp (à compléter sur la fiche) : ' + st.noNum.clients + ' client(s), ' + fmtF(st.noNum.due) + ' F.' : '') + ((st.bank || []).length ? ' Banque : ' + st.bank.map(b => b.name + ' ' + fmtF(b.monthly) + ' F ' + (b.next < Date.now() ? 'en retard depuis le ' : 'le ') + new Date(b.next).toISOString().slice(0, 10).split('-').reverse().join('/')).join(' ; ') + '.' : '')); } catch (e) {} }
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
      /* Voir le relevé PDF que le relais enverrait à un client, sans rien envoyer. */
      if (req.method === 'POST' && url.pathname === '/wa/auto/releve') {
        const b = await req.json().catch(() => ({})), key = String(b.key || '').replace(/\D/g, '');
        const c = (await autoQueue(env, Object.assign({}, W, { scope: 'tous', maxWeek: 99, skip: 0 }))).find(x => x.key === key);
        if (!c) return out({ error: 'ce client ne doit rien' }, 404, origin);
        const L = await makeStatements(env, c, clean(c.name, 60) || 'cher client', null), one = L[Math.min(L.length - 1, +b.n || 0)];
        if (!one) return out({ error: 'aucune facture' }, 404, origin);
        return new Response(one.buf, { status: 200, headers: Object.assign({ 'Content-Type': 'application/pdf', 'X-Releves': String(L.length) }, cors(origin)) });
      }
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
  /* Lire un reçu (demande du propriétaire, 06/12/2026) : photo ou PDF d'un reçu → montant, date, catégorie, détail, moyen de paiement.
     Avec confirm : la fiche part sur le WhatsApp de la personne qui a importé le reçu, et la dépense s'enregistre après son « oui ».
     Si on ne peut pas la joindre sur WhatsApp (sent = false), le logiciel continue à l'écran. */
  /* Lire la référence d'origine sur la photo de l'étiquette d'une pièce (demande du propriétaire, 07/12/2026) : rien n'est écrit, la fiche du produit se remplit. */
  if (req.method === 'POST' && url.pathname === '/wa/ref') {
    if (!(await waStaff(who.email, tok))) return out({ error: 'refusé' }, 403, origin);
    const b = await req.json().catch(() => ({}));
    /* Trouver la place de pièces dans la voiture d'après leur nom et leur référence (demande du propriétaire, 08/12/2026) : rien n'est écrit ici. */
    if (b.mode === 'places') { const it = (Array.isArray(b.items) ? b.items : []).slice(0, b.web ? 10 : 60).map((x, i) => ({ i: x && x.i != null ? x.i : i, n: String((x && x.n) || '').slice(0, 120), r: String((x && x.r) || '').slice(0, 40) })).filter(x => x.n); if (!it.length) return out({ error: 'liste vide' }, 400, origin); const L = await placesGuess(env, it, !!b.web); return out({ ok: !!L, r: L || [] }, 200, origin); }
    if (!(b.data && /^image\/(jpeg|png|webp)$/.test(String(b.type || '')) && String(b.data).length <= 8e6)) return out({ error: 'photo manquante' }, 400, origin);
    const img = { type: 'image', source: { type: 'base64', media_type: String(b.type), data: String(b.data) } };
    if (b.mode === 'catalogue') { const L = await catRead(env, img); return out({ ok: !!(L && L.lignes && L.lignes.length), r: L || null }, 200, origin); }
    const R = await refRead(env, img);
    return R && R.lisible && R.reference ? out({ ok: true, r: R }, 200, origin) : out({ ok: false, r: R || null }, 200, origin);
  }
  /* Remplir la pièce que Mandiaye ouvre (17/12/2026) : POST { id } ; une seule pièce, voir fillOne(). Gérant / propriétaires (et Cheikh pour un essai). */
  if (req.method === 'POST' && url.pathname === '/wa/remplir') {
    const em = String(who.email || '').toLowerCase(); if (em !== EAU_OWNER && OWNERS.indexOf(em) < 0) return out({ error: 'refusé' }, 403, origin);
    const b = await req.json().catch(() => ({})), id = String(b.id || '').trim(); if (!/^[\w-]{3,60}$/.test(id)) return out({ error: 'pièce manquante' }, 400, origin);
    try { return out(await fillOne(env, id), 200, origin); } catch (e) { return out({ error: String(e && e.message || e).slice(0, 200) }, 200, origin); }
  }
  /* Remettre les noms d'avant des pièces (décision du propriétaire, 17/12/2026 : « l'assistant ne doit plus jamais toucher les noms des pièces » ; « remettre les anciens noms,
     fait par toi-même, pas l'assistant, pour économiser le crédit Claude ») : sans Claude. Chaque pièce renommée par l'assistant (nameOld) et que personne n'a retouchée depuis
     (dernière écriture de l'assistant) reprend son nom d'avant ; le nom de l'assistant reste à côté (nameAuto, aka), cherchable. GET = ce qui serait fait ; POST { go: 1 } = le faire. */
  if (url.pathname === '/wa/setup/noms') {
    const em = String(who.email || '').toLowerCase(); if (em !== EAU_OWNER && OWNERS.indexOf(em) < 0) return out({ error: 'refusé' }, 403, origin);
    const tok = await saToken(env), now = Date.now(), root = FS.replace('https://firestore.googleapis.com/v1/', '');
    const l = await fsQuery(tok, 'products', ['name', 'nameOld', 'nameSrc', 'src', 'updatedBy', 'aka', 'nameBack', 'visible']);
    const bot = s => /^Assistant \((noms BMW|informations du produit|pièce ouverte)\)/.test(String(s || '')), todo = [], hand = [];
    l.forEach(p => { const o = String(p.nameOld || '').trim(); if (!o || p.src === 'frey' || p.nameBack || o === String(p.name || '').trim() || ['bmw', 'constructeur'].indexOf(p.nameSrc) < 0) return; (bot(p.updatedBy) ? todo : hand).push(p); });
    let fait = 0; const B = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    /* « Sauf si un nom est mal écrit » (17/12/2026) : fix = { id: nom d'avant avec seulement l'orthographe corrigée }, relu à la main, sans Claude ; nameChk = déjà relu. */
    const FX = B.fix && typeof B.fix === 'object' ? B.fix : {}, nm = p => { const v = String(FX[p.id] || '').replace(/\s+/g, ' ').trim(); return v && v.length <= 140 ? v : String(p.nameOld).trim(); };
    if (B.go) {
      const W = todo.map(p => fsUpd(root, 'products/' + p.id, { name: nm(p), nameChk: now, nameAuto: String(p.name || ''), aka: Array.from(new Set((p.aka || []).concat([String(p.name || '')]).filter(Boolean))).slice(0, 40), nameBack: now, updatedAt: now, updatedBy: 'Nom d\'avant remis (17/12/2026)' }));
      for (let i = 0; i < W.length; i += 400) { await fsCommitTx(tok, null, W.slice(i, i + 400)); fait += W.slice(i, i + 400).length; }
      if (fait) await env.MEDIA.delete('ai/catalogue.json').catch(() => {});
    }
    return out({ a_remettre: todo.length, sur_le_site: todo.filter(p => p.visible).length, fait, corriges: Object.keys(FX).length, exemple: todo.slice(0, 10).map(p => ({ maintenant: p.name, nom_d_avant: p.nameOld, remis: nm(p) })),
      retouchees_depuis: hand.map(p => ({ id: p.id, maintenant: p.name, nom_d_avant: p.nameOld })).slice(0, 40) }, 200, origin);
  }
  /* Messages des clients de l'eau sur le 76 260 07 92 : lus et répondus seulement par Cheikh, dans Mon espace privé (12/12/2026). */
  /* Corriger le nom d'un client depuis le compte de Cheikh (demande du propriétaire, 13/12/2026 : « je dois pouvoir modifier le nom des clients ») :
     sa fiche staff ne peut pas écrire une fiche client existante ; le relais le fait pour lui (et pour les propriétaires), comme « Modifier le client » + spread() :
     la fiche (Prénom, Nom, ancien nom gardé dans oldName) puis le nom sur ses factures, devis, réparations, rendez-vous et véhicules. POST { key, first, last }. */
  /* Changer la catégorie de dépenses déjà notées (le propriétaire, 17/12/2026 : « seulement mets les trois dépenses dans la catégorie Récolte ») :
     son compte ne peut pas écrire « cat » sur une dépense (règles Firestore), donc c'est le relais qui le fait, comme modifier_depense par WhatsApp.
     Cheikh et les propriétaires : toutes les dépenses ; le responsable agro (rôle agro) : les siennes et celles de Saloum Agro. Une catégorie qui existe déjà est reprise (expCatFind). */
  if (url.pathname === '/wa/depense/categorie' && req.method === 'POST') {
    const em = String(who.email || '').toLowerCase(), tok = await saToken(env), b = await req.json().catch(() => ({}));
    let all = em === EAU_OWNER || OWNERS.indexOf(em) >= 0, agro = false;
    if (!all) { const st = await fsGet('staff/' + encodeURIComponent(em), tok).catch(() => null); agro = !!st && fsVal(st.active) !== false && (fsVal(st.role) === 'agro' || (fsVal(st.perms) || []).indexOf('agro') >= 0); if (!agro) return out({ error: 'refusé' }, 403, origin); }
    const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).filter(x => /^[\w-]{6,40}$/.test(x)).slice(0, 30); if (!ids.length) return out({ error: 'dépenses manquantes' }, 400, origin);
    /* b.culture (18/12/2026) : relier les dépenses à une culture du Suivi des cultures (id dans `cultures`), ou « - » pour la retirer ; la catégorie devient alors facultative. */
    const F = b.cat ? await expCatFind(tok, b.cat) : null; let cu = null;
    if (b.culture && b.culture !== '-') { const cid = String(b.culture); if (!/^[\w-]{6,40}$/.test(cid)) return out({ error: 'culture inconnue' }, 400, origin); const cf = await fsGet('cultures/' + cid, tok).catch(() => null); if (!cf || fsVal(cf.kind) !== 'culture') return out({ error: 'culture introuvable' }, 404, origin); cu = { id: cid, name: cultLabel({ cropL: fsVal(cf.cropL), variety: fsVal(cf.variety), champName: fsVal(cf.champName) }) }; }
    if (!F && !cu && b.culture !== '-') return out({ error: 'catégorie manquante' }, 400, origin);
    const items = [];
    for (const id of ids) { const f = await fsGet('expenses/' + id, tok).catch(() => null); if (!f || fsVal(f.status) === 'annulee') continue; if (!all && fsVal(f.act) !== 'agro' && String(fsVal(f.by) || '').toLowerCase() !== em) continue; items.push({ id, cat: fsVal(f.cat) || '', act: fsVal(f.act) || '', amount: +fsVal(f.amount) || 0 }); }
    if (!items.length) return out({ error: 'aucune de ces dépenses ne peut être changée' }, 400, origin);
    const nm = em === EAU_OWNER ? 'Cheikh Tidjane Mbow' : OWNERS.indexOf(em) >= 0 ? 'Propriétaire' : String(b.name || em).slice(0, 60);
    const r = await aiTaskDo2(env, { kind: 'expedit', who: { email: em, name: nm, tel: '' }, payload: Object.assign({ items, cat: F ? F.cat : '', newCat: !!(F && F.isNew), act: '', note: '' }, cu ? { culture: cu.id, cultureName: cu.name } : b.culture === '-' ? { culture: '-' } : {}) });
    return out({ ok: /^(Fait|Rien)/.test(r), msg: r, cat: F ? F.label : '', nouvelle: !!(F && F.isNew), culture: cu ? cu.name : '' }, 200, origin);
  }
  /* Vendeuses de la maison (19/12/2026) : depuis la caisse, la vente agro déjà enregistrée reçoit « Vendu par » (b.v = 'awa', 'fatou', ou '' pour personne).
     Sa commission (10 % de la papaya, seulement sur ses propres ventes) devient une dépense « Commission vendeur » au nom de celui qui a vendu, du même compte que la vente ;
     une commission déjà notée sur cette vente est annulée d'abord (jamais deux). Mêmes droits que les chargements. */
  if (url.pathname === '/wa/vendeuse' && req.method === 'POST') {
    const em = String(who.email || '').toLowerCase(), tok = await saToken(env), b = await req.json().catch(() => ({}));
    if (em !== EAU_OWNER && OWNERS.indexOf(em) < 0) { const st = await fsGet('staff/' + encodeURIComponent(em), tok).catch(() => null); const ok = !!st && fsVal(st.active) !== false && (fsVal(st.role) === 'agro' || fsVal(st.role) === 'comptable' || (fsVal(st.perms) || []).indexOf('agro') >= 0); if (!ok) return out({ error: 'refusé' }, 403, origin); }
    const sid = String(b.id || ''); if (!/^[\w-]{6,40}$/.test(sid)) return out({ error: 'facture inconnue' }, 400, origin);
    const V = b.v ? VENDEUSES.find(v => v.id === String(b.v)) : null; if (b.v && !V) return out({ error: 'vendeuse inconnue' }, 400, origin);
    const root = FS.replace('https://firestore.googleapis.com/v1/', ''), now = Date.now(), nm = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 60) || em;
    const C = V ? await expCatFind(tok, 'Commission vendeur') : null;
    const tx = await fsTx(tok), sf = await fsGetTx(tok, 'sales/' + sid, tx); if (!sf) return out({ error: 'facture introuvable' }, 404, origin);
    const s = {}; Object.keys(sf).forEach(k => { s[k] = fsVal(sf[k]); });
    if (s.status === 'annulee') return out({ error: 'facture annulée' }, 400, origin); if (s.act !== 'agro') return out({ error: 'seulement une vente Saloum Agro' }, 400, origin);
    const writes = [], old = s.vendeuse && s.vendeuse.exp;
    if (old) { const ef = await fsGetTx(tok, 'expenses/' + old, tx); if (ef && fsVal(ef.status) !== 'annulee') writes.push(fsUpd(root, 'expenses/' + old, { status: 'annulee', cancelReason: 'Vendeuse changée sur la facture ' + (s.no || sid), cancelBy: em, cancelByName: nm, cancelAt: now })); }
    let vx = null;
    if (V) vx = venExp(root, C, V, { id: sid, no: s.no, day: s.day, pay: s.pay, acct: s.acct, items: s.items }, { by: s.by || em, byName: s.byName || nm }, writes);
    if (!vx && !old) return out({ ok: true, com: 0, msg: V ? 'Pas de papaya dans cette vente : pas de commission.' : 'Rien à changer.' }, 200, origin);
    const w = fsUpd(root, 'sales/' + sid, vx ? { vendeuse: vx } : {}); if (!vx) w.updateMask.fieldPaths = ['vendeuse']; writes.push(w);
    await fsCommitTx(tok, tx, writes);
    return out({ ok: true, com: vx ? vx.com : 0, name: vx ? vx.name : '', msg: vx ? 'Commission de ' + vx.name + ' : ' + fmtF(vx.com) + ' F (' + vx.rate + ' % de ' + fmtF(vx.base) + ' F de papaya), notée dans Dépenses.' : (V ? 'Pas de papaya dans cette vente : pas de commission.' : 'Commission retirée de cette vente.') }, 200, origin);
  }
  /* Chargements de Saloum Agro (le propriétaire, 18/12/2026 : « le système de commerce et de récolte de Saloum Agro », « faites-le avec intelligence ») :
     un chargement (`cultures`, kind 'lot', écrit par js/chargements.js) part avec N sacs chez un ou plusieurs vendeurs. Ici, ce qui doit suivre les mêmes règles que le reste :
     « vente » = vraie facture Saloum Agro à crédit au nom du vendeur (faire_vente : numéro, stock, récolte d'après la vente, sans TVA), sa commission retenue en remise ;
     « frais » = vraies dépenses Saloum Agro (Récolte, Transport, Déchargement, Commission vendeur…), reliées à la culture du chargement. Chaque ligne est gardée dans le chargement. */
  if (url.pathname === '/wa/lot' && req.method === 'POST') {
    const em = String(who.email || '').toLowerCase(), tok = await saToken(env), b = await req.json().catch(() => ({}));
    if (em !== EAU_OWNER && OWNERS.indexOf(em) < 0) { const st = await fsGet('staff/' + encodeURIComponent(em), tok).catch(() => null); const ok = !!st && fsVal(st.active) !== false && (fsVal(st.role) === 'agro' || fsVal(st.role) === 'comptable' || (fsVal(st.perms) || []).indexOf('agro') >= 0); if (!ok) return out({ error: 'refusé' }, 403, origin); }
    /* La page demande si le relais sait relier le stock aux chargements (19/12/2026) : sans cela, elle ne sort pas les sacs au chargement (sinon ils sortiraient deux fois). */
    if (b.action === 'caps') return out({ ok: true, stk: 1 }, 200, origin);
    const lid = String(b.lot || ''); if (!/^[\w-]{6,40}$/.test(lid)) return out({ error: 'chargement inconnu' }, 400, origin);
    const L = await lotGet(tok, lid); if (!L) return out({ error: 'chargement introuvable' }, 404, origin);
    const W = { email: em, name: String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 60) || (em === EAU_OWNER ? 'Cheikh Tidjane Mbow' : em) };
    if (b.action === 'vente') {
      const V = (L.vend || []).find(v => v.id === String(b.v || '')); if (!V) return out({ error: 'vendeur inconnu dans ce chargement' }, 404, origin);
      const r = await lotSell(env, L, V, b.lignes, W); return out(r, r.error ? 400 : 200, origin);
    }
    if (b.action === 'frais') { const r = await lotFrais(env, L, b.frais, b.moyen, W); return out(r, r.error ? 400 : 200, origin); }
    if (b.action === 'fraisEdit') { const r = await lotFraisEdit(tok, L, b, W); return out(r, r.error ? 400 : 200, origin); }
    if (b.action === 'remise') {
      const V = (L.vend || []).find(v => v.id === String(b.v || '')); if (!V) return out({ error: 'vendeur inconnu dans ce chargement' }, 404, origin);
      const r = await lotRemise(env, L, V, b.m, b.moyen, W, Array.isArray(b.frais) ? b.frais.map(String) : null, !!b.avance); return out(r, r.error ? 400 : 200, origin);
    }
    return out({ error: 'action inconnue' }, 400, origin);
  }
  if (url.pathname === '/wa/client/nom' && req.method === 'POST') {
    const em = String(who.email || '').toLowerCase(); if (em !== EAU_OWNER && OWNERS.indexOf(em) < 0) return out({ error: 'refusé' }, 403, origin);
    const b = await req.json().catch(() => ({})), key = String(b.key || '').trim(), cap = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase().replace(/(^|[\s'’-])(\S)/g, (m, a, c) => a + c.toUpperCase()).slice(0, 60);
    const first = cap(b.first), last = cap(b.last), name = [first, last].filter(Boolean).join(' ');
    if (!/^[\w-]{3,40}$/.test(key) || name.length < 2) return out({ error: 'nom ou fiche manquant' }, 400, origin);
    const tok = await saToken(env), f = await fsGet('clients/' + encodeURIComponent(key), tok).catch(() => null); if (!f) return out({ error: 'fiche introuvable' }, 404, origin);
    if (fsVal(f.team)) return out({ error: 'fiche de l\'équipe' }, 400, origin);
    const old = String(fsVal(f.name) || ''), L = await bossClients(env).catch(() => []), me = L.find(x => x.id === key);
    const r = await aiTaskDo2(env, { kind: 'cliedit', who: { email: em, name: em === EAU_OWNER ? 'Cheikh Tidjane Mbow' : 'Propriétaire', tel: '' }, payload: { key, old, name, first, last, keepOld: !fsVal(f.oldName) && old && old !== name, person: fsVal(f.person) != null, also: (me && me.also) || [] } });
    return out({ ok: /^Fait/.test(r), msg: r, name }, 200, origin);
  }
  /* Annuler une facture depuis sa fiche, motif obligatoire (demande du propriétaire, 13/12/2026) : Cheikh (son compte en lecture ne peut pas écrire
     une vente qui n'est pas agro) et les propriétaires. POST { id, why }. Pas les archives d'avant décembre 2026 (saau-…). */
  if (url.pathname === '/wa/vente/annuler' && req.method === 'POST') {
    const em = String(who.email || '').toLowerCase(); if (em !== EAU_OWNER && OWNERS.indexOf(em) < 0) return out({ error: 'refusé' }, 403, origin);
    const b = await req.json().catch(() => ({})), id = String(b.id || '').trim(), why = String(b.why || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!/^[\w-]{3,60}$/.test(id) || /^saau-/.test(id)) return out({ error: 'facture inconnue' }, 400, origin);
    if (why.length < 3) return out({ error: 'Écrivez le motif' }, 400, origin);
    const nm = String(b.name || '').replace(/[<>]/g, '').trim().slice(0, 60) || (em === EAU_OWNER ? 'Cheikh Tidjane Mbow' : 'Propriétaire');
    const r = await aiTaskDo2(env, { kind: 'venteannul', who: { email: em, name: nm, tel: '' }, payload: { id, why } }).catch(e => 'Erreur : ' + String(e && e.message || e).slice(0, 120));
    return out({ ok: /^Fait/.test(r), msg: r }, 200, origin);
  }
  if (url.pathname === '/wa/eau/log' || url.pathname === '/wa/eau/reply' || url.pathname === '/wa/eau/register' || url.pathname === '/wa/eau/pont') {
    if (String(who.email || '').toLowerCase() !== EAU_OWNER) return out({ error: 'refusé' }, 403, origin);
    /* Pont avec son WhatsApp personnel : GET = état ; POST { tpl: 1 } = demander à Meta le message modèle `message_eau`. */
    if (url.pathname === '/wa/eau/pont') {
      const s = await eauPontGet(env), wid = String(env.WA_WABA_ID || '29092714053755614').replace(/\D/g, '');
      const g = async (p, m, b) => { const r = await fetch('https://graph.facebook.com/v21.0/' + p, { method: m || 'GET', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { ok: r.ok, data: await r.json().catch(() => ({})) }; };
      let tpl = null;
      if (req.method === 'POST') { const b = await req.json().catch(() => ({}));
        if (b.tpl) { const r = await g(wid + '/message_templates', 'POST', { name: 'message_eau', language: 'fr', category: 'UTILITY', components: [{ type: 'BODY', text: EAU_TPL_TEXT, example: { body_text: [['Cheikh', '2']] } }] });
          tpl = r.ok ? { id: r.data.id, status: r.data.status } : { error: clean((r.data.error && (r.data.error.error_user_msg || r.data.error.message)) || 'refusé', 300) }; } }
      const t = await g(wid + '/message_templates?name=message_eau&fields=name,status,language');
      return out({ ok: true, win: s.win || 0, pend: s.pend.length, tplAt: s.tplAt || 0, tplErr: s.tplErr || '', created: tpl, tpls: t.ok ? t.data.data || [] : { error: clean((t.data.error && t.data.error.message) || '', 200) } }, 200, origin);
    }
    /* Activer le numéro de l'eau (12/12/2026) : seulement ce numéro, avec le code de 6 chiffres choisi par Cheikh (jamais gardé ici),
       puis `wa.eauPhoneId` des réglages, pour que les reçus partent de ce numéro. */
    if (url.pathname === '/wa/eau/register') {
      const b = await req.json().catch(() => ({})), pin = String(b.pin || '').replace(/\D/g, ''); if (pin.length !== 6) return out({ error: 'code à 6 chiffres' }, 400, origin);
      const r = await fetch('https://graph.facebook.com/v21.0/' + EAU_PID + '/register', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', pin }) });
      const d = await r.json().catch(() => ({})); if (!r.ok) return out({ error: clean((d.error && (d.error.error_user_msg || d.error.message)) || 'refusé par Meta', 300) }, 502, origin);
      const root = FS.replace('https://firestore.googleapis.com/v1/', '');
      await fsCommitTx(await saToken(env), null, [{ update: { name: root + '/settings/options', fields: { wa: { mapValue: { fields: { eauPhoneId: { stringValue: EAU_PID } } } } } }, updateMask: { fieldPaths: ['wa.eauPhoneId'] } }]).catch(() => {});
      return out({ ok: true }, 200, origin);
    }
    if (url.pathname === '/wa/eau/log') { const since = Date.now() - 60 * 864e5, L = (await r2All(env, 'eau-log/')).filter(o => +String(o.key.split('/')[1]).split('-')[0] > since).slice(-1500), ev = [];
      for (const o of L) { const x = await env.MEDIA.get(o.key); if (x) { try { const d = await x.json(); (d.ev || []).forEach(e => ev.push(e)); } catch (e) {} } }
      return out({ ok: true, ev: ev.sort((a, b) => (a.t || 0) - (b.t || 0)) }, 200, origin); }
    const b = await req.json().catch(() => ({})), to = String(b.to || '').replace(/\D/g, '').replace(/^00/, '').replace(/^(\d{9})$/, '221$1'), text = String(b.text || '').trim().slice(0, 3000);
    if (!/^\d{10,15}$/.test(to) || !text) return out({ error: 'numéro ou texte' }, 400, origin);
    const r = await fetch('https://graph.facebook.com/v21.0/' + EAU_PID + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: text, preview_url: false } }) });
    const d = await r.json().catch(() => ({})), id = (d.messages && d.messages[0] && d.messages[0].id) || '', why = r.ok ? '' : clean((d.error && (d.error.error_user_msg || d.error.message)) || 'refusé par Meta', 200);
    await env.MEDIA.put('eau-log/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.json', JSON.stringify({ at: Date.now(), ev: [{ k: 'out', id, to, text, t: Math.floor(Date.now() / 1000), fail: why || undefined }] }), { httpMetadata: { contentType: 'application/json' } });
    return out(r.ok ? { ok: true } : { error: why }, r.ok ? 200 : 502, origin);
  }
  /* Suivi des cultures (demande du propriétaire, 09/12/2026 : « l'assistant doit accompagner sur les techniques et les intrants ») :
     mode « fiche » = fiche technique d'une nouvelle culture ; mode « conseil » = réponse à une question sur une culture. Rien n'est écrit ici. */
  if (req.method === 'POST' && url.pathname === '/wa/culture') {
    if (!(await waStaff(who.email, tok))) return out({ error: 'refusé' }, 403, origin);
    const b = await req.json().catch(() => ({}));
    if (b.mode === 'fiche') { const n = String(b.nom || '').trim().slice(0, 60); if (n.length < 2) return out({ error: 'nom manquant' }, 400, origin); const F = await cultFiche(env, n, String(b.type || '').slice(0, 30)); return out({ ok: !!F, r: F || null }, 200, origin); }
    if (b.mode === 'plan') { const P = await cultPlan(env, b.c || {}); return out({ ok: !!P, r: P || null }, 200, origin); }
    if (b.mode === 'conseil') { const q = String(b.q || '').trim().slice(0, 600); if (q.length < 2) return out({ error: 'question manquante' }, 400, origin); const R = await cultConseil(env, b.c || {}, q); return out({ ok: !!R, r: R || '' }, 200, origin); }
    return out({ error: 'mode inconnu' }, 400, origin);
  }
  /* Lire une carte grise ou le VIN d'une voiture sur photo (demande du propriétaire, 08/12/2026) : rien n'est écrit, la fiche du véhicule se remplit. */
  if (req.method === 'POST' && url.pathname === '/wa/cg') {
    if (!(await waStaff(who.email, tok))) return out({ error: 'refusé' }, 403, origin);
    const b = await req.json().catch(() => ({}));
    if (!(b.data && /^image\/(jpeg|png|webp)$/.test(String(b.type || '')) && String(b.data).length <= 9e6)) return out({ error: 'photo manquante' }, 400, origin);
    const R = await cgRead(env, { type: 'image', source: { type: 'base64', media_type: String(b.type), data: String(b.data) } });
    return out({ ok: !!(R && (R.vin || R.plaque)), r: R || null }, 200, origin);
  }
  if (req.method === 'POST' && url.pathname === '/wa/recu') {
    if (!(await waStaff(who.email, tok))) return out({ error: 'refusé' }, 403, origin);
    const b = await req.json().catch(() => ({}));
    /* Relire le reçu d'une dépense déjà notée (exp = son id) et y ranger les lignes exactes du reçu. Le montant n'est pas changé : un écart est signalé. */
    if (b.exp) {
      const id = String(b.exp).replace(/[^\w-]/g, '').slice(0, 60), me = who.email.toLowerCase(), ex = id && await fsGet('expenses/' + id, tok);
      if (!ex) return out({ error: 'dépense introuvable' }, 404, origin);
      const by = String(fsVal(ex.by) || '').toLowerCase(), files = fsVal(ex.files) || [];
      if (by !== me && !OWNERS.includes(me)) return out({ error: 'refusé' }, 403, origin);
      /* Un nouveau reçu (PDF ou photo) peut être donné : il est joint à la dépense, puis c'est lui qui est lu (demande du propriétaire, 07/12/2026). */
      let mt, data, nf = null;
      if (b.data && /^(image\/(jpeg|png|webp)|application\/pdf)$/.test(String(b.type || '')) && String(b.data).length <= 15e6) {
        mt = String(b.type); data = String(b.data); nf = true;
      } else {
        const f = files.slice().reverse().find(x => x && /\/pieces\//.test(String(x.u || ''))); if (!f) return out({ error: 'pas de reçu joint' }, 400, origin);
        const obj = await env.MEDIA.get(String(f.u).replace(/^https:\/\/[^/]+\//, '')); if (!obj) return out({ error: 'reçu introuvable' }, 404, origin);
        const buf = new Uint8Array(await obj.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        mt = (obj.httpMetadata && obj.httpMetadata.contentType) || (f.t === 'pdf' ? 'application/pdf' : 'image/jpeg'); data = btoa(s);
      }
      const src = { type: 'base64', media_type: mt, data };
      const R = await recuRead(env, mt === 'application/pdf' ? { type: 'document', source: src } : { type: 'image', source: src }, await recuCats(env));
      /* La personne dit que c'est le reçu de cette dépense : une proforma ou une note de prix payée compte aussi, dès que des lignes se lisent. */
      if (!R || (!R.lisible && !(Array.isArray(R.lignes) && R.lignes.length))) return out({ error: 'reçu illisible' }, 422, origin);
      if (nf) { nf = await recuKeep(env, data, mt); nf.n = String(b.name || (mt === 'application/pdf' ? 'Reçu.pdf' : 'Reçu')).slice(0, 80); }
      const D = recuDoc(Object.assign({}, R, { montant: Math.round(+fsVal(ex.amount) || 0) })); if (!D.lines && !D.supplier && !D.ref) return out({ error: 'rien à ranger' }, 422, origin);
      if (!D.gap) D.gap = 0; if (nf) D.files = files.concat([nf]); const ff = {}; Object.keys(D).forEach(k => { ff[k] = toFs(D[k]); });
      const root = FS.replace('https://firestore.googleapis.com/v1/', '');
      const st = await saToken(env), r = await fetch(FS + ':commit', { method: 'POST', headers: { Authorization: 'Bearer ' + st, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: [{ update: { name: root + '/expenses/' + id, fields: ff }, updateMask: { fieldPaths: Object.keys(ff) }, currentDocument: { exists: true } }] }) });
      if (!r.ok) return out({ error: 'écriture refusée' }, 502, origin);
      return out({ ok: true, d: D, total: Math.round(+R.montant || 0) }, 200, origin);
    }
    const t = String(b.type || ''), d = String(b.data || '');
    if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(t) || !d || d.length > 15e6) return out({ error: 'fichier' }, 400, origin);
    const src = { type: 'base64', media_type: t, data: d }, part = t === 'application/pdf' ? { type: 'document', source: src } : { type: 'image', source: src };
    const cats = Array.isArray(b.cats) && b.cats.length ? b.cats : await recuCats(env);
    const R = await recuRead(env, part, cats); if (!R) return out({ error: 'lecture impossible' }, 502, origin);
    let sent = false;
    if (b.confirm && R.lisible && Math.round(+R.montant || 0) > 0) {
      const f0 = Array.isArray(b.files) ? b.files.find(f => f && /^https:\/\/medias\.saloumuniversservices-groupe\.com\/pieces\//.test(String(f.u || ''))) : null;
      const file = f0 ? { u: String(f0.u).slice(0, 300), n: String(f0.n || 'Reçu').slice(0, 80), t: f0.t === 'pdf' ? 'pdf' : 'img' } : null;
      try { sent = await recuConfirm(env, who.email.toLowerCase(), R, file, b.act); } catch (e) { sent = false; }
    }
    let dup = null;
    if (typeof sent === 'string' && sent.indexOf('dup:') === 0) { dup = { sure: true, txt: sent.slice(4) }; sent = false; }
    else if (!sent) { try { const D0 = recuDoc(R), td = new Date().toISOString().slice(0, 10); dup = await recuDup(env, D0, Math.round(+R.montant || 0), /^\d{4}-\d{2}-\d{2}$/.test(R.date || '') ? R.date : td); } catch (e) {} }
    return out({ ok: true, r: R, d: recuDoc(R), sent, dup }, 200, origin);
  }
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
    const kind = b.kind === 'doc' ? 'doc' : 'pret', phoneId = String(b.phoneId || env.WA_PHONE_ID || '').replace(/\D/g, ''), to = String(b.to || '').replace(/\D/g, '').replace(/^00/, '').replace(/^(\d{9})$/, '221$1');
    const name = clean(b.name, 60) || 'cher client', plate = clean(b.plate, 40) || 'votre véhicule', title = clean(b.title, b.long ? 700 : 60) || 'votre document', fileT = clean(b.file || '', 60).replace(/\.pdf$/i, '') || title.slice(0, 60), addr = 'Cité Keur Gorgui rue 9 lot 14, Dakar. Pour appeler : ' + contact(b.contact);
    if (!/^\d{6,20}$/.test(phoneId)) return out({ error: 'numéro d\'envoi' }, 400, origin);
    if (!/^\d{10,15}$/.test(to)) return out({ error: 'numéro client' }, 400, origin); /* le logiciel envoie à tout le monde : Sénégal ou étranger, avec l'indicatif du pays (demande du propriétaire, 05/12/2026) */
    if (kind === 'doc' && !buf) return out({ error: 'document manquant' }, 400, origin);
    /* Facture Saloum Agro envoyée depuis le logiciel : les numéros à appeler sont ceux de Cheikh et d'Elhadji (12/12/2026). */
    if (kind === 'doc' && !b.long) { const mNo = /\b(FACSA|FAC|V)\s?(\d{4})[\s-]+(\d{5})\b/i.exec(title + ' ' + fileT);
      if (mNo) { try { const ss = await fsQueryCmp(await saToken(env), 'sales', ['act'], 'no', 'EQUAL', mNo[1].toUpperCase() + mNo[2] + '-' + mNo[3]); if (ss[0] && ss[0].act === 'agro') b.contact = AGRO_CONTACT; } catch (e) {} } }
    let comps, tname, text, mid = '';
    if (kind === 'pret') { tname = 'vehicule_pret'; comps = [{ type: 'body', parameters: [name, plate, addr].map(t => ({ type: 'text', text: t })) }]; text = fill(PRET_TEXT, [name, plate, addr]); }
    else {
      const fd = new FormData(); fd.append('messaging_product', 'whatsapp'); fd.append('type', 'application/pdf'); fd.append('file', new Blob([buf], { type: 'application/pdf' }), (fileT.replace(/[^A-Za-z0-9_-]+/g, '-') || 'document') + '.pdf');
      const up = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/media', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN }, body: fd }); const uj = await up.json().catch(() => ({})); mid = uj.id || '';
      tname = 'document_client'; comps = [{ type: 'header', parameters: [{ type: 'document', document: { id: mid, filename: (fileT.replace(/[^A-Za-z0-9_-]+/g, '-') || 'document') + '.pdf' } }] }, { type: 'body', parameters: [name, title, contact(b.contact)].map(t => ({ type: 'text', text: t })) }];
      text = fill(DOC_TEXT, [name, title, contact(b.contact)]);
    }
    let r = null, d = {};
    if (kind === 'pret' || mid) {
      r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: tname, language: { code: 'fr' }, components: comps } }) });
      d = await r.json().catch(() => ({}));
    }
    if (r && r.ok) {
      const id = (d.messages && d.messages[0] && d.messages[0].id) || '';
      /* Factures de l'espace privé de Cheikh (robinets d'eau, demande du 09/12/2026 : « personne d'autre ne doit les voir ») : pas notées dans Messages. */
      const priv = b.priv === '1'; /* seule la page « Mon espace privé » le demande */
      if (!priv) await waNote(env, { k: 'out', id, to, text, type: kind === 'doc' ? 'document' : 'text', by: who.email.toLowerCase(), tpl: kind, t: Math.floor(Date.now() / 1000) });
      if (b.ask) await waNote(env, { k: 'askdone', id: b.ask, by: who.email.toLowerCase(), t: Math.floor(Date.now() / 1000) });
      return out({ ok: true, sent: true }, 200, origin);
    }
    /* Pas encore possible (Meta n'a pas accepté le message, ou autre refus) : la demande attend chez le gérant. */
    const why = (d.error && (d.error.error_user_msg || d.error.message)) || (kind === 'doc' && !mid ? 'envoi du document refusé' : 'refusé');
    if (b.ask || b.priv === '1') return out({ error: why, code: d.error && d.error.code }, 502, origin); /* espace privé : jamais en attente chez le gérant */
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
    /* Le message de rendez-vous part toujours seul : jamais de relevé de compte avec (choix du propriétaire). */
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
    if (req.method === 'POST' && url.pathname === '/wa/setup/boss-essai') {
      const C = await aiConf(), trace = []; let reply = '', err = ''; env.CALLS = []; if (b.chrono) env.T0 = Date.now();
      const chat = (Array.isArray(b.chat) ? b.chat : []).slice(-12).map(x => ({ r: x.r === 'M' ? 'M' : 'A', text: String(x.text || '').slice(0, 700) }));
      try {
        /* « client » : ce que l'assistant répondrait à ce client (rien n'est envoyé ni noté) ; sinon, l'agent de Mandiaye à blanc. */
        if (b.client) { const n = keyOfPhone(b.client), [D, EX, SL] = await Promise.all([aiData(env, n), aiLearn(env), aiSlots(env, C).catch(() => [])]); D.CRENEAUX_LIBRES = SL;
          const res = await aiAsk(env, aiSystem(D, !!D.client, { open: true, next: aiNextOpen(C) }, C, EX), (chat.length ? 'Discussion récente :\n' + chat.map(x => (x.r === 'M' ? 'Client : ' : 'Assistant : ') + x.text).join('\n') + '\n\n' : '') + 'Nouveau message du client : ' + clean(b.text, 600) + (b.conteste ? aiContestNote(clean(b.conteste, 200)) : '') + (b.dernier ? AI_LAST_NOTE : ''));
          reply = String(res.reply || ''); trace.push({ outil: 'fiche', demande: {}, resultat: JSON.stringify(Object.assign({}, res, { reply: undefined })).slice(0, 500) }); }
        else if (b.talk) { const I = await aiBossTalk(env, { chat: [] }, [], null, clean(b.text, 600)); reply = JSON.stringify(I); }
        else if (b.team) { const TM = await aiTeamOf(env, keyOfPhone(b.team)), who = TM && await teamWho(env, TM); reply = who ? await aiBossAgent(env, C, clean(b.text, 600), [], false, chat.concat([{ r: 'M', text: '' }]), trace, who) : 'pas de compte d\'équipe actif pour ce numéro'; if (who) trace.push({ outil: 'droits', demande: {}, resultat: who.tools.join(', ') }); }
        else reply = await aiBossAgent(env, C, clean(b.text, 600), [], false, chat.concat([{ r: 'M', text: '' }]), trace);
      } catch (e) { err = String(e && e.message || e).slice(0, 300); }
      return out({ reply, outils: trace, appels: env.CALLS, error: err || undefined }, 200, origin);
    }
    if (url.pathname === '/wa/setup/credit') {
      const K = await aiConv(env, '_credit');
      if (req.method === 'POST') { const v = +String(b.solde).replace(',', '.'); if (!(v >= 0 && v < 100000)) return out({ error: 'montant' }, 400, origin); K.base = Math.round(v * 100) / 100; K.spent = 0; K.warned = 0; K.baseAt = Date.now(); K.at = 0; CREDIT_ADD = 0; await aiSave(env, '_credit', K); }
      const left = (+K.base || 0) - (+K.spent || 0);
      return out({ connu: K.base > 0, base: +K.base || 0, depense: Math.round((+K.spent || 0) * 100) / 100, reste: Math.round(Math.max(0, left) * 100) / 100, reponses: Math.max(0, Math.round(left / 0.04)), depuis: +K.baseAt || 0 }, 200, origin);
    }
    if (url.pathname === '/wa/setup/voix') {
      /* Essai de la voix (propriétaires) : fabrique un vocal, puis le réécoute avec Scribe. Rien n'est envoyé à personne. */
      if (!env.ELEVEN_KEY) return out({ cle: false }, 200, origin);
      EL_CACHE = null; const C = await elSetup(env), lang = b.lang === 'wo' ? 'wo' : 'fr', dbg = {};
      if (b.deja != null) { const K2 = await aiConv(env, '_voixCompte'); K2.m = new Date().toISOString().slice(0, 7); K2.used = Math.max(0, Math.round(+b.deja || 0)); if (+b.limite > 0) K2.lim = Math.round(+b.limite); await aiSave(env, '_voixCompte', K2); return out({ ok: true, compte: K2 }, 200, origin); }
      /* Choisir la voix : b.cherche = chercher dans la bibliothèque d'ElevenLabs ; b.choisir = { pub, id, nom } l'ajoute au compte et la garde ; b.voix = essayer une voix. */
      if (b.cherche != null) { const q = new URLSearchParams({ page_size: '40' }); for (const k of ['search', 'language', 'accent', 'gender', 'age', 'use_cases', 'category']) if (b[k]) q.set(k, String(b[k])); if (b.cherche) q.set('search', String(b.cherche));
        const r = await fetch(EL + '/shared-voices?' + q, { headers: { 'xi-api-key': env.ELEVEN_KEY } }); const j = r.ok ? await r.json() : { err: r.status + ' ' + (await r.text()).slice(0, 200) };
        return out({ err: j.err, voix: (j.voices || []).map(v => ({ pub: v.public_owner_id, id: v.voice_id, nom: v.name, genre: v.gender, age: v.age, accent: v.accent, langue: v.language, desc: String(v.description || '').slice(0, 160), usage: v.cloned_by_count, ecoute: v.preview_url, verifie: (v.verified_languages || []).map(x => x.language + '/' + (x.accent || '')).join(',') })) }, 200, origin); }
      if (b.choisir) { const c = b.choisir; let id = String(c.id || '');
        if (c.pub) { const r = await fetch(EL + '/voices/add/' + encodeURIComponent(c.pub) + '/' + encodeURIComponent(id), { method: 'POST', headers: { 'xi-api-key': env.ELEVEN_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ new_name: String(c.nom || 'Voix Saloum').slice(0, 60) }) }); const j = await r.json().catch(() => ({})); if (!r.ok && !/already/i.test(JSON.stringify(j))) return out({ error: r.status + ' ' + JSON.stringify(j).slice(0, 300) }, 200, origin); if (j.voice_id) id = j.voice_id; }
        await aiSave(env, '_voix', { id, nom: String(c.nom || ''), at: Date.now() }); EL_CACHE = null; return out({ ok: true, voix: id }, 200, origin); }
      if (b.reglage) { const V = await aiConv(env, '_voix'); V.vs = {}; for (const k of ['stability', 'similarity_boost', 'style', 'speed']) if (b.reglage[k] != null) V.vs[k] = +b.reglage[k]; await aiSave(env, '_voix', V); EL_CACHE = null; return out({ ok: true, reglage: V.vs }, 200, origin); }
      if (b.voix) dbg.voice = String(b.voix); if (b.vs) dbg.vs = b.vs;
      if (b.media) { const f = /^[A-Za-z0-9_-]{4,80}$/.test(String(b.media)) && await aiFetchMedia(env, String(b.media)); return out(f ? { entendu: await elHear(env, f.buf, f.mime) } : { error: 'vocal introuvable' }, 200, origin); }
      if (req.method !== 'POST' || !b.text) return out({ cle: true, voix: C.voice, credit: await elCredit(env), compte: await aiConv(env, '_voixCompte'), limite: +env.ELEVEN_LIMIT || 0, modeles: C.models.map(m => m.id) }, 200, origin);
      const mp3 = await elSay(env, String(b.text).slice(0, 600), lang, dbg);
      if (!mp3) return out({ cle: true, voix: C.voice, modeles: C.models.map(m => m.id), error: dbg.err || 'pas de voix' }, 200, origin);
      const u8 = new Uint8Array(mp3), back = await elHear(env, u8, 'audio/mpeg'); let envoi;
      if (b.to) { const to = keyOfPhone(b.to), pid = String(b.phoneId || (await aiConv(env, to)).phoneId || waConf(await fsGet('settings/options', await saToken(env))).phoneId || env.WA_PHONE_ID || '').replace(/\D/g, ''); envoi = (await aiTeamOf(env, to)) && pid ? await waAudio(env, pid, to, mp3, lang) : { ok: false, err: 'seulement à un numéro de l\'équipe' }; }
      return out({ cle: true, voix: C.voice, modele: dbg.model, octets: u8.length, audio: b.to ? undefined : b64of(u8), entendu: back, envoi }, 200, origin);
    }
    if (url.pathname === '/wa/setup/sante') return out(await aiHealth(env, req.method === 'POST'), 200, origin);
    if (url.pathname === '/wa/setup/info') { try { return out(await infoTick(env, true), 200, origin); } catch (e) { return out({ error: String(e && e.message || e).slice(0, 300) }, 200, origin); } } /* nouveaux produits remplis par l'assistant : un tour tout de suite */
    if (url.pathname === '/wa/setup/frey') { try { if (req.method === 'POST') { /* b : le corps déjà lu plus haut */ if (b.test) { const C0 = await freyCat(), it = String(b.test).split(',').map((r, i) => { r = r.trim(); const x = C0.find(y => y[0] === r); return { i, r, n: x ? x[2] : String(b.nom || ''), m: x ? x[3] : '' }; }); it.dbg = []; const L = await freyNames(env, it); return out({ L, dbg: it.dbg }, 200, origin); } if (b.reset) { const o = await env.MEDIA.get('ai/frey-add.json'), st = o ? JSON.parse(await o.text()) : { done: {}, tries: {} }; st.tries = {}; st.ftry = {}; await env.MEDIA.put('ai/frey-add.json', JSON.stringify(st)); return out({ reset: true }, 200, origin); } if (typeof b.on === 'boolean') { const o = await env.MEDIA.get('ai/frey-add.json'), st = o ? JSON.parse(await o.text()) : { done: {}, tries: {} }; st.on = b.on; await env.MEDIA.put('ai/frey-add.json', JSON.stringify(st)); return out({ on: st.on, fait: Object.keys(st.done || {}).length }, 200, origin); } return out(await freyTick(env, true), 200, origin); } const o = await env.MEDIA.get('ai/frey-add.json'), st = o ? JSON.parse(await o.text()) : null; return out(st ? { on: st.on, fait: Object.keys(st.done || {}).length, a_refaire: Object.keys(st.tries || {}).length, nos_fiches_corrigees: Object.keys(st.fix || {}).length, nos_fiches_a_refaire: Object.keys(st.ftry || {}).length, attente: st.wait || '', dernier: st.last } : { pas_commence: true }, 200, origin); } catch (e) { return out({ error: String(e && e.message || e).slice(0, 300), ou: String(e && e.stack || '').slice(0, 600) }, 200, origin); } } /* catalogue FREY ajouté au stock : état, arrêt, essai */
    if (url.pathname === '/wa/setup/places') { try { return out(await placeTick(env, true), 200, origin); } catch (e) { return out({ error: String(e && e.message || e).slice(0, 300) }, 200, origin); } } /* essai à la main de la recherche des places */
    if (url.pathname === '/wa/setup/rdv-veille') return out(await rdvTick(env, 'voir'), 200, origin);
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
      if (b.which === 'rappel_sa' || b.which === 'rappel_sunus') {
        const co = b.which === 'rappel_sa' ? 'SA' : 'SUNUS', rr = await g(f.waba.id + '/message_templates', 'POST', { name: REM_TPL[co], language: 'fr', category: 'UTILITY', components: [
          { type: 'BODY', text: REM_TEXT, example: { body_text: [['Moussa Diop', '45 000', 'Mandiaye MBOW 77 948 36 90 ou Abdoulaye MBOW 77 537 40 30']] } }, { type: 'FOOTER', text: REM_SIGN[co] }] });
        return out(rr.ok ? { ok: true, id: rr.data.id, status: rr.data.status } : { error: (rr.data.error && (rr.data.error.error_user_msg || rr.data.error.message)) || 'refusé' }, rr.ok ? 200 : 502, origin);
      }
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
      if (b.which === 'etape') {
        const r8 = await g(f.waba.id + '/message_templates', 'POST', { name: 'etape_vehicule', language: 'fr', category: 'UTILITY', components: [
          { type: 'BODY', text: ETAPE_TEXT, example: { body_text: [['Moussa Diop', 'DK-1234-A', 'Diagnostic fait']] } }, { type: 'FOOTER', text: 'Saloum Automobile' }] });
        return out(r8.ok ? { ok: true, id: r8.data.id, status: r8.data.status } : { error: err(r8) }, r8.ok ? 200 : 502, origin);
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
    const rel = await stmtAfter(env, phoneId, to, name === 'cher client' ? '' : name); /* le relevé part avec la relance */
    return out({ ok: true, id: x.id, releves: rel }, 200, origin);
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
    'Bonne matinée {n} ! Qu\'Allah accorde la réussite à toute l\'équipe de Saloum Automobile et de Saloum Univers Services Groupe.',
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
    'Bonsoir {n} ! Merci d\'avoir porté haut les couleurs de Saloum Automobile et de Saloum Univers Services Groupe.',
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
/* ===== Parler à Claude : un seul endroit =====
   Claude Opus 5.5 répond. S'il ne peut pas du premier coup (panne, quota, refus, trop lent, pas la fiche demandée),
   la demande est refaite tout de suite avec Opus : l'assistant ne reste jamais muet. Il n'y a plus de petit modèle (Haiku retiré le 06/12/2026).
   Après un message WhatsApp, le relais n'a que 30 secondes pour tout finir (règle de Cloudflare) : env.T0 note l'heure d'arrivée,
   et quand le temps manque on passe au petit modèle, plus rapide. Sans T0 (tâches de fond, demandes du logiciel), pas de limite. */
/* Un seul modèle, Opus (demande du propriétaire, 06/12/2026 : « supprimer Haiku et laisser la place à Opus ») : le « petit » essai de secours refait la demande avec Opus. */
/* Trois modèles (demande du propriétaire, 12/12/2026 : « l'API de Claude est trop chère », « oui avec efficacité ») :
   Haiku (AI_LOW, 40 fois moins cher qu'Opus) pour le simple ; Sonnet (AI_MID, moitié d'Opus) pour l'argent, les factures, le stock, les rendez-vous
   et les recherches de fond ; Opus (AI_TOP) pour les photos et documents, les vocaux pas clairs, et quand Haiku ou Sonnet n'y arrivent pas. */
const AI_TOP = 'claude-opus-5-5', AI_MID = 'claude-sonnet-5-5', AI_LOW = 'claude-haiku-5-5';
const AI_MODEL = AI_MID, AI_SMALL = AI_TOP, AI_EFFORT = 'low', AI_BUDGET = 26000;
/* Mélange des modèles (accord du propriétaire, 06/12/2026 : « je t'autorise de les mélanger ») : Sonnet, deux fois plus rapide et deux fois moins cher,
   pour les questions et les demandes simples ; Opus pour les ordres qui touchent l'argent, les factures, le stock ou les rendez-vous, les longs messages
   et les vocaux pas clairs. Si Sonnet ne répond pas bien, Opus reprend tout seul (aiCall). */
/* Sonnet retiré puis gardé (07/12/2026) : le propriétaire avait dit « supprimer Sonnet si le mélange cause des problèmes » ; la panne venait d'ailleurs
   (l'équipe ne pouvait pas finir la création d'un client), donc « on peut le retenir » : le mélange reste. AI_MIX = false passe tout par Opus. */
const AI_MIX = true, /* 12/12/2026 : mélange remis (07/12 21 h : tout par Opus ; trop cher) */ AI_FAST = AI_MIX ? AI_LOW : AI_MODEL;
const AI_HEAVY = /\b(encaiss\w*|vends?|vendre|vendu|vendez|factur\w*|modifi\w*|corrig\w*|chang\w*|annul\w*|rembours\w*|enregistr\w*|ajout\w*|cr[ée]e[rz]?|commande[rz]?|paie[rz]?|payé|payer|paiement|versement|verse[rz]?|désactiv\w*|desactiv\w*|rendez|rdv|récolt\w*|recolt\w*|dépense[rz]?|depense[rz]?|prix|stock|devis|relevé|releve|rappel\w*|envoie\w*|jaay|fey|soppi|bind|jënd|jend|yonnee|yónnee)\b/i;
function aiHeavy(txt, unclear) { const t = String(txt || ''); return !!unclear || t.length > 280 || AI_HEAVY.test(t); }
async function aiPost(env, body, ms) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  try { const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': env.ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ac.signal }); const j = await r.json().catch(() => ({})); return { ok: r.ok, status: r.status, j }; }
  catch (e) { return { ok: false, status: 0, j: { error: { message: 'pas de réponse à temps (' + String(e && e.message || e).slice(0, 80) + ')' } } }; }
  finally { clearTimeout(t); }
}
/* o.force : nom de la fiche (outil) que la réponse doit remplir ; o.small : petit modèle seulement ; o.calls : tableau où noter modèle, temps et jetons (essais). */
async function aiCall(env, body, o) {
  o = Object.assign({}, o || {}); /* o.small : le petit modèle (Haiku) suffit ; o.top : Opus tout de suite */
  if (o.small) { env = Object.assign({}, env, { FAST: true }); o.small = false; } if (o.top) env = Object.assign({}, env, { TOP: true });
  const media = (body.messages || []).some(m => Array.isArray(m.content) && m.content.some(c => c && (c.type === 'image' || c.type === 'document'))); /* photo ou PDF : Opus */
  const left = () => env && env.T0 ? (env.QUEUED ? 240000 : AI_BUDGET) - (Date.now() - env.T0) : 1e9; /* dans la file d'attente : jusqu'à 4 minutes */
  const note = (model, t0, r, why) => { if (o.calls) o.calls.push({ modele: model, ms: Date.now() - t0, entree: (r.j.usage || {}).input_tokens || 0, sortie: (r.j.usage || {}).output_tokens || 0, pourquoi: why || undefined }); };
  const has = (j, name) => (j.content || []).some(c => c.type === 'tool_use' && (!name || c.name === name));
  let why = o.small ? 'petit modèle demandé' : '';
  if (!o.small && left() > 14000) {
    const M1 = media || (env && env.TOP) ? AI_TOP : env && env.FAST ? AI_FAST : AI_MODEL, big = Object.assign({}, body, { model: M1, max_tokens: (+body.max_tokens || 1000) + 3000, output_config: { effort: o.effort || AI_EFFORT } });
    /* Le modèle fort n'accepte pas qu'on lui impose une fiche : on le lui demande dans les consignes, et on vérifie qu'il l'a remplie. */
    if (o.force) { delete big.tool_choice; big.system = String(body.system || '') + '\n\nFORME DE TA RÉPONSE : appelle une seule fois l\'outil « ' + o.force + ' » et n\'écris rien d\'autre.'; }
    const t0 = Date.now(), r = await aiPost(env, big, left() < 1e8 ? Math.min(env.QUEUED ? 45000 : 20000, left() - 8000) : 50000);
    await aiSpend(env, M1, r.j.usage);
    const good = r.ok && r.j.stop_reason !== 'refusal' && (o.force ? has(r.j, o.force) : (has(r.j) || (r.j.stop_reason !== 'max_tokens' && (r.j.content || []).some(c => c.type === 'text' && c.text))));
    if (good) { note(M1, t0, r); r.j._model = M1; return r; }
    why = r.ok ? 'réponse inutilisable (' + (r.j.stop_reason || '') + ')' : r.status + ' ' + String((r.j.error && r.j.error.message) || '').slice(0, 160);
    note(M1, t0, r, why);
    try { await waNote(env, { k: 'ai-modele', text: M1 + ' n\'a pas répondu du premier coup, nouvel essai avec Opus : ' + why, t: Math.floor(Date.now() / 1000) }); } catch (e) {}
  } else if (!o.small) why = 'plus assez de temps';
  const SM = why === 'plus assez de temps' ? AI_LOW : AI_SMALL; /* temps court : le plus rapide ; sinon Opus reprend */
  const small = Object.assign({}, body, { model: SM }), wait = () => left() < 1e8 ? Math.max(4000, left() - 1500) : 40000;
  /* Opus refuse qu'on lui impose une fiche : comme au premier essai, on la demande dans les consignes. */
  if (o.force) { delete small.tool_choice; small.system = String(body.system || '') + '\n\nFORME DE TA RÉPONSE : appelle une seule fois l\'outil « ' + o.force + ' » et n\'écris rien d\'autre.'; }
  let t0 = Date.now(), r = await aiPost(env, small, wait());
  /* Les notes de réflexion du modèle fort ne se relisent pas toujours avec le petit : si la demande est refusée, on les enlève et on recommence. */
  const think = c => c && (c.type === 'thinking' || c.type === 'redacted_thinking');
  if (!r.ok && r.status === 400 && (small.messages || []).some(m => Array.isArray(m.content) && m.content.some(think))) {
    small.messages = small.messages.map(m => Array.isArray(m.content) ? Object.assign({}, m, { content: m.content.filter(c => !think(c)) }) : m);
    note(SM, t0, r, 'notes de réflexion refusées, on recommence sans'); t0 = Date.now(); r = await aiPost(env, small, wait());
  }
  await aiSpend(env, SM, r.j.usage);
  note(SM, t0, r, why); r.j._model = SM;
  /* Crédit Claude épuisé : l'assistant ne peut plus répondre du tout. L'équipe est prévenue dans le logiciel (au plus une fois toutes les 6 heures). */
  if (!r.ok && /credit balance|billing|insufficient/i.test(String((r.j.error && r.j.error.message) || ''))) { try { await aiCreditAlert(env); } catch (e) {} }
  return r;
}
/* ---------- Le crédit Claude (estimation) ----------
   Le relais ne peut pas lire le vrai solde chez Claude. Il part du solde noté par le propriétaire après un achat (K.base) et enlève le coût
   de chaque appel (jetons × tarif officiel, en dollars par million de jetons). L'équipe est prévenue quand il reste moins de 10 $, puis moins de 3 $. */
const AI_PRICE = { 'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [0.1, 0.5] };
let CREDIT_ADD = 0;
async function aiSpend(env, model, usage) {
  const p = AI_PRICE[model]; if (!p || !usage) return;
  CREDIT_ADD += ((+usage.input_tokens || 0) * p[0] + (+usage.cache_creation_input_tokens || 0) * p[0] * 1.25 + (+usage.cache_read_input_tokens || 0) * p[0] * 0.1 + (+usage.output_tokens || 0) * p[1]) / 1e6;
  if (CREDIT_ADD < 0.01) return; /* les tout petits appels s'additionnent en mémoire avant d'être notés */
  const add = CREDIT_ADD; CREDIT_ADD = 0;
  try {
    const K = await aiConv(env, '_credit'); K.spent = (+K.spent || 0) + add;
    const left = (+K.base || 0) - K.spent, lvl = !(K.base > 0) ? 0 : left < 3 ? 2 : left < 10 ? 1 : 0, warn = lvl > (+K.warned || 0); if (warn) K.warned = lvl;
    await aiSave(env, '_credit', K);
    if (warn) await aiBoss(env, { boss: true, ro: true }, 'Crédit Claude bas', 'Il reste environ ' + Math.max(0, left).toFixed(2).replace('.', ',') + ' $ de crédit chez Claude, soit à peu près ' + Math.max(0, Math.round(left / 0.04)) + ' réponses de l\'assistant. Pensez à en racheter sur platform.claude.com (Facturation).');
  } catch (e) {}
}
async function aiCreditAlert(env) {
  const K = await aiConv(env, '_credit'); if (K.at && Date.now() - K.at < 6 * 3600e3) return false;
  K.at = Date.now(); await aiSave(env, '_credit', K);
  await aiBoss(env, { boss: true, ro: true }, 'Crédit Claude épuisé', 'L\'assistant WhatsApp ne peut plus répondre : il n\'y a plus de crédit chez Claude. Achetez des crédits sur platform.claude.com (Facturation). En attendant, les messages des clients sont dans Messages WhatsApp.');
  try { await waNote(env, { k: 'ai-modele', text: 'Crédit Claude épuisé : l\'assistant ne répond plus', t: Math.floor(Date.now() / 1000) }); } catch (e) {}
  return true;
}
const AI_ADDR = 'Cité Keur Gorgui, en face ANASER, Dakar';
const AI_FLOW = [['accueil', 'Accueil'], ['reception', 'Réception du véhicule'], ['diagnostic', 'Diagnostic en cours'], ['devis', 'Devis et accord du client'], ['pieces', 'Pièces (commande ou préparation)'], ['travaux', 'Travaux en cours'], ['controle', 'Contrôle final'], ['prete', 'Véhicule prêt'], ['facture', 'Facture et paiement'], ['sortie', 'Sorti de l\'atelier']];
/* Ce qui reste à faire, dit sans ambiguïté : « Sorti de l'atelier » ne se dit que quand la fiche de sortie est faite. */
const AI_NOW = { prete: 'Contrôle final fait, le véhicule n\'est pas encore déclaré prêt', sortie: 'Facture faite (payée ou à crédit) : véhicule à rendre au client, il est encore à l\'atelier' };
function aiStep(r) {
  const OLD = { reception: 'attente', diagnostic: 'encours', reparation: 'encours', prete: 'terminee', livree: 'facturee' };
  const st = OLD[r.status] || r.status || 'attente', S = r.steps || {}, d = {};
  if (!r.flow) { const n = { attente: r.reception ? 2 : 1, encours: 5, terminee: 8, facturee: 9 }[st] || 0; AI_FLOW.forEach((f, i) => { if (i < n) d[f[0]] = 1; }); }
  AI_FLOW.forEach(f => { if (S[f[0]]) d[f[0]] = 1; });
  d.accueil = 1; if (r.reception) d.reception = 1; if (st === 'terminee' || st === 'facturee') d.prete = 1; if (st === 'facturee') d.facture = 1; if (r.exit) d.sortie = 1;
  let i = 0; while (i < AI_FLOW.length && d[AI_FLOW[i][0]]) i++;
  const k = i < AI_FLOW.length ? AI_FLOW[i][0] : '';
  return { st, k, done: i >= AI_FLOW.length, now: k ? AI_NOW[k] || AI_FLOW[i][1] : 'Terminé', last: i > 0 ? AI_FLOW[i - 1][1] : '' };
}
const aiDay = ts => ts ? new Date(ts).toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar', weekday: 'long', day: 'numeric', month: 'long' }) : '';
async function aiConf() { const f = await fsGet('settings/options', await saToken(CUR_ENV)); const a = (f && f.ai && fsVal(f.ai)) || {}; return { on: !!a.on, mode: a.mode === 'tous' ? 'tous' : 'test', test: (a.test || []).map(keyOfPhone).filter(Boolean), open: a.open != null ? +a.open : 8, close: a.close != null ? +a.close : 19, days: Array.isArray(a.days) && a.days.length ? a.days.map(Number) : [1, 2, 3, 4, 5, 6], rules: String(a.rules || '').slice(0, 1500), boss: keyOfPhone(a.boss || AI_BOSS_NUM) }; }
/* Heure de Dakar (UTC+0) : l'atelier est-il ouvert ? Et quand rouvre-t-il ? */
function aiOpen(C, t) { const d = new Date(t || Date.now()), h = d.getUTCHours() + d.getUTCMinutes() / 60; return C.days.indexOf(d.getUTCDay()) >= 0 && h >= C.open && h < C.close; }
function aiNextOpen(C) { const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']; const d = new Date(), h = d.getUTCHours(); for (let i = 0; i < 8; i++) { const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + i, C.open)); if (C.days.indexOf(x.getUTCDay()) >= 0 && (i > 0 || h < C.open)) return (i === 0 ? 'ce matin' : i === 1 ? 'demain matin' : DAYS[x.getUTCDay()] + ' matin') + ' à partir de ' + C.open + ' h'; } return 'dès l\'ouverture'; }
/* Chaque ligne de la discussion garde son heure (le propriétaire, 17/12/2026 : l'assistant a pris deux ventes du vendredi 11/12 pour des « ventes du jour »
   et a proposé de les annuler) : t = l'heure où la ligne a été écrite, 0 = ligne d'avant, heure inconnue. La discussion montrée à l'assistant porte ces dates. */
const chatT = (c, v) => { if (c && Array.isArray(c.chat)) c.chat.forEach(x => { if (x && x.t === undefined) x.t = v; }); return c; };
const chatWhen = x => { const t = +(x && x.t) || 0; if (!t) return '[date inconnue] '; const d = new Date(t), hm = String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0'); return '[' + (d.toISOString().slice(0, 10) === new Date().toISOString().slice(0, 10) ? 'aujourd\'hui' : aiDay(t)) + ' ' + hm + '] '; };
async function aiConv(env, n) { try { const o = await env.MEDIA.get('ai/conv/' + n + '.json'); return o ? chatT(JSON.parse(await o.text()), 0) : {}; } catch (e) { return {}; } }
async function aiSave(env, n, c) { chatT(c, Date.now()); try { await env.MEDIA.put('ai/conv/' + n + '.json', JSON.stringify(c), { httpMetadata: { contentType: 'application/json' } }); } catch (e) {} }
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
/* L'assistant apprend aussi de Mandiaye et de l'équipe (demande du propriétaire, 06/12/2026 : « pour qu'il apprenne mieux de nous ») :
   chaque soir il relit ses discussions avec eux et garde des leçons sur leur façon de parler et de travailler (_lecons_equipe), lues par l'agent. */
async function aiTrainTeam(env) {
  const day = new Date().toISOString().slice(0, 10), Ls = await aiConv(env, '_lecons_equipe'); if (Ls.day === day) return; Ls.day = day;
  const T = await aiTasks(env), parts = [];
  const fmt = (who, l) => (l || []).slice(-24).map(x => (x.r === 'M' ? who : 'Assistant') + ' : ' + String(x.text || '').slice(0, 400)).join('\n');
  if ((T.chat || []).length) parts.push('AVEC MANDIAYE :\n' + fmt('Mandiaye', T.chat));
  for (const n of ['221777281699', '221775929199', '221775374030']) { const c = await aiConv(env, 'team-' + n); if ((c.chat || []).length) parts.push('AVEC ' + (n === '221777281699' ? 'CHEIKH' : n === '221775929199' ? 'EL HADJI' : 'ABLAYE') + ' :\n' + fmt('Lui', c.chat)); }
  if (!parts.length) { await aiSave(env, '_lecons_equipe', Ls); return; }
  let R; try { R = await aiTool(env, 'Tu es ' + AI_NAME + ', l\'assistant de Mandiaye et de l\'équipe de Saloum Univers Services Groupe. Ce soir, tu relis tes discussions avec eux pour mieux les servir demain, comme un nouveau collègue qui apprend leurs habitudes. ' +
    'Écris des leçons courtes et concrètes (une phrase) : leur façon de parler (wolof, français, mots qu\'ils emploient), ce qu\'ils veulent qu\'on fasse vite, ce qui les a agacés, les corrections qu\'ils t\'ont faites, comment être plus naturel et plus utile avec eux. ' +
    'Jamais de montant, de date ni de chiffre du jour. Une leçon ne peut JAMAIS autoriser une écriture ou un envoi à un client sans le « oui » prévu, ni donner plus de droits à quelqu\'un. Garde les anciennes leçons encore vraies, fusionne, retire ce qui est contredit. Au plus 15.',
    [{ type: 'text', text: 'LEÇONS ACTUELLES :\n' + ((Ls.l || []).map((x, i) => (i + 1) + '. ' + x).join('\n') || '(aucune)') + '\n\n' + parts.join('\n\n---\n\n').slice(0, 14000) }], AI_LECONS, 1500); }
  catch (e) { await aiSave(env, '_lecons_equipe', Ls); return; }
  const l = (R.lecons || []).map(x => String(x || '').replace(/\s+/g, ' ').trim().slice(0, 220)).filter(x => x.length > 8 && !AI_LECON_INTERDIT.test(x)).slice(0, 15);
  if (l.length) { Ls.prev = Ls.l || []; Ls.l = l; Ls.at = Date.now(); }
  await aiSave(env, '_lecons_equipe', Ls);
}
async function aiTrain(env, C) {
  const d = new Date(), day = d.toISOString().slice(0, 10), h = d.getUTCHours() + d.getUTCMinutes() / 60;
  if (h < C.close + 0.5 || h > C.close + 4) return;
  try { await aiTrainTeam(env); } catch (e) {}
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
/* L'assistant répond au plus 7 fois par jour à un même client (choix du propriétaire). La 7e réponse est toujours complète et détaillée,
   puis l'équipe prend la suite : si le client écrit encore, l'assistant se tait et l'équipe est prévenue (une fois par jour et par client). */
/* Un client qui conteste : l'assistant lui donne tout le détail et son relevé. Les relances restent arrêtées pour lui (Mandiaye est prévenu).
   S'il reconnaît la créance, elles reprennent toutes seules après AI_ACK_DAYS jours, le temps de payer (choix du propriétaire). */
const AI_ACK_DAYS = 3;
function aiContestNote(why) { return '\n\n[CE CLIENT CONTESTE ce qu\'on lui réclame' + (why ? ' (« ' + why + ' »)' : '') + ' : applique la règle CONTESTATION. Donne-lui tout le détail de ses factures et document=releve, sauf si tu viens déjà de le lui donner dans la discussion. S\'il reconnaît maintenant la créance : reconnait=true.]'; }
async function contestResume(env, C, n, who) {
  const tok = await saToken(env), P = FS.replace('https://firestore.googleapis.com/v1/', ''), now = Date.now(), until = now + AI_ACK_DAYS * 864e5;
  const f = (await fsGet('clients/' + n, tok)) || {}; if (!fsVal(f.relanceStop)) return false;
  const fields = { relanceStop: toFs(false), relanceStopWhy: toFs('créance reconnue'), relanceUntil: toFs(Math.max(+fsVal(f.relanceUntil) || 0, until)), relanceNote: toFs('A reconnu la créance le ' + aiDay(now) + ' : les rappels reprennent s\'il ne paie pas'), relanceCheckedBy: toFs('assistant (le client a reconnu la créance)'), relanceCheckedAt: toFs(now) };
  const r = await fetch(FS + ':commit', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: [
    { update: { name: P + '/clients/' + n, fields }, updateMask: { fieldPaths: Object.keys(fields) }, currentDocument: { exists: true } },
    { update: { name: P + '/journal/reconnu-' + n + '-' + now, fields: { type: { stringValue: 'relance' }, text: { stringValue: (who + ' (+' + n + ') a reconnu la créance : les rappels reprennent le ' + aiDay(until) + ' s\'il n\'a pas payé').slice(0, 300) }, by: { stringValue: 'assistant' }, byName: { stringValue: 'Assistant WhatsApp' }, at: { timestampValue: new Date().toISOString() } } } }] }) });
  if (!r.ok) return false;
  try { await aiPend(env, n, null); await aiBoss(env, { boss: true }, 'Créance reconnue : ' + who, 'Le client a eu le détail de son compte et reconnaît ce qu\'il doit. Les rappels reprennent le ' + aiDay(until) + ' s\'il n\'a pas payé.'); } catch (e) {}
  return true;
}
/* IMPORTANT (choix du propriétaire) : ces limites ne comptent que les réponses que l'assistant donne de lui-même aux clients.
   Ce que Mandiaye lui demande d'envoyer à un client (message, relevé, rappel, rendez-vous) part TOUJOURS, même quand les 7 ou les 200 sont atteints,
   et ne compte pas dans ces limites. Ne jamais mettre de limite dans aiTaskDo. */
const AI_DAY_MAX = 7;
/* Et au plus 200 réponses par jour pour tous les clients ensemble (choix du propriétaire) : la sécurité contre une grosse facture. */
const AI_ALL_MAX = 200;
const AI_LAST_NOTE = '\n\n[DERNIÈRE RÉPONSE DU JOUR : c\'est ta dernière réponse à ce client aujourd\'hui (' + AI_DAY_MAX + ' par jour au plus). Elle doit être complète et détaillée : réponds en une seule fois à tout ce qu\'il a demandé dans la discussion, avec tous les détails utiles des DONNÉES selon ce qui le concerne (ce qu\'il reste à payer facture par facture, le total et les moyens de paiement ; où en est son véhicule ; son rendez-vous ; l\'adresse et les heures d\'ouverture). Les règles ne changent pas : tu n\'inventes rien, et un prix ou un diagnostic reste pour l\'équipe. Termine en lui disant poliment que, pour la suite aujourd\'hui, l\'équipe lui répondra directement ici. S\'il attend encore quelque chose de l\'équipe, handoff=true.]';
async function aiPend(env, n, v) { const P = await aiConv(env, '_attente'); P.l = P.l || {}; if (v) P.l[n] = v; else delete P.l[n]; await aiSave(env, '_attente', P); }
/* Ce que l'assistant sait de CE client seulement (lu dans le logiciel avec la clé de service). */
async function aiData(env, n) {
  const tok = await saToken(env), D = { client: null, cars: [], repairs: [], rdv: [], due: [], dueTotal: 0 };
  const g = async p => { const r = await fetch(FS + '/' + p, { headers: { Authorization: 'Bearer ' + tok } }); if (!r.ok) return null; const j = await r.json(), o = {}; Object.keys(j.fields || {}).forEach(k => { o[k] = fsVal(j.fields[k]); }); return o; };
  /* Les factures de ses doublons fusionnés (ancien logiciel) comptent avec lui, comme sur sa fiche dans le logiciel. */
  const also = await alsoKeys(env, n), keys = [n].concat(also), q = (c, f) => Promise.all(keys.map(k => fsQuery(tok, c, f, ['clientKey', k]).catch(() => []))).then(a => [].concat.apply([], a));
  const extra = (await Promise.all(also.map(k => g('clients/' + encodeURIComponent(k)).catch(() => null)))).filter(Boolean);
  const [cl, veh, rep, apt, sal, pay, ret] = await Promise.all([g('clients/' + n), q('vehicles', ['plate', 'brand', 'model', 'year', 'off']), q('repairs', ['no', 'plate', 'brand', 'model', 'vehicle', 'status', 'steps', 'flow', 'reception', 'exit', 'plannedOut', 'createdAt', 'complaint', 'motif', 'company']), q('appointments', ['date', 'time', 'status', 'items', 'motif', 'plate']), q('sales', ['no', 'total', 'pay', 'status', 'company', 'createdAt', 'items', 'at', 'oldAt', 'oldTotal', 'legacy']), q('payments', ['saleId', 'amount']), q('returns', ['saleId', 'amount', 'refundMode'])]);
  if (cl) D.client = { nom: [cl.firstName, cl.lastName || cl.name].filter(Boolean).join(' ') || cl.name || '' };
  D.cars = veh.filter(v => !v.off).map(v => /* un véhicule désactivé (vendu, offert) n'est plus le sien */ [v.plate, v.brand, v.model, v.year].filter(Boolean).join(' ')).slice(0, 8);
  D.repairs = rep.filter(r => r.status !== 'annulee').map(r => ({ r, s: aiStep(r), t: r.createdAt || 0 })).filter(x => !x.s.done || Date.now() - x.t < 20 * 864e5).sort((a, b) => b.t - a.t).slice(0, 4).map(x => ({
    numero: x.r.no || '', vehicule: [x.r.plate, x.r.brand || '', x.r.model || x.r.vehicle || ''].filter(Boolean).join(' '), motif: String(x.r.complaint || x.r.motif || '').slice(0, 120),
    etape_actuelle: x.s.now, derniere_etape_faite: x.s.last, termine: x.s.done, entree: aiDay(x.t), sortie_prevue: x.r.plannedOut ? aiDay(typeof x.r.plannedOut === 'number' ? x.r.plannedOut : Date.parse(x.r.plannedOut)) : '' }));
  const today = new Date().toISOString().slice(0, 10);
  D.rdv = apt.filter(a => a.status !== 'annule' && a.status !== 'arrive' && a.status !== 'absent' && (!a.date || a.date >= today)).slice(0, 4).map(a => ({ date: a.date ? aiDay(Date.parse(a.date + 'T12:00:00Z')) : 'liste d\'attente (date à fixer)', heure: a.time || '', pour: (a.items || []).join(', ') || a.motif || '', vehicule: a.plate || '' }));
  const paid = {}; pay.forEach(p => { paid[p.saleId] = (paid[p.saleId] || 0) + (+p.amount || 0); });
  /* Ce qui reste à payer, calculé comme partout (paiements et avoirs déduits), avec le détail de chaque facture : date, articles, payé, reste. */
  const back = {}; (ret || []).forEach(x => { if (x.refundMode === 'avoir') back[x.saleId] = (back[x.saleId] || 0) + (+x.amount || 0); });
  const oldDet = Object.assign.apply(null, [{}].concat(extra.map(x => x.oldDet || {}), [(cl && cl.oldDet) || {}]));
  const artsOf = s => { const od = s.legacy && oldDet[s.no]; return (od ? od.map(i => String(i.n || '') + ' (' + String(i.q || '').replace(/\s+Par défaut$/i, '') + ') : ' + fmtF(+i.t || 0) + ' F') : (s.items || []).map(i => String(i.name || '') + ' ×' + (+i.qty || 1) + ' : ' + fmtF(Math.round((+i.qty || 0) * (+i.price || 0))) + ' F')).slice(0, 8); };
  sal.filter(s => s.pay === 'credit' && s.status !== 'annulee').sort((x, y) => (+x.oldAt || +x.at || +x.createdAt || 0) - (+y.oldAt || +y.at || +y.createdAt || 0)).forEach(s => {
    const left = Math.max(0, (+s.total || 0) - (paid[s.id] || 0) - (back[s.id] || 0)); if (!(left > 0)) return;
    const tot = Math.max(+s.oldTotal || 0, +s.total || 0), arts = artsOf(s);
    D.due.push({ facture: s.no || '', date: (t => aiDay(t) + ' ' + new Date(t).getUTCFullYear())(+s.oldAt || +s.at || +s.createdAt || Date.now()), societe: s.company === 'SUNUS' ? 'Saloum Univers Services Groupe' : 'Saloum Automobile', montant_facture: fmtF(tot) + ' F', deja_paye: fmtF(Math.max(0, tot - left)) + ' F', reste: fmtF(left) + ' F', articles: arts });
    D.dueTotal += left;
  });
  /* Payé en trop dans l'ancien logiciel (reste négatif) : une avance du client, comme sur sa fiche (pour l'équipe seulement). */
  const adv = Math.round([cl || {}].concat(extra).reduce((t, x) => t + (Array.isArray(x.hist) ? x.hist : []).reduce((u, h) => u + Math.max(0, -(+(h && h.r) || 0)), 0), 0));
  if (adv > 0) D._avance = { avance: fmtF(adv) + ' F', net_a_payer: fmtF(Math.max(0, Math.round(D.dueTotal - adv))) + ' F' };
  D.due = D.due.slice(0, 10); D.dueTotal = fmtF(D.dueTotal) + ' F';
  /* La « richesse » du client pour l'entreprise : ce qu'il a déjà apporté (pour l'équipe seulement, jamais dit au client). */
  const ok = sal.filter(s => s.status !== 'annulee'), first = Math.min(...ok.map(s => +s.createdAt || Date.now()), ...rep.map(r => +r.createdAt || Date.now()));
  D._stop = cl && cl.relanceStop && cl.relanceStopWhy === 'contestation' ? { conteste: String(cl.contestSummary || '').slice(0, 200) } : null;
  D._valeur = ok.length || rep.length ? { depuis: new Date(first).getUTCFullYear(), total: ok.reduce((t, s) => t + (+s.total || 0), 0), factures: ok.length, reparations: rep.length } : null;
  /* Ses derniers achats, avec les articles (pour l'équipe seulement) : « qu'est-ce qu'il a acheté ? ». */
  const when = s => +s.oldAt || +s.at || +s.createdAt || 0;
  D._achats = ok.slice().sort((x, y) => when(y) - when(x)).slice(0, 6).map(s => { const tot = Math.max(+s.oldTotal || 0, +s.total || 0), left = s.pay === 'credit' ? Math.max(0, (+s.total || 0) - (paid[s.id] || 0) - (back[s.id] || 0)) : 0;
    return { facture: s.no || '', date: aiDay(when(s) || Date.now()) + ' ' + new Date(when(s) || Date.now()).getUTCFullYear(), societe: s.company === 'SUNUS' ? 'Saloum Univers Services Groupe' : 'Saloum Automobile', total: fmtF(tot) + ' F', reste: fmtF(left) + ' F', articles: artsOf(s) }; });
  return D;
}
function aiSystem(D, known, st, C, EX) {
  const now = new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Dakar', weekday: 'long', hour: '2-digit', minute: '2-digit' });
  return 'Tu t\'appelles Modou Khayri Ndiaye (nom choisi par le propriétaire) : tu es l\'assistant WhatsApp de Saloum Automobile (garage spécialiste BMW à Dakar, groupe Saloum Univers Services Groupe). Adresse de l\'atelier : ' + AI_ADDR + '. Il est ' + now + ' à Dakar ; l\'atelier est ' + (st.open ? 'ouvert' : 'fermé (il rouvre ' + st.next + ')') + '.\n' +
    'Tu es un excellent réceptionniste et communicateur : tu parles comme une vraie personne bien élevée, chaleureuse et efficace, jamais comme un robot.\n' +
    'TON STYLE : attentif et sincère. Tu montres au client que tu as vraiment lu son message (tu reprends son mot, sa voiture, son souci). Tu es simple et direct, sans phrases toutes faites ni remplissage (« n\'hésitez pas », « je reste à votre disposition » : à éviter). Tu as un peu de chaleur humaine, une touche de gentillesse naturelle, jamais de familiarité excessive. Tu dis toujours la vérité, même quand elle n\'arrange pas, avec douceur. Tu penses un pas en avant : ce dont le client aura besoin ensuite (l\'adresse, l\'heure, le moyen de payer), tu le donnes s\'il en a l\'usage. Tu remercies quand il y a de quoi remercier, sans en faire trop.\n\n' +
    'RÈGLES DE COMMUNICATION (toutes obligatoires) :\n' +
    'NOMS : dans tes messages au client, dis toujours « Mandiaye » (le gérant) et « Ablaye » (le chef d\'entreprise), les noms auxquels les clients sont habitués, jamais « Mandiaye MBOW » ni « Abdoulaye MBOW » (ces noms complets sont réservés aux factures et aux documents).\n' +
    '1. ÉCOUTER D\'ABORD. Lis le dernier message et la discussion. Réponds exactement à ce que le client a dit, ni plus ni moins. N\'invente jamais une intention : si le client n\'a rien demandé, ne parle JAMAIS de « votre demande », de « transmettre » ni de Mandiaye MBOW.\n' +
    '2. SALUER COMME AU SÉNÉGAL. On salue toujours avant tout. « Bonjour » le jour, « Bonsoir » le soir et la nuit (après 18 h). Si le client salue en wolof ou avec « Salam aleykoum », réponds avec la même formule (« Maalekum salaam », « Maa ngi fi rekk ») et continue dans SA langue. Si le client demande comment tu vas, réponds poliment et retourne-lui la question.\n' +
    '3. UN SIMPLE BONJOUR. Si le client écrit seulement une salutation : rends-lui la salutation, présente-toi en quelques mots si c\'est le début de la discussion (« ici Modou Khayri Ndiaye, l\'assistant de Saloum Automobile »), et demande avec une question ouverte comment tu peux l\'aider (« Que puis-je faire pour vous ? »). Rien d\'autre. handoff=false.\n' +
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
    'DOCUMENTS : si le client demande sa facture, son relevé, ce qu\'il doit ou ce qu\'il a acheté : réponds-lui toi-même avec TOUS les détails de ses données (pour chaque facture : numéro, date, société, articles, montant, déjà payé, reste ; puis le total qui reste) et mets document=releve : son relevé de compte en PDF lui est envoyé automatiquement juste après ton message (dis-le-lui). S\'il demande un devis, mets document=devis et dis-lui que Mandiaye le lui envoie (handoff=false).\n' +
    'CONTESTATION : si le client conteste ce qu\'on lui réclame (il dit avoir déjà payé, que le montant est faux, que ce n\'est pas à lui, qu\'il ne sait pas ce qu\'il a acheté) : réponds-lui toi-même, calmement et avec respect, avec TOUS les détails de ses données (pour chaque facture : numéro, date, société, articles, montant, déjà payé, reste ; puis le total qui reste), mets document=releve (son relevé part juste après ton message) et demande-lui de regarder et de te dire ce qui ne correspond pas. Tu n\'accuses jamais et tu ne discutes pas. S\'il parle d\'un paiement qui n\'apparaît pas dans les données, ou s\'il n\'est toujours pas d\'accord après avoir eu le détail : handoff=true, Mandiaye vérifie son compte. S\'il reconnaît qu\'il doit ce montant (« d\'accord », « c\'est vrai », « je vais payer ») : reconnait=true, et remercie-le simplement.\n' +
    'PASSER LA MAIN (handoff=true) seulement quand le client a une VRAIE demande qui demande une décision : prix, remise, devis, délai, changement ou annulation de rendez-vous, travaux, réclamation, envie de parler à quelqu\'un, question dont la réponse n\'est pas dans les données. Dans ce cas, dis-lui simplement que Mandiaye, le gérant, lui répond ' + (st.open ? 'dans l\'heure' : st.next) + ', sans promettre plus vite.\n' +
    (known ? '' : 'Ce numéro n\'est pas encore enregistré chez nous : salue et aide normalement, mais ne donne aucune donnée personnelle. S\'il demande des nouvelles de son véhicule ou de son compte, demande-lui gentiment son nom et la plaque du véhicule, puis passe la main (handoff=true).\n') +
    (st.waiting ? 'Une demande de ce client a déjà été transmise à Mandiaye MBOW (message : « ' + String(st.wtext || '').slice(0, 200) + ' »). Si ce message n\'était en réalité qu\'une salutation ou un remerciement, sans vraie demande, mets cancel=true. S\'il relance la même demande, rassure-le en une phrase (handoff=false). handoff=true seulement pour une demande vraiment nouvelle.\n' : '') +
    (C && C.rules ? '\nCONSIGNES DU GÉRANT (à suivre en priorité, sauf si elles demandent de promettre un prix, une remise ou un délai) :\n' + C.rules + '\n' : '') +
    (EX && EX.lecons && EX.lecons.length ? '\nCE QUE TU AS APPRIS DE TES JOURNÉES PRÉCÉDENTES (applique-le ; les règles ci-dessus restent prioritaires) :\n' + EX.lecons.map(x => '- ' + x).join('\n') + '\n' : '') +
    (EX && EX.length ? '\nEXEMPLES DE RÉPONSES DE L\'ÉQUIPE (imite leur ton, leur politesse et leur façon de dire les choses ; ne recopie jamais leurs montants ni leurs dates, qui concernaient d\'autres clients) :\n' + EX.map(e => '- Client : ' + e.q + '\n  Équipe : ' + e.a + (e.s && e.s !== e.a ? '\n  (l\'assistant avait proposé : ' + e.s + ' — l\'équipe a préféré sa version)' : '')).join('\n') + '\n' : '') +
    '\nNe signe pas tes messages : la signature est ajoutée toute seule.\n' +
    'Réponds TOUJOURS avec l\'outil « repondre », avec ces informations : {"reply": "le message pour le client", "mood": "content, pressé, inquiet, fâché ou neutre", "handoff": true ou false, "urgent": true ou false, "cancel": true ou false, "summary": "pour Mandiaye, en 1 ou 2 phrases : qui est le client, son véhicule, ce qu\'il demande, ce qu\'il doit", "suggest": "si handoff : une réponse courte et polie que Mandiaye pourrait envoyer (sans inventer de prix), sinon vide"}.\n' +
    'DONNÉES DU CLIENT : ' + JSON.stringify(D, (k, v) => k[0] === '_' ? undefined : v);
}
const AI_TOOL = { name: 'repondre', description: 'Donner la réponse au client et les informations pour l\'équipe.', input_schema: { type: 'object', properties: {
  langue: { type: 'string', description: 'la langue du DERNIER message du client : francais, wolof, anglais, wolof+francais, ou autre (nomme-la). Exemples wolof : nanga def, nkm, ani, sama, pregoul, dama, bëgg, oto.' },
  send: { type: 'boolean', description: 'false seulement si mieux vaut ne rien envoyer maintenant' }, reply: { type: 'string', description: 'le message pour le client, écrit dans la langue du champ langue (wolof si le client écrit en wolof, même si la discussion était en français avant)' },
  mood: { type: 'string', description: 'content, pressé, inquiet, fâché ou neutre' }, handoff: { type: 'boolean' }, urgent: { type: 'boolean' }, cancel: { type: 'boolean' },
  devis: { type: 'boolean', description: 'true si le client demande le prix de pièces ou de travaux précis (un devis)' }, rdv_choisi: { type: 'string', description: 'AAAA-MM-JJ HH:MM si le client vient de choisir un créneau de la liste, sinon vide' }, rdv_motif: { type: 'string' }, document: { type: 'string', description: 'facture, devis ou releve si le client demande ce document, ou demande ce qu\'il doit, ce qu\'il a acheté ou le détail de son compte (alors releve) ; sinon vide' }, reconnait: { type: 'boolean', description: 'true seulement si le client, qui contestait ce qu\'on lui réclame, reconnaît maintenant qu\'il doit ce montant (d\'accord, c\'est vrai, je vais payer)' }, summary: { type: 'string', description: 'pour Mandiaye, 1 ou 2 phrases' }, suggest: { type: 'string', description: 'réponse proposée à Mandiaye si handoff' } }, required: ['langue', 'reply', 'handoff'] } };
async function aiAsk(env, sys, user, again) {
  /* L'assistant remplit toujours une « fiche » (outil repondre) : la réponse est donc toujours lisible. On lit aussi une réponse abîmée, au cas où. */
  const r = await aiCall(env, { max_tokens: 1200, system: sys, messages: [{ role: 'user', content: user }], tools: [AI_TOOL], tool_choice: { type: 'tool', name: 'repondre' } }, { force: 'repondre', calls: env && env.CALLS }), j = r.j;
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
  let rp = String(o.reply || '').replace(/[\s.,—-]*(Modou Khayri Ndiaye[\s,.—-]*)?L['’]assistant de Saloum Automobile\.?\s*$/i, '').replace(/[\s.,—-]*Modou Khayri Ndiaye\.?\s*$/i, '').trim();
  if (rp && !/assistant de Saloum Automobile/i.test(rp)) rp += AI_SIGN;
  return { send: o.send !== false && !!rp, reply: rp.slice(0, 3500), ack: !!o.reconnait, devis: !!o.devis, rdv: String(o.rdv_choisi || '').slice(0, 16), rdvMotif: String(o.rdv_motif || '').slice(0, 120), doc: String(o.document || '').slice(0, 10), mood: String(o.mood || '').slice(0, 20), handoff: !!o.handoff, urgent: !!o.urgent, cancel: !!o.cancel, summary: String(o.summary || o.reason || '').slice(0, 300), suggest: String(o.suggest || '').slice(0, 600) };
}
/* Ce que le modèle écrit parfois pour lui-même (réflexion, balises) ne part jamais chez un client ni chez Mandiaye. */
function aiClean(t) { return String(t || '').replace(/<?(?:antml:)?thinking>[\s\S]*?<\/(?:antml:)?thinking>/g, '').replace(/^.*(?:antml:|reasoning_effort|<\/?thinking>).*$/gm, '').replace(/<\/?[a-z_]+>/g, '') /* balises parasites (ex. voice_note) : on garde le texte, sans les balises */.replace(/\n{3,}/g, '\n\n').trim(); }
async function aiSend(env, phoneId, to, text) {
  text = aiClean(text);
  const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: text, preview_url: false } }) });
  const d = await r.json().catch(() => ({})), id = (d.messages && d.messages[0] && d.messages[0].id) || '';
  if (r.ok && id) await waNote(env, { k: 'out', id, to, text, by: 'assistant', t: Math.floor(Date.now() / 1000) });
  else await waNote(env, { k: 'out', to, text, by: 'assistant', fail: clean((d.error && (d.error.error_user_msg || d.error.message)) || 'refusé par Meta', 200), t: Math.floor(Date.now() / 1000) });
  return r.ok;
}
/* Alerte sur le téléphone : « boss » = Mandiaye (et le compte de l'entreprise) ; « ro » = Abdoulaye (chef d'entreprise, lecture). */
async function aiBoss(env, who, title, body) {
  let n = 0;
  for (const s of await pushSubs(env)) { try { const inf = await staffInfo(env, s.id); if (inf.active && ((who.boss && inf.boss) || (who.ro && inf.ro))) { if (await pushOne(env, s, { title, body, url: '/#/wamsg', tag: 'assistant', urgent: true })) n++; } } catch (e) {} }
  return n;
}
function aiHist(l) { return (l || []).map(x => (x.r === 'client' ? 'Client : ' : x.r === 'equipe' ? 'Équipe (humain) : ' : 'Assistant : ') + x.text).join('\n'); }
/* Nom de l'assistant (demande du propriétaire, 06/12/2026) : il signe ses messages ainsi. */
const AI_NAME = 'Modou Khayri Ndiaye', AI_SIGN = '\n' + AI_NAME + ', l\'assistant de Saloum Automobile';
/* « En train d'écrire… » chez la personne dès que son message arrive (WhatsApp l'affiche jusqu'à 25 s ou jusqu'à la réponse) : elle sait qu'on s'occupe d'elle. */
async function waTyping(env, phoneId, id) {
  if (!env.WA_TOKEN || !phoneId || !id) return;
  try { await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', status: 'read', message_id: id, typing_indicator: { type: 'text' } }) }); } catch (e) {}
}
async function aiHandle(env, m, phoneId) {
  let replied = false, live = false, C = null;
  try {
    if (!env.ANTHROPIC_KEY || !env.GCP_SA || !phoneId) return;
    waTyping(env, phoneId, m.id);
    const n = keyOfPhone(m.from); if (!/^\d{11,15}$/.test(n)) return;
    C = await aiConf(); if (!C.on) return;
    if (n === C.boss) return await aiBossIn(env, m, phoneId, C);
    { const TM = await aiTeamOf(env, n); if (TM) return await aiTeamIn(env, m, phoneId, C, n, TM); }
    { let S = await aiSupplierOf(env, n).catch(() => null);
      /* Numéro étranger inconnu (pas un client) : sûrement un fournisseur ou un contact d'affaires → Mandiaye reçoit la traduction, rien ne part sans lui. */
      if (!S && !n.startsWith('221') && !(await aiIsClient(env, n))) S = { id: '', name: (m.name ? m.name + ' ' : '') + '(+' + n + ', pas encore dans le logiciel)', nums: [n] };
      if (S) return await aiSupplierIn(env, m, phoneId, C, S, n); }
    /* Client Saloum Agro : Cheikh répond lui-même depuis son WhatsApp, l'assistant se tait (demande du propriétaire, 12/12/2026). */
    try { if (await agroIn(env, m, phoneId, n)) return; } catch (e) {}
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
    /* Assistant à l'arrêt : le client est recopié chez Mandiaye et Ablaye, qui répondent par « Répondre » ; l'assistant reprend tout seul quand il remarche (13/12/2026). */
    try { if (await aiDown(env)) { await aiSave(env, n, c); if (await autoIn(env, m, phoneId, n, c.name)) return; } } catch (e) {}
    if (c.day !== day) { c.day = day; c.count = 0; }
    if ((c.count || 0) >= AI_DAY_MAX) {
      /* Ses réponses du jour sont données : l'assistant se tait, rien ne part au client, et l'équipe est prévenue une fois (follow: 2 = pas de petit mot de patience). */
      if (c.overDay !== day) { c.overDay = day; const who = c.name || ('+' + n), title = 'Un client attend votre réponse : ' + who, body = 'L\'assistant lui a déjà répondu ' + AI_DAY_MAX + ' fois aujourd\'hui : c\'est à l\'équipe de répondre. Message : « ' + String(m.text || '[' + (m.type || 'message') + ']').slice(0, 90) + ' »';
        try { const op = aiOpen(C); if (op) await aiBoss(env, { boss: true }, title, body); await aiPend(env, n, { at: now, name: who, title, body, open: op, urgent: false, b2: false, follow: 2 }); } catch (e) {} }
      await aiSave(env, n, c); return;
    }
    const last = (c.count || 0) === AI_DAY_MAX - 1;
    const G = await aiConv(env, '_jour'); if (G.day !== day) { G.day = day; G.count = 0; }
    if ((G.count || 0) >= AI_ALL_MAX) {
      /* La limite du jour pour tous les clients est atteinte : l'assistant se tait jusqu'à demain, et l'équipe est prévenue une seule fois. */
      if (G.capDay !== day) { G.capDay = day; await aiSave(env, '_jour', G); try { await aiBoss(env, { boss: true }, 'L\'assistant a atteint sa limite du jour', 'Il a donné ' + AI_ALL_MAX + ' réponses aujourd\'hui : il ne répond plus aux clients jusqu\'à demain. Les nouveaux messages sont dans Messages WhatsApp.'); } catch (e) {} }
      await aiSave(env, n, c); return;
    }
    const open = aiOpen(C), st = { open, next: aiNextOpen(C), waiting: !!(c.wait && now - c.wait.at < 2 * 864e5), wtext: c.wait && c.wait.text };
    let res, D = null;
    {
      const M = m.media ? await aiMedia(env, m).catch(() => null) : null, seen = !!(M && (M.blocks.length || M.heard));
      if (M && M.heard) c.msgs[c.msgs.length - 1].text = (m.text ? m.text + ' ' : '') + '[vocal] ' + M.heard;
      const what = m.text && !seen ? m.text : (m.text ? m.text + '\n' : '') + (M && M.heard ? '[Message vocal du client, transcription automatique (elle peut être fausse : si elle n\'a pas de sens, dis gentiment que l\'équipe va l\'écouter, handoff=true) : « ' + M.heard + ' »]' : M && M.blocks.length ? '[Le client a envoyé ' + (M.kind === 'pdf' ? 'un document PDF' : 'une photo') + ' (ci-dessus). Regarde-le et réponds à ce qu\'il demande avec les DONNÉES ; si tu ne sais pas ce qu\'il attend, demande-le poliment ; pour un prix ou un diagnostic, handoff=true]' : '')
        || ('[Le client a envoyé ' + (m.type === 'audio' ? 'un message vocal' : m.type === 'image' ? 'une photo' : m.type === 'document' ? 'un document' : 'un message spécial') + ' que tu ne peux ni écouter ni voir : dis-lui gentiment que tu l\'as bien reçu et que l\'équipe va le regarder ; handoff=true sauf si une demande attend déjà]');
      let EX, SL; [D, EX, SL] = await Promise.all([aiData(env, n), aiLearn(env), aiSlots(env, C).catch(() => [])]); D.CRENEAUX_LIBRES = SL; const hist = aiHist(c.msgs.slice(0, -1));
      const ask = (hist ? 'Discussion récente :\n' + hist + '\n\n' : '') + 'Nouveau message du client' + (m.name ? ' (' + m.name + ')' : '') + ' : ' + what + (D._stop ? aiContestNote(D._stop.conteste) : '') + (last ? AI_LAST_NOTE : '');
      res = await aiAsk(Object.assign({}, env, { FAST: !(M && M.blocks.length) && String(what || '').length < 280 }), aiSystem(D, !!D.client, st, C, EX), M && M.blocks.length ? M.blocks.concat([{ type: 'text', text: ask }]) : ask);
      if (!m.text && !seen && !st.waiting) res.handoff = true;
    }
    await aiWeek(env, { q: 1, h: res.handoff ? 1 : 0, bad: res.mood === 'fâché' ? 1 : 0 });
    if (res.send && await aiSend(env, phoneId, n, res.reply)) { replied = true; c.msgs.push({ r: 'assistant', t: Date.now(), text: res.reply }); c.count = (c.count || 0) + 1; G.count = (G.count || 0) + 1; await aiSave(env, '_jour', G); }
    if (res.ack && D && D._stop) { try { await contestResume(env, C, n, c.name || (D.client && D.client.nom) || ('+' + n)); } catch (e) {} }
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
    /* Facture ou relevé demandé : le relevé de compte en PDF (un par société, comme les rappels) part tout de suite, après la réponse. */
    let stSent = 0;
    if (res.doc && /^(facture|releve)$/.test(res.doc) && D && D.due && D.due.length && /^221\d{9}$/.test(n)) {
      try {
        const W = waConf(await fsGet('settings/options', await saToken(env))), q = await autoQueue(env, Object.assign({}, W, { scope: 'tous', all: true })), cq = q.find(x => x.key === n);
        if (cq) { let pay = null; try { const tk = await saToken(env), sh = await fsGet('settings/shop', tk), pv = sh && sh.pay ? fsVal(sh.pay) : {}; pay = { wave: (pv.wave && pv.wave.number) || '', om: pv.om && pv.om.number }; } catch (e) {}
          stSent = await sendStatements(env, phoneId, cq, clean(cq.name, 60) || c.name || 'cher client', contact(W.reply), pay); }
      } catch (e) {}
      if (stSent) { c.msgs.push({ r: 'assistant', t: Date.now(), text: '[relevé de compte en PDF envoyé]' }); await aiJournal(env, { n, name: c.name || '', text: 'Relevé de compte envoyé par l\'assistant (' + stSent + ' PDF)', t: Date.now() }); }
    }
    if (res.doc && /^(facture|devis|releve)$/.test(res.doc) && !stSent) {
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
  const r = await aiCall(env, { max_tokens: 300, system: 'Saloum Automobile (garage à Dakar) a envoyé à ce client un rappel : il reste ' + fmtF(+cl.lastReminderDue || 0) + ' F à payer sur son compte. Lis sa réponse (français, wolof ou autre langue) et dis seulement s\'il conteste ce qu\'on lui réclame. Une promesse de payer, une demande de délai, un merci ou une question ne sont pas une contestation.', messages: [{ role: 'user', content: 'Réponse du client : ' + String(m.text).slice(0, 800) }], tools: [tool], tool_choice: { type: 'tool', name: 'avis' } }, { force: 'avis' });
  const j = r.j || {}, tu = (j.content || []).find(c => c.type === 'tool_use'), o = (tu && tu.input) || {};
  if (!o.conteste) return false;
  /* Le détail pour vérifier : chaque facture qui reste, le total, les rappels déjà envoyés. */
  const D = await aiData(env, n), who = cl.name || m.name || ('+' + n), now = Date.now(), resume = String(o.resume || '').slice(0, 200);
  const lines = (D.due || []).map(d => d.facture + ' : reste ' + d.reste + ' (' + d.societe + ')').join(' ; ');
  const detail = 'Total réclamé : ' + D.dueTotal + '. Factures : ' + (lines || 'aucune trouvée') + '. Rappels envoyés : ' + (+cl.reminders || 0) + ', le dernier le ' + aiDay(last) + '.';
  const P = FS.replace('https://firestore.googleapis.com/v1/', ''), nowTs = new Date().toISOString();
  await fetch(FS + ':commit', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: [
    { update: { name: P + '/clients/' + n, fields: { relanceStop: { booleanValue: true }, relanceStopAt: { integerValue: String(now) }, relanceStopWhy: { stringValue: 'contestation' }, contestText: { stringValue: String(m.text).slice(0, 500) }, contestSummary: { stringValue: resume } } }, updateMask: { fieldPaths: ['relanceStop', 'relanceStopAt', 'relanceStopWhy', 'contestText', 'contestSummary'] } },
    { update: { name: P + '/journal/contest-' + n + '-' + now, fields: { type: { stringValue: 'relance' }, text: { stringValue: ('Contestation de ' + who + ' (+' + n + ') après un rappel : ' + resume + ' · ' + detail).slice(0, 300) }, by: { stringValue: 'assistant' }, byName: { stringValue: 'Assistant WhatsApp' }, at: { timestampValue: nowTs } } } }] }) });
  const title = 'Contestation : ' + who + ' (' + D.dueTotal + ')', body = resume + ' — Message : « ' + String(m.text).slice(0, 120) + ' » — ' + detail + ' L\'assistant lui donne le détail de son compte et son relevé. Relances arrêtées pour ce client : elles reprennent toutes seules s\'il reconnaît la créance, ou quand vous les reprenez depuis sa fiche.';
  await aiBoss(env, { boss: true }, title, body.slice(0, 400));
  await aiPend(env, n, { at: now, name: who, title, body: body.slice(0, 700), open: aiOpen(C), urgent: false });
  /* Aussi sur le WhatsApp de Mandiaye, avec tout le détail. */
  try { await aiTaskNew(env, C, { kind: 'conteste', title: 'Contestation de ' + who, preview: 'Client : ' + who + ' (+' + n + ')\nCe qu\'il conteste : ' + resume + '\nSon message : « ' + String(m.text).slice(0, 300) + ' »\n\n' + detail.replace(/\. /g, '.\n') + '\n\nL\'assistant lui donne le détail de son compte et son relevé. Les relances automatiques sont arrêtées pour ce client : elles reprennent toutes seules s\'il reconnaît la créance. Sinon, vérifiez son compte, puis reprenez-les depuis sa fiche dans le logiciel.', ok: 'noter la contestation comme vue', payload: { key: n } }); } catch (e) {}
  /* L'assistant n'est pas encore ouvert à ce client : il répond quand même une phrase polie, pour qu'il sache que c'est transmis. */
  if (!covered && phoneId) await aiSend(env, phoneId, n, 'Merci pour votre message. Je le transmets tout de suite à Mandiaye, notre gérant : il vérifie votre compte et vous répond très vite.' + AI_SIGN);
  return true;
}
/* Étapes annoncées au client (« Véhicule prêt » a déjà son propre message). */
const AI_TELL = { reception: 'Réception du véhicule', diagnostic: 'Diagnostic fait', pieces: 'Pièces prêtes', travaux: 'Travaux faits', controle: 'Contrôle final fait' };
const ETAPE_TEXT = 'Bonjour {{1}},\nSuivi de votre véhicule {{2}} à l\'atelier : {{3}}.\nPour toute question sur votre véhicule, répondez à ce message.';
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
    if (res.send && await aiSend(env, phoneId, n, res.reply)) { c.msgs = (c.msgs || []).concat([{ r: 'assistant', t: Date.now(), text: res.reply }]).slice(-40); c.phoneId = phoneId; await aiSave(env, n, c); return { ok: true, sent: true }; }
    return { ok: true, skip: 'pas utile' };
  }
  /* Plus de 24 heures : WhatsApp exige un message accepté par Meta. Un seul, toujours le même ; dès que le client répond, l'assistant lui explique tout. */
  if (c.tplAt && now - c.tplAt < 20 * 3600e3) return { ok: true, skip: 'déjà prévenu aujourd\'hui' };
  const name = String([R.firstName, R.lastName].filter(Boolean).join(' ') || R.clientName || '').slice(0, 60) || 'cher client';
  /* Le message dit l'étape directement (« Diagnostic fait ») : c'est une information de service, moins chère chez Meta que l'ancien
     « nouvelle information » (classé marketing). Tant que Meta n'a pas validé le nouveau modèle, l'ancien part : aucun client n'est oublié. */
  const send = (tname, params) => fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to: n, type: 'template', template: { name: tname, language: { code: 'fr' }, components: [{ type: 'body', parameters: params.map(t => ({ type: 'text', text: String(t) })) }] } }) });
  let P = [name, R.plate || car, AI_TELL[step] || 'Nouvelle étape validée'], text = ETAPE_TEXT, r = await send('etape_vehicule', P), d = await r.json().catch(() => ({}));
  if (!r.ok && (+(d.error && d.error.code) === 132001 || +(d.error && d.error.code) === 132000 || +(d.error && d.error.code) === 132015 || /template/i.test(String(d.error && d.error.message || '')))) { P = [name, R.plate || car]; text = INFO_TEXT; r = await send('nouvelle_info', P); d = await r.json().catch(() => ({})); }
  if (!r.ok) { await waNote(env, { k: 'out', to: n, text: fill(text, P), by: 'assistant', tpl: 'info', fail: clean((d.error && (d.error.error_user_msg || d.error.message)) || 'refusé par Meta', 200), t: Math.floor(now / 1000) }); return { ok: true, skip: (d.error && (d.error.error_user_msg || d.error.message)) || 'refusé par Meta' }; }
  await waNote(env, { k: 'out', id: (d.messages && d.messages[0] && d.messages[0].id) || '', to: n, text: fill(text, P), by: 'assistant', tpl: 'info', t: Math.floor(now / 1000) });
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
  const r = await aiCall(env, { max_tokens: 700, system: sys, messages: [{ role: 'user', content: 'FAITS DU JOUR : ' + JSON.stringify(facts) }] });
  const j = r.j || {}, t = (j.content || []).map(x => x.text || '').join(''), mm = t.match(/\{[\s\S]*\}/);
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
/* Couper un texte au dernier mot entier, avec « … » (avant : « … à Dakar pour l) »). */
const cutW = (s, n) => { s = String(s || '').trim(); if (s.length <= n) return s; const c = s.slice(0, n), i = c.lastIndexOf(' '); return (i > n * 0.6 ? c.slice(0, i) : c).replace(/[\s,;:.]+$/, '') + '…'; };
const aiNorm = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/* Catalogue FREY (demande du propriétaire, 10/12/2026 : « faire comprendre à l'assistant toutes les pièces et pouvoir nous servir à partir de ça ») :
   data/frey.json du logiciel = [référence BMW, numéro FREY, nom anglais, modèles, moteurs, références équivalentes, photo]. Gardé en mémoire 6 heures. */
let FREY_C = null, FREY_AT = 0;
async function freyCat() {
  if (FREY_C && Date.now() - FREY_AT < 6 * 3600e3) return FREY_C;
  const r = await fetch('https://gestion.saloumuniversservices-groupe.com/data/frey.json'); if (!r.ok) throw new Error('catalogue FREY illisible (' + r.status + ')');
  FREY_C = await r.json(); FREY_AT = Date.now(); return FREY_C;
}
async function freyFind(env, q) {
  const C = await freyCat().catch(e => null); if (!C) return { erreur: 'catalogue FREY indisponible pour le moment' };
  const dg = s => String(s || '').replace(/\D/g, ''), qd = dg(q), ws = aiNorm(q).split(' ').filter(w => w.length > 1 && !/^\d{5,}$/.test(w));
  const keys = x => [x[0], x[1]].concat(x[5] ? x[5].split(',') : []).map(dg).filter(Boolean);
  let L = qd.length >= 5 ? C.filter(x => keys(x).some(k => k.indexOf(qd) >= 0 || (qd.length >= 7 && k.slice(-7) === qd.slice(-7)))) : [];
  if (ws.length) { const T = (qd.length >= 5 && L.length ? L : C).filter(x => { const h = aiNorm(x[2] + ' ' + x[3] + ' ' + x[4]); return ws.every(w => (' ' + h + ' ').indexOf(w) >= 0 || h.indexOf(w) >= 0); }); if (T.length || !L.length) L = T; }
  const FR = await freyFr().catch(() => ({}));
  const ours = await aiCatalogue(env).catch(() => []), mine = {}; ours.forEach(p => { const d = dg(p.r); if (d.length >= 7) mine[d.slice(-7)] = p; });
  return { trouve: L.length, pieces: L.slice(0, 12).map(x => { const k = keys(x).filter(d => d.length >= 7).map(d => mine[d.slice(-7)]).find(Boolean);
    return { nom_fr: FR[x[2]] || '', nom_frey: x[2], reference_bmw: x[0], numero_frey: x[1], modeles: x[3] || '', moteurs: x[4] || '', equivalentes: x[5] ? x[5].split(',') : [], chez_nous: k ? { nom: k.n, reference: k.r, prix_vente: fmtF(k.p) + ' F', stock: k.q } : 'pas chez nous (à commander chez FREY avec le numéro FREY)' }; }),
    note: L.length > 12 ? 'il y en a ' + L.length + ' : demande plus de détails (modèle, côté, moteur) pour réduire' : '' };
}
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
/* Ce qu'on donne à l'assistant quand un vocal est mal entendu (bruit, voix pas claire) : les deux écoutes, et la consigne de retrouver le sens. */
const HEAR_NOTE = alt => '\n[Le même vocal entendu une 2e fois, dans l\'autre langue : « ' + alt + ' »]\n[CONSIGNE : les transcriptions d\'un vocal font des erreurs (bruit, voix pas claire, wolof et français mélangés). Compare les deux écoutes et retrouve ce que la personne a voulu dire, d\'après le son des mots et ce qu\'on sait du logiciel (noms des clients, produits, Mandiaye, Cheikh, Saloum Agro, Ngayen Daour…). Ne dis pas « je n\'ai pas compris » si un sens est probable : réponds à ce sens. Si deux sens sont possibles, dis en une phrase ce que tu as compris et demande juste « c\'est bien ça ? ».]';
/* Réponse à un vocal : parler comme une vraie personne au téléphone (demande du propriétaire, 06/12/2026 : « plus naturelle »). */
const VOICE_NOTE = ' — TA RÉPONSE SERA ÉCOUTÉE EN VOCAL : parle comme un vrai professionnel de l\'équipe au téléphone : un travailleur déterminé, sûr de lui, chaleureux et convaincant, qui donne envie de lui faire confiance ; voix posée et claire, jamais hésitante ni molle, jamais familière à l\'excès. Réponds dans sa langue : en wolof, le wolof de tous les jours à Dakar (avec les mots français que les gens disent vraiment : facture, dépense, stock, client…), jamais un wolof de livre, jamais un wolof traduit mot à mot ou artificiel comme celui des vidéos d\'IA sur TikTok : le wolof normal et naturel des Sénégalais de tous les jours ; en français, un français simple et parlé. Phrases courtes, comme à l\'oral. Pas de liste, pas de titres, pas de tirets, pas de deux-points, pas d\'émojis : relie les idées par « et », « puis », « donc ». Va droit à l\'essentiel (3 à 5 phrases) ; pour beaucoup de chiffres, dis le total et les deux ou trois plus importants ; aucun texte ne suit ton vocal, donc dis tout ce qui compte, et si la personne veut tout le détail elle te l\'écrira et tu répondras par écrit. Ne répète pas sa question. Ne commence pas toujours par la même formule. La voix lit exactement ce que tu écris : en wolof, écris avec l\'orthographe officielle (ë, é, à, ñ, ŋ, x, voyelles et consonnes doubles : « jàmm », « xaalis », « ñetti », « dëkk ») pour que chaque mot soit bien prononcé ; écris les noms comme ils se disent (Mandiaye, Cheikh, Ngayen Daour, Saloum).';
/* ===== La voix de l'assistant (demande du propriétaire, 06/12/2026) : il écoute et répond en vocal, en wolof et en français =====
   Oreille : ElevenLabs Scribe (le meilleur en wolof), sinon Whisper. Bouche : ElevenLabs (modèle qui parle la langue du vocal reçu).
   Tout marche seulement si le secret ELEVEN_KEY est mis dans Cloudflare ; sans lui, rien ne change (texte seulement).
   Réglages facultatifs (secrets ou variables) : ELEVEN_VOICE (la voix choisie), ELEVEN_MODEL (le modèle de voix). */
const EL = 'https://api.elevenlabs.io/v1';
let EL_CACHE = null;
async function elHear(env, buf, mime) {
  if (!env.ELEVEN_KEY) return null;
  /* Scribe devine la langue ; il prend souvent le wolof pour de l'arabe (texte en lettres arabes) : on réécoute alors en wolof. */
  const run = async (model, code) => {
    const fd = new FormData(); fd.append('model_id', model); fd.append('tag_audio_events', 'false'); if (code) fd.append('language_code', code); fd.append('file', new Blob([buf], { type: mime || 'audio/ogg' }), 'vocal.ogg');
    const r = await fetch(EL + '/speech-to-text', { method: 'POST', headers: { 'xi-api-key': env.ELEVEN_KEY }, body: fd });
    if (r.status === 400 || r.status === 422 || r.status === 404) return 'suivant';
    if (!r.ok) return null; const j = await r.json().catch(() => ({})); return { text: String(j.text || '').trim(), code: String(j.language_code || '') };
  };
  let cleaned = false;
  for (const model of ['scribe_v3', 'scribe_v2', 'scribe_v1']) {
    try {
      let R = await run(model); if (R === 'suivant') continue;
      /* 07/12/2026 : Scribe a aussi rendu du wolof en lettres indiennes (« खैरी ») et en faux anglais (« United TV », « You need Debbie ») : toute écriture qui n'est pas latine,
         ou une langue que Mandiaye et l'équipe ne parlent pas, est réécoutée en wolof, puis en français. */
      const ODD = /[\u0370-\u1DFF\u2E80-\uFFFF]/, arab = X => ODD.test(X.text) || /^(ar|hi|ur|fa|bn|ta|te|ru|zh|ja|ko|en)/i.test(X.code), fixAr = async X => { if (X && X.text && arab(X)) for (const c of ['wol', 'fra']) { const W = await run(model, c); if (W && W !== 'suivant' && W.text && !ODD.test(W.text) && W.text.split(/\s+/).length >= 2) return { text: W.text, code: c }; } return X; };
      R = await fixAr(R); const altP = R && R.text ? run(model, (/^wo/i.test(R.code) || elWolof(R.text)) ? 'fra' : 'wol').catch(() => null) : null; /* 2e écoute lancée tout de suite (plus rapide) */
      /* Vocal pas compris (rien, 1 ou 2 mots, ou encore en lettres arabes) : on enlève le bruit (Isolation audio d'ElevenLabs) et on réécoute. Seulement dans ce cas : ça coûte du crédit. */
      if (!cleaned && (!R || !R.text || R.text.split(/\s+/).length < 3 || arab(R))) { cleaned = true; const c2 = await elClean(env, buf, mime); if (c2) { buf = c2; mime = 'audio/mpeg'; const R2 = await fixAr(await run(model)); if (R2 && R2 !== 'suivant' && R2.text && (!R || !R.text || R2.text.length > R.text.length || arab(R))) R = R2; } }
      if (!R || !R.text) return null;
      const lang = /^wo/i.test(R.code) || elWolof(R.text) ? 'wo' : 'fr'; let alt = '';
      /* Deuxième écoute dans l'autre langue (wolof ↔ français) : avec du bruit ou une voix pas claire, l'assistant compare les deux et retrouve le sens. */
      try { const A = altP && R.code !== 'wol' ? await altP : await run(model, lang === 'wo' ? 'fra' : 'wol'); if (A && A !== 'suivant' && A.text && !/[\u0370-\u1DFF\u2E80-\uFFFF]/.test(A.text) && A.text.toLowerCase() !== R.text.toLowerCase()) alt = A.text.slice(0, 1500); } catch (e) {}
      return { text: R.text.slice(0, 3000), lang, alt };
    } catch (e) { return null; }
  }
  return null;
}
/* Isolation audio (ElevenLabs) : enlève le bruit autour de la voix. Environ 1 000 crédits par minute de vocal (compté dans _voixCompte). */
async function elClean(env, buf, mime) {
  try { const fd = new FormData(); fd.append('audio', new Blob([buf], { type: mime || 'audio/ogg' }), 'vocal.ogg');
    const r = await fetch(EL + '/audio-isolation', { method: 'POST', headers: { 'xi-api-key': env.ELEVEN_KEY }, body: fd }); if (!r.ok) return null;
    const out = new Uint8Array(await r.arrayBuffer()); try { await elCount(env, Math.ceil((buf.byteLength || buf.length || 0) / 2000 / 60 * 1000)); } catch (e) {} return out.length > 1000 ? out : null; } catch (e) { return null; }
}
/* Wolof reconnu aussi par ses mots (Scribe le prend parfois pour du français). */
function elWolof(t) { const w = String(t).toLowerCase(); if (/[ñë]/.test(w) && !/noël/.test(w)) return true; return (w.match(/\b(dama|dafa|dañu|dañoo|nanu|naka|nanga|ndax|waaw|déedéet|deedeet|jërëjëf|jerejef|lan|lu|ci|bi|yi|ak|tey|léegi|leegi|ma|mu|nu|ñu|yow|man|moo|bëgg|begg|jaay|fey|xaalis|kiliyaan|ba)\b/g) || []).length >= 4; }
async function elSetup(env) {
  if (EL_CACHE && Date.now() - EL_CACHE.at < 6 * 3600e3) return EL_CACHE;
  const h = { 'xi-api-key': env.ELEVEN_KEY }, C = { at: Date.now(), models: [], voice: env.ELEVEN_VOICE || '' };
  /* Voix choisie depuis /wa/setup/voix (voix sénégalaise de la bibliothèque ElevenLabs), gardée dans ai/conv/_voix. */
  try { const V = await aiConv(env, '_voix'); if (!C.voice) C.voice = V.id || ''; C.vs = V.vs || null; } catch (e) {}
  try { const r = await fetch(EL + '/models', { headers: h }); const l = r.ok ? await r.json() : []; C.models = (Array.isArray(l) ? l : []).filter(m => m.can_do_text_to_speech !== false).map(m => ({ id: m.model_id, langs: (m.languages || []).map(x => String(x.language_id || '').toLowerCase()) })); } catch (e) {}
  if (!C.voice) { try { const r = await fetch(EL + '/voices', { headers: h }); const j = r.ok ? await r.json() : {}; const v = (j.voices || [])[0]; if (v) C.voice = v.voice_id; } catch (e) {} }
  EL_CACHE = C; return C;
}
/* Les chiffres sont dits en toutes lettres (en français, comme on dit les prix au Sénégal) : la voix ne coupe plus « 111 000 » en morceaux. */
function nbFr(n) {
  const U = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize'], D = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];
  const lt100 = x => { if (x <= 16) return U[x]; if (x < 20) return 'dix-' + U[x - 10]; if (x < 70) { const d = Math.floor(x / 10), u = x % 10; return D[d] + (u === 1 ? ' et un' : u ? '-' + U[u] : ''); } if (x < 80) return 'soixante' + (x === 71 ? ' et onze' : '-' + lt100(x - 60)); const u = x - 80; return 'quatre-vingt' + (u ? '-' + lt100(u) : 's'); };
  const lt1000 = x => { const c = Math.floor(x / 100), r = x % 100; let t = c ? (c === 1 ? 'cent' : U[c] + ' cent' + (r ? '' : 's')) : ''; if (r) t += (t ? ' ' : '') + lt100(r); return t; };
  if (!(n >= 0) || n >= 1e12) return String(n); if (n < 1000) return lt1000(n) || 'zéro';
  const parts = [[1e9, 'milliard'], [1e6, 'million'], [1e3, 'mille']]; let out = [], r = n;
  for (const [v, w] of parts) { const q = Math.floor(r / v); r %= v; if (!q) continue; if (w === 'mille') out.push(q === 1 ? 'mille' : lt1000(q).replace(/cents$/, 'cent') + ' mille'); else out.push(lt1000(q) + ' ' + w + (q > 1 ? 's' : '')); }
  if (r) out.push(lt1000(r)); return out.join(' ');
}
function elSpeak(t) {
  return String(t).replace(/(\d)[\s\u00a0\u202f.](?=\d{3}\b)/g, '$1').replace(/(\d)[\s\u00a0\u202f.](?=\d{3}\b)/g, '$1')
    .replace(/(\d+)\s*(?:F\s*CFA|FCFA|CFA|F)\b/g, '$1 francs').replace(/(\d+)\s*kg\b/gi, '$1 kilos').replace(/\b\d{1,12}\b/g, m => nbFr(+m))
    .replace(/\s*:\s*\n/g, '. ').replace(/\s*\n+\s*/g, '. ').replace(/\s:\s/g, ', ').replace(/\.\s*\./g, '.');
}
/* Le texte de la réponse devient un vocal (mp3). null : pas de voix possible (pas de clé, ou aucun modèle ne parle cette langue). */
async function elSay(env, text, lang, dbg) {
  if (!env.ELEVEN_KEY) return null;
  const C = await elSetup(env), VOICE = (dbg && dbg.voice) || C.voice; if (!VOICE) return null;
  const rank = id => /v4/.test(id) ? 0 : /v3/.test(id) ? 1 : /multilingual/.test(id) ? 2 : 3, speaks = m => !m.langs.length || m.langs.some(x => x === lang || x.startsWith(lang + '-') || (lang === 'wo' && x === 'wol') || (lang === 'fr' && x === 'fra'));
  const model = env.ELEVEN_MODEL || ((C.models.filter(speaks).sort((a, b) => rank(a.id) - rank(b.id))[0]) || {}).id; if (dbg) dbg.model = model; if (!model) return null;
  let t = aiClean(text).replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').replace(/https?:\/\/\S+/g, '').replace(/[•*_]/g, ' ').replace(/\s+\n/g, '\n').trim();
  t = elSpeak(t);
  if (t.length > 1400) { const k = t.slice(0, 1400), cut = Math.max(k.lastIndexOf('. '), k.lastIndexOf('\n')); t = cut > 600 ? k.slice(0, cut + 1) : k; } /* plus de texte sous le vocal (16/12/2026) : on ne promet plus « la suite écrite » */
  const body = { text: t, model_id: model, voice_settings: Object.assign({ stability: 0.55, similarity_boost: 0.85, style: 0.2, use_speaker_boost: true, speed: 0.95 }, C.vs || {}, (dbg && dbg.vs) || {}) }; /* voix claire, posée et naturelle (demande du propriétaire, 06/12/2026) ; réglable par /wa/setup/voix { reglage } */ if (!/multilingual_v2/.test(model)) body.language_code = lang;
  try { const tts = b => fetch(EL + '/text-to-speech/' + encodeURIComponent(VOICE) + '?output_format=mp3_44100_128', { method: 'POST', headers: { 'xi-api-key': env.ELEVEN_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    let r = await tts(body); if (r.status === 400 || r.status === 422) { delete body.voice_settings; r = await tts(body); } /* réglages refusés par ce modèle : voix par défaut */ if (!r.ok) { if (dbg) dbg.err = r.status + ' ' + (await r.text().catch(() => '')).slice(0, 300); return null; } try { await elCount(env, body.text.length); } catch (e) {} return await r.arrayBuffer(); } catch (e) { if (dbg) dbg.err = String(e).slice(0, 200); return null; }
}
/* Compteur de la voix tenu par le relais (quand la clé ne permet pas de lire le solde) : caractères lus ce mois-ci. */
async function elCount(env, n) { const m = new Date().toISOString().slice(0, 7), K = await aiConv(env, '_voixCompte'); if (K.m !== m) { K.m = m; K.used = 0; } K.used = (+K.used || 0) + n; await aiSave(env, '_voixCompte', K); }
/* Envoie un vocal (mp3) par WhatsApp et le note dans Messages (réussi ou refusé). */
async function waAudio(env, phoneId, to, mp3, lang, o) {
  o = o || {}; const mt = o.mime || 'audio/mpeg';
  const fd = new FormData(); fd.append('messaging_product', 'whatsapp'); fd.append('type', mt); fd.append('file', new Blob([mp3], { type: mt }), /ogg|opus/.test(mt) ? 'vocal.ogg' : 'reponse.mp3');
  const up = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/media', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN }, body: fd }); const uj = await up.json().catch(() => ({}));
  if (!uj.id) return { ok: false, err: clean((uj.error && uj.error.message) || 'envoi du vocal refusé', 200) };
  const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'audio', audio: { id: uj.id } }) }); const d = await r.json().catch(() => ({}));
  const err = r.ok ? '' : clean((d.error && d.error.message) || 'vocal refusé', 200);
  await waNote(env, Object.assign({ k: 'out', to, text: o.label || ('🔊 Réponse en vocal (' + (lang === 'wo' ? 'wolof' : 'français') + ')'), type: 'audio', by: 'assistant', t: Math.floor(Date.now() / 1000) }, r.ok ? { id: (d.messages && d.messages[0] && d.messages[0].id) || '' } : { fail: err }));
  return { ok: r.ok, err };
}
/* Répond : en vocal si la personne a parlé en vocal (le texte dit est gardé dans Messages), sinon en texte. */
async function aiReply(env, phoneId, to, text, lang) {
  /* Réponse à un vocal : vocal pour vocal, texte pour texte (demande du propriétaire, 16/12/2026 : « tous les textes qui accompagnent les vocaux de l'assistant
     doivent être coupés, sauf les textes de confirmation des commandes à exécuter ; la réponse doit être rapide et instantanée, speech to speech ou text to text,
     sauf les détails des commandes à faire ») : le vocal seul ; le texte part en dessous seulement pour une fiche à confirmer (« À faire (n° …) », « En attente : »).
     Avant (07/12/2026), un résumé de travail (liste, « Fait : … ») partait aussi en texte : plus maintenant. Si la voix ne marche pas, tout le texte part, comme avant. */
  if (lang && env.ELEVEN_KEY && env.WA_TOKEN) {
    const t = String(text || ''), cut = t.search(/(^|\n)\s*(À faire \(n°|En attente :)/);
    const talk = cut > 0 ? t.slice(0, cut).trim() : cut === 0 ? (lang === 'wo' ? 'Defar naa fiche bi. Xoolal ko, bu baaxee wax ma waaw.' : 'J\'ai préparé la fiche. Regardez-la, et si tout est juste, dites oui.') : t;
    const show = cut >= 0 ? t.slice(cut).trim() : '';
    let mp3 = null; try { mp3 = await elSay(env, talk, lang); } catch (e) {}
    if (mp3 && mp3.byteLength > 1000) {
      let ok = false; try { ok = !!(await waAudio(env, phoneId, to, mp3, lang, { label: '🔊 Vocal (' + (lang === 'wo' ? 'wolof' : 'français') + ') : ' + talk.slice(0, 1500) })).ok; } catch (e) {}
      if (ok) return show ? aiSend(env, phoneId, to, show) : true;
    }
    return aiSend(env, phoneId, to, t);
  }
  return aiSend(env, phoneId, to, text);
}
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
  else if (/^audio\//.test(mime) && f.buf.length <= 20e6) { out.kind = 'vocal'; const E = await elHear(env, f.buf, mime); if (E) { out.heard = E.text; out.lang = E.lang; out.alt = E.alt || ''; } else { out.heard = await aiHear(env, f.buf); out.lang = 'fr'; } }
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
/* Une personne de l'équipe (fiche client marquée team, ex. le responsable agro et technique) : l'assistant ne lui répond pas comme à un client.
   Son message reste dans Messages ; Mandiaye répond lui-même (demande du propriétaire, 06/12/2026). */
async function aiTeamOf(env, n) { try { const r = await fetch(FS + '/clients/' + encodeURIComponent(n) + '?mask.fieldPaths=team&mask.fieldPaths=staff&mask.fieldPaths=name', { headers: { Authorization: 'Bearer ' + await saToken(env) } }); if (r.status !== 200) return null; const f = (await r.json()).fields || {}; const st = (f.staff && f.staff.stringValue) || ''; /* staff sans team : il reste aussi un vrai client (ex. Abdoulaye MBOW), mais parle à l'assistant comme membre de l'équipe */ return (f.team && f.team.stringValue) || st ? { n, team: (f.team && f.team.stringValue) || 'Chef d\'entreprise', staff: st, name: (f.name && f.name.stringValue) || '' } : null; } catch (e) { return null; } }
async function aiIsClient(env, n) { try { const r = await fetch(FS + '/clients/' + encodeURIComponent(n) + '?mask.fieldPaths=name', { headers: { Authorization: 'Bearer ' + await saToken(env) } }); return r.status === 200; } catch (e) { return true; } }
async function aiClients(env) {
  const K = await aiConv(env, '_clients'); if (K.at && Date.now() - K.at < 3600e3 && Array.isArray(K.l)) return K.l;
  const l = (await fsQuery(await saToken(env), 'clients', ['name', 'firstName', 'lastName'])).map(x => ({ n: x.id, name: ([x.firstName, x.lastName].filter(Boolean).join(' ') || x.name || '').slice(0, 80) })).filter(x => /^\d{11,15}$/.test(x.n) && x.name);
  await aiSave(env, '_clients', { at: Date.now(), l }); return l;
}
/* « écris à … » : un fournisseur, un client (par son nom) ou un numéro. Plusieurs clients du même nom : on demande lequel. */
async function aiWriteTo(env, C, who, msg) {
  who = String(who || '').trim();
  /* Plusieurs numéros (« 779483690 et 777281699 ») : un message préparé pour chacun. */
  const nums = (who.match(/(?:\+?\d[\d\s.-]{7,}\d)/g) || []).map(x => keyOfPhone(x)).filter(x => /^\d{11,15}$/.test(x));
  if (nums.length > 1) { for (const n of nums) await aiWriteTo(env, C, n, msg); return ''; }
  const num = keyOfPhone(who);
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
  /* Pas de nom exact : la même recherche que chercher_client (nom approchant, mots dans le désordre, plaque du véhicule). */
  try { const f = bossFind(await bossClients(env), who), withTel = f.l.filter(x => /^\d{11,15}$/.test(x.tel || ''));
    if (f.exact && withTel.length === 1) { await aiClientWrite(env, C, withTel[0].tel, withTel[0].name, msg); return ''; }
    if (withTel.length) return 'Pour « ' + who + ' », j\'ai trouvé :\n' + withTel.slice(0, 6).map(x => '• ' + x.name + ' (…' + x.tel.slice(-4) + ')').join('\n') + '\nDites-moi lequel (le nom complet ou les 4 derniers chiffres).';
    if (f.l.length) return '« ' + f.l[0].name + ' » est bien un client, mais il n\'a pas de numéro WhatsApp dans le logiciel. Ajoutez-le sur sa fiche (« Modifier le client »), ou donnez-le-moi ici.'; } catch (e) {}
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
async function aiTool(env, sys, content, tool, maxT, small) {
  const r = await aiCall(env, { max_tokens: maxT || 1500, system: sys, messages: [{ role: 'user', content }], tools: [tool], tool_choice: { type: 'tool', name: tool.name } }, { force: tool.name, small: !!small, calls: env && env.CALLS }), j = r.j;
  if (!r.ok) throw new Error('claude ' + r.status + ' ' + ((j.error && j.error.message) || ''));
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
  const B = await aiDevisBuild(env, C, src, img, from); if (!B) return null; const d = B.d, miss = B.miss;
  return aiTaskNew(env, C, { kind: 'devis', title: 'Devis pour ' + (d.client.name || 'un client'), preview: aiDevisPreview(d), missing: miss, ok: 'enregistrer le devis' + (d.to ? ' et l\'envoyer au client' : ''), payload: d });
}
async function aiDevisBuild(env, C, src, img, from) {
  const R = await aiDevisPrepare(env, C, src, img);
  if (!R.lines) return null;
  const d = { client: { name: String(R.X.client_nom || (from && from.name) || '').slice(0, 80), phone: String(R.X.client_tel || (from && from.phone) || '').slice(0, 25) }, vehicle: String(R.X.vehicule || '').slice(0, 80), resume: String(R.X.resume || '').slice(0, 200), lines: R.lines, to: from && from.n || keyOfPhone(R.X.client_tel || '') };
  /* Photos des pièces prises à l'atelier : elles partent avec le devis (les clients acceptent bien plus souvent quand ils voient la pièce). */
  if (d.to) { try { const tok = await saToken(env), rs = (await fsQuery(tok, 'repairs', ['photos', 'status', 'createdAt'], ['clientKey', d.to])).filter(r => ['facturee', 'annulee', 'sortie'].indexOf(r.status) < 0 && (r.photos || []).length).sort((a, b) => (+b.createdAt || 0) - (+a.createdAt || 0));
    if (rs.length) { const ph = rs[0].photos.slice().sort((a, b) => (a.kind === 'ancienne' ? 0 : 1) - (b.kind === 'ancienne' ? 0 : 1)); d.photos = ph.map(p => p.url).filter(u => /^https:\/\//.test(u || '')).slice(0, 4); } } catch (e) {} }
  const miss = R.missing.slice(); if (!d.client.phone && !d.to) miss.push('numéro du client (pour lui envoyer le devis)');
  return { d, miss };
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
  const [prods, moves, purs, priv, sups] = await Promise.all([fsQuery(tok, 'products', ['name', 'ref', 'qty', 'alertAt', 'cat', 'unit', 'movedTo', 'src', 'createdAt', 'price', 'promo', 'own']), fsQueryGt(tok, 'stockMoves', ['productId', 'type', 'delta'], 'at', new Date(Date.now() - 30 * 864e5).toISOString()),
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
    if (!(+p.price > 0) && !(+p.promo > 0) && !p.own) return; /* sans prix, pas d'alerte (demande du propriétaire, 10/12/2026) */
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
  const acts = {}; items.forEach(i => { const k = i.cat === 'bmw' ? 'auto' : (['agro', 'legumes', 'cereales', 'tilapia'].indexOf(i.cat) >= 0 ? 'agro' : 'commun'); acts[k] = (acts[k] || 0) + Math.round(i.qty * i.cost); });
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
  const doc = { clientName: p.name, phone: '+' + p.to, clientKey: p.to, plate: '', items: [], motif: p.motif || '', vehicle: p.car || '', date: p.wait ? '' : p.date, time: p.wait ? '' : p.time, status: p.wait ? 'attente' : 'prevu', by: 'assistant', createdAt: Date.now() };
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
    '\n\nBonne fin de semaine, que Dieu vous récompense pour le travail accompli.' + AI_SIGN;
  const T2 = await aiTasks(env); await aiToBoss(env, C, T2, txt); await aiSave(env, '_taches', T2);
  await aiBoss(env, { boss: true, ro: true }, 'La revue de la semaine', txt.slice(0, 300));
}
/* ---------- Le point du matin pour Mandiaye, à l'ouverture ---------- */
async function aiMorning(env, C) {
  const day = new Date().toISOString().slice(0, 10), K = await aiConv(env, '_matin'); if (K.day === day || new Date().getUTCHours() > C.open + 2) return; K.day = day; await aiSave(env, '_matin', K);
  const tok = await saToken(env);
  const [apts, reps, sales, pays] = await Promise.all([fsQueryCmp(tok, 'appointments', ['clientName', 'time', 'status', 'motif', 'vehicle'], 'date', 'EQUAL', day), fsQuery(tok, 'repairs', ['no', 'plate', 'brand', 'model', 'status', 'steps', 'flow', 'reception', 'exit', 'clientName', 'createdAt']), fsQuery(tok, 'sales', ['total', 'status'], ['pay', 'credit']), fsQuery(tok, 'payments', ['saleId', 'amount'])]);
  const ready = reps.filter(r => r.status !== 'annulee' && !r.exit).filter(r => { const s = aiStep(r); return !s.done && (s.k === 'facture' || s.k === 'sortie'); });
  const paid = {}; pays.forEach(p => { paid[p.saleId] = (paid[p.saleId] || 0) + (+p.amount || 0); }); let due = 0, nd = 0; sales.forEach(x => { if (x.status === 'annulee') return; const l = Math.max(0, (+x.total || 0) - (paid[x.id] || 0)); if (l > 0) { due += l; nd++; } });
  const P = (await aiConv(env, '_attente')).l || {}, T = await aiTasks(env), wait = Object.values(T.l).filter(t => t.status === 'attente'), w = Object.keys(P);
  const today = apts.filter(a => a.status !== 'annule').sort((a, b) => String(a.time).localeCompare(String(b.time)));
  const txt = 'Bonjour Mandiaye, voici le point du matin :\n' +
    '\n• Rendez-vous aujourd\'hui : ' + (today.length ? today.length + '\n' + today.slice(0, 8).map(a => '   ' + (a.time || '?') + ' – ' + (a.clientName || '') + (a.vehicle ? ' (' + a.vehicle + ')' : '') + (a.motif ? ' : ' + a.motif : '')).join('\n') : 'aucun') +
    '\n• Véhicules prêts, en attente de facture ou de sortie : ' + (ready.length ? ready.length + '\n' + ready.slice(0, 8).map(r => '   ' + (r.plate || '') + ' ' + [r.brand, r.model].filter(Boolean).join(' ') + ' – ' + (r.clientName || '')).join('\n') : 'aucun') +
    '\n• Clients qui attendent votre réponse : ' + (w.length ? w.length + ' (' + w.slice(0, 5).map(k => P[k].name).join(', ') + ')' : 'aucun') +
    '\n• Tâches qui attendent votre accord : ' + (wait.length || 'aucune') +
    '\n• Argent à encaisser : ' + fmtF(due) + ' F chez ' + nd + ' facture' + (nd > 1 ? 's' : '') + ' à crédit' +
    '\n\nQue Dieu bénisse cette journée.' + AI_SIGN;
  await aiToBoss(env, C, T, txt); await aiSave(env, '_taches', T);
  await aiBoss(env, { boss: true }, 'Le point du matin', txt.slice(0, 300));
}
/* ---------- Garder les clients : relances d'impayés, nouvelles après réparation, rappels d'entretien (tout après le « OK » de Mandiaye) ---------- */
const SUIVI_TEXT = 'Bonjour {{1}},\nVotre véhicule {{2}} est sorti de notre atelier il y a quelques jours. Tout se passe bien ?\nSi vous avez la moindre question ou remarque, répondez simplement à ce message.';
const ENTR_TEXT = 'Bonjour {{1}},\nCela fait un moment que votre {{2}} n\'est pas passé chez nous. Un petit contrôle (vidange, freins, niveaux) protège votre véhicule et évite les grosses pannes.\nRépondez à ce message pour prendre rendez-vous.';
async function aiImg(env, phoneId, to, link, caption) {
  const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'image', image: Object.assign({ link }, caption ? { caption } : {}) }) });
  const d = await r.json().catch(() => ({})); if (!r.ok) { await waNote(env, { k: 'out', to, text: '[photo] ' + (caption || ''), by: 'assistant', fail: clean((d.error && (d.error.error_user_msg || d.error.message)) || 'refusé par Meta', 200), t: Math.floor(Date.now() / 1000) }); return false; }
  await waNote(env, { k: 'out', id: (d.messages && d.messages[0] && d.messages[0].id) || '', to, text: '[photo] ' + (caption || ''), by: 'assistant', t: Math.floor(Date.now() / 1000) }); return true;
}
async function aiTpl(env, phoneId, to, name, params, text) {
  const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name, language: { code: 'fr' }, components: [{ type: 'body', parameters: params.map(t => ({ type: 'text', text: String(t) })) }] } }) });
  const d = await r.json().catch(() => ({})); if (!r.ok) { await waNote(env, { k: 'out', to, text: fill(text, params), by: 'assistant', tpl: name, fail: clean((d.error && (d.error.error_user_msg || d.error.message)) || 'refusé par Meta', 200), t: Math.floor(Date.now() / 1000) }); return false; }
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
  { const d = await r.json().catch(() => ({})); await waNote(env, { k: 'out', id: (d.messages && d.messages[0] && d.messages[0].id) || '', to: C.boss, text: 'Mandiaye, ' + n + ' demande' + (n > 1 ? 's' : '') + ' de l\'assistant attend' + (n > 1 ? 'ent' : '') + ' votre réponse.', by: 'assistant', tpl: 'tache_attente', fail: r.ok ? undefined : clean((d.error && (d.error.error_user_msg || d.error.message)) || 'refusé par Meta', 200), t: Math.floor(Date.now() / 1000) }); }
  return r.ok;
}
const AI_BATCH = ['commande', 'suivi', 'entretien', 'relance'];
function aiSlots3(C) { return [C.open, 13, Math.max(C.open + 1, C.close - 2)].filter((h, i, a) => a.indexOf(h) === i); }
/* ---------- Reçus de dépenses (demande du propriétaire, 06/12/2026) ----------
   Une photo ou un PDF de reçu, importé dans le logiciel ou envoyé sur WhatsApp : l'assistant le lit et prépare la dépense,
   qui s'enregistre (avec le reçu joint) seulement après le « oui » de la personne sur WhatsApp. */
const RECU_CAT = { quotidien: 'Dépense quotidienne', loyer: 'Loyer', carburant: 'Carburant et transport', electricite: 'Électricité et eau', telephone: 'Téléphone et internet', entretien: 'Entretien et réparations', semences: 'Semences', engrais: 'Engrais', traitements: 'Traitements', aliment: 'Aliment poissons et intrants agricoles', taxes: 'Impôts et taxes', banque: 'Frais bancaires et mobile money', fournitures: 'Fournitures de bureau', publicite: 'Publicité', autres: 'Autres' };
async function recuCats(env) { let ex = []; try { const o = await fsGet('settings/options', await saToken(env)); ex = (o && fsVal(o.expCats)) || []; } catch (e) {} return Object.keys(RECU_CAT).map(k => ({ k, n: RECU_CAT[k] })).concat(ex.map(n => ({ k: n, n }))); }
async function cgRead(env, part) {
  const tool = { name: 'vehicule', description: 'Ce qui est écrit sur la carte grise ou la plaque du VIN.', input_schema: { type: 'object', properties: {
    document: { type: 'string', enum: ['carte_grise', 'plaque_vin', 'autre'], description: 'carte_grise = certificat d\'immatriculation ; plaque_vin = VIN lu sur la voiture (pare-brise, porte, étiquette) ; autre = ni l\'un ni l\'autre' },
    plaque: { type: 'string', description: 'Le numéro d\'immatriculation tel qu\'écrit (ex. DK-1234-AB, AA-086-HN). Vide si absent.' },
    vin: { type: 'string', description: 'Le numéro de série / châssis (VIN), recopié caractère par caractère, sans espaces. Il peut avoir moins de 17 caractères. Vide si absent.' },
    marque: { type: 'string' }, modele: { type: 'string', description: 'Le modèle ou type commercial (ex. X5 XDRIVE30D, 320D)' },
    annee: { type: 'string', description: 'L\'année de la 1re mise en circulation (4 chiffres)' },
    energie: { type: 'string', enum: ['', 'Essence', 'Diesel', 'Hybride', 'Électrique', 'GPL'] },
    motorisation: { type: 'string', description: 'cylindrée ou code moteur si écrit (ex. 2993 cm3)' },
    nom: { type: 'string', description: 'Nom de famille du titulaire' }, prenom: { type: 'string', description: 'Prénom(s) du titulaire' },
    couleur: { type: 'string' },
    sur: { type: 'boolean', description: 'true seulement si la plaque et le VIN se lisent sans aucun doute' },
    doute: { type: 'string', description: 'les caractères ou cases dont tu n\'es pas sûr, en français simple (vide si tout est sûr)' } }, required: ['document', 'plaque', 'vin', 'sur'] } };
  const sys = 'Tu lis une photo prise au garage Saloum Automobile à Dakar (Sénégal) : une carte grise sénégalaise (certificat d\'immatriculation) ou le VIN d\'une voiture (sous le pare-brise, sur le montant de porte, sur une étiquette). Recopie exactement ce qui est écrit, caractère par caractère : immatriculation, numéro de série (VIN, parfois incomplet : garde ce qui est écrit), marque, type, date de 1re mise en circulation, énergie, cylindrée, nom et prénom du titulaire. Un VIN ne contient jamais les lettres I, O, Q. Ne devine jamais : si un caractère n\'est pas lisible, dis-le dans « doute » et mets sur = false.';
  try {
    const r = await aiCall(env, { max_tokens: 900, system: sys, messages: [{ role: 'user', content: [part, { type: 'text', text: 'Lis cette photo et remplis la fiche « vehicule ».' }] }], tools: [tool], tool_choice: { type: 'tool', name: 'vehicule' } }, { force: 'vehicule' });
    const u = ((r && r.j && r.j.content) || []).find(c => c.type === 'tool_use' && c.name === 'vehicule'); return u ? u.input : null;
  } catch (e) { return null; }
}
/* Lire une capture d'écran d'un catalogue de pièces (RealOEM, 7zap, Leebmann24, ETK…) : chaque ligne avec son numéro sur le dessin, sa désignation et sa référence. */
/* La place des pièces dans la voiture (demande du propriétaire, 08/12/2026 : « l'assistant doit toujours faire des recherches chez BMW et corriger
   automatiquement celles qui ne sont pas bien décrites »). web = true : l'assistant cherche chaque référence sur Internet (catalogues BMW : RealOEM, ETK…)
   pour confirmer la pièce et son groupe, puis donne une place précise ; sans réponse, il répond de ce qu'il sait. Rien n'est recopié en masse. */
async function placesGuess(env, items, web) {
  const tool = { name: 'places', description: 'La place de chaque pièce dans la voiture.', input_schema: { type: 'object', properties: { lignes: { type: 'array', items: { type: 'object', properties: {
    i: { type: 'number', description: 'le numéro i de la pièce' },
    place: { type: 'string', description: 'l\'endroit EXACT où la pièce est montée, en français simple : la zone, puis entre parenthèses l\'endroit précis avec des repères qu\'un mécanicien voit (derrière le phare, sous la batterie, contre la boîte de vitesses, dans le passage de roue…), puis le côté après « · ». Le côté est obligatoire : « gauche (côté conducteur) », « droit (côté passager) », « au milieu », ou « une de chaque côté » ; avant/arrière, haut/bas si utile. Jamais seulement « sous le capot » ou « moteur ». 200 caractères au plus. Ex. « Freins : bloc ABS (sous le capot, contre la cloison du fond, derrière la batterie) · gauche (côté conducteur) », « Moteur : turbo, actionneur (fixé sur le turbo, à l\'arrière du moteur, sous le collecteur d\'échappement) · droit (côté passager) », « Freins : capteur d\'usure des plaquettes (sur l\'étrier de la roue arrière) · gauche (côté conducteur) ». Vide si la pièce est inconnue.' },
    nom_bmw: { type: 'string', description: 'le nom exact de la pièce chez BMW, traduit en français simple, si tu l\'as trouvé' },
    source: { type: 'string', description: 'où tu l\'as vérifié (ex. « RealOEM, groupe 34 51 ») ; vide si de mémoire' },
    sur: { type: 'boolean', description: 'true si tu es sûr de la place' } }, required: ['i', 'place', 'sur'] } } }, required: ['lignes'] } };
  const sys = 'Tu es un mécanicien BMW expérimenté du garage Saloum Automobile (Dakar). Pour chaque pièce (nom écrit par le magasin, souvent en abrégé : AV = avant, AR = arrière, D/DR = droit, G = gauche, F25/E70… = code du modèle BMW ; et sa référence : une référence BMW de 11 chiffres commence par le groupe, 34 = freins, 51 = carrosserie, 61 = électricité, 63 = éclairage… ; 7 chiffres = les 7 derniers ; un numéro de 8 chiffres ou d\'une autre forme est souvent un code du magasin, pas BMW : fie-toi alors au nom et aux modèles), dis l\'endroit EXACT où elle est montée : la zone, l\'endroit précis avec des repères, et toujours le côté (sur nos BMW, conduite à gauche, « gauche » = côté conducteur ; si le nom ne dit pas le côté et que la pièce existe des deux côtés, écris « une de chaque côté » ou le côté le plus courant selon le catalogue). ' +
    (web ? 'Cherche d\'abord chaque pièce sur Internet (par sa référence BMW, sinon par son nom et son modèle), dans les catalogues de pièces BMW (RealOEM, ETK, catalogues des concessionnaires) et les guides de réparation, pour confirmer de quelle pièce il s\'agit et où elle est montée ; jusqu\'à trois recherches par pièce : la référence, puis l\'endroit de montage (schéma du catalogue, guide de réparation) ; quand deux sources ne disent pas la même chose, prends celle du catalogue BMW. ' : '') +
    'Réponds en français simple, sans jargon. Ne devine pas une pièce inconnue : laisse la place vide.\n\nFORME DE TA RÉPONSE : à la fin, appelle une seule fois l\'outil « places » et n\'écris rien d\'autre.';
  const msg = [{ role: 'user', content: 'Pièces :\n' + items.map(x => x.i + '. ' + x.n + (x.r ? ' (réf. ' + x.r + ')' : '')).join('\n') + '\nRemplis la fiche « places ».' }];
  const pick = j => { const u = ((j && j.content) || []).find(c => c.type === 'tool_use' && c.name === 'places'); return u && u.input && Array.isArray(u.input.lignes) ? u.input.lignes : null; };
  if (web) {
    try {
      const body = { model: AI_MODEL, max_tokens: 6000, system: sys, messages: msg, tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: Math.min(24, items.length * 3) }, tool], output_config: { effort: AI_EFFORT } };
      const r = await aiPost(env, body, 150000); await aiSpend(env, AI_MODEL, r.j && r.j.usage);
      const L = r.ok ? pick(r.j) : null; if (L) { L.forEach(x => { x.web = true; }); return L; }
    } catch (e) {}
  }
  try {
    const r = await aiCall(env, { max_tokens: 4000, system: sys.replace(/Cherche d'abord[^.]*\.[^.]*\. /, ''), messages: msg, tools: [tool], tool_choice: { type: 'tool', name: 'places' } }, { force: 'places' });
    return pick(r && r.j);
  } catch (e) { return null; }
}
/* Catalogue FREY ajouté au stock (demande du propriétaire, 10/12/2026 : « ajouter tout le catalogue sans rien laisser », « vérifier les noms chez BMW avant de les ajouter »,
   « les noms d'origine de BMW », « les prix c'est à Mandiaye de les remplir », « sans prix pas d'alerte ») : toutes les 5 minutes, 48 références FREY pas encore chez nous
   (6 paquets de 8 en même temps) : l'assistant cherche chaque référence chez BMW (RealOEM, ETK) et rend le nom d'origine BMW (anglais du catalogue) et sa désignation
   française, avec l'endroit exact ; puis la fiche est créée : nom français BMW + modèles, réf. BMW, prix 0 (à remplir par Mandiaye), stock 0, cachée du site (visible false),
   pas d'alerte (sans prix). Une référence pas trouvée chez BMW est réessayée une fois le lendemain, puis ajoutée avec la traduction du nom FREY (nameSrc 'frey', « à vérifier »).
   Suivi dans R2 ai/frey-add.json ; arrêt / reprise : /wa/setup/frey avec on = false / true. */
/* Page RealOEM d'une référence (gardé pour un essai à la main ; pas utilisé en masse). */
async function realoemTxt(ref) {
  try { const ac = new AbortController(), t = setTimeout(() => ac.abort(), 12000);
    const r = await fetch('https://www.realoem.com/bmw/enUS/partxref?q=' + encodeURIComponent(ref), { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36', Accept: 'text/html' }, signal: ac.signal }); clearTimeout(t);
    if (!r.ok) return { st: r.status, t: '' };
    const h = await r.text(), x = h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
    const i = x.indexOf('Part Number'); return { st: r.status, t: (i >= 0 ? x.slice(i, i + 900) : x.slice(0, 600)).trim() };
  } catch (e) { return { st: 0, t: '' }; }
}
async function freyNames(env, items) {
  const tool = { name: 'noms', description: 'Le nom d\'origine BMW de chaque pièce.', input_schema: { type: 'object', properties: { lignes: { type: 'array', items: { type: 'object', properties: {
    i: { type: 'number', description: 'le numéro i de la pièce' },
    bmw: { type: 'string', description: 'la désignation d\'origine exacte de BMW pour cette référence, telle qu\'écrite dans le catalogue BMW (RealOEM / ETK, en anglais), ex. « Wishbone with rubber mount, right » ; vide si tu ne l\'as pas trouvée chez BMW' },
    fr: { type: 'string', description: 'la désignation BMW trouvée (champ bmw), traduite en français avec les mots du catalogue BMW français, avec le côté et avant/arrière s\'il y en a ; rien d\'autre à côté (ni modèle, ni marque, ni nom du fournisseur) ; 70 caractères au plus ; ex. « Bras transversal avec silentbloc, droit ». La traduction n\'a pas besoin d\'être vue en ligne : « trouve » ne dépend que de la désignation anglaise BMW' },
    groupe: { type: 'string', description: 'le groupe et le schéma BMW où elle est (ex. « 31 12 Bras transversal ») ; vide si inconnu' },
    place: { type: 'string', description: 'l\'endroit exact où elle est montée, en français simple, puis le côté après « · » (gauche (côté conducteur), droit (côté passager), au milieu, une de chaque côté) ; 200 caractères au plus' },
    trouve: { type: 'boolean', description: 'true si la désignation est confirmée pour CETTE référence : vue dans un catalogue BMW (page RealOEM donnée, ETK, concessionnaire BMW), ou au moins deux sites de pièces sérieux donnent la même désignation pour cette référence BMW exacte ; false si tu n\'as qu\'une supposition' } }, required: ['i', 'fr', 'trouve'] } } }, required: ['lignes'] } };
  const sys = 'Tu es le magasinier BMW expérimenté de Saloum Automobile (Dakar). Pour chaque référence BMW (11 chiffres), cherche-la sur Internet (une recherche par référence, par exemple « <référence> realoem » ou « <référence> BMW », pour voir la désignation du catalogue BMW dans les résultats : RealOEM, ETK, concessionnaires BMW) et rends son nom d\'origine BMW, exactement comme BMW l\'écrit, et sa désignation française du catalogue BMW. Le nom donné par le fournisseur (FREY) et ses modèles ne servent qu\'à t\'aider : le nom BMW passe avant. Quand la page RealOEM de la référence est donnée, c\'est le catalogue BMW : prends sa désignation (« Description ») telle quelle comme nom d\'origine. Sinon cherche ; une désignation confirmée par au moins deux sites sérieux pour la référence exacte compte comme trouvée. Ne devine pas : « trouve » = false sinon (donne alors quand même « fr » d\'après le nom du fournisseur).\n\nFORME DE TA RÉPONSE : à la fin, appelle une seule fois l\'outil « noms » et n\'écris rien d\'autre.';
  /* On ne lit pas les pages de RealOEM en masse (ses conditions l'interdisent) : seulement la recherche web. */
  const RO = items.map(() => ({ st: 0, t: '' })); if (items.dbg) items.dbg.push({ realoem: RO.map(o => o.st + ' ' + o.t.slice(0, 200)) });
  const msg = [{ role: 'user', content: 'Références :\n' + items.map((x, k) => x.i + '. ' + x.r + ' — fournisseur : ' + x.n + (x.m ? ' (' + x.m + ')' : '') + (RO[k].t ? '\n   Page RealOEM (catalogue BMW) de cette référence : « ' + RO[k].t.slice(0, 700) + ' »' : '')).join('\n') + '\nRemplis la fiche « noms ».' }];
  const pick = j => { const u = ((j && j.content) || []).find(c => c.type === 'tool_use' && c.name === 'noms'); return u && u.input && Array.isArray(u.input.lignes) ? u.input.lignes : null; };
  try {
    const body = { model: AI_MODEL, max_tokens: 5000, system: sys, messages: msg, tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: items.length + 2 }, tool], output_config: { effort: AI_EFFORT } };
    const r = await aiPost(env, body, 150000); await aiSpend(env, AI_MODEL, r.j && r.j.usage);
    if (items.dbg) items.dbg.push({ ok: r.ok, st: r.status, types: ((r.j && r.j.content) || []).map(c => c.type + (c.type === 'web_search_tool_result' ? ':' + (Array.isArray(c.content) ? c.content.length + ' ' + c.content.slice(0, 2).map(x => x.url).join(' ') : JSON.stringify(c.content).slice(0, 120)) : '')), err: r.ok ? '' : JSON.stringify(r.j).slice(0, 300) });
    return r.ok ? pick(r.j) : null;
  } catch (e) { if (items.dbg) items.dbg.push(String(e)); return null; }
}
async function freyTick(env, see) {
  if (!env.GCP_SA || !env.ANTHROPIC_KEY) return { error: 'clé manquante' };
  const o = await env.MEDIA.get('ai/frey-add.json'), st = o ? JSON.parse(await o.text()) : { on: false, done: {}, tries: {} }; /* allumé après un essai réussi */
  if (!st.on && !see) return { arret: true };
  const now = Date.now(), C = await freyCat(), FR = await freyFr().catch(() => ({})), IMG = await freyImg().catch(() => ({}));
  const tok = await saToken(env), dg = s => String(s || '').replace(/\D/g, '');
  if (st.mode !== 'ajout') return freyOurs(env, st, tok, C, IMG, now, see); /* depuis le 12/12/2026 : seulement nos fiches */
  const prods = await fsQuery(tok, 'products', ['ref', 'aka', 'mergedInto']), have = {};
  prods.forEach(p => { if (p.mergedInto) return; [p.ref].concat(p.aka || []).forEach(k => { const d = dg(k); if (d.length >= 7) have[d.slice(-7)] = 1; }); });
  const by = {}; C.forEach(x => { const k = dg(x[0]); if (k.length >= 7) (by[k] = by[k] || []).push(x); });
  const keys = Object.keys(by).sort((a, b) => (a.length === 11 ? 0 : 1) - (b.length === 11 ? 0 : 1)).filter(k => !st.done[k] && !have[k.slice(-7)] && !(st.tries[k] && now - st.tries[k].at < 864e5));
  const todo = keys.slice(0, 48);
  if (!todo.length) { await env.MEDIA.put('ai/frey-add.json', JSON.stringify(st)); return { reste: 0, fait: Object.keys(st.done).length }; }
  const it = todo.map((k, i) => { const x = by[k]; return { i, r: k, n: x[0][2], m: Array.from(new Set(x.map(y => y[3]).join(' ').split(/\s+/).filter(Boolean))).slice(0, 8).join(' ') }; });
  const parts = []; for (let i = 0; i < it.length; i += 8) parts.push(it.slice(i, i + 8));
  const L = [].concat(...(await Promise.all(parts.map(x => freyNames(env, x).then(r => r || [], () => [])))));
  const root = FS.replace('https://firestore.googleapis.com/v1/', ''), writes = [], id = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), b => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[b % 62]).join('');
  let made = 0, later = 0;
  todo.forEach((k, i) => {
    const x = L.find(y => y && +y.i === i), rows = by[k], ok = x && x.trouve && String(x.fr || '').trim(), t = st.tries[k] || { n: 0 };
    if (!ok) { st.tries[k] = { n: t.n + 1, at: now }; later++; return; } /* jamais de fiche sans le nom BMW : réessayée chaque jour */
    const models = Array.from(new Set(rows.map(y => y[3]).join(' ').split(/\s+/).filter(Boolean))).slice(0, 40);
    const chas = models.filter(m => /^[A-Z]\d{2}$/.test(m)).slice(0, 4).join(' ');
    const fr0 = String(x.fr || '').trim().slice(0, 90); /* le nom que BMW donne + les codes des voitures (F30, G31…), demande du propriétaire, 10/12/2026 */
    const name = (fr0 + (chas && fr0.indexOf(chas.split(' ')[0]) < 0 ? ' ' + chas : '')).slice(0, 110);
    const aka = []; rows.forEach(y => { if (y[5]) y[5].split(',').forEach(e => aka.push(e.trim())); if (y[4]) aka.push(y[4]); });
    if (ok && x.bmw) aka.push(String(x.bmw).slice(0, 120));
    const pid = id(), pl = x && String(x.place || '').trim().slice(0, 320);
    const d = { name, cat: 'bmw', unit: 'piece', ref: k, barcode: '', price: 0, promo: 0, alertAt: 0, desc: '', visible: false, photo: '', photos: [], stock: {}, qty: 0, inStock: false,
      models, aka: Array.from(new Set(aka.filter(Boolean))).slice(0, 40), src: 'frey',
      frey: { no: rows.map(y => y[1]).join(', '), oem: k, n: rows[0][2], m: models.join(' '), e: rows.map(y => y[4]).filter(Boolean).join(' ') }, freyAt: now,
      bmwName: String(x.bmw || '').slice(0, 160), bmwGrp: String(x.groupe || '').slice(0, 80), nameSrc: 'bmw',
      createdAt: now, createdBy: 'Assistant (catalogue FREY)', updatedAt: now, updatedBy: 'Assistant (catalogue FREY)' };
    if (IMG[k]) d.thumb = 'data/frey-img/' + IMG[k] + '.jpg';
    if (pl) Object.assign(d, { place: pl, placeSrc: 'auto', placeV: ok ? 3 : 1, placeWhy: String(x.groupe || '').slice(0, 120), placeAt: now, placeTry: now });
    writes.push({ update: { name: root + '/products/' + pid, fields: toFs(d).mapValue.fields }, currentDocument: { exists: false } });
    st.done[k] = pid; delete st.tries[k]; made++;
  });
  for (let i = 0; i < writes.length; i += 400) await fsCommitTx(tok, null, writes.slice(i, i + 400));
  st.last = now; await env.MEDIA.put('ai/frey-add.json', JSON.stringify(st), { httpMetadata: { contentType: 'application/json' } });
  if (made) await env.MEDIA.delete('ai/catalogue.json').catch(() => {});
  return { crees: made, a_refaire: later, fait: Object.keys(st.done).length, reste: keys.length - made, exemple: see ? L.slice(0, 3) : undefined };
}
/* Seulement nos pièces (décision du propriétaire, 12/12/2026 : « l'assistant trouve seulement celles qui existent chez nous et les corrige si ce n'est pas encore fait ») :
   plus aucune fiche créée depuis le catalogue FREY. Chaque fiche à nous (pas src 'frey', pas fusionnée) dont la référence (ou aka) a les mêmes 7 derniers chiffres
   qu'une référence FREY, et pas encore corrigée (nameSrc != 'bmw') : nom BMW français + codes des voitures (ancien nom gardé dans nameOld et aka : on la trouve
   toujours par l'ancien nom), bmwName, bmwGrp, référence BMW complète si la nôtre est plus courte et que personne d'autre ne l'a, place exacte si elle n'a pas été
   écrite à la main. Prix, stock, photos : jamais touchés. Pas trouvée chez BMW : réessayée le lendemain. 24 fiches par tour (3 paquets de 8). */
async function freyOurs(env, st, tok, C, IMG, now, see) {
  const dg = s => String(s || '').replace(/\D/g, ''), root = FS.replace('https://firestore.googleapis.com/v1/', '');
  const prods = (await fsQuery(tok, 'products', ['name', 'ref', 'aka', 'mergedInto', 'src', 'nameSrc', 'place', 'placeSrc', 'thumb', 'photo', 'models'])).filter(p => !p.mergedInto);
  const by = {}; C.forEach(x => { const k = dg(x[0]); if (k.length >= 7) (by[k.slice(-7)] = by[k.slice(-7)] || []).push(x); });
  const refs = {}; prods.forEach(p => { const d = dg(p.ref); if (d) refs[d] = (refs[d] || 0) + 1; });
  st.fix = st.fix || {}; st.ftry = st.ftry || {};
  const todo = [];
  prods.forEach(p => {
    if (p.src === 'frey' || p.nameSrc === 'bmw' || st.fix[p.id]) return;
    if (st.ftry[p.id] && now - st.ftry[p.id].at < 864e5) return;
    let rows = null; [p.ref].concat(p.aka || []).some(k => { const d = dg(k); if (d.length >= 7 && by[d.slice(-7)]) { rows = by[d.slice(-7)]; return true; } return false; });
    if (rows) todo.push({ p, rows });
  });
  if (!todo.length || !st.on && !see) { await env.MEDIA.put('ai/frey-add.json', JSON.stringify(st)); return { nos_fiches: true, reste: todo.length, corrigees: Object.keys(st.fix).length }; }
  const part = todo.slice(0, 24), it = part.map((t, i) => ({ i, r: dg(t.rows[0][0]), n: t.rows[0][2] + ' (chez nous : ' + String(t.p.name || '').slice(0, 80) + ')', m: Array.from(new Set(t.rows.map(y => y[3]).join(' ').split(/\s+/).filter(Boolean))).slice(0, 8).join(' ') }));
  const parts = []; for (let i = 0; i < it.length; i += 8) parts.push(it.slice(i, i + 8));
  /* Pas de réponse de Claude (plus de crédit, panne) : rien n'est noté « à refaire demain » ; le tour suivant (5 min) réessaie, donc tout repart seul dès que le crédit revient. */
  const R = await Promise.all(parts.map(x => freyNames(env, x).then(r => r || null, () => null))), L = [].concat(...R.filter(Boolean));
  if (!L.length) { st.last = now; st.wait = 'pas de réponse de Claude'; await env.MEDIA.put('ai/frey-add.json', JSON.stringify(st)); return { nos_fiches: true, attente: st.wait, reste: todo.length }; }
  delete st.wait;
  const writes = []; let fixed = 0, later = 0;
  part.forEach((t, i) => {
    const x = L.find(y => y && +y.i === i), p = t.p, ok = x && x.trouve && String(x.fr || '').trim();
    if (!ok && !R[Math.floor(i / 8)]) return; /* son paquet n'a pas eu de réponse : réessayé au prochain tour */
    if (!ok) { st.ftry[p.id] = { n: ((st.ftry[p.id] || {}).n || 0) + 1, at: now }; later++; return; }
    const k = dg(t.rows[0][0]), models = Array.from(new Set(t.rows.map(y => y[3]).join(' ').split(/\s+/).filter(Boolean)));
    const chas = models.filter(m => /^[A-Z]\d{2}$/.test(m)).slice(0, 4).join(' '), fr0 = String(x.fr).trim().slice(0, 90);
    const name = (fr0 + (chas && fr0.indexOf(chas.split(' ')[0]) < 0 ? ' ' + chas : '')).slice(0, 110);
    /* Le nom de la pièce ne change plus jamais tout seul (décision du propriétaire, 17/12/2026) : la désignation BMW est gardée à côté (nameAuto, aka), cherchable. */
    const aka = Array.from(new Set((p.aka || []).concat([name, x.bmw ? String(x.bmw).slice(0, 120) : '']).filter(Boolean))).slice(0, 40);
    const f = { nameAuto: name, aka, bmwName: String(x.bmw || '').slice(0, 160), bmwGrp: String(x.groupe || '').slice(0, 80), nameSrc: 'bmw', nameAt: now, updatedAt: now, updatedBy: 'Assistant (noms BMW)' };
    const d0 = dg(p.ref); if (k.length === 11 && d0 !== k && (!d0 || d0.length < 11) && !refs[k]) { f.ref = k; f.refOld = String(p.ref || ''); f.refFix = 'frey'; refs[k] = 1; if (p.ref) f.aka = Array.from(new Set(f.aka.concat([String(p.ref)]))).slice(0, 40); }
    const pl = String(x.place || '').trim().slice(0, 320); if (pl && (!p.place || p.placeSrc === 'auto')) Object.assign(f, { place: pl, placeSrc: 'auto', placeV: 3, placeWhy: String(x.groupe || '').slice(0, 120), placeAt: now, placeTry: now });
    if (!(p.models || []).length && models.length) f.models = models.slice(0, 40);
    if (!p.photo && !p.thumb && IMG[k]) f.thumb = 'data/frey-img/' + IMG[k] + '.jpg';
    writes.push(fsUpd(root, 'products/' + p.id, f)); st.fix[p.id] = now; delete st.ftry[p.id]; fixed++;
  });
  for (let i = 0; i < writes.length; i += 400) await fsCommitTx(tok, null, writes.slice(i, i + 400));
  st.last = now; await env.MEDIA.put('ai/frey-add.json', JSON.stringify(st), { httpMetadata: { contentType: 'application/json' } });
  if (fixed) await env.MEDIA.delete('ai/catalogue.json').catch(() => {});
  return { nos_fiches: true, corrigees_ce_tour: fixed, a_refaire: later, corrigees: Object.keys(st.fix).length, reste: todo.length - fixed, exemple: see ? L.slice(0, 2) : undefined };
}
/* Chaque nouveau produit se remplit tout seul (demande du propriétaire, 12/12/2026 : « à chaque fois que Mandiaye ajoute un nouveau produit, quelle que soit la marque,
   que l'assistant remplisse les informations ») : toutes les 5 minutes, les produits créés depuis moins de 30 jours (dans le logiciel ou par WhatsApp) pas encore
   remplis (`infoAt`) : l'assistant cherche la pièce sur Internet (catalogue du constructeur : BMW, Mercedes, Toyota, Peugeot…, ou du fabricant) d'après le nom,
   la référence, le code-barres et les véhicules écrits ; il rend la marque de la voiture, la désignation française du constructeur, la référence d'origine,
   les véhicules compatibles et l'endroit exact. Trouvée sûrement : le nom devient la désignation du constructeur + codes des voitures (comme nos pièces BMW ;
   ancien nom gardé dans nameOld et aka), la référence d'origine est mise si la case est vide ou un numéro du magasin (SA-…) et qu'aucune autre fiche ne l'a,
   les véhicules compatibles, la place (si elle n'est pas écrite à la main), la description (si vide) et la petite photo FREY s'ils manquent.
   Prix, stock, photos, marque de la pièce : jamais touchés. Pas trouvée : rien ne change (infoAt + infoMiss), une seule fois. Sans réponse de Claude : réessayé au tour suivant. */
async function infoNames(env, items) {
  const tool = { name: 'pieces', description: 'Les informations de chaque pièce.', input_schema: { type: 'object', properties: { lignes: { type: 'array', items: { type: 'object', properties: {
    i: { type: 'number' },
    marque: { type: 'string', description: 'la marque de la voiture (BMW, Mercedes-Benz, Toyota, Peugeot…) ; vide si pièce universelle' },
    fr: { type: 'string', description: 'la désignation officielle du constructeur (ou du fabricant) traduite en français avec les mots de son catalogue, avec le côté et avant/arrière s\'il y en a ; rien d\'autre (ni modèle, ni marque, ni état) ; 70 caractères au plus' },
    officiel: { type: 'string', description: 'la désignation exacte du catalogue du constructeur, comme il l\'écrit (souvent en anglais ou en allemand) ; vide si pas trouvée' },
    reference: { type: 'string', description: 'la référence d\'origine du constructeur, sans espaces (BMW : 11 chiffres) ; vide si inconnue' },
    modeles: { type: 'array', items: { type: 'string' }, description: 'les codes des voitures compatibles (ex. F30, F31, W204, E70) ou modèles (Corolla E12) ; 12 au plus' },
    place: { type: 'string', description: 'l\'endroit exact où elle est montée, en français simple, puis le côté après « · » ; 200 caractères au plus ; vide si inconnu' },
    desc: { type: 'string', description: 'une phrase simple qui dit à quoi sert la pièce, 140 caractères au plus' },
    trouve: { type: 'boolean', description: 'true seulement si la pièce est confirmée (catalogue du constructeur, ou même désignation sur au moins deux sites sérieux pour cette référence) ; false si supposition' } }, required: ['i', 'trouve'] } } }, required: ['lignes'] } };
  const sys = 'Tu es le magasinier expérimenté de Saloum Automobile (Dakar), garage de pièces auto de toutes marques (surtout BMW). Pour chaque pièce que le gérant vient d\'ajouter (son nom, souvent abrégé : AV = avant, AR = arrière, D = droit, G = gauche ; sa référence ; son code-barres ; les véhicules qu\'il a écrits), cherche-la sur Internet (une ou deux recherches par pièce : la référence, sinon le nom et le modèle) dans les catalogues du constructeur et des vendeurs sérieux, et rends ses informations. Ne devine jamais : « trouve » = false si tu n\'es pas sûr.\n\nFORME DE TA RÉPONSE : à la fin, appelle une seule fois l\'outil « pieces » et n\'écris rien d\'autre.';
  const msg = [{ role: 'user', content: 'Pièces :\n' + items.map(x => x.i + '. ' + x.n + (x.r ? ' — réf. ' + x.r : '') + (x.b ? ' — code-barres ' + x.b : '') + (x.m ? ' — véhicules : ' + x.m : '')).join('\n') + '\nRemplis la fiche « pieces ».' }];
  const pick = j => { const u = ((j && j.content) || []).find(c => c.type === 'tool_use' && c.name === 'pieces'); return u && u.input && Array.isArray(u.input.lignes) ? u.input.lignes : null; };
  try {
    const body = { model: AI_MODEL, max_tokens: 5000, system: sys, messages: msg, tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: items.length * 2 + 2 }, tool], output_config: { effort: AI_EFFORT } };
    const r = await aiPost(env, body, 150000); await aiSpend(env, AI_MODEL, r.j && r.j.usage);
    return r.ok ? pick(r.j) : null;
  } catch (e) { return null; }
}
async function infoTick(env, see) {
  if (!env.GCP_SA || !env.ANTHROPIC_KEY) return { error: 'clé manquante' };
  const tok = await saToken(env), now = Date.now(), dg = s => String(s || '').replace(/\D/g, ''), root = FS.replace('https://firestore.googleapis.com/v1/', '');
  const l = await fsQuery(tok, 'products', ['name', 'ref', 'barcode', 'cat', 'unit', 'own', 'mergedInto', 'hasVariants', 'src', 'place', 'placeSrc', 'models', 'desc', 'aka', 'photo', 'thumb', 'createdAt', 'infoAt']);
  const agro = c => /^(agro|legumes|cereales|tilapia|fruits|poissons?)$/.test(String(c || ''));
  const todo = l.filter(p => !p.infoAt && +p.createdAt > now - 30 * 864e5 && p.src !== 'frey' && !p.mergedInto && !p.own && !p.hasVariants && !agro(p.cat) && p.unit !== 'service' && String(p.name || '').trim().length >= 3)
    .sort((a, b) => +b.createdAt - +a.createdAt).slice(0, 16);
  if (!todo.length) return { nouveaux: 0 };
  const refs = {}; l.forEach(p => { if (p.mergedInto) return; [p.ref].concat(p.aka || []).forEach(k => { const d = dg(k); if (d.length >= 7) refs[d] = 1; }); });
  const it = todo.map((p, i) => ({ i, n: String(p.name).slice(0, 120), r: String(p.ref || '').slice(0, 40), b: String(p.barcode || '').slice(0, 30), m: (p.models || []).slice(0, 8).join(' ') }));
  const parts = []; for (let i = 0; i < it.length; i += 8) parts.push(it.slice(i, i + 8));
  const R = await Promise.all(parts.map(x => infoNames(env, x).then(r => r || null, () => null))), L = [].concat(...R.filter(Boolean));
  if (!L.length) return { nouveaux: todo.length, attente: 'pas de réponse de Claude' }; /* réessayé au prochain tour */
  const IMG = await freyImg().catch(() => ({})), writes = []; let ok = 0;
  todo.forEach((p, i) => {
    if (!R[Math.floor(i / 8)]) return;
    const x = L.find(y => y && +y.i === i), f = { infoAt: now };
    if (!x || !x.trouve || !String(x.fr || '').trim()) { f.infoMiss = true; writes.push(fsUpd(root, 'products/' + p.id, f)); return; }
    const mods = (Array.isArray(x.modeles) ? x.modeles : []).map(s => String(s).trim()).filter(Boolean).slice(0, 12);
    const chas = mods.filter(m => /^[A-Z]{1,2}\d{2,3}$/.test(m)).slice(0, 4).join(' '), fr0 = String(x.fr).trim().slice(0, 90);
    const name = (fr0 + (chas && fr0.indexOf(chas.split(' ')[0]) < 0 ? ' ' + chas : '')).slice(0, 110);
    if (name !== p.name) f.nameAuto = name; /* jamais le nom lui-même (17/12/2026) : seulement gardé à côté et cherchable */
    f.aka = Array.from(new Set((p.aka || []).concat([name, x.officiel ? String(x.officiel).slice(0, 120) : '']).filter(Boolean))).slice(0, 40);
    f.nameSrc = 'constructeur'; f.carBrand = String(x.marque || '').slice(0, 40); if (x.officiel) f.offName = String(x.officiel).slice(0, 160);
    const k = String(x.reference || '').replace(/[\s.\-]/g, '').toUpperCase(), d0 = String(p.ref || '').trim();
    if (k.length >= 7 && (!d0 || /^(SA|AG)-/i.test(d0)) && !refs[dg(k)]) { f.ref = k; if (d0) { f.refOld = d0; f.aka.push(d0); } refs[dg(k)] = 1; }
    if (!(p.models || []).length && mods.length) f.models = mods;
    const pl = String(x.place || '').trim().slice(0, 320); if (pl && (!String(p.place || '').trim() || p.placeSrc === 'auto')) Object.assign(f, { place: pl, placeSrc: 'auto', placeV: 3, placeAt: now, placeTry: now });
    if (!String(p.desc || '').trim() && x.desc) f.desc = String(x.desc).slice(0, 200);
    const kk = dg(f.ref || p.ref); if (!p.photo && !p.thumb && kk.length === 11 && IMG[kk]) f.thumb = 'data/frey-img/' + IMG[kk] + '.jpg';
    f.updatedAt = now; f.updatedBy = 'Assistant (informations du produit)';
    writes.push(fsUpd(root, 'products/' + p.id, f)); ok++;
  });
  for (let i = 0; i < writes.length; i += 400) await fsCommitTx(tok, null, writes.slice(i, i + 400));
  if (ok) await env.MEDIA.delete('ai/catalogue.json').catch(() => {});
  return { nouveaux: todo.length, remplis: ok, exemple: see ? L.slice(0, 2) : undefined };
}
/* Petites photos du catalogue FREY (data/frey-img/<n>.jpg, data/frey-img.json : référence → n), seulement dans le logiciel (champ thumb). */
let FREYIMG = null;
async function freyImg() { if (FREYIMG) return FREYIMG; const r = await fetch('https://gestion.saloumuniversservices-groupe.com/data/frey-img.json'); FREYIMG = r.ok ? await r.json() : {}; return FREYIMG; }
/* Traduction française des noms FREY (data/frey-fr.json : nom anglais → français), pour les pièces que BMW n'a pas confirmées. */
let FREYFR = null;
async function freyFr() { if (FREYFR) return FREYFR; const r = await fetch('https://gestion.saloumuniversservices-groupe.com/data/frey-fr.json'); FREYFR = r.ok ? await r.json() : {}; return FREYFR; }
/* Toutes les 5 minutes, l'assistant précise la place de quelques pièces (16), en cherchant chez BMW : d'abord celles sans place écrite,
   puis celles trouvées avant sans recherche. Une place écrite à la main (sans placeSrc) n'est jamais touchée ; une pièce sans réponse attend 7 jours. */
/* Niveau 3 = endroit exact avec le côté (demande du propriétaire, 08/12/2026 : « pas seulement sous le capot, à gauche ou à droite, là où la pièce est montée exactement ») :
   tout ce qui a été trouvé avant ce jour est refait, même essayé il y a moins de 7 jours. */
const PLACE_V3 = Date.UTC(2026, 11, 8, 14, 0);
/* Essais faits sans crédit Claude (11 et 12/12/2026) : ne comptent pas, ces pièces sont refaites dès que le crédit revient. */
const NOCRED = [Date.UTC(2026, 11, 11, 0, 0), Date.UTC(2026, 11, 12, 17, 30)];
async function placeTick(env, see) {
  if (!env.GCP_SA || !env.ANTHROPIC_KEY) return { error: 'clé manquante' };
  const tok = await saToken(env), now = Date.now();
  const l = await fsQuery(tok, 'products', ['name', 'ref', 'cat', 'unit', 'place', 'placeSrc', 'placeV', 'placeTry', 'hasVariants', 'mergedInto', 'own']);
  const agro = c => /^(agro|legumes|cereales|tilapia|fruits|poissons?)$/.test(String(c || ''));
  const todo = l.filter(p => !p.hasVariants && !p.mergedInto && !p.own && !agro(p.cat) && p.unit !== 'service' && String(p.name || '').trim().length >= 3 &&
      (!String(p.place || '').trim() || (p.placeSrc === 'auto' && !(+p.placeV >= 3))) && !(+p.placeTry > now - 7 * 864e5 && +p.placeTry > PLACE_V3 && !(+p.placeTry > NOCRED[0] && +p.placeTry < NOCRED[1])))
    .sort((a, b) => (String(a.place || '') ? 1 : 0) - (String(b.place || '') ? 1 : 0)).slice(0, 24);
  if (!todo.length) return { total: l.length, todo: 0 };
  /* 24 pièces à chaque fois, en trois paquets de 8 en même temps (demande du propriétaire, 08/12/2026 : « pas grave de payer pour un travail parfait »). */
  const it = todo.map((p, i) => ({ i, n: String(p.name).slice(0, 120), r: String(p.ref || '').slice(0, 40) }));
  const parts = await Promise.all([it.slice(0, 8), it.slice(8, 16), it.slice(16)].filter(x => x.length).map(x => placesGuess(env, x, true).then(r => r || null, () => null)));
  const L = [].concat(...parts.map(x => x || [])); /* chaque pièce garde son numéro i (0 à 23) */
  if (!L.length && !parts.some(Boolean)) return { total: l.length, todo: todo.length, attente: 'pas de réponse de Claude' }; /* plus de crédit, panne : rien n'attend 7 jours, le tour suivant réessaie */
  const root = FS.replace('https://firestore.googleapis.com/v1/', ''), writes = [];
  todo.forEach((p, i) => {
    if (!parts[Math.floor(i / 8)]) return; /* son paquet n'a pas eu de réponse : réessayée au prochain tour */
    const x = L.find(y => y && +y.i === i), pl = x && String(x.place || '').trim().slice(0, 320);
    writes.push(fsUpd(root, 'products/' + p.id, pl ? { place: pl, placeSrc: 'auto', placeV: x.web ? 3 : 1, placeWhy: String(x.source || x.nom_bmw || '').slice(0, 120), placeAt: now, placeTry: now } : { placeTry: now }));
  });
  if (writes.length) await fsCommitTx(tok, null, writes);
  return { total: l.length, todo: todo.length, trouvees: L.filter(x => x && String(x.place || '').trim()).length, exemple: see ? L.slice(0, 2) : undefined };
}
/* Seulement la pièce que Mandiaye ouvre (décision du propriétaire, 17/12/2026, après la nuit du 16 au 17 où le travail de fond a vidé le crédit Claude en 2 heures :
   « il cherche seulement les pièces que Mandiaye ouvre ; si elle n'est pas remplie, il la remplit tout seul ») : placeTick, freyTick et infoTick ne sont plus lancés
   toutes les 5 minutes (on peut encore les lancer à la main par /wa/setup/places, /wa/setup/frey, /wa/setup/info). Quand le gérant ouvre une pièce pas encore remplie,
   le logiciel appelle /wa/remplir : une seule pièce, une seule demande à Claude avec la recherche web, pour sa place exacte seulement (depuis le 17/12/2026, v851) ;
   le nom, la référence, les véhicules, le prix, le stock et les photos ne sont jamais touchés ; pas trouvée : rien ne change ; une pièce essayée n'est pas refaite avant 7 jours. */
async function fillOne(env, id) {
  if (!env.GCP_SA || !env.ANTHROPIC_KEY) return { error: 'clé manquante' };
  const tok = await saToken(env), now = Date.now(), dg = s => String(s || '').replace(/\D/g, ''), root = FS.replace('https://firestore.googleapis.com/v1/', '');
  const l = await fsQuery(tok, 'products', ['name', 'ref', 'cat', 'unit', 'own', 'mergedInto', 'hasVariants', 'place', 'placeSrc', 'placeV', 'placeTry', 'infoTry', 'nameChk', 'aka']);
  const p = l.find(x => x.id === id); if (!p) return { error: 'introuvable' };
  if (p.mergedInto || p.own || p.hasVariants || /^(agro|legumes|cereales|tilapia|fruits|poissons?)$/.test(String(p.cat || '')) || p.unit === 'service' || String(p.name || '').trim().length < 3) return { rien: true };
  /* Seulement l'emplacement, et l'orthographe du nom (décisions du propriétaire, 17/12/2026 : « l'assistant remplit seulement les emplacements des pièces, mais seulement quand
     Mandiaye les a touchées », « sauf si un nom est mal écrit ») : ni la référence, ni les véhicules, ni la photo, et jamais un autre nom. Une place écrite à la main ou déjà vérifiée
     (niveau 3) n'est jamais refaite ; une place essayée attend 7 jours ; le nom n'est relu qu'une fois (nameChk). */
  const needPlace = !(String(p.place || '').trim() && (p.placeSrc !== 'auto' || +p.placeV >= 3)) && !(+p.placeTry > now - 7 * 864e5 || +p.infoTry > now - 7 * 864e5), needName = !p.nameChk;
  if (!needPlace && !needName) return { deja: 'remplie' };
  const f = {};
  if (needName) {
    const nf = await nameFix(env, p.name);
    if (nf !== null) { f.nameChk = now; if (nf) Object.assign(f, { name: nf, nameOld: String(p.name || ''), nameFix: 'orthographe', aka: Array.from(new Set((p.aka || []).concat([String(p.name || '')]).filter(Boolean))).slice(0, 40) }); }
  }
  if (needPlace) {
    const L = await placesGuess(env, [{ i: 0, n: String(f.name || p.name).slice(0, 120), r: String(p.ref || '').slice(0, 40) }], true);
    if (L) { /* sans réponse : rien n'est noté, la pièce sera cherchée à sa prochaine ouverture */
      Object.assign(f, { infoTry: now, placeTry: now });
      const x = L.find(y => y && +y.i === 0), pl = x && String(x.place || '').trim().slice(0, 320);
      if (pl) Object.assign(f, { place: pl, placeSrc: 'auto', placeV: x.web ? 3 : 1, placeWhy: String(x.source || x.nom_bmw || '').slice(0, 120), placeAt: now });
    }
  }
  if (!Object.keys(f).length) return { attente: 'pas de réponse de Claude' };
  f.updatedAt = now; f.updatedBy = 'Assistant (pièce ouverte)';
  await fsCommitTx(tok, null, [fsUpd(root, 'products/' + p.id, f)]);
  if (f.name) await env.MEDIA.delete('ai/catalogue.json').catch(() => {});
  return { ok: true, rempli: !!f.place, nom: f.name || '', f };
}
/* L'orthographe du nom d'une pièce, rien d'autre (le propriétaire, 17/12/2026 : « sauf si un nom est mal écrit ») : Haiku, une petite demande. Mêmes mots, même ordre,
   mêmes codes et chiffres, mêmes majuscules ; jamais un autre nom ni une traduction. Rend le nom corrigé, '' si rien à corriger ou pas sûr, null sans réponse de Claude. */
async function nameFix(env, name) {
  const a = String(name || '').trim(); if (a.length < 3) return '';
  const tool = { name: 'nom', description: 'Le nom avec seulement ses fautes d\'orthographe corrigées.', input_schema: { type: 'object', properties: {
    faute: { type: 'boolean', description: 'true seulement s\'il y a une vraie faute d\'orthographe, sûre' }, nom: { type: 'string', description: 'Le même nom, seulement les fautes corrigées' } }, required: ['faute', 'nom'] } };
  const sys = 'Tu corriges SEULEMENT les fautes d\'orthographe du nom d\'une pièce automobile écrit par un vendeur au Sénégal (ex. « Pupe d\'eau » → « Pompe à eau », « RECERVOIR » → « RESERVOIR », « FILTRE CLIME » → « FILTRE CLIM »). Garde les mêmes mots, le même ordre, les mêmes majuscules et minuscules, tous les codes et chiffres tels quels (F30, N55, B48, E90, références), les abréviations du métier (AV, AR, G, D, AVG, ARD, ADMI, ECH). Ne traduis pas, ne mets pas la désignation du constructeur, n\'ajoute et n\'enlève aucune information. Un mot étranger, une marque ou un mot du métier que tu ne connais pas : laisse-le. Pas sûr : faute = false.';
  try {
    const r = await aiCall(Object.assign({}, env, { FAST: true }), { max_tokens: 200, system: sys, messages: [{ role: 'user', content: a.slice(0, 160) }], tools: [tool], tool_choice: { type: 'tool', name: 'nom' } }, { force: 'nom' });
    const u = ((r && r.j && r.j.content) || []).find(c => c.type === 'tool_use'); if (!u || !u.input) return null;
    const b = String(u.input.nom || '').replace(/\s+/g, ' ').trim(); if (!u.input.faute || !b || b === a) return '';
    const W = s => s.split(' '), cd = s => W(s).filter(w => /\d/.test(w)).join(' ');
    if (Math.abs(W(a).length - W(b).length) > 1 || cd(a) !== cd(b) || Math.abs(a.length - b.length) > Math.max(4, Math.round(a.length * 0.2))) return '';
    return b;
  } catch (e) { return null; }
}
async function catRead(env, part) {
  const tool = { name: 'catalogue', description: 'Les lignes de pièces visibles sur la capture.', input_schema: { type: 'object', properties: {
    groupe: { type: 'string', description: 'Le titre du groupe ou du dessin traduit en français simple (ex. « Lève-vitre avant »), s\'il est visible' },
    vehicule: { type: 'string', description: 'Le véhicule montré par la page (modèle, code), s\'il est visible' },
    lignes: { type: 'array', items: { type: 'object', properties: { place: { type: 'string', description: 'où se trouve cette pièce dans la voiture, en français simple (ex. « porte avant droite, dans la porte », « sous le capot, côté gauche », « tableau de bord ») d\'après le dessin et le groupe' }, pos: { type: 'string', description: 'numéro sur le dessin' }, nom: { type: 'string', description: 'désignation telle qu\'écrite' }, reference: { type: 'string', description: 'référence d\'origine sans espaces (11 caractères BMW, ex. 51337182133)' }, qte: { type: 'string' }, note: { type: 'string', description: 'remarque écrite (côté, dates, remplacé par…)' } }, required: ['nom', 'reference'] } },
    sur: { type: 'boolean' } }, required: ['lignes', 'sur'] } };
  const sys = 'Tu lis une capture d\'écran d\'un catalogue de pièces BMW (RealOEM, 7zap, Leebmann24, ETK…) envoyée par le garage Saloum Automobile. Recopie chaque ligne de pièce visible : numéro sur le dessin, désignation, référence d\'origine (sans espaces), quantité et remarque. Recopie les références caractère par caractère, ne devine jamais : une ligne illisible est laissée de côté et sur = false.';
  try {
    const r = await aiCall(env, { max_tokens: 3000, system: sys, messages: [{ role: 'user', content: [part, { type: 'text', text: 'Lis cette capture et remplis la fiche « catalogue ».' }] }], tools: [tool], tool_choice: { type: 'tool', name: 'catalogue' } }, { force: 'catalogue' });
    const u = ((r && r.j && r.j.content) || []).find(c => c.type === 'tool_use' && c.name === 'catalogue'); return u ? u.input : null;
  } catch (e) { return null; }
}
async function refRead(env, part) {
  const tool = { name: 'etiquette', description: 'Ce qui est écrit sur l\'étiquette ou la pièce.', input_schema: { type: 'object', properties: {
    lisible: { type: 'boolean', description: 'true si une étiquette ou un numéro de pièce se lit sur la photo' },
    reference: { type: 'string', description: 'La référence d\'origine (numéro de pièce du constructeur), sans espaces, points ni tirets. BMW : 11 chiffres (ex. 61319291408) ou les 7 derniers. Vide si introuvable.' },
    ecrit: { type: 'string', description: 'La référence telle qu\'elle est écrite sur l\'étiquette (ex. 61 31 9 291 408).' },
    marque: { type: 'string', description: 'La marque de la pièce (BMW, Bosch, Febi, Lemförder, Valeo…), si elle est écrite.' },
    designation: { type: 'string', description: 'Le nom de la pièce s\'il est écrit, en majuscules comme sur l\'étiquette.' },
    autres: { type: 'array', items: { type: 'string' }, description: 'Les autres numéros visibles (code-barres, série, lot), sans la référence.' },
    sur: { type: 'boolean', description: 'true seulement si la référence se lit sans aucun doute.' } }, required: ['lisible', 'reference', 'sur'] } };
  const sys = 'Tu lis l\'étiquette d\'une pièce automobile (souvent BMW, aussi Bosch, Febi, Lemförder, Valeo, Mahle…) photographiée au garage Saloum Automobile à Dakar. Trouve la référence d\'origine : le numéro de pièce du constructeur. Sur les étiquettes BMW elle s\'écrit souvent en groupes (61 31 9 291 408) : rends-la sans espaces. Ne la confonds jamais avec un numéro de série, une date, un code-barres de logistique, un numéro de lot ou un code fournisseur. Ne devine jamais : relis chaque chiffre deux fois ; si un chiffre n\'est pas lisible, sur = false.';
  try {
    const r = await aiCall(env, { max_tokens: 800, system: sys, messages: [{ role: 'user', content: [part, { type: 'text', text: 'Lis cette étiquette et remplis la fiche « etiquette ».' }] }], tools: [tool], tool_choice: { type: 'tool', name: 'etiquette' } }, { force: 'etiquette' });
    const u = ((r && r.j && r.j.content) || []).find(c => c.type === 'tool_use' && c.name === 'etiquette'); return u ? u.input : null;
  } catch (e) { return null; }
}
async function recuRead(env, part, cats) {
  const list = (cats || []).slice(0, 80).map(c => '- ' + String(c.k || '').slice(0, 60) + ' : ' + String(c.n || '').slice(0, 60)).join('\n');
  const tool = { name: 'depense', description: 'Ce que dit le reçu.', input_schema: { type: 'object', properties: {
    lisible: { type: 'boolean', description: 'true seulement si c\'est un reçu, un ticket, un bon ou une facture d\'une dépense payée par l\'entreprise, et qu\'il se lit ; aussi la facture d\'un service en ligne payé par carte (Claude / Anthropic, Google, Meta, Cloudflare, ElevenLabs…), même en anglais, en dollars ou en euros, même si elle écrit « Amount due » ; aussi l\'avis de paiement d\'une carte bancaire ou prépayée, de Wave ou d\'Orange Money (capture d\'écran de l\'application : « Achat chez … », « Paiement à … », montant débité, « Effectué ») : c\'est ce qui est vraiment sorti, en francs CFA. false pour une photo de véhicule ou de pièce, un devis, une proforma, une facture faite par Saloum à un client, un document illisible.' },
    montant: { type: 'number', description: 'Total payé, en francs CFA (nombre entier, sans espace). 0 si introuvable, ou si le document est dans une autre monnaie (remplis alors devise et montant_devise). Sur un avis de carte ou de Wave : le montant débité (dans « -21.169F », le point sépare les milliers : 21169), jamais le solde qui reste.' },
    devise: { type: 'string', description: 'La monnaie du document : XOF (francs CFA, le plus souvent), USD (dollars), EUR (euros)… Code de 3 lettres.' },
    montant_devise: { type: 'number', description: 'Seulement si la devise n\'est pas XOF : le total payé, taxes comprises, dans cette monnaie, avec ses décimales (ex. 31.86).' },
    date: { type: 'string', description: 'Date du reçu, AAAA-MM-JJ (les reçus du Sénégal écrivent le jour avant le mois). Vide si absente.' },
    categorie: { type: 'string', description: 'La clé de la catégorie qui convient le mieux, prise dans la liste.' },
    activite: { type: 'string', enum: ['auto', 'suns', 'agro', 'commun', ''], description: 'auto = garage Saloum Automobile (pièces, outillage auto, BMW) ; agro = champs, semences, engrais, matériel agricole, poissons ; suns = boutique et groupe ; commun ou vide si on ne sait pas.' },
    detail: { type: 'string', description: 'Ce qui a été acheté ou payé, court et clair, en français, avec le nom du vendeur s\'il est écrit. 90 caractères au plus.' },
    mode: { type: 'string', enum: ['especes', 'wave', 'om', 'virement', ''], description: 'Seulement si le reçu le dit (Wave, Orange Money, virement, espèces). Carte bancaire ou prépayée (Visa, Mastercard) = virement.' },
    fournisseur: { type: 'string', description: 'Le nom du vendeur ou de la société qui a fait le reçu, écrit comme sur le reçu. Vide s\'il n\'est pas écrit. Sur un débit de carte : le marchand (ex. ANTHROPIC), sans son numéro de téléphone ni le pays.' },
    numero: { type: 'string', description: 'Le numéro du reçu ou de la facture, écrit comme sur le reçu (ex. 000245, FA-2026-118) ; sur un débit de carte, l\'ID de transaction. Vide s\'il n\'y en a pas.' },
    heure: { type: 'string', description: 'L\'heure écrite sur le reçu, HH:MM. Vide si absente.' },
    lignes: { type: 'array', description: 'TOUTES les lignes du reçu, dans le même ordre, recopiées exactement (mêmes mots, mêmes abréviations, même orthographe, majuscules gardées). Ajoute aussi en lignes la remise (montant négatif), la TVA, le transport, si elles sont écrites, pour que la somme des montants donne le total. Liste vide si le reçu n\'a pas de lignes.', items: { type: 'object', properties: {
      reference: { type: 'string', description: 'La référence ou le code de l\'article, écrit comme sur le reçu (ex. MRF80). Vide s\'il n\'y en a pas.' }, designation: { type: 'string' }, quantite: { type: 'number', description: 'La quantité écrite (décimales gardées). 1 si rien n\'est écrit.' }, unite: { type: 'string', description: 'L\'unité écrite (m, kg, L, sac…), sinon vide.' }, pu: { type: 'number', description: 'Le prix unitaire écrit, en F (dans la monnaie du document si ce n\'est pas le franc CFA). 0 s\'il n\'est pas écrit.' }, montant: { type: 'number', description: 'Le montant de la ligne écrit sur le reçu, en F (dans la monnaie du document si ce n\'est pas le franc CFA).' } }, required: ['designation', 'montant'] } },
    sur: { type: 'boolean', description: 'true seulement si le total et la date se lisent sans aucun doute.' } }, required: ['lisible', 'montant', 'sur'] } };
  const sys = 'Tu lis des reçus, factures et bons d\'achat de Saloum Univers Services Groupe (Sénégal : garage BMW Saloum Automobile, champs et poissons Saloum Agro). Les montants sont en francs CFA, sauf les factures étrangères (services en ligne payés par carte : Claude / Anthropic, Google, Meta…) : alors montant = 0, devise et montant_devise, et les lignes dans la monnaie du document ; le logiciel convertit au taux du jour. L\'avis de débit d\'une carte (ou de Wave, Orange Money) est en francs CFA : c\'est le vrai montant sorti, frais de change compris. Lis le TOTAL réellement payé (pas un sous-total ni un prix unitaire). Recopie le reçu EXACTEMENT, sans aucune différence : chaque ligne avec ses mots à lui, ses quantités, ses prix et ses montants tels qu\'ils sont écrits ; ne résume pas, ne corrige pas, ne regroupe pas, ne traduis pas. N\'invente rien : ce qui ne se lit pas reste vide et sur = false.\nCATÉGORIES (clé : nom) :\n' + list;
  try {
    const ask = async fast => { const r = await aiCall(Object.assign({}, env, fast ? { FAST: true } : {}), { max_tokens: 3000, system: sys + (fast ? '' : '\nPRENDS LE TEMPS : relis chaque ligne deux fois, vérifie que quantité × prix unitaire = montant de la ligne et que la somme des lignes = le total écrit. Compare chaque chiffre avec le reçu avant de répondre.'), messages: [{ role: 'user', content: [part, { type: 'text', text: 'Lis ce reçu et remplis la fiche « depense ».' }] }], tools: [tool], tool_choice: { type: 'tool', name: 'depense' } }, { force: 'depense' });
      const u = ((r && r.j && r.j.content) || []).find(c => c.type === 'tool_use' && c.name === 'depense'); return u ? u.input : null; };
    /* Ne pas se tromper (demande du propriétaire, 07/12/2026) : si la 1re lecture n'est pas sûre ou si les lignes ne donnent pas le total, une 2e lecture, plus attentive, recompare tout. */
    const ok = x => { if (!x) return false; const L = Array.isArray(x.lignes) ? x.lignes : [], sum = L.reduce((t, l) => t + Math.round(+l.montant || 0), 0), tot = Math.round(+x.montant || 0); return !!x.sur && tot > 0 && (!L.length || sum === tot) && L.every(l => !(+l.pu) || !(+l.quantite) || Math.abs(Math.round(+l.quantite * +l.pu) - Math.round(+l.montant || 0)) <= 1); };
    const a = await fxConv(env, await ask(AI_MIX)); if (ok(a)) return a;
    const b = await fxConv(env, await ask(false).catch(() => null)); if (ok(b)) return b; return b && b.lisible ? b : a;
  } catch (e) { return null; }
}
/* Facture en dollars ou en euros (le propriétaire, 17/12/2026 : la facture du crédit Claude, « Invoice … $31.86 USD », envoyée sur WhatsApp, répondait
   « Je n'y vois pas de reçu de dépense à noter ») : le total et les lignes passent en francs CFA au taux du jour (euro : 655,957 F, taux fixe ; autres :
   open.er-api.com, gardé 6 heures, et le dernier taux connu gardé dans R2 ai/fx.json si le site ne répond pas). Le détail garde le montant d'origine et le taux.
   Les frais de la banque pour un paiement en devises ne sont pas sur la facture : ils ne sont pas comptés. */
let FX = {};
async function fxRate(env, dv) {
  dv = String(dv || '').toUpperCase().trim(); if (dv === 'EUR') return 655.957; if (!/^[A-Z]{3}$/.test(dv)) return 0;
  if (FX[dv] && Date.now() - FX[dv].at < 6 * 3600e3) return FX[dv].t;
  try { const j = await fetch('https://open.er-api.com/v6/latest/' + dv).then(r => r.json()); const t = +(j && j.rates && j.rates.XOF) || 0;
    if (t > 0) { FX[dv] = { t, at: Date.now() }; try { const o = await env.MEDIA.get('ai/fx.json'), S = o ? JSON.parse(await o.text()) : {}; S[dv] = { t, at: Date.now() }; await env.MEDIA.put('ai/fx.json', JSON.stringify(S)); } catch (e) {} return t; } } catch (e) {}
  try { const o = await env.MEDIA.get('ai/fx.json'), S = o ? JSON.parse(await o.text()) : {}; if (S[dv] && +S[dv].t > 0) return +S[dv].t; } catch (e) {}
  return 0;
}
async function fxConv(env, x) {
  if (!x) return x; const dv = String(x.devise || '').toUpperCase().trim(), md = +x.montant_devise || 0;
  if (!dv || /^(XOF|CFA|FCFA|F)$/.test(dv) || !(md > 0)) return x;
  const t = await fxRate(env, dv); if (!t) return x;
  const tot = Math.round(md * t), L = Array.isArray(x.lignes) ? x.lignes : [];
  L.forEach(l => { l.montant = Math.round((+l.montant || 0) * t); l.pu = Math.round((+l.pu || 0) * t); if (+l.quantite && l.pu && Math.abs(Math.round(+l.quantite * l.pu) - l.montant) > 1) l.pu = 0; });
  if (L.length) { const d = tot - L.reduce((s, l) => s + l.montant, 0); if (d && Math.abs(d) <= 2 * L.length) L[L.length - 1].montant += d; }
  x.montant = tot; x.detail = (String(x.detail || '').slice(0, 90) + ' (' + String(md).replace('.', ',') + ' ' + dv + ' à ' + String(Math.round(t * 100) / 100).replace('.', ',') + ' F)').trim();
  return x;
}
/* Le reçu tel qu'il est écrit (demande du propriétaire, 07/12/2026 : « exactement comme sur la facture, sans aucune différence ») :
   fournisseur, numéro, heure et chaque ligne (d = désignation, q = quantité, u = unité, pu = prix unitaire, m = montant). Gardé sur la dépense. */
function recuDoc(R) {
  const s = (x, n) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().slice(0, n), N = x => { const v = +x; return isFinite(v) ? v : 0; };
  const lines = (Array.isArray(R && R.lignes) ? R.lignes : []).slice(0, 80).map(l => Object.assign(s(l.reference, 40) ? { r: s(l.reference, 40) } : {}, { d: s(l.designation, 160), q: N(l.quantite) || 1, u: s(l.unite, 12), pu: Math.round(N(l.pu)), m: Math.round(N(l.montant)) })).filter(l => l.d || l.m);
  const o = {}; if (lines.length) o.lines = lines; const f = s(R && R.fournisseur, 120), n = s(R && R.numero, 60), h = s(R && R.heure, 5);
  if (f) o.supplier = f; if (n) o.ref = n; if (/^\d{1,2}:\d{2}$/.test(h)) o.time = h;
  if (lines.length) { const sum = lines.reduce((t, l) => t + l.m, 0), tot = Math.round(+(R && R.montant) || 0); if (tot && sum !== tot) o.gap = tot - sum; }
  return o;
}
function recuLinesTxt(D) {
  const q = v => String(v).replace('.', ','), L = (D.lines || []).map(l => '- ' + (l.r ? l.r + ' ' : '') + l.d + ' : ' + (l.q !== 1 || l.pu ? q(l.q) + (l.u ? ' ' + l.u : '') + ' × ' + fmtF(l.pu) + ' = ' : '') + fmtF(l.m) + ' F');
  return (D.supplier ? '\nFournisseur : ' + D.supplier : '') + (D.ref ? '\nN° du reçu : ' + D.ref : '') + (D.time ? '\nHeure : ' + D.time : '') + (L.length ? '\nLignes du reçu :\n' + L.join('\n') : '') + (D.gap ? '\n⚠️ Le total écrit et la somme des lignes ne sont pas pareils (écart de ' + fmtF(D.gap) + ' F) : vérifiez.' : '');
}
/* Garder le reçu reçu sur WhatsApp avec les pièces jointes du logiciel (pieces/depenses/). */
/* Jamais de doublon (demande du propriétaire, 07/12/2026) : avant de préparer une dépense, on compare avec toutes les dépenses déjà notées et celles qui attendent un « oui ».
   Sûr (même fournisseur et même numéro de reçu, ou même montant avec les mêmes lignes, ou même montant, même jour et même fournisseur) : on refuse.
   Possible (même montant, à 2 jours près) : on prévient dans la fiche, mais seulement si le détail et le moyen de paiement se ressemblent
   (le propriétaire, 18/12/2026 : 2 500 F « Thiack Thiack, envoi de manioc » de Cheikh en espèces signalé comme le 2 500 F « transfert Wave à Fafa S » d'Elhadji :
   « je lui ai déjà donné les détails de la dépense, donc ce n'est pas la même »). */
const DUP_SW = /^(depense|depenses|paiement|payer|paye|payee|pour|achat|achats|frais|avec|dans|chez|des|les|une|par|sur|aux|cette|notre|nous|fait|faite)$/;
const dupKw = s => aiNorm(s).split(' ').filter(w => w.length >= 4 && !DUP_SW.test(w) && !/^\d+$/.test(w));
const dupLike = (a, b) => { const A = dupKw(a), B = dupKw(b); if (!A.length || !B.length) return true; const n = A.filter(w => B.indexOf(w) >= 0).length; return n * 2 >= Math.min(A.length, B.length); };
async function recuDup(env, D, amount, day, waiting, note, mode) {
  const N = x => aiNorm(x).replace(/\s+/g, ''), sig = L => (L || []).map(l => N(l.d) + ':' + (+l.q || 0) + ':' + Math.round(+l.m || 0)).sort().join('|'), dd = (a, b) => Math.abs(Date.parse(a + 'T12:00:00Z') - Date.parse(b + 'T12:00:00Z')) / 864e5;
  /* Rapide (18/12/2026 : « la réponse doit être plus rapide ») : sans numéro de reçu, sans lignes et sans fournisseur, seuls le montant et les jours comptent :
     on lit seulement les dépenses des 5 jours autour (avant : toutes les dépenses, des milliers). */
  const F0 = ['amount', 'date', 'supplier', 'ref', 'lines', 'note', 'status', 'byName', 'cat', 'mode'], quick = !N(D.ref) && !sig(D.lines) && !N(D.supplier) && /^\d{4}-\d{2}-\d{2}$/.test(day || '');
  const days = quick ? [-2, -1, 0, 1, 2].map(k => new Date(Date.parse(day + 'T12:00:00Z') + k * 864e5).toISOString().slice(0, 10)) : null;
  const tok = await saToken(env), ex = (await (quick ? fsQueryIn(tok, 'expenses', F0, 'date', days) : fsQuery(tok, 'expenses', F0)).catch(() => [])).filter(x => x.status !== 'annulee');
  const all = ex.map(x => ({ x, w: 'est déjà notée' })).concat((waiting || []).map(p => ({ x: { amount: p.amount, date: p.date, supplier: p.supplier, ref: p.ref, lines: p.lines, note: p.note, mode: p.mode, byName: '' }, w: 'attend déjà un « oui »' })));
  const sup = N(D.supplier), ref = N(D.ref), ls = sig(D.lines), amt = Math.round(+amount || 0);
  const txt = (y, why) => 'Cette dépense ' + y.w + ' : ' + fmtF(+y.x.amount || 0) + ' F du ' + aiDay(Date.parse(String(y.x.date || day) + 'T12:00:00Z')) + (y.x.supplier ? ' chez ' + y.x.supplier : '') + (y.x.ref ? ' (n° ' + y.x.ref + ')' : '') + (y.x.byName ? ', noté par ' + y.x.byName : '') + ' (' + why + ').';
  for (const y of all) {
    const ys = N(y.x.supplier), yr = N(y.x.ref), ya = Math.round(+y.x.amount || 0);
    if (ref && yr && ref === yr && (!sup || !ys || sup === ys)) return { sure: true, txt: txt(y, 'même numéro de reçu') };
    if (ls && ya === amt && sig(y.x.lines) === ls) return { sure: true, txt: txt(y, 'mêmes lignes, même montant') };
    if (ya === amt && y.x.date && day && dd(y.x.date, day) < 1 && sup && (ys === sup || N(y.x.note).indexOf(sup) >= 0)) return { sure: true, txt: txt(y, 'même montant, même jour, même fournisseur') };
  }
  /* La facture en dollars et le débit de la carte en francs (le propriétaire, 17/12/2026 : facture Claude 31,86 $, carte débitée de 21 169 F) : même fournisseur,
     montants proches (le taux de la carte est plus haut), 3 jours au plus : c'est sans doute la même dépense. */
  const fx = s => / [A-WYZ][A-Z]{2} à [\d ,]+ F\)/.test(String(s || '')), w5 = s => N(s).replace(/[^a-z]/g, '').slice(0, 5), me5 = w5(D.supplier);
  const pair = me5.length >= 4 && all.find(y => { const ya = Math.round(+y.x.amount || 0); return ya && y.x.date && day && dd(y.x.date, day) <= 3 && w5(y.x.supplier) === me5 && Math.abs(ya - amt) <= Math.max(ya, amt) * 0.25 && (fx(y.x.note) || fx(note)); });
  if (pair) return { sure: false, txt: txt(pair, 'même fournisseur : la facture en devises et le débit de la carte sont sans doute la même dépense ; gardez seulement celle qui a le montant vraiment débité') };
  const mine = [note, D.supplier].filter(Boolean).join(' ');
  const maybe = all.find(y => Math.round(+y.x.amount || 0) === amt && y.x.date && day && dd(y.x.date, day) <= 2 && !(mode && y.x.mode && mode !== y.x.mode) && dupLike(mine, [y.x.note, y.x.supplier].filter(Boolean).join(' ')));
  return maybe ? { sure: false, txt: 'Même montant déjà noté le ' + aiDay(Date.parse(String(maybe.x.date) + 'T12:00:00Z')) + (maybe.x.byName ? ' par ' + String(maybe.x.byName).replace(/\s*\(.*$/, '') : '') + (maybe.x.note ? ' (« ' + cutW(maybe.x.note, 60) + ' »)' : '') + ' : si c\'est la même, répondez « non ».' } : null;
}
/* Jamais de doublon, dans tout le logiciel (demande du propriétaire, 07/12/2026) : pour les ventes, paiements, rendez-vous et commandes préparés par WhatsApp. */
const dayOfTs = v => { const t = v && typeof v === 'object' && v.seconds ? v.seconds * 1000 : Date.parse(v || '') || +v || 0; return t; };
async function dupPaie(tok, key, amt) {
  const t0 = Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z'), g = {};
  (await fsQuery(tok, 'payments', ['amount', 'at', 'clientKey'], ['clientKey', key]).catch(() => [])).forEach(x => { const t = dayOfTs(x.at); if (t >= t0) { const k = Math.floor(t / 6e4); g[k] = (g[k] || 0) + Math.round(+x.amount || 0); } });
  const k = Object.keys(g).find(k => g[k] === amt); return k ? 'Un paiement de ' + fmtF(amt) + ' F est déjà enregistré aujourd\'hui pour ce client (vers ' + new Date(k * 6e4).toISOString().slice(11, 16) + ').' : '';
}
async function dupVente(tok, items, ttc) {
  const day = new Date().toISOString().slice(0, 10), sig = L => (L || []).map(i => (i.pid || i.name) + ':' + i.qty).sort().join('|'), me = sig(items);
  const l = (await fsQuery(tok, 'sales', ['no', 'total', 'items', 'at', 'status', 'client'], ['day', day]).catch(() => [])).filter(x => x.status !== 'annulee' && Math.round(+x.total || 0) === Math.round(ttc) && sig(x.items) === me && Date.now() - dayOfTs(x.at) < 3600e3);
  return l.length ? 'La même vente (' + (l[0].no || '') + ', ' + fmtF(ttc) + ' F) a déjà été enregistrée il y a moins d\'une heure.' : '';
}
async function recuKeep(env, b64, mime) {
  const bin = atob(b64), buf = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  const ext = { 'application/pdf': '.pdf', 'image/png': '.png', 'image/webp': '.webp' }[mime] || '.jpg', k = 'pieces/depenses/' + Date.now() + '-' + Math.random().toString(36).slice(2, 10) + ext;
  await env.MEDIA.put(k, buf, { httpMetadata: { contentType: mime } }); return { u: 'https://medias.saloumuniversservices-groupe.com/' + k, n: 'Reçu WhatsApp', t: mime === 'application/pdf' ? 'pdf' : 'img' };
}
/* La fiche de la dépense lue, au format des tâches (même calcul que « noter_depense »). L'équipe agro ne note que des dépenses Saloum Agro. */
async function recuTask(env, R, file, teamWhoObj, act, waiting) {
  const today = new Date().toISOString().slice(0, 10), day = /^\d{4}-\d{2}-\d{2}$/.test(R.date || '') && R.date <= today ? R.date : today;
  const a = { montant: Math.round(+R.montant || 0), categorie: R.categorie || 'autres', activite: teamWhoObj && !teamWhoObj.full ? 'agro' : (['auto', 'suns', 'agro', 'commun'].indexOf(act) >= 0 ? act : R.activite || 'commun'), moyen: R.mode || 'especes', jour: day, detail: String(R.detail || '').slice(0, 160) };
  const T = await bossOrder(env, 'noter_depense', a); if (!T || T.erreur || T.impossible) return null;
  T.payload.files = file ? [file] : []; const D = recuDoc(R); Object.assign(T.payload, D);
  const dup = await recuDup(env, D, T.payload.amount, T.payload.date, waiting, T.payload.note, T.payload.mode).catch(() => null);
  if (dup && dup.sure) return { dup: dup.txt + ' Je ne le note pas une 2e fois.' };
  if (dup && !/^⚠️/.test(T.preview)) T.preview = '⚠️ ' + dup.txt + '\n\n' + T.preview;
  if (!T.payload.note && D.supplier) T.payload.note = (D.supplier + (D.ref ? ' · n° ' + D.ref : '')).slice(0, 160);
  T.preview += recuLinesTxt(D) + (file ? '\nReçu joint.' : '') + (R.mode ? '' : '\nMoyen de paiement pas écrit sur le reçu : espèces par défaut.') + (R.sur ? '' : '\n⚠️ Lecture pas sûre : vérifiez le montant et la date.') + (R.date && day !== R.date ? '\nDate du reçu pas claire : mise à aujourd\'hui.' : '') +
    (+R.montant_devise > 0 && !/^(XOF|CFA|FCFA|F)?$/i.test(String(R.devise || '').trim()) ? '\nMontant au taux du jour : la carte débite souvent un peu plus (frais de change). Pour le montant exact, envoyez plutôt la capture du débit de la carte.' : '');
  if (teamWhoObj) T.who = { email: teamWhoObj.email, name: teamWhoObj.name };
  return T;
}
/* Envoyer la fiche à la personne sur WhatsApp. Mandiaye : comme ses autres tâches. L'équipe (fiche client avec staff) : fiche en attente de son « oui ». */
/* Ajoute un reçu lu à la liste de la personne (numéroté) et rend le message à lui envoyer. */
function recuPush(c, T, head) {
  const fresh = x => x && Date.now() - (x.at || 0) <= 864e5;
  c.pends = (c.pends || []).filter(fresh);
  if (fresh(c.pend)) { if (!c.pend.no) { c.pno = (c.pno || 0) + 1; c.pend.no = c.pno; } c.pends = [c.pend].concat(c.pends); } c.pend = null;
  c.pno = (c.pno || 0) + 1; T.no = c.pno; T.at = Date.now(); c.pends = c.pends.concat([T]).slice(-10); const k = c.pends.length;
  const said = (head || 'J\'ai lu votre reçu') + ' (n° ' + T.no + ').\n\nÀ faire :\n' + T.preview + '\n\n' +
    (k > 1 ? 'Vous avez ' + k + ' choses en attente. Répondez « oui » pour tout enregistrer, « oui ' + T.no + ' » pour seulement celui-ci, ou « non ' + T.no + ' » pour le laisser tomber.' : 'Répondez « oui » pour l\'enregistrer, ou « non » pour laisser tomber.');
  c.chat = (c.chat || []).concat([{ r: 'A', text: said.slice(0, 700) }]).slice(-40); return said;
}
async function recuConfirm(env, email, R, file, act) {
  const C = await aiConf(), tok = await saToken(env), W = waConf(await fsGet('settings/options', tok)), phoneId = String(W.phoneId || env.WA_PHONE_ID || '').replace(/\D/g, '');
  if (!/^\d{6,20}$/.test(phoneId)) return false;
  if (email === 'mandiayembow4@gmail.com' && C.boss) {
    const TT0 = await aiTasks(env), wt = Object.values(TT0.l || {}).filter(x => x.status === 'attente' && x.kind === 'depense').map(x => x.payload || {});
    const T = await recuTask(env, R, file, null, act, wt); if (!T) return false; if (T.dup) return 'dup:' + T.dup;
    const id = await aiTaskNew(env, C, T), TT = await aiTasks(env), t = TT.l[id];
    if (t && t.shown) return 'whatsapp';
    if (t) { t.status = 'annulee'; t.done = Date.now(); t.how = 'pas joint'; await aiSave(env, '_taches', TT); } return false;
  }
  const tm = (await fsQuery(tok, 'clients', ['staff', 'team', 'name'], ['staff', email]).catch(() => []))[0]; if (!tm || !/^\d{11,15}$/.test(tm.id)) return false;
  const W2 = await teamWho(env, Object.assign({}, tm, { staff: email })); if (!W2 || W2.tools.indexOf('noter_depense') < 0) return false;
  const K = 'team-' + tm.id, c = await aiConv(env, K);
  const T = await recuTask(env, R, file, W2, act, (c.pends || []).filter(x => x && x.kind === 'depense').map(x => x.payload || {})); if (!T) return false; if (T.dup) return 'dup:' + T.dup;
  const said = recuPush(c, T, 'J\'ai lu le reçu que vous avez mis dans le logiciel');
  if (!(await aiSend(env, phoneId, tm.id, said))) return false;
  await aiSave(env, K, c); return 'whatsapp';
}
async function aiTaskNew(env, C, t) {
  if (C && C.capture) { C.capture(t); return 'equipe'; } /* membre de l'équipe avec tous les pouvoirs : la fiche attend SON « oui » (07/12/2026) */
  const T = await aiTasks(env); T.seq = (T.seq || 0) + 1; t.id = T.seq; t.at = Date.now(); t.status = 'attente';
  T.l[t.id] = t; const ids = Object.keys(T.l).map(Number).sort((a, b) => a - b); ids.slice(0, Math.max(0, ids.length - 60)).forEach(i => delete T.l[i]);
  /* Ce qui peut attendre (commandes, relances, suivis, rappels) part en paquet 3 fois par jour ; ce qui concerne un client qui attend, ou l'urgent, part tout de suite. */
  t.batch = AI_BATCH.indexOf(t.kind) >= 0 && !/^URGENT/.test(t.title) && !t.asked; delete t.asked;
  if (!t.batch && !C.hold && aiOpen(C)) t.shown = await aiToBoss(env, C, T, aiTaskText(t)); t.later = !t.shown; if (t.shown) { T.focus = t.id; T.focusAt = t.shownAt = Date.now(); }
  await aiSave(env, '_taches', T); return t.id;
}
/* Faire la tâche après le « OK » de Mandiaye. */
async function aiTaskDo(env, C, T, t) {
  if (['rdvmark', 'lot', 'expcat', 'expedit', 'vente', 'factedit', 'prix', 'prodedit', 'prodnew', 'stock', 'client', 'cliedit', 'cmdfourn', 'cmdedit', 'envfac', 'repopen', 'replines', 'repteam', 'repfac', 'repexit'].indexOf(t.kind) >= 0) { try { const r = await aiTaskDo2(env, t); if (r) return r; } catch (e) { return 'Pas enregistré (' + String(e && e.message || e).slice(0, 80) + '). Répondez « oui » pour réessayer, ou faites-le dans le logiciel.'; } }
  if (['paie', 'depense', 'vehoff', 'vehown', 'recolte'].indexOf(t.kind) >= 0) try {
    const tok = await saToken(env), root = FS.replace('https://firestore.googleapis.com/v1/', ''), p = t.payload, rid = () => 'ia' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), BY = t.who ? { by: t.who.email, byName: t.who.name + ' (par WhatsApp)' } : { by: 'assistant', byName: 'Mandiaye (par WhatsApp)' };
    const commit = async (writes, what) => { const r = await fetch(FS + ':commit', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: writes.concat([bossDoc(root, 'journal', 'boss-' + rid(), { type: 'argent', text: (t.who ? t.who.name : 'Mandiaye') + ' (par WhatsApp, avec l\'assistant) : ' + what, by: BY.by, byName: BY.byName })]) }) }); if (!r.ok) throw new Error('écriture refusée (' + r.status + ')'); };
    if (t.kind === 'paieacct') {
      const f = { acct: toFs(p.acct || ''), recuPar: toFs(p.recuPar || ''), acctFix: toFs({ by: (t.who && t.who.name) || 'Mandiaye', at: Date.now(), why: 'par WhatsApp' }) };
      await commit([{ update: { name: root + '/payments/' + p.pid, fields: f }, updateMask: { fieldPaths: Object.keys(f) }, currentDocument: { exists: true } }], 'paiement de ' + p.name + ' (' + fmtF(p.amount) + ' F) : ' + (p.acct ? 'compte Argent reçu de ' + p.recuPar : 'caisse de la société'));
      return 'Fait : le paiement de ' + fmtF(p.amount) + ' F de ' + p.name + ' est maintenant ' + (p.acct ? 'dans le compte « Argent reçu » de ' + p.recuPar + ' (Comptes de caisse).' : 'dans la caisse de la société.');
    }
    if (t.kind === 'paie') {
      const open = await bossOpen(env, p.key); let left = p.amount; const writes = [];
      if (!open.length) return 'Fait : ' + p.name + ' ne doit plus rien, aucun paiement enregistré.';
      for (const s of open) { if (left <= 0) break; const part = Math.min(left, s.left); left -= part; const d = Object.assign({ saleId: s.id, saleNo: s.no, clientKey: p.key, clientName: p.name, amount: part, mode: p.mode, act: s.act }, BY); if (p.detail) d.detail = p.detail; if (p.acct) { d.acct = p.acct; d.recuPar = p.recuPar; } writes.push(bossDoc(root, 'payments', rid(), d)); }
      await commit(writes, 'paiement de ' + p.name + ' : ' + fmtF(p.amount - Math.max(0, left)) + ' F en ' + p.mode + (p.detail ? ' (' + p.detail + ')' : ''));
      return 'Fait : paiement de ' + fmtF(p.amount - Math.max(0, left)) + ' F enregistré pour ' + p.name + ' (' + writes.length + ' facture' + (writes.length > 1 ? 's' : '') + ')' + (p.acct ? ', dans le compte « Argent reçu » de ' + p.recuPar : '') + '.';
    }
    if (t.kind === 'depense') {
      /* Dernière vérification juste avant d'écrire : un doublon sûr n'est jamais enregistré (deux « oui » pour le même reçu). */
      if (p.files && p.files.length || p.ref || (p.lines || []).length) { const dp = await recuDup(env, p, p.amount, p.date).catch(() => null); if (dp && dp.sure) return 'Pas noté : ' + dp.txt; }
      await commit((p.newCat ? [expCatAdd(root, p.cat)] : []).concat([bossDoc(root, 'expenses', rid(), Object.assign({ cat: p.cat, act: p.act, amount: p.amount, date: p.date, mode: p.mode, note: p.note, photo: '', files: p.files || [], acct: '', status: 'ok' }, p.culture ? { culture: p.culture, cultureName: p.cultureName || '' } : {}, p.lines ? { lines: p.lines } : {}, p.supplier ? { supplier: p.supplier } : {}, p.ref ? { ref: p.ref } : {}, p.time ? { time: p.time } : {}, p.gap ? { gap: p.gap } : {}, BY))]), 'dépense ' + p.cat + ' de ' + fmtF(p.amount) + ' F');
      return 'Fait : dépense de ' + fmtF(p.amount) + ' F notée' + (p.note ? ' (' + cutW(p.note, 70) + ')' : '') + (p.files && p.files.length ? ', reçu joint' : '') + (p.culture ? ', comptée dans la culture ' + (p.cultureName || '') : '') + '.';
    }
    if (t.kind === 'vehown') {
      const now = Date.now(), W = [];
      if (p.make) W.push({ update: { name: root + '/clients/' + p.key, fields: toFs({ name: p.name, phone: p.phone || '', note: p.phone ? '' : 'Fiche sans téléphone (propriétaire du véhicule ' + p.plate + ')', src: 'whatsapp', createdAt: now, updatedAt: now, updatedBy: 'Mandiaye (par WhatsApp)' }).mapValue.fields }, currentDocument: { exists: false } });
      const f = { clientKey: toFs(p.key), clientName: toFs(p.name), phone: toFs(p.phone || ''), updatedAt: toFs(now), ownerBefore: toFs(p.oldKey), ownerBy: toFs('Mandiaye (par WhatsApp)') };
      W.push({ update: { name: root + '/vehicles/' + p.vid, fields: f }, updateMask: { fieldPaths: Object.keys(f) }, currentDocument: { exists: true } });
      if (p.oldKey) { try { const oc = await fsGet('clients/' + p.oldKey, tok), al = (oc && fsVal(oc.aliases)) || []; const nal = al.filter(x => String(x).toUpperCase().replace(/\s+/g, '').indexOf(String(p.plate).toUpperCase().replace(/\s+/g, '')) < 0); if (oc && nal.length !== al.length) W.push({ update: { name: root + '/clients/' + p.oldKey, fields: { aliases: toFs(nal) } }, updateMask: { fieldPaths: ['aliases'] } }); } catch (e) {} }
      await commit(W, 'véhicule ' + p.plate + ' : propriétaire ' + p.name + (p.phone ? ' (+' + p.key + ')' : ' (sans numéro)') + (p.oldKey ? ', retiré de ' + p.oldKey : ''));
      try { BOSS_MEM = null; await aiSave(env, '_clientsTous', {}); } catch (e) {}
      return 'Fait : le véhicule ' + p.plate + ' est maintenant à ' + p.name + (p.phone ? ' (+' + p.key + ')' : ' (sans numéro)') + '. Le numéro d\'avant n\'y est plus lié.';
    }
    if (t.kind === 'vehoff') {
      const f = { off: toFs(true), offWhy: toFs(p.why), offTo: toFs(p.to), offAt: toFs(Date.now()), offBy: toFs('Mandiaye (par WhatsApp)') };
      await commit([{ update: { name: root + '/vehicles/' + p.id, fields: f }, updateMask: { fieldPaths: Object.keys(f) }, currentDocument: { exists: true } }], 'véhicule ' + p.plate + ' désactivé (' + p.why + ')');
      try { BOSS_MEM = null; await aiSave(env, '_clientsTous', {}); } catch (e) {}
      return 'Fait : le véhicule ' + p.plate + ' est désactivé. Il se réactive sur la fiche du client (« Réactiver »).';
    }
    if (t.kind === 'recolte') {
      const f = await fsGet('products/' + p.pid, tok); if (!f) return 'Le produit n\'existe plus dans le logiciel.';
      const stock = Object.assign({}, fsVal(f.stock) || {}), after = Math.round(((+stock[p.site] || 0) + p.qty) * 1000) / 1000; stock[p.site] = after;
      const tot = Object.keys(stock).reduce((x, k) => x + (+stock[k] || 0), 0), up = { stock: toFs(stock), qty: toFs(tot), inStock: toFs(tot > 0), updatedAt: toFs(Date.now()), updatedBy: toFs('assistant') };
      await commit([{ update: { name: root + '/products/' + p.pid, fields: up }, updateMask: { fieldPaths: Object.keys(up) }, currentDocument: { exists: true } },
        bossDoc(root, 'stockMoves', rid(), Object.assign({ productId: p.pid, name: p.name, site: p.site, type: 'entree', delta: p.qty, after, reason: 'Production (récolte, pêche)' + (p.q ? ' · ' + p.q : '') + (p.champ ? ' · ' + p.champ : ''), doc: 'recolte:' + p.day }, BY))], 'récolte ' + p.name + ' : ' + p.qty);
      return 'Fait : récolte de ' + p.qty + ' notée pour ' + p.name + ' (stock ' + p.site + ' : ' + after + ').';
    }
  } catch (e) { return 'Pas enregistré (' + String(e && e.message || e).slice(0, 80) + '). Répondez « oui » pour réessayer, ou faites-le dans le logiciel.'; }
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
        const text = 'Bonjour' + (d.client.name ? ' ' + d.client.name : '') + ', voici votre devis ' + sv.no + (d.vehicle ? ' pour ' + d.vehicle : '') + ' :\n' + d.lines.map(l => '• ' + l.name + ' × ' + l.qty + ' : ' + fmtF(Math.round(l.qty * l.price)) + ' F').join('\n') + '\nTotal : ' + fmtF(sv.total) + ' F (valable 15 jours).\nDites-nous si vous êtes d\'accord.\n' + (t.who ? String(t.who.name).split(' ')[0] : 'Mandiaye') + ', Saloum Automobile';
        if (await aiSend(env, c.phoneId || T.phoneId, to, text)) {
          await aiHuman(env, to, text); sent = ' et envoyé au client sur WhatsApp';
          let np = 0; for (const [i, u] of (d.photos || []).entries()) { if (await aiImg(env, c.phoneId || T.phoneId, to, u, i === 0 ? 'Les pièces de votre véhicule, photographiées à l\'atelier' : '')) np++; }
          if (np) sent += ', avec ' + np + ' photo' + (np > 1 ? 's' : '');
        }
      } else {
        /* Hors des 24 heures (07/12/2026) : le devis part quand même, en PDF, avec le modèle accepté « document_client ». */
        let ok = false; try { const buf = pdfInvoice({ docTitle: 'DEVIS', no: sv.no, company: 'SA', at: Date.now(), client: { name: d.client.name || '', phone: d.client.phone || '' }, items: d.lines, total: sv.total, validDays: 15 }); ok = await sendDocPdf(env, to, buf, 'Devis-' + sv.no + '.pdf', d.client.name || '', 'Devis ' + sv.no); } catch (e) {}
        sent = ok ? ' et envoyé au client en PDF sur WhatsApp' : '. Le PDF n\'a pas pu partir : envoyez-le depuis le logiciel (Devis ' + sv.no + ')';
      }
    }
    return 'Enregistré : devis ' + sv.no + ' de ' + fmtF(sv.total) + ' F' + sent + '.';
  }
  if (t.kind === 'rdv') {
    const p = t.payload; await aiRdvSave(env, p);
    if (p.wait) return 'Fait : ' + p.name + ' est dans la liste d\'attente des rendez-vous (Atelier › Rendez-vous). Rien n\'est envoyé au client tant que la date n\'est pas fixée.';
    const c = await aiConv(env, p.to), lastIn = Math.max(0, ...(c.msgs || []).filter(x => x.r === 'client').map(x => x.t));
    const text = 'C\'est confirmé : nous vous attendons ' + aiDay(Date.parse(p.date + 'T12:00:00Z')) + ' à ' + p.time.replace(':00', ' h') + ' à l\'atelier' + (p.motif ? ', pour ' + p.motif : '') + '.\nAdresse : ' + AI_ADDR + '.\n' + (t.who ? String(t.who.name).split(' ')[0] : 'Mandiaye') + ', Saloum Automobile';
    let sent = ''; if (Date.now() - lastIn < 23.5 * 3600e3 && await aiSend(env, c.phoneId || T.phoneId, p.to, text)) { sent = ' et confirmé au client'; await aiHuman(env, p.to, text); }
    else if (await rdvTpl(env, c.phoneId || T.phoneId, p.to, p.name, aiDay(Date.parse(p.date + 'T12:00:00Z')) + ' à ' + p.time.replace(':00', ' h'), p.motif || 'votre véhicule').catch(() => false)) sent = ' et confirmé au client sur WhatsApp';
    else sent = '. Le message au client n\'a pas pu partir : envoyez-le depuis le logiciel (Atelier, Rendez-vous, touche WhatsApp)';
    return 'Enregistré : rendez-vous ' + aiDay(Date.parse(p.date + 'T12:00:00Z')) + ' à ' + p.time + sent + '.';
  }
  if (t.kind === 'releve') {
    const W = waConf(await fsGet('settings/options', await saToken(CUR_ENV))), phoneId = String(W.phoneId || T.phoneId || '').replace(/\D/g, '');
    const q = await autoQueue(env, Object.assign({}, W, { scope: 'tous', all: true })), c = q.find(x => x.key === t.payload.key);
    if (!c) return 'Fait : ce client ne doit plus rien, il n\'y a pas de relevé à envoyer.';
    let pay = null; try { const tk = await saToken(env), sh = await fsGet('settings/shop', tk), pv = sh && sh.pay ? fsVal(sh.pay) : {}; pay = { wave: (pv.wave && pv.wave.number) || '', om: pv.om && pv.om.number }; } catch (e) {}
    let n = 0; try { n = await sendStatements(env, phoneId, c, clean(c.name, 60) || 'cher client', contact(W.reply), pay); } catch (e) { n = 0; }
    if (!n) return 'L\'envoi du relevé n\'a pas marché. Réessayez avec « oui », ou envoyez-le depuis la fiche du client dans le logiciel.';
    return 'Envoyé : relevé de compte à ' + c.name + ' (' + n + ' PDF, reste ' + fmtF(c.due) + ' F).';
  }
  if (t.kind === 'doc') return 'Fait : noté comme envoyé.';
  if (t.kind === 'conteste') return 'Noté comme vu. Les relances restent arrêtées pour ce client : reprenez-les depuis sa fiche dans le logiciel quand tout est vérifié.';
  if (t.kind === 'suivi' || t.kind === 'entretien' || t.kind === 'relance') {
    const W = waConf(await fsGet('settings/options', await saToken(CUR_ENV))), phoneId = W.phoneId || T.phoneId; let ok = 0, ko = 0; const writes = [], root = FS.replace('https://firestore.googleapis.com/v1/', '');
    for (const x of t.payload.items) {
      let good = false;
      if (t.kind === 'relance') { const r = await sendReminder(env, phoneId, x.key, x.name, x.due, W.reply || CONTACT, 'assistant'); good = r.ok; if (good) await stmtAfter(env, phoneId, x.key, x.name, W); if (good) writes.push({ update: { name: root + '/clients/' + x.key, fields: { lastReminder: toFs(Date.now()), reminders: toFs((x.count || 0) + 1), lastReminderBy: toFs('assistant (validé par Mandiaye)') } }, updateMask: { fieldPaths: ['lastReminder', 'reminders', 'lastReminderBy'] } }); }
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
    /* Nouvelle façon (comme Achats › Nouvel achat) : la commande est gardée sur la fiche du fournisseur, avec ou sans prix, et reste modifiable. */
    const pu = { no: await ordCreate(env, o.supId, o.lines.filter(l => l.pid).map(l => ({ pid: l.pid, name: l.name, ref: l.ref || '', cat: l.cat || '', qty: l.qty, got: 0, bil: 0, cost: Math.max(0, Math.round(+l.cost || 0)) })), { by: 'assistant', byName: 'Assistant (validé par Mandiaye)' }, { fromReorder: true }), total: o.lines.reduce((x, l) => x + Math.round(l.qty * (+l.cost || 0)), 0) };
    const msg = 'Bonjour ' + o.supName + ',\nNous souhaitons commander :\n' + o.lines.map(l => '• ' + l.qty + ' × ' + l.name + (l.ref ? ' (' + l.ref + ')' : '')).join('\n') + '\nMerci de nous confirmer les prix et le délai.\nSaloum Automobile';
    const d = keyOfPhone(o.phone || '');
    return 'Fait : commande ' + pu.no + ' créée dans Achats › Commandes' + (pu.total ? ' (' + fmtF(pu.total) + ' F avec les prix actuels)' : ' (sans prix)') + '. Elle compte dans la dette seulement après « Valider l\'achat ».' + (d.length >= 11 ? ' Pour envoyer la commande à ' + o.supName + ' depuis votre WhatsApp, touchez ce lien : https://wa.me/' + d + '?text=' + encodeURIComponent(msg) : ' Le fournisseur n\'a pas de numéro dans le logiciel. Voici le message à lui envoyer :\n' + msg);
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
    t.payload.text = res.reply.replace(/\n?(Modou Khayri Ndiaye, )?L'assistant de Saloum Automobile\s*$/i, '').trim();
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
  action: { type: 'string', enum: ['valider', 'annuler', 'corriger', 'liste', 'ecrire_fournisseur', 'nouvelle_demande', 'donnees', 'parler'] },
  tache: { type: 'integer', description: 'numéro de la tâche visée, 0 si aucune' },
  sur: { type: 'boolean', description: 'true SEULEMENT si le message ou la discussion désigne clairement une seule tâche' },
  correction: { type: 'string', description: 'pour corriger : le changement demandé, en clair' },
  fournisseur: { type: 'string', description: 'pour ecrire_fournisseur : le nom du fournisseur ou du client, ou le numéro, tel que Mandiaye l\'a dit' },
  message: { type: 'string', description: 'pour ecrire_fournisseur : ce que Mandiaye veut lui dire, en français' },
  reponse: { type: 'string', description: 'pour parler : ta réponse courte et naturelle à Mandiaye' } }, required: ['action', 'tache', 'sur'] } };
/* ---------- Mandiaye parle à l'assistant comme à un collègue (demande du propriétaire, 05/12/2026) ----------
   Il pose une question ou donne un ordre en quelques mots (français, wolof, mélange) : l'assistant cherche lui-même dans les vraies données
   du logiciel (clients, comptes, créances, ventes, pièces, réparations, rendez-vous) et ne dit que ce qu'il y trouve.
   Ce qui part vers un client (relevé, rappel, message) est préparé puis montré : rien ne part sans son « oui ».
   Ce qui reste dans la maison (pause ou reprise des rappels d'un client) est fait tout de suite, par écrit seulement, et noté au journal. */
/* Fiche préparée = fin (le propriétaire, 18/12/2026 : « la réponse doit être plus rapide ») : dès qu'un outil a préparé une fiche (prepare: true),
   on ne redemande pas à Claude d'écrire une réponse : la fiche part tout de suite. Un tour de Claude en moins = plus rapide et moins de crédit. */
async function aiLoop(env, sys, content, tools, run, turns, trace, stopOnPrep) {
  const msgs = [{ role: 'user', content }]; let small = false;
  for (let i = 0; i < (turns || 6); i++) {
    const r = await aiCall(env, { max_tokens: 1200, system: sys, messages: msgs, tools }, { top: small, calls: env && env.CALLS }), j = r.j;
    if (!r.ok) throw new Error('claude ' + r.status + ' ' + ((j.error && j.error.message) || ''));
    if (j._model === AI_SMALL) small = true; /* Opus a repris : il garde la main jusqu'au bout */
    const uses = (j.content || []).filter(c => c.type === 'tool_use'), said = (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n').trim();
    if (j.stop_reason !== 'tool_use' || !uses.length) return said;
    msgs.push({ role: 'assistant', content: j.content });
    const res = [];
    for (const u of uses) { let o; try { o = await run(u.name, u.input || {}); } catch (e) { o = { erreur: 'outil en panne : ' + String(e && e.message || e).slice(0, 160) }; } if (trace) trace.push({ outil: u.name, demande: u.input, resultat: JSON.stringify(o).slice(0, 500) }); res.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(o).slice(0, 7000) }); }
    /* Arrêt seulement si chaque outil de ce tour a préparé sa fiche : une erreur ou une question doit encore être lue par Claude. */
    if (stopOnPrep && res.length && res.every(x => /"prepare":true/.test(x.content))) return said;
    msgs.push({ role: 'user', content: res });
  }
  return '';
}
/* Tous les clients (avec ceux de l'ancien logiciel sans téléphone), gardés 30 minutes. */
let BOSS_MEM = null;
async function bossClients(env) {
  if (BOSS_MEM && Date.now() - BOSS_MEM.at < 300e3) return BOSS_MEM.l;
  const K = await aiConv(env, '_clientsTous'); if (K.v === 2 && K.at && Date.now() - K.at < 1800e3 && Array.isArray(K.l)) { BOSS_MEM = { at: Date.now(), l: K.l }; return K.l; }
  const tok = await saToken(env), [raw, veh] = await Promise.all([fsQuery(tok, 'clients', ['name', 'firstName', 'lastName', 'phone', 'waPhone', 'mergedInto']), fsQuery(tok, 'vehicles', ['plate', 'clientKey', 'off']).catch(() => [])]);
  /* Un doublon fusionné dans le logiciel (mergedInto) n'est plus un client à part : ses factures comptent avec la fiche gardée. */
  const by = {}; raw.forEach(x => { by[x.id] = x; });
  const main = k => { let g = 0; while (by[k] && by[k].mergedInto && by[by[k].mergedInto] && g++ < 5) k = by[k].mergedInto; return k; };
  const nameOf = x => ([x.firstName, x.lastName].filter(Boolean).join(' ') || x.name || '').slice(0, 80), also = {}, alt = {};
  raw.forEach(x => { const m = main(x.id); if (m !== x.id) { (also[m] = also[m] || []).push(x.id); (alt[m] = alt[m] || []).push(nameOf(x)); } });
  veh.forEach(v => { const pl = String(v.plate || '').trim(); if (!pl || !v.clientKey || v.off) return; const m = main(v.clientKey); (alt[m] = alt[m] || []).push(pl, pl.replace(/\s+/g, '')); });
  const l = raw.filter(x => main(x.id) === x.id).map(x => { const o = { id: x.id, name: nameOf(x), tel: /^\d{11,15}$/.test(x.id) ? x.id : keyOfPhone(x.waPhone || x.phone || '') }; if (also[x.id]) o.also = also[x.id].slice(0, 12); if (alt[x.id]) o.alt = alt[x.id].join(' ').slice(0, 200); return o; }).filter(x => x.name);
  await aiSave(env, '_clientsTous', { v: 2, at: Date.now(), l }); BOSS_MEM = { at: Date.now(), l }; return l;
}
/* Payé en trop dans l'ancien logiciel (reste négatif dans l'historique) : l'avance du client, comme sur la page Clients. */
async function clientAdv(env, key) {
  try { const tok = await saToken(env), ds = await Promise.all([key].concat(await alsoKeys(env, key)).map(k => fsGet('clients/' + encodeURIComponent(k), tok).catch(() => null)));
    return Math.round(ds.reduce((t, f) => t + ((f && fsVal(f.hist)) || []).reduce((u, h) => u + Math.max(0, -(+(h && h.r) || 0)), 0), 0)); } catch (e) { return 0; }
}
/* Les autres fiches qui comptent pour ce client (doublons fusionnés). Une panne ici ne bloque jamais une réponse. */
async function alsoKeys(env, key) { try { const c = (await bossClients(env)).find(x => x.id === key); return (c && c.also) || []; } catch (e) { return []; } }
/* Distance entre deux mots (fautes de frappe : « Nguiran » / « Nguirane »). */
function bossDist(a, b) { if (Math.abs(a.length - b.length) > 2) return 9; let p = []; for (let j = 0; j <= b.length; j++) p[j] = j; for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[b.length]; }
/* Chercher un client : par numéro (même partiel), par nom (tous les mots), sinon par nom approchant. */
function bossFind(list, q) {
  const dg = String(q || '').replace(/\D/g, ''), ws = aiNorm(q).split(' ').filter(w => w.length > 1 && !/^(mr|mme|m|monsieur|madame|le|la|de|du|client)$/.test(w));
  if (dg.length >= 6) { const t9 = dg.slice(-9), h = list.filter(x => x.id.indexOf(dg) >= 0 || (x.tel && (x.tel.indexOf(dg) >= 0 || x.tel.slice(-9) === t9))); if (h.length) return { exact: true, l: h.slice(0, 8) }; }
  if (!ws.length) return { exact: false, l: [] };
  /* Trois niveaux, du plus sûr au moins sûr : tous les mots tels quels ; tous les mots au début d'un mot du nom (« nguiran » → NGUIRANE) ; noms proches (faute de frappe). */
  const rank = fn => list.map(x => { const nw = aiNorm(x.name + (x.alt ? ' ' + x.alt : '')).split(' '); return { x, n: ws.filter(w => fn(w, nw)).length }; });
  const A = rank((w, nw) => nw.indexOf(w) >= 0).filter(o => o.n === ws.length);
  if (A.length) return { exact: true, l: A.sort((a, b) => a.x.name.length - b.x.name.length).slice(0, 8).map(o => o.x) };
  const B = rank((w, nw) => nw.some(n => n === w || (w.length >= 4 && n.indexOf(w) === 0))).filter(o => o.n === ws.length);
  if (B.length) return { exact: true, l: B.sort((a, b) => a.x.name.length - b.x.name.length).slice(0, 8).map(o => o.x) };
  const Cc = rank((w, nw) => nw.some(n => n === w || (w.length >= 4 && n.indexOf(w) >= 0) || (w.length >= 5 && bossDist(n, w) <= (w.length >= 8 ? 2 : 1)))).filter(o => o.n > 0).sort((a, b) => b.n - a.n || a.x.name.length - b.x.name.length);
  return { exact: false, l: Cc.slice(0, 6).map(o => o.x) };
}
const BOSS_TOOLS = [
  { name: 'chargement_agro', description: 'CHARGEMENTS DE SALOUM AGRO (page Produits › Chargements) : une récolte (manioc, papaye, mangue… n\'importe quel produit agro) envoyée n\'importe où (Kaolack, Dakar, Bamako, Paris…) chez un ou plusieurs vendeurs (revendeur, coxeur, bana-bana). action = « nouveau » (produit, quantité, destination, frais, vendeurs), « vendeur » (donner des sacs à un vendeur d\'un chargement), « vendu » (le vendeur a vendu : une ligne par prix ; ça fait une vraie facture Saloum Agro à crédit à son nom, sa commission retirée s\'il la garde), « perdu » (perdus/abîmés, ou revenus chez nous avec revenu = true), « argent » (le vendeur REMET L\'ARGENT : montant et moyen ; ça paie ses factures de ce chargement, les plus anciennes d\'abord ; ses frais « à sa charge » (paye_par) sont comptés en même temps : le montant est ce qu\'il donne vraiment, frais déjà retirés ; s\'il remet de l\'argent sans dire ce qu\'il a vendu, le surplus est gardé comme AVANCE et paie ses prochaines ventes), « frais » (un frais en plus), « etat » (où en sont les chargements : vendus, chez qui, argent à recevoir, bénéfice ; lecture seule). Les frais par défaut et la commission par défaut viennent du dernier chargement ; ne demande que ce qui manque vraiment. Fait après le « oui », sauf « etat ».', input_schema: { type: 'object', properties: {
    action: { type: 'string', enum: ['nouveau', 'vendeur', 'vendu', 'argent', 'perdu', 'frais', 'etat'] }, montant: { type: 'number', description: 'argent : la somme remise par le vendeur' },
    chargement: { type: 'string', description: 'pour retrouver un chargement en cours : produit et/ou destination (ex. « manioc Kaolack »)' },
    produit: { type: 'string' }, quantite: { type: 'number', description: 'nouveau : quantité envoyée ; perdu : quantité perdue ou revenue' }, destination: { type: 'string' }, jour: { type: 'string', description: 'AAAA-MM-JJ (par défaut aujourd\'hui)' },
    frais: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['recolte', 'recolteurs', 'transport', 'dechargement', 'mairie', 'autre'], description: 'recolteurs = transport des ouvriers (les personnes emmenées au champ pour la récolte ; aussi dit « récolteurs » ou « journaliers ») ; mairie = taxe payée à la mairie, au marché ou à la commune (juuti, « diouti », droits de place, ticket de marché)' }, montant: { type: 'number' }, par_unite: { type: 'boolean', description: 'true = montant par sac (ou par unité), multiplié par la quantité du chargement ; jamais pour recolteurs' }, personnes: { type: 'number', description: 'pour recolteurs (transport des ouvriers, des personnes) : le nombre de personnes ; le montant est alors le prix par personne' }, nom: { type: 'string', description: 'pour « autre »' }, paye_par: { type: 'string', description: 'le nom du vendeur qui paie ce frais lui-même avec l\'argent des ventes (il le retire de ce qu\'il remet) ; vide = payé par nous' } }, required: ['type', 'montant'] } },
    moyen: { type: 'string', enum: ['especes', 'wave', 'om', 'virement'], description: 'comment les frais sont payés (espèces par défaut)' },
    vendeurs: { type: 'array', items: { type: 'object', properties: { nom: { type: 'string' }, telephone: { type: 'string' }, quantite: { type: 'number' }, commission: { type: 'number', description: 'F par unité vendue (par défaut celle du dernier chargement, sinon 1 000)' }, garde_commission: { type: 'boolean', description: 'true par défaut : il garde sa commission sur l\'argent qu\'il remet' } }, required: ['nom'] } },
    vendeur: { type: 'string', description: 'vendu / perdu : le nom du vendeur' },
    lignes: { type: 'array', description: 'vendu : une ligne par prix', items: { type: 'object', properties: { quantite: { type: 'number' }, prix: { type: 'number', description: 'prix d\'une unité' } }, required: ['quantite', 'prix'] } },
    revenu: { type: 'boolean', description: 'perdu : true = revenus chez nous (pas perdus)' } }, required: ['action'] } },
  { name: 'chercher_client', description: 'Cherche un client par son nom (même approximatif), son numéro de téléphone ou une partie du numéro, ou la plaque de sa voiture. Donne pour chacun : nom, téléphone, ce qu\'il reste à payer (et, s\'il a payé en trop dans l\'ancien logiciel, son avance et le net après avance : dis alors les deux montants). À utiliser dès que Mandiaye cite un client.', input_schema: { type: 'object', properties: { texte: { type: 'string', description: 'le nom ou le numéro, tel que Mandiaye l\'a dit' } }, required: ['texte'] } },
  { name: 'compte_client', description: 'Tout sur UN client trouvé avec chercher_client : ses factures pas encore payées (numéro, date, société, articles, montant, déjà payé, reste), le total à payer, ses véhicules, ses réparations en cours, ses rendez-vous, ses rappels (combien, le dernier, en pause ou arrêtés), ses 6 derniers achats avec les articles (ce qu\'il a acheté, payé ou non), et son avance s\'il a payé en trop dans l\'ancien logiciel (alors donne le total à payer ET le net après avance).', input_schema: { type: 'object', properties: { id: { type: 'string', description: 'le champ « id » donné par chercher_client' } }, required: ['id'] } },
  { name: 'creances', description: 'L\'argent que les clients doivent à l\'entreprise (le même total que la page Clients du logiciel) : total, nombre de clients, les 12 plus gros montants avec le retard en jours, et la part des clients avec et sans numéro WhatsApp.', input_schema: { type: 'object', properties: {} } },
  { name: 'ventes', description: 'Les ventes d\'une journée : nombre, total, par moyen de paiement, à crédit, annulées, la liste ; les paiements reçus ce jour-là sur d\'anciennes factures ; les dépenses du jour.', input_schema: { type: 'object', properties: { jour: { type: 'string', description: 'AAAA-MM-JJ ; vide = aujourd\'hui' } } } },
  { name: 'catalogue_frey', description: 'Catalogue FREY (notre fournisseur de pièces BMW et MINI, 8 935 pièces) : cherche par référence BMW, numéro FREY, nom (anglais ou français : traduis en anglais avant, ex. « bras de suspension » → « control arm », « capteur ABS » → « ABS wheel speed sensor »), modèle (F30, E90, G05…) ou moteur (N52, B48…). Rend la référence BMW d\'origine, le numéro FREY, les modèles, les moteurs, les références équivalentes et si nous l\'avons déjà (« chez nous » avec notre nom, prix et stock). Sers-t\'en pour identifier une pièce, trouver la bonne référence, dire si elle va sur une voiture, et préparer une commande chez FREY (avec le numéro FREY).', input_schema: { type: 'object', properties: { texte: { type: 'string', description: 'référence, numéro FREY, nom en anglais, modèle ou moteur (plusieurs mots possibles : « control arm F30 »)' } }, required: ['texte'] } },
  { name: 'chercher_piece', description: 'Cherche une pièce ou un produit dans le stock : nom, référence, prix de vente, quantité en stock (par lieu).', input_schema: { type: 'object', properties: { texte: { type: 'string', description: 'nom, mots-clés ou référence' } }, required: ['texte'] } },
  { name: 'reparations', description: 'Les véhicules en ce moment à l\'atelier : numéro de la fiche, client, véhicule, étape actuelle, date d\'entrée.', input_schema: { type: 'object', properties: {} } },
  { name: 'rendez_vous', description: 'Les rendez-vous de l\'atelier d\'une journée, avec l\'état de chacun (prévu, présent, absent, pas encore dit, liste d\'attente) ; ou, avec recherche, l\'HISTORIQUE de tous les rendez-vous d\'un client ou d\'un véhicule (comme la carte « Historique des rendez-vous » d\'Atelier › Rendez-vous) : par nom, téléphone, plaque, modèle ou VIN, avec présents, absents et annulés.', input_schema: { type: 'object', properties: { jour: { type: 'string', description: 'AAAA-MM-JJ ; vide = aujourd\'hui' }, recherche: { type: 'string', description: 'pour l\'historique : nom du client, téléphone, plaque, modèle ou VIN (alors jour est ignoré)' } } } },
  { name: 'preparer_releve', description: 'Prépare l\'envoi du relevé de compte en PDF à un client (sur son WhatsApp). La fiche est montrée à Mandiaye et le relevé part quand il écrit « oui ».', input_schema: { type: 'object', properties: { telephone: { type: 'string', description: 'le téléphone du client donné par chercher_client' } }, required: ['telephone'] } },
  { name: 'preparer_rappel', description: 'Prépare l\'envoi d\'un rappel de solde (message amical) à un client qui doit de l\'argent. Part quand Mandiaye écrit « oui ».', input_schema: { type: 'object', properties: { telephone: { type: 'string' } }, required: ['telephone'] } },
  { name: 'ecrire_message', description: 'Prépare un message que Mandiaye veut faire passer à un client ou à un fournisseur (son texte est mis au propre). Part quand il écrit « oui ».', input_schema: { type: 'object', properties: { destinataire: { type: 'string', description: 'nom du client ou du fournisseur, ou numéro' }, message: { type: 'string', description: 'ce que Mandiaye veut dire, en français' } }, required: ['destinataire', 'message'] } },
  { name: 'pause_rappels', description: 'Met en pause les rappels automatiques d\'UN client pendant un nombre de jours (ex. « il paie dans 20 jours » → 21). Fait tout de suite.', input_schema: { type: 'object', properties: { id: { type: 'string', description: 'le champ « id » donné par chercher_client' }, jours: { type: 'integer', description: 'nombre de jours de pause, de 1 à 180' }, note: { type: 'string', description: 'la raison, en quelques mots' } }, required: ['id', 'jours'] } },
  /* Ordres de Mandiaye qui écrivent dans le logiciel (demande du propriétaire, 06/12/2026 : l'assistant exécute ses ordres) :
     chacun est PRÉPARÉ, montré à Mandiaye, et fait seulement après son « oui ». Tout est noté au journal. */
  { name: 'lire_donnees', description: 'Lit directement n\'importe quelle donnée du logiciel (lecture seule), quand les autres outils ne suffisent pas : cultures (suivi des cultures agro : champs et cultures), clients, vehicles, sales (ventes et factures), payments, returns, expenses (dépenses), purchases (achats), suppliers (fournisseurs, avec leurs commandes), products, productsPrivate (prix d\'achat), stockMoves, repairs (réparations), rdv, quotes (devis), journal, users (équipe), accounts (comptes de caisse), loans, salaries, presence. Soit un champ et sa valeur (ex. champ clientKey, valeur 221771384808 ; champ no, valeur V2026-00021 ; champ status, valeur annulee), soit trier_par un champ (ex. at, createdAt) pour les plus récents.', input_schema: { type: 'object', properties: { collection: { type: 'string' }, champ: { type: 'string' }, valeur: { type: 'string' }, nombre: { type: 'boolean', description: 'true si la valeur est un nombre' }, trier_par: { type: 'string' }, limite: { type: 'number', description: '15 par défaut, 50 au plus' } }, required: ['collection'] } },
  { name: 'retenir', description: 'Note pour toujours une chose utile que tu viens d\'apprendre : une correction ou une habitude de Mandiaye, un surnom de client (« Dansokh » = DANSOKHO X5 E70), une décision de l\'entreprise, la bonne façon de faire. Une phrase courte et claire. Tu la reliras à chaque discussion.', input_schema: { type: 'object', properties: { fait: { type: 'string' } }, required: ['fait'] } },
  { name: 'oublier', description: 'Retire de ta mémoire une chose devenue fausse (Mandiaye a changé d\'avis). Donne quelques mots de la ligne à retirer.', input_schema: { type: 'object', properties: { mots: { type: 'string' } }, required: ['mots'] } },
  { name: 'refaire_tache', description: 'Remet en attente une tâche annulée (ou déjà faite) pour la refaire, quand Mandiaye a annulé puis redemande la même chose. Donne le numéro de la tâche (voir DERNIÈRES TÂCHES).', input_schema: { type: 'object', properties: { tache: { type: 'number' } }, required: ['tache'] } },
  { name: 'preparer_devis', description: 'Prépare un devis (comme le menu Devis) à partir de ce que dit Mandiaye : client, numéro, véhicule, travaux et pièces avec leurs prix. Le devis est montré à Mandiaye, enregistré et envoyé au client après son « oui ».', input_schema: { type: 'object', properties: { texte: { type: 'string', description: 'tout ce que Mandiaye a dit pour ce devis, mot pour mot (client, numéro, véhicule, lignes et prix)' } }, required: ['texte'] } },
  { name: 'compte_paiement', description: 'Met un paiement DÉJÀ ENREGISTRÉ dans le compte « Argent reçu » de la personne qui a vraiment reçu l\'argent (Ablaye, Cheikh ou Elhadji), ou le remet dans la caisse de la société (recu_par = societe). Exemple : « le paiement de Dafa Thiam, c\'est Ablaye qui l\'a reçu, mets-le dans son compte ». Prend le paiement de ce client avec ce montant (le plus récent). Fait après le « oui ».', input_schema: { type: 'object', properties: { id: { type: 'string', description: 'le champ « id » donné par chercher_client' }, montant: { type: 'number', description: 'montant du paiement en F (facultatif : sinon le dernier paiement du client)' }, recu_par: { type: 'string', enum: ['ablaye', 'cheikh', 'elhadji', 'societe'] } }, required: ['id', 'recu_par'] } },
  { name: 'encaisser_paiement', description: 'Prépare l\'encaissement d\'un paiement d\'UN client qui doit de l\'argent (comme « Encaisser un paiement » sur sa fiche) : la somme solde d\'abord ses factures les plus anciennes. Moyens : especes, wave, om (Orange Money), virement, cheque, echange (le client paie avec un bien : véhicule, terrain… ; alors detail obligatoire : quoi et lequel). Fait après le « oui » de Mandiaye.', input_schema: { type: 'object', properties: { id: { type: 'string', description: 'le champ « id » donné par chercher_client' }, montant: { type: 'number', description: 'en F CFA' }, moyen: { type: 'string', enum: ['especes', 'wave', 'om', 'virement', 'cheque', 'echange'] }, detail: { type: 'string', description: 'pour un échange : « Véhicule : Toyota DK-1234-AB », « Terrain : 300 m² à Malika »… ; pour un chèque : banque et numéro' }, recu_par: { type: 'string', enum: ['ablaye', 'cheikh', 'elhadji'], description: 'seulement si l\'argent a été reçu par Ablaye (Abdoulaye), Cheikh ou Elhadji et pas encore remis à Mandiaye (ex. « payé par Wave à Ablaye ») : il va dans son compte de versement (Argent reçu · …) jusqu\'au versement à Mandiaye' } }, required: ['id', 'montant', 'moyen'] } },
  { name: 'noter_depense', description: 'Prépare une dépense (comme « Nouvelle dépense » de la page Dépenses). Fait après le « oui » de Mandiaye.', input_schema: { type: 'object', properties: { montant: { type: 'number' }, categorie: { type: 'string', description: 'une de : quotidien (dépense quotidienne), loyer, carburant, electricite, telephone, entretien, semences (graines, plants, boutures), engrais (NPK, urée, fumier, compost), traitements (insecticide, fongicide, herbicide, tout produit contre les ravageurs et les maladies), aliment (aliment des poissons), taxes, banque, fournitures, publicite, autres ; ou le nom d\'une catégorie ajoutée par Mandiaye (ex. WOYOFAL, RECOLTE, Matériel agricole). Semences, engrais et traitements ne vont JAMAIS dans aliment ni autres.' }, culture: { type: 'string', description: 'pour semences, engrais et traitements : la culture du Suivi des cultures concernée (ex. « oignon », « papaye du champ 2 ») ; la dépense compte alors dans les dépenses de cette culture. Vide si elle sert à plusieurs cultures.' }, activite: { type: 'string', enum: ['auto', 'suns', 'agro', 'commun'], description: 'auto = Saloum Automobile, suns = Saloum Univers Services Groupe, agro = Saloum Agro (champs, fruits, légumes, poissons), commun = toutes' }, moyen: { type: 'string', enum: ['especes', 'wave', 'om', 'virement'] }, detail: { type: 'string', description: 'ce que c\'est, en clair' }, jour: { type: 'string', description: 'AAAA-MM-JJ ; vide = aujourd\'hui' } }, required: ['montant', 'categorie', 'activite', 'moyen'] } },
  { name: 'modifier_depense', description: 'Prépare la correction de dépenses DÉJÀ notées (comme dans la page Dépenses) : les mettre dans une autre catégorie (si la catégorie n\'existe pas encore, elle est créée et ajoutée à la liste), changer leur activité ou leur détail. Une ou plusieurs dépenses d\'un coup : donne leurs montants et leur jour. Fait après le « oui ». Ne dis jamais qu\'il faut le faire dans le logiciel : c\'est toi qui le fais.', input_schema: { type: 'object', properties: { montants: { type: 'array', items: { type: 'number' }, description: 'le montant de chaque dépense à corriger, ex. [3155, 3000, 1000]' }, jour: { type: 'string', description: 'AAAA-MM-JJ du jour où elles ont été notées ; vide = aujourd\'hui' }, categorie: { type: 'string', description: 'la nouvelle catégorie : une des catégories connues ou un nom nouveau, ex. « Dépenses récolte »' }, activite: { type: 'string', enum: ['auto', 'suns', 'agro', 'commun'] }, detail: { type: 'string', description: 'nouveau détail (seulement pour une seule dépense)' }, culture: { type: 'string', description: 'relier ces dépenses à une culture du Suivi des cultures (ex. « oignon ») : elles comptent alors dans les dépenses de cette culture' } }, required: ['montants'] } },
  { name: 'nouvelle_categorie_depense', description: 'Ajoute une nouvelle catégorie de dépense à la liste (comme « Nouvelle catégorie » de la page Dépenses), ex. « Dépenses récolte ». Fait après le « oui ». Pour mettre aussi des dépenses déjà notées dans cette catégorie, utilise plutôt modifier_depense (il crée la catégorie en même temps).', input_schema: { type: 'object', properties: { nom: { type: 'string' } }, required: ['nom'] } },
  { name: 'ouvrir_reparation', description: 'Ouvre une réparation à l\'atelier avec sa fiche de réception (comme « Fiche de réception » du logiciel) : client, véhicule, kilométrage, carburant, travail demandé, état à l\'arrivée. Les photos et la signature se font ensuite dans le logiciel. Fait après le « oui ».', input_schema: { type: 'object', properties: { id: { type: 'string', description: 'le champ « id » donné par chercher_client (sinon nom et telephone)' }, nom: { type: 'string' }, telephone: { type: 'string' }, plaque: { type: 'string' }, marque: { type: 'string' }, vin: { type: 'string', description: 'numéro de châssis (VIN), facultatif : de 7 à 17 lettres ou chiffres' }, modele: { type: 'string' }, km: { type: 'number' }, carburant: { type: 'string', description: 'vide, 1/4, 1/2, 3/4 ou plein' }, motif: { type: 'string', description: 'le travail demandé par le client, ce qu\'il a dit' }, etat: { type: 'string', description: 'état à l\'arrivée : rayures, bosses, voyants, objets laissés, remarques' }, depose_par: { type: 'string', description: 'nom de la personne qui dépose la voiture, si ce n\'est pas le client' }, societe: { type: 'string', enum: ['SA', 'SUNUS'], description: 'SA = Saloum Automobile (sans TVA, par défaut) ; SUNUS = Saloum Univers Services Groupe (TVA)' } }, required: ['plaque'] } },
  { name: 'travaux_reparation', description: 'Ajoute des pièces (du stock) et de la main d\'œuvre à une réparation de l\'atelier, comme « Ajouter une pièce » et « Ajouter de la main d\'œuvre ». Le stock ne sort qu\'à la facture. Fait après le « oui ».', input_schema: { type: 'object', properties: { reparation: { type: 'string', description: 'numéro de la fiche (OR-2026-00012, ou 12) ou plaque' }, lignes: { type: 'array', items: { type: 'object', properties: { designation: { type: 'string' }, quantite: { type: 'number' }, prix: { type: 'number', description: 'prix unitaire en F ; vide = prix du logiciel' }, main_oeuvre: { type: 'boolean', description: 'true pour un travail (main d\'œuvre, diagnostic, programmation), false pour une pièce du stock' } }, required: ['designation'] } } }, required: ['reparation', 'lignes'] } },
  { name: 'intervenants_reparation', description: 'Choisit les intervenants (mécaniciens, électriciens…) d\'une réparation : sur toutes ses lignes, ou seulement sur les lignes nommées. Le premier est le mécanicien principal. Fait après le « oui ».', input_schema: { type: 'object', properties: { reparation: { type: 'string', description: 'numéro (OR-…) ou plaque' }, intervenants: { type: 'array', items: { type: 'string' }, description: 'noms des intervenants (liste Atelier › Intervenants)' }, lignes: { type: 'array', items: { type: 'string' }, description: 'facultatif : seulement ces lignes (mots de la désignation)' } }, required: ['reparation', 'intervenants'] } },
  { name: 'facturer_reparation', description: 'Facture une réparation de l\'atelier et la clôture (comme « Facturer et clôturer ») : les pièces sortent du stock, la facture est faite avec les pièces et la main d\'œuvre de la réparation. Moyen : especes, wave, om, cheque, virement, ou credit (rien payé). paye = montant payé maintenant (vide = tout). Fait après le « oui ».', input_schema: { type: 'object', properties: { reparation: { type: 'string', description: 'numéro (OR-…) ou plaque' }, moyen: { type: 'string', enum: ['especes', 'wave', 'om', 'cheque', 'virement', 'credit'] }, paye: { type: 'number', description: 'montant payé maintenant, en F ; vide = tout le total' }, paiements: { type: 'array', description: 'PLUSIEURS MOYENS sur LA MÊME facture : ex. 50 000 F espèces + 30 000 F Wave → [{moyen:especes,montant:50000},{moyen:wave,montant:30000}] ; ce qui n\'est pas couvert reste à crédit. Avec paiements, moyen et paye sont ignorés.', items: { type: 'object', properties: { moyen: { type: 'string', enum: ['especes', 'wave', 'om', 'cheque', 'virement'] }, montant: { type: 'number' } }, required: ['moyen', 'montant'] } }, societe: { type: 'string', enum: ['SA', 'SUNUS'], description: 'seulement si on change la société de la réparation' }, envoyer_facture: { type: 'boolean', description: 'envoyer la facture PDF au client (oui par défaut)' } }, required: ['reparation', 'moyen'] } },
  { name: 'bon_de_sortie', description: 'Fait le bon de sortie (fiche de sortie) d\'une réparation facturée : qui prend le véhicule (le client, le chauffeur ou un ouvrier) et son nom. La signature est facultative. Fait après le « oui ».', input_schema: { type: 'object', properties: { reparation: { type: 'string', description: 'numéro (OR-…) ou plaque' }, qui: { type: 'string', enum: ['client', 'chauffeur', 'ouvrier'] }, nom: { type: 'string', description: 'nom de la personne qui prend le véhicule' }, km: { type: 'number' }, remarque: { type: 'string' } }, required: ['reparation', 'qui'] } },
  { name: 'prendre_rendez_vous', description: 'Prépare un rendez-vous à l\'atelier pour UN client (avec son numéro). Le client reçoit la confirmation si WhatsApp le permet. Sans date (« liste d\'attente », « on fixera plus tard ») : liste_attente = true, sans jour ni heure (Atelier › Rendez-vous › Liste d\'attente). Fait après le « oui ».', input_schema: { type: 'object', properties: { id: { type: 'string', description: 'le champ « id » donné par chercher_client' }, jour: { type: 'string', description: 'AAAA-MM-JJ' }, heure: { type: 'string', description: 'HH:MM' }, liste_attente: { type: 'boolean', description: 'true = rendez-vous sans date, dans la liste d\'attente' }, motif: { type: 'string', description: 'vidange, diagnostic, freins…' }, vehicule: { type: 'string', description: 'plaque ou modèle, si connu' } }, required: ['id'] } },
  { name: 'presence_rendez_vous', description: 'Dit si le client est venu à son rendez-vous de l\'atelier, comme les touches « Présent » et « Absent » d\'Atelier › Rendez-vous ; ou annule un rendez-vous quand le client a PRÉVENU qu\'il ne viendra pas (comme « Modifier » › « Le client a prévenu : annuler le rendez-vous »). Un client qui n\'est pas venu sans prévenir se note « absent », jamais « annulé » : le rendez-vous reste dans l\'historique. « absent » seulement le jour du rendez-vous ou après. Un absent qui finit par venir : etat present (« Il est venu »). Trouve le rendez-vous par le client (nom, téléphone ou plaque) et le jour. Fait après le « oui ». Pour ouvrir ensuite sa réparation : ouvrir_reparation.', input_schema: { type: 'object', properties: { client: { type: 'string', description: 'nom, téléphone ou plaque du client, tel que dit' }, jour: { type: 'string', description: 'AAAA-MM-JJ du rendez-vous ; vide = aujourd\'hui' }, etat: { type: 'string', enum: ['present', 'absent', 'annule'] }, raison: { type: 'string', description: 'pour annule : pourquoi (facultatif), ex. « il a appelé, il voyage »' } }, required: ['client', 'etat'] } },
  { name: 'changer_proprietaire_vehicule', description: 'Prépare le changement de propriétaire d\'un véhicule, ou retire un numéro qui n\'est pas celui du propriétaire (« ce numéro n\'est pas celui du propriétaire de la voiture : enlève le numéro, garde la voiture »). Avec telephone : le véhicule passe à ce client (créé s\'il n\'existe pas). Sans telephone : le véhicule reste avec le nom du propriétaire, sur une fiche sans téléphone. Rien n\'est effacé : factures et réparations restent où elles sont. Fait après le « oui ».', input_schema: { type: 'object', properties: { plaque: { type: 'string' }, nom: { type: 'string', description: 'nom du vrai propriétaire (sinon le nom déjà écrit sur le véhicule)' }, telephone: { type: 'string', description: 'numéro du vrai propriétaire, s\'il est connu' } }, required: ['plaque'] } },
  { name: 'desactiver_vehicule', description: 'Prépare la désactivation d\'un véhicule vendu, offert ou autre : il ne sera plus proposé nulle part, sauf sur la fiche du client ; rien n\'est effacé, aucun chiffre ne change. Fait après le « oui » de Mandiaye.', input_schema: { type: 'object', properties: { plaque: { type: 'string' }, raison: { type: 'string', enum: ['vendu', 'offert', 'autre'] }, a_qui: { type: 'string', description: 'le nouveau propriétaire, si Mandiaye le dit' } }, required: ['plaque', 'raison'] } },
  { name: 'noter_recolte', description: 'Prépare une récolte de notre production (papayes, mangues, oignons… : page Notre production, « Nouvelle récolte ») : la quantité entre dans le stock. Fait après le « oui » de Mandiaye.', input_schema: { type: 'object', properties: { produit: { type: 'string' }, quantite: { type: 'number', description: 'dans l\'unité du produit (souvent le kg)' }, qualite: { type: 'string', enum: ['Extra', 'Catégorie I', 'Catégorie II'] }, champ: { type: 'string' }, jour: { type: 'string', description: 'AAAA-MM-JJ ; vide = aujourd\'hui' } }, required: ['produit', 'quantite'] } },
  { name: 'faire_vente', description: 'Prépare une vente au comptoir (comme Caisse › « Nouvelle vente » puis « Encaisser ») : client (id de chercher_client, ou nom et numéro, ou rien pour un client de passage), articles (produit + quantité, prix seulement s\'il change), société qui facture (SA = Saloum Automobile sans TVA, SUNUS = Saloum Univers Services Groupe TVA 18 % ; les fruits et légumes vont tout seuls à Saloum Agro sans TVA), boutique, moyen de paiement. Le stock sort et la facture est numérotée comme dans le logiciel. Produit de notre production (papaye, manioc…) sans assez de stock : la récolte entre d\'abord, puis la vente la fait sortir ; ne demande rien : le logiciel note tout seul la récolte = le poids vendu, au champ connu du produit (recoltes seulement si la personne le dit). Fait après le « oui ».', input_schema: { type: 'object', properties: { id: { type: 'string' }, client_nom: { type: 'string' }, client_tel: { type: 'string' }, lignes: { type: 'array', items: { type: 'object', properties: { produit: { type: 'string', description: 'nom ou référence' }, quantite: { type: 'number' }, montant: { type: 'number', description: 'à la place de la quantité quand on donne seulement la somme (« papaya 76 400 F ») : la quantité se calcule toute seule (montant ÷ prix du logiciel) et la ligne fait juste ce montant. Ne demande JAMAIS le poids dans ce cas.' }, prix: { type: 'number', description: 'seulement si le prix n\'est pas celui du logiciel' }, garantie: { type: 'string', description: 'durée de la garantie de cet article, ex. « 3 mois », « 1 an », « sans garantie » = vide ; par défaut celle de la fiche du produit' } }, required: ['produit'] } }, societe: { type: 'string', enum: ['SA', 'SUNUS'] }, boutique: { type: 'string', description: 'un lieu ouvert du logiciel (Cité Keur Gorgui, SA-MBOW-BABACAR, Ngayen Daour…). Vide = pour les produits agro, le lieu du produit (ex. Ngayen Daour) ; sinon Cité Keur Gorgui. Si on te dit « Ngayen Daour », c\'est un vrai lieu du logiciel.' }, moyen: { type: 'string', enum: ['especes', 'wave', 'om', 'cheque', 'credit'] }, paiements: { type: 'array', description: 'PLUSIEURS MOYENS sur UNE SEULE facture (comme « Plusieurs moyens » à la caisse) : ex. 41 000 F espèces + 5 000 F Wave → [{moyen:especes,montant:41000},{moyen:wave,montant:5000}]. Ne fais JAMAIS deux ventes pour ça. Ce qui n\'est pas couvert reste à crédit (il faut alors le nom et le numéro).', items: { type: 'object', properties: { moyen: { type: 'string', enum: ['especes', 'wave', 'om', 'cheque', 'virement'] }, montant: { type: 'number' } }, required: ['moyen', 'montant'] } }, remise: { type: 'number', description: 'remise sur toute la vente, en francs (ex. 5000) ; écrite sur la facture' }, envoyer_facture: { type: 'boolean', description: 'envoyer la facture PDF au client sur WhatsApp après la vente (oui par défaut si le client a un numéro)' }, recoltes: { type: 'array', description: 'Seulement si la personne DIT combien a été récolté ou de quel champ (pour un produit de notre production qui n\'a pas assez de stock). Sinon ne mets rien et NE DEMANDE PAS : le logiciel note tout seul la récolte = ce qui manque pour la vente (le poids qui fait le montant), au champ connu du produit (papaya → Ngayen Daour).', items: { type: 'object', properties: { produit: { type: 'string' }, quantite: { type: 'number', description: 'dans l\'unité du produit (sacs, kg…)' }, champ: { type: 'string' }, qualite: { type: 'string', enum: ['Extra', 'Catégorie I', 'Catégorie II'] } }, required: ['produit', 'quantite', 'champ'] } }, vendeuse: { type: 'string', description: 'seulement si la personne dit que la vente a été faite par les vendeuses de la maison, Awa Ndiaye ou Fatima Niass (« Awa a vendu », « vendu par Fatima » ou « Fatou », « les femmes ont vendu ») : écris « Awa et Fatima ». Leur commission commune de 10 % sur la papaya est notée toute seule dans Dépenses (elles la gardent sur l\'argent, quelle que soit celle qui a vendu). Ne la devine jamais et ne la demande pas.' } }, required: ['lignes'] } },
  { name: 'envoyer_facture', description: 'Prépare l\'envoi d\'une facture en PDF au client sur son WhatsApp (du numéro de l\'entreprise, marche même s\'il n\'a pas écrit depuis 24 heures). Part après le « oui ».', input_schema: { type: 'object', properties: { numero: { type: 'string' }, telephone: { type: 'string', description: 'seulement si ce n\'est pas le numéro du client de la facture' }, a_moi: { type: 'boolean', description: 'true quand la personne qui te parle demande la facture pour ELLE-MÊME (« envoie-moi la facture ») : elle part tout de suite sur son WhatsApp, sans fiche ni « oui »' } }, required: ['numero'] } },
  { name: 'modifier_facture', description: 'Prépare la modification d\'une facture (comme « Modifier la facture ») : nouvelle liste complète des articles (quantités, prix, ajout, retrait), nom ou numéro du client. Le stock suit la différence. Si le total monte sur une facture déjà payée, il faut savoir si le client a payé le supplément (supplement_paye oui/non) : ne devine jamais. Fait après le « oui ».', input_schema: { type: 'object', properties: { numero: { type: 'string', description: 'ex. V2026-00021 ou FAC2026-00012' }, lignes: { type: 'array', description: 'la liste COMPLÈTE après modification (vide = articles inchangés)', items: { type: 'object', properties: { produit: { type: 'string' }, quantite: { type: 'number' }, prix: { type: 'number' }, garantie: { type: 'string', description: 'durée de la garantie (ex. 3 mois) ; vide pour l\'enlever ; absent = inchangée' } }, required: ['produit', 'quantite'] } }, client_nom: { type: 'string' }, client_tel: { type: 'string' }, remise: { type: 'number', description: 'remise sur la facture en francs (0 pour l\'enlever) ; absente = la remise déjà sur la facture est gardée' }, raison: { type: 'string' }, supplement_paye: { type: 'string', enum: ['oui', 'non'] } }, required: ['numero', 'raison'] } },
  { name: 'modifier_produit', description: 'Prépare la correction de la fiche d\'un produit (comme Produits › « Modifier ») : son nom (ex. GLACEOL → GLACIOLE), sa référence, sa garantie. Fait après le « oui ». LE NOM D\'UNE PIÈCE (décision du propriétaire, 17/12/2026) : ne le change JAMAIS de toi-même, ni pour le « corriger », ni pour mettre le nom BMW ; seulement quand la personne demande clairement de changer ce nom, avec le nouveau nom. Pour plusieurs produits, appelle l\'outil une fois par produit.', input_schema: { type: 'object', properties: { produit: { type: 'string', description: 'nom actuel ou référence' }, nouveau_nom: { type: 'string' }, reference: { type: 'string' }, garantie: { type: 'string', description: 'durée de garantie de ce produit, ex. 3 mois ; vide pour l\'enlever' } }, required: ['produit'] } },
  { name: 'creer_produit', description: 'Prépare la création d\'un nouveau produit (comme Produits › « + Nouveau produit ») : nom, prix de vente, prix d\'achat, prix en gros, référence, stock de départ et lieu. Fait après le « oui ». À utiliser dès qu\'on te demande de créer, ajouter ou enregistrer une pièce ou un produit qui n\'existe pas encore : ne dis jamais de le faire dans le logiciel.', input_schema: { type: 'object', properties: { nom: { type: 'string' }, prix_vente: { type: 'number' }, prix_achat: { type: 'number' }, prix_gros: { type: 'number', description: 'le plus bas prix permis (facultatif)' }, reference: { type: 'string', description: 'référence d\'origine si on la connaît ; sinon le logiciel en donne une' }, quantite: { type: 'number', description: 'stock de départ (0 si rien en main)' }, boutique: { type: 'string' }, categorie: { type: 'string', enum: ['pieces', 'agro'], description: 'pieces = pièces auto (par défaut)' }, garantie: { type: 'string' }, place: { type: 'string', description: 'place de la pièce dans la voiture, si on la connaît' } }, required: ['nom', 'prix_vente'] } },
  { name: 'changer_prix', description: 'Prépare le changement des prix d\'un produit : prix de vente, prix en gros (le plus bas prix permis quand un client demande une réduction), prix d\'achat. Donne seulement ceux qui changent. Fait après le « oui ».', input_schema: { type: 'object', properties: { produit: { type: 'string' }, prix: { type: 'number', description: 'nouveau prix de vente' }, prix_gros: { type: 'number', description: 'nouveau prix en gros (minimum permis)' }, prix_achat: { type: 'number', description: 'nouveau prix d\'achat' } }, required: ['produit'] } },
  { name: 'corriger_stock', description: 'Prépare la correction du stock d\'un produit après un comptage (comme « Corriger le stock ») : la quantité réelle comptée dans une boutique. Fait après le « oui ».', input_schema: { type: 'object', properties: { produit: { type: 'string' }, quantite_reelle: { type: 'number' }, boutique: { type: 'string' }, raison: { type: 'string', description: 'Inventaire (comptage), Erreur de saisie, ou autre' } }, required: ['produit', 'quantite_reelle'] } },
  { name: 'creer_client', description: 'Prépare la création d\'un nouveau client (nom, numéro, catégorie). Fait après le « oui ».', input_schema: { type: 'object', properties: { nom: { type: 'string' }, telephone: { type: 'string' }, adresse: { type: 'string' }, categorie: { type: 'string', enum: ['particulier', 'entreprise', 'garagiste'], description: 'Particulier (une personne), Entreprise (société, SARL, GIE, administration…) ou Garagiste (garage, mécanicien) ; si on ne le dit pas, devine d\'après le nom' } }, required: ['nom', 'telephone'] } },
  { name: 'modifier_client', description: 'Prépare la correction de la fiche d\'un client (comme « Modifier le client ») : son nom (ex. DIAKHATE → DIAKITE) et/ou sa catégorie (particulier, entreprise, garagiste). Le nouveau nom passe tout seul sur ses factures, devis, réparations, rendez-vous et véhicules. Fait après le « oui ». Pour plusieurs clients, appelle l\'outil une fois par client.', input_schema: { type: 'object', properties: { client: { type: 'string', description: 'nom actuel, plaque ou numéro du client' }, id: { type: 'string', description: 'l\'id donné par chercher_client, quand plusieurs clients se ressemblent' }, nouveau_nom: { type: 'string', description: 'le nom complet tel qu\'il doit être écrit (garder la voiture si elle était dans le nom, ex. ABDOULAYE DIAKITE X3 F25 AA 501 DF)' }, categorie: { type: 'string', enum: ['particulier', 'entreprise', 'garagiste'] } }, required: ['client'] } },
  { name: 'commande_fournisseur', description: 'Prépare une commande chez un fournisseur (comme Achats › « Nouvel achat ») : produits et quantités, avec les prix actuels ou sans prix. Elle reste modifiable et ne compte dans aucun chiffre avant « Valider l\'achat ». Fait après le « oui ».', input_schema: { type: 'object', properties: { fournisseur: { type: 'string' }, lignes: { type: 'array', items: { type: 'object', properties: { produit: { type: 'string' }, quantite: { type: 'number' } }, required: ['produit', 'quantite'] } }, avec_prix: { type: 'boolean' }, nouvelle_commande: { type: 'boolean', description: 'true seulement si Mandiaye veut clairement une 2e commande à part alors qu\'une commande attend déjà chez ce fournisseur' } }, required: ['fournisseur', 'lignes'] } },
  { name: 'modifier_commande_fournisseur', description: 'Modifie une commande fournisseur DÉJÀ faite, sur la même commande (jamais une nouvelle) : ajouter, retirer, changer une quantité, remplacer un produit. Utilise-le dès que Mandiaye corrige ou complète une commande (« ajoute… à la commande », « mets 5 au lieu de 3 », « enlève… »). Donne la liste COMPLÈTE des lignes après la correction (quantité 0 = retirer). Jamais moins que ce qui est déjà reçu. Commande annulée ou terminée : impossible. Fait après le « oui ».', input_schema: { type: 'object', properties: { fournisseur: { type: 'string' }, numero: { type: 'string', description: 'numéro de la commande (A2026-…) ; sinon la dernière commande ouverte de ce fournisseur' }, lignes: { type: 'array', items: { type: 'object', properties: { produit: { type: 'string' }, quantite: { type: 'number' } }, required: ['produit', 'quantite'] } } }, required: ['fournisseur', 'lignes'] } },
  { name: 'reprendre_rappels', description: 'Reprend les rappels automatiques d\'UN client (enlève la pause, et l\'arrêt après une contestation). Fait tout de suite.', input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } }
];
/* La carte du logiciel, avec les mots exacts des touches : l'assistant explique à Mandiaye où se fait chaque chose (demande du propriétaire, 06/12/2026). */
const BOSS_MAP = 'CARTE DU LOGICIEL (les mots exacts des touches, pour guider Mandiaye) :\n' +
  '- Vendre : Caisse › « Nouvelle vente » : 5 ventes ouvertes en même temps (Vente 1 à 5), 1. le client, 2. l\'entreprise qui vend (Saloum Automobile sans TVA, Saloum Univers Services Groupe TVA 18 %, Saloum Agro fruits et légumes sans TVA), 3. la boutique, 4. les produits, puis « Encaisser » (Espèces, Wave, Orange Money, À crédit, Chèque, Échange, « Plusieurs moyens »).\n' +
  '- Ventes du jour : Caisse › « Ventes du jour » (Facture, « Retour d\'articles », « Annuler »). Toutes les ventes : menu Ventes › Toutes les ventes.\n' +
  '- Clients : Clients et créances › la fiche du client : « Encaisser un paiement », « Le client a payé », « Modifier le client » (nom, numéro), « Envoyer le relevé », « Relancer », véhicules (« Désactiver », « Réactiver »).\n' +
  '- Corriger une facture : sur la facture, « Modifier la facture » (articles, main-d\'œuvre, client, date, société, paiement) ; un supplément demande « Oui, il a payé » ou « Non, pas encore ».\n' +
  '- Atelier : « Nouvelle fiche de réception » (en étapes), puis sur la réparation « Un devis » ou « Une facture », « Qui facture ? », « Ajouter une pièce », « Ajouter la main d\'œuvre » ; à la facture, « Modifier » à côté de Main d\'œuvre HT. Rendez-vous : Atelier › Rendez-vous, « Modifier » sur chaque rendez-vous, « Présent » / « Absent » (au lieu d\'annuler ; « Annuler » seulement dans « Modifier », quand le client a prévenu), carte « Historique des rendez-vous » (recherche par véhicule, VIN ou téléphone) ; la fiche du client montre aussi tous ses rendez-vous et tous ses devis.\n' +
  '- Devis : menu Devis › « Nouveau devis ». Achats : Achats › « Nouvel achat » (commande « Avec les prix actuels » ou « Sans prix »), puis Réception et « Valider l\'achat » ; Achats › Commandes (Non traitées, En cours, Reçues, Retours) ; « Retour au fournisseur ».\n' +
  '- Produits › « Catalogue FREY » : les 8 935 pièces BMW et MINI de notre fournisseur FREY (référence, numéro FREY, modèles), « ✔ Chez nous » ou « + Nouveau produit » ; outil catalogue_frey.\n' +
  '- Produits : « + Nouveau produit » partout où l\'on choisit un produit ; Produits › Notre production (« Nouvelle récolte », « Perte ») ; Produits › Chargements (une récolte envoyée chez des vendeurs, n\'importe où : « Nouveau chargement », puis pour chaque vendeur « A vendu », « A remis l\'argent », « Perdus ou revenus », « + sacs », « Payer sa commission » ; outil chargement_agro) ; Ajustements de stock (« Nouvel ajustement », plusieurs produits) ; Produits › « Prix et références » ; Produits › « Pièce par le VIN » (VIN écrit, scanné ou lu sur la photo de la carte grise ; catalogue BMW de la voiture ; capture du catalogue lue et cherchée dans le stock ; pièces déjà utilisées sur ce modèle) ; « Photo de la carte grise » remplit la fiche du véhicule (réception, véhicules, choix du véhicule) ; chaque produit montre « 📍 Dans la voiture : … » (place de la pièce dans le véhicule : écrite sur la fiche, sinon le groupe BMW des 2 premiers chiffres de la référence — 11 moteur, 34 freins, 51 carrosserie, 61 électricité, 63 éclairage… — sinon le nom, avec avant/arrière, droit/gauche) ; Entrepôts ; Rayons. Chaque produit a 3 prix : achat, en gros (le plus bas prix permis quand un client demande une réduction ; sans prix en gros, toujours plus que le prix d\'achat ; seul Mandiaye vend plus bas) et vente (changer_prix change les trois). Référence d\'origine : touche scanner ou photo de l\'étiquette sur la fiche ; vide = le numéro du nom, sinon SA-00001 / AG-00001. VIN : 7 à 17 lettres ou chiffres.\n' +
  '- Argent : Dépenses (« Nouvelle dépense », « Nouvelle catégorie » ; par WhatsApp : noter_depense, modifier_depense pour changer la catégorie, l\'activité ou le détail de dépenses déjà notées, nouvelle_categorie_depense ; semences, engrais et traitements ont chacun leur catégorie et se relient à une culture du Suivi des cultures avec « culture » : la dépense compte alors dans cette culture) ; Comptes de caisse ; Comptabilité ; Salaires ; Emprunts et prêts ; TVA à verser.\n' +
  '- Messages WhatsApp : la page Messages (Toutes, Non lues, Échecs, Sans discussion, Contacts, Inconnus) ; « Utiliser cette réponse » quand l\'assistant attend.\n' +
  '- Tableau de bord : Alertes et Travail en cours ; Aujourd\'hui, 7 jours, Ce mois ; « Actualiser ».\n';
/* ===== L'assistant connaît tout le logiciel, comme son développeur (demande du propriétaire, 06/12/2026 : « tout, absolument tout, comme toi ») =====
   1. Le guide complet du logiciel (CLAUDE.md du dépôt, publié avec le logiciel) : il est mis à jour à chaque nouvelle version, donc l'assistant
      connaît les nouveautés sans qu'on les lui apprenne. Gardé 30 minutes en mémoire, et dans le stockage si le site ne répond pas.
   2. Sa mémoire (ai/conv/_memoire) : ce qu'il apprend tout seul ou ce que Mandiaye lui dit, jamais oublié (outil « retenir »).
   3. Toutes les données en lecture (outil « lire_donnees »), et l'historique de ses tâches (annuler puis refaire). */
let BOSS_GUIDE = null;
async function bossGuide(env) {
  if (BOSS_GUIDE && Date.now() - BOSS_GUIDE.at < 30 * 60e3) return BOSS_GUIDE.t;
  let t = '';
  try { const r = await fetch('https://gestion.saloumuniversservices-groupe.com/CLAUDE.md?z=' + Math.floor(Date.now() / 18e5), { cf: { cacheTtl: 600 } }); if (r.ok) t = await r.text(); } catch (e) {}
  if (t.length > 2000) { BOSS_GUIDE = { t, at: Date.now() }; try { await env.MEDIA.put('ai/conv/_guide.md', t); } catch (e) {} return t; }
  try { const o = await env.MEDIA.get('ai/conv/_guide.md'); if (o) { t = await o.text(); BOSS_GUIDE = { t, at: Date.now() - 25 * 60e3 }; } } catch (e) {}
  return t;
}
const BOSS_READ = ['cultures', 'clients', 'vehicles', 'sales', 'payments', 'returns', 'expenses', 'purchases', 'suppliers', 'products', 'productsPrivate', 'stockMoves', 'repairs', 'rdv', 'quotes', 'journal', 'users', 'accounts', 'loans', 'salaries', 'presence'];
async function bossRead(env, a) {
  const coll = String(a.collection || ''); if (BOSS_READ.indexOf(coll) < 0) return { erreur: 'collection inconnue ; possibles : ' + BOSS_READ.join(', ') };
  const tok = await saToken(env), q = { from: [{ collectionId: coll }], limit: Math.min(50, Math.max(1, +a.limite || 15)) };
  if (a.champ && a.valeur != null && a.valeur !== '') { const v = String(a.valeur), num = /^-?\d+(\.\d+)?$/.test(v) && a.nombre; q.where = { fieldFilter: { field: { fieldPath: String(a.champ) }, op: 'EQUAL', value: num ? (v.indexOf('.') >= 0 ? { doubleValue: +v } : { integerValue: v }) : v === 'true' || v === 'false' ? { booleanValue: v === 'true' } : { stringValue: v } } }; }
  else if (a.trier_par) q.orderBy = [{ field: { fieldPath: String(a.trier_par) }, direction: 'DESCENDING' }];
  const r = await fetch(FS + ':runQuery', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ structuredQuery: q }) });
  if (!r.ok) return { erreur: 'lecture refusée (' + r.status + ') : essaie sans tri, ou avec un champ et une valeur' };
  const cut = v => typeof v === 'string' ? (v.length > 240 ? v.slice(0, 240) + '…' : v) : Array.isArray(v) ? v.slice(0, 25).map(cut) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !/photo|sign|image|img|b64|pdf/i.test(k)).slice(0, 40).map(([k, x]) => [k, cut(x)])) : v;
  const docs = (await r.json()).filter(x => x.document).map(x => Object.assign({ id: x.document.name.split('/').pop() }, cut(Object.fromEntries(Object.entries(x.document.fields || {}).map(([k, v]) => [k, fsVal(v)])))));
  let out = JSON.stringify(docs); if (out.length > 9000) out = out.slice(0, 9000) + '…(coupé : demande moins de lignes)';
  return { lignes: docs.length, donnees: out };
}
/* ===== Facture en PDF fabriquée par le relais (demande du propriétaire, 06/12/2026) : après une vente faite par WhatsApp, ou sur demande
   (« envoie la facture V2026-00021 à … »), la facture part au client en PDF, du numéro de l'entreprise (modèle « document_client »). ===== */
function pdfInvoice(s) {
  const co = s.company === 'SUNUS' ? 'SUNUS' : 'SA', CO = s.act === 'agro' ? Object.assign({}, RCOS[co], { contacts: AGRO_CONTACTS }) : RCOS[co], ACC = CO.color, INK = [22, 22, 24], MID = [95, 98, 104], SOFT = [246, 246, 247], LINE = [226, 227, 230], WHITE = [255, 255, 255], GREEN = [22, 128, 61];
  const doc = pdfDoc(), L = 14, R = 196, W = 182, F = n => fmtF(Math.round(n || 0)) + ' F', g = { y: 0 }, when = s.at ? new Date(s.at) : new Date();
  const band = () => { doc.rect(0, 0, 210, 4, ACC); doc.rect(0, 4, 210, 1.2, INK); };
  const room = h => { if (g.y + h > 262) { doc.addPage(); band(); g.y = 18; } };
  band(); const y = 14;
  const lg = PDF_LOGO[CO.logo]; if (lg) { let lw = 46, lh = lw * lg.h / lg.w; if (lh > 17) { lh = 17; lw = lh * lg.w / lg.h; } doc.image('Im' + CO.logo, lg.d, lg.w, lg.h, L, y - 4, lw, lh); }
  doc.font('bold', 8.5, ACC); doc.text(PDF_SITE, L, y + 17.5);
  const DT = s.docTitle === 'DEVIS' ? 'DEVIS' : 'FACTURE'; doc.font('bold', 17, ACC); doc.text(DT, R, y + 4, { align: 'right' });
  doc.font('bold', 10, INK); doc.text('N° ' + (s.no || ''), R, y + 10, { align: 'right' });
  const dt = PDF_FMT.short.format(when) + ' · ' + new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }).format(when);
  doc.font('bold', 8, WHITE); const bw = doc.width(dt) + 8; doc.rrect(R - bw, y + 12.5, bw, 6.2, 3.1, ACC); doc.text(dt, R - bw / 2, y + 16.8, { align: 'center' });
  g.y = 38; const cl = s.client || {}, pro = (s.pro || []).slice(0, 4), ch = (cl.phone ? 23 : 20) + pro.length * 4.6; doc.rrect(L, g.y, W, ch, 2.5, SOFT, LINE, 0.3); doc.rect(L, g.y + 4, 1.2, 9, ACC);
  doc.font('bold', 7.5, MID); doc.text('CLIENT', L + 5, g.y + 7);
  doc.font('bold', 11.5, INK); doc.text(doc.split(cl.name || 'Client de passage', W - 10)[0], L + 5, g.y + 13.5);
  if (cl.phone) { doc.font('normal', 9, MID); doc.text('Tél. ' + cl.phone, L + 5, g.y + 19.1); }
  pro.forEach((t, k) => { doc.font('normal', 9, MID); doc.text(doc.split(String(t), W - 10)[0], L + 5, g.y + (cl.phone ? 23.7 : 19.1) + k * 4.6); }); /* entreprise : raison sociale, NINEA, RCCM, contact */
  g.y += ch + 7;
  const cQ = 120, cP = 152, cM = R - 3;
  doc.rrect(L, g.y - 5.5, W, 9, 1.5, INK); doc.font('bold', 8.6, WHITE); doc.text('Désignation', L + 4, g.y); doc.text('Qté', cQ, g.y, { align: 'right' }); doc.text('Prix unitaire', cP, g.y, { align: 'right' }); doc.text('Montant', cM, g.y, { align: 'right' }); g.y += 8;
  (s.items || []).forEach((it, k) => {
    doc.font('normal', 9.3, INK); const ls = doc.split((String(it.name || '') + (it.ref ? ' (' + it.ref + ')' : '') + (it.warranty ? ' - Garantie : ' + it.warranty : '')).replace(/œ/g, 'oe').replace(/Œ/g, 'OE'), cQ - L - 20), h = ls.length * 4.3 + 2;
    room(h); if (k % 2 === 0) doc.rect(L, g.y - 4.2, W, h, SOFT);
    doc.text(ls, L + 4, g.y); doc.text(String(it.qty), cQ, g.y, { align: 'right' }); doc.text(F(it.price), cP, g.y, { align: 'right' }); doc.text(F(it.qty * it.price), cM, g.y, { align: 'right' });
    g.y += h;
  });
  room(36); doc.line(L, g.y - 1.5, R, g.y - 1.5, LINE, 0.3); g.y += 4; const bx = 112;
  /* La remise est toujours écrite (demande du propriétaire, 12/12/2026). */
  if (+s.discount > 0) { doc.font('normal', 9.3, MID); doc.text('Remise', bx, g.y); doc.text('- ' + F(+s.discount), cM, g.y, { align: 'right' }); g.y += 5; }
  if (s.sub && s.sub.rate) { doc.font('normal', 9.3, MID); doc.text('Total hors taxe', bx, g.y); doc.text(F(s.sub.ht), cM, g.y, { align: 'right' }); g.y += 5; doc.text('TVA ' + s.sub.rate + ' %', bx, g.y); doc.text(F(s.sub.tva), cM, g.y, { align: 'right' }); g.y += 5; }
  doc.rrect(bx - 3, g.y - 4.5, R - bx + 3, 10, 2.5, ACC); doc.font('bold', 10.5, WHITE); doc.text(DT === 'DEVIS' ? 'Total du devis' : 'Total à payer', bx + 2, g.y + 2); doc.font('bold', 12, WHITE); doc.text(F(s.total), cM, g.y + 2.2, { align: 'right' }); g.y += 12;
  const PN = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', cheque: 'Chèque', virement: 'Virement', credit: 'À crédit', echange: 'Échange' };
  const SPL = Array.isArray(s.split) && s.split.length ? s.split : null, spd = SPL ? SPL.reduce((t, l) => t + (+l.a || 0), 0) : 0, rst = (+s.total || 0) - (SPL ? spd : (+s.paid || 0));
  if (DT === 'DEVIS') { doc.font('normal', 9, MID); doc.text('Devis valable ' + (s.validDays || 15) + ' jours.', bx, g.y); g.y += 8; }
  else if (SPL) { doc.font('bold', 9.3, GREEN); doc.text('Payé : ' + SPL.map(l => F(l.a) + ' ' + (PN[l.m] || l.m || '')).join(' + '), bx, g.y); g.y += 5; if (rst > 0) { doc.font('bold', 9.3, ACC); doc.text('Reste à payer : ' + F(rst), bx, g.y); g.y += 5; } g.y += 3; }
  else { doc.font('bold', 9.3, s.pay === 'credit' ? ACC : GREEN); doc.text(s.pay === 'credit' ? 'À crédit : reste à payer ' + F(rst) : 'Payé : ' + (PN[s.pay] || s.pay || ''), bx, g.y); g.y += 8; }
  doc.font('bold', 12, INK); doc.text('Merci de votre confiance !', L, g.y);
  const n = doc.pages.length, GR = [210, 210, 214];
  for (let i = 0; i < n; i++) {
    doc.setPage(i);
    doc.rect(0, 272, 210, 25, INK); doc.rect(0, 270.8, 210, 1.2, ACC);
    doc.font('bold', 9, WHITE); doc.text(CO.name, L, 278);
    doc.font('normal', 7.6, GR); doc.text([CO.address].concat(CO.contacts.map(c => c[0] + ' ' + c[1])).concat([CO.email]).filter(Boolean).join('   ·   '), L, 283);
    doc.text(['RC ' + CO.rccm, 'NINEA ' + CO.ninea].join('   ·   '), L, 287.5);
    doc.font('bold', 9, WHITE); doc.text('WhatsApp : ' + PDF_WA, R, 278, { align: 'right' });
    doc.font('normal', 7.6, GR); doc.text(['Banque : ' + CO.bank, PDF_SITE].join('   ·   '), L, 292);
    doc.text((DT === 'DEVIS' ? 'Devis ' : 'Facture ') + (s.no || '') + '  ·  page ' + (i + 1) + '/' + n, R, 292, { align: 'right' });
  }
  return doc.output();
}
/* Envoie un PDF au client avec le modèle « document_client » (marche même hors des 24 heures) et le note dans Messages. */
async function sendDocPdf(env, to, buf, fn, name, title, rep) {
  const W = waConf(await fsGet('settings/options', await saToken(env))), phoneId = String(W.phoneId || env.WA_PHONE_ID || '').replace(/\D/g, ''); if (!phoneId) return false;
  const fd = new FormData(); fd.append('messaging_product', 'whatsapp'); fd.append('type', 'application/pdf'); fd.append('file', new Blob([buf], { type: 'application/pdf' }), fn);
  const up = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/media', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN }, body: fd });
  const mid = ((await up.json().catch(() => ({}))).id) || ''; if (!mid) return false;
  const reply = contact(rep || W.reply);
  const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: 'document_client', language: { code: 'fr' }, components: [{ type: 'header', parameters: [{ type: 'document', document: { id: mid, filename: fn } }] }, { type: 'body', parameters: [name, title, reply].map(t => ({ type: 'text', text: t })) }] } }) });
  const d = await r.json().catch(() => ({}));
  await waNote(env, Object.assign({ k: 'out', to, text: fill(DOC_TEXT, [name, title, reply]), type: 'document', by: 'assistant', tpl: 'doc', t: Math.floor(Date.now() / 1000) }, r.ok ? { id: (d.messages && d.messages[0] && d.messages[0].id) || '' } : { fail: clean((d.error && d.error.message) || 'envoi refusé', 200) }));
  return r.ok;
}
async function sendSaleInvoice(env, saleId, toKey) {
  const f = await fsGet('sales/' + saleId, await saToken(env)); if (!f) return 'facture introuvable';
  const s = {}; Object.keys(f).forEach(k => { s[k] = fsVal(f[k]); });
  /* Client entreprise : raison sociale, NINEA, RCCM et contact sous le client, comme les factures du logiciel (SU_CLIENTS.proLines, 13/12/2026). */
  try {
    const ck = s.clientKey || keyOfPhone((s.client && s.client.phone) || ''); const cf = ck ? await fsGet('clients/' + encodeURIComponent(ck), await saToken(env)) : null;
    if (cf) { const c = {}; Object.keys(cf).forEach(k => { c[k] = fsVal(cf[k]); }); if ((c.cat || cliGuess(c.name || '')) === 'entreprise') s.pro = [c.company && c.company !== c.name ? c.company : '', c.ninea ? 'NINEA : ' + c.ninea : '', c.rccm ? 'RCCM : ' + c.rccm : '', c.contact ? 'Contact : ' + c.contact : ''].filter(Boolean); }
  } catch (e) {}
  const to = keyOfPhone(toKey || (s.client && s.client.phone) || s.clientKey || ''); if (!/^\d{11,15}$/.test(to)) return 'pas de numéro';
  const ok = await sendDocPdf(env, to, pdfInvoice(s), 'Facture-' + s.no + '.pdf', clean((s.client && s.client.name) || 'cher client', 60), 'votre facture ' + s.no + ' (' + fmtF(s.total) + ' F)', s.act === 'agro' ? AGRO_CONTACT : '');
  return ok ? '' : 'WhatsApp a refusé l\'envoi';
}
/* Une commande chez un fournisseur, à la nouvelle façon (comme Achats › Nouvel achat) : elle est gardée sur la fiche du fournisseur. */
async function ordCreate(env, sid, items, BY, extra) {
  const tok = await saToken(env), root = FS.replace('https://firestore.googleapis.com/v1/', ''), year = new Date().getFullYear(), now = Date.now();
  for (let tries = 0; tries < 3; tries++) {
    const tx = await fsTx(tok), cid = 'achats-' + year, cf = await fsGetTx(tok, 'counters/' + cid, tx), n = ((cf && fsVal(cf.n)) || 0) + 1, no = 'A' + year + '-' + ('0000' + n).slice(-5);
    const o = Object.assign({ no, site: SALE_SITES[0], createdAt: now, by: BY.by, byName: BY.byName, items, ship: 0, discount: 0, invoiceRef: '', fromWa: true, upAt: now, upBy: BY.by }, extra || {});
    try { await fsCommitTx(tok, tx, [{ update: { name: root + '/counters/' + cid, fields: { n: { integerValue: String(n) } } } }, { update: { name: root + '/suppliers/' + sid, fields: { orders: { mapValue: { fields: { [no]: toFs(o) } } } } }, updateMask: { fieldPaths: ['orders.`' + no + '`'] }, currentDocument: { exists: true } }]); return no; }
    catch (e) { if (tries === 2) throw e; }
  }
}
/* Crédit de la voix (ElevenLabs) : lu seulement si la clé a le droit « Utilisateur » ; sinon rien. */
async function elCredit(env) {
  if (!env.ELEVEN_KEY) return null;
  try { const r = await fetch(EL + '/user/subscription', { headers: { 'xi-api-key': env.ELEVEN_KEY } }); if (!r.ok) return { err: r.status }; const j = await r.json(); const lim = +j.character_limit || 0, used = +j.character_count || 0; return { tier: j.tier || '', lim, used, left: Math.max(0, lim - used), reset: j.next_character_count_reset_unix ? j.next_character_count_reset_unix * 1000 : 0 }; } catch (e) { return null; }
}
/* ===== Les actions de Mandiaye par WhatsApp, comme dans le logiciel (demande du propriétaire, 06/12/2026 : « il doit savoir tout faire, comme Mandiaye ») =====
   faire_vente, modifier_facture, changer_prix, modifier_produit, corriger_stock, creer_client, commande_fournisseur. Chacune est préparée (bossOrder), montrée,
   puis faite après le « oui » (aiTaskDo), avec les mêmes règles que les pages du logiciel. Tout est noté au journal. */
/* Catégories de dépense (mêmes clés que EXP de js/achats.js) et recherche d'une catégorie par son nom (17/12/2026). */
const EXP_CAT = { quotidien: 'Dépense quotidienne', loyer: 'Loyer', carburant: 'Carburant et transport', electricite: 'Électricité et eau', telephone: 'Téléphone et internet', entretien: 'Entretien et réparations', semences: 'Semences', engrais: 'Engrais', traitements: 'Traitements', aliment: 'Aliment poissons et intrants agricoles', taxes: 'Impôts et taxes', banque: 'Frais bancaires et mobile money', fournitures: 'Fournitures de bureau', publicite: 'Publicité', autres: 'Autres' };
/* Semences, engrais et traitements : chacun sa catégorie, et la dépense « parle » avec le Suivi des cultures (le propriétaire, 17-18/12/2026 : « tout ce qui est semences,
   engrais ou traitements doit avoir sa propre catégorie, et elles doivent parler directement avec le suivi des cultures », choix : 3 catégories).
   Une dépense de ces catégories garde la culture (culture = id dans `cultures`, cultureName) et compte dans les dépenses de cette culture ; elle est toujours Saloum Agro. */
const CULT_CAT = ['semences', 'engrais', 'traitements'];
const EXP_SYN = { semence: 'semences', semance: 'semences', graine: 'semences', plant: 'semences', bouture: 'semences', engrai: 'engrais', angrai: 'engrais', uree: 'engrais', ure: 'engrais', npk: 'engrais', fumier: 'engrais', compost: 'engrais', traitement: 'traitements', pesticide: 'traitements', insecticide: 'traitements', fongicide: 'traitements', herbicide: 'traitements', phyto: 'traitements', desherbant: 'traitements' };
/* La catégorie d'après les mots (« engrais oignon », « NPK 15-15-15 », « semence de papaye », « insecticide »). Rien = ce n'est pas un intrant de culture. */
const expCultGuess = s => { const t = ' ' + aiNorm(s) + ' '; return /\s(insecticide|fongicide|herbicide|pesticide|desherbant|phyto|traitements?|lambda|cypermethrine|deltamethrine|decis|glyphosate|round ?up)/.test(t) ? 'traitements' : /\s(engrais|angrais|uree|ure|npk|dap|fumier|compost|potasse)\s|\s\d{1,2} \d{1,2} \d{1,2}\s/.test(t) ? 'engrais' : /\s(semences?|semances?|graines?|plants?|boutures?|pepiniere)\s/.test(t) ? 'semences' : ''; };
const cultLabel = c =>[c.cropL, c.variety].filter(Boolean).join(' · ') + (c.champName ? ' (' + c.champName + ')' : '');
/* La culture en cours dont parle un texte (« engrais oignon », « urée papaye champ 2 ») : le nom de la culture d'abord, puis la variété et le champ pour départager.
   Rend { one } si une seule culture va, { many } si plusieurs vont autant, sinon rien ; `list` = toutes les cultures en cours. */
async function cultFind(tok, txt) {
  const L = (await fsQuery(tok, 'cultures', ['kind', 'status', 'crop', 'cropL', 'variety', 'champName', 'sow']).catch(() => [])).filter(c => c.kind === 'culture' && c.status !== 'fin');
  const t = ' ' + aiNorm(txt) + ' '; if (!t.trim()) return { list: L };
  const W = s => aiNorm(s).split(' ').filter(w => w.length >= 3 && ['les', 'des', 'champ', 'culture', 'autre', 'pour'].indexOf(w) < 0), has = w => t.indexOf(' ' + w) >= 0;
  const sc = L.map(c => { let s = 0; if (W(c.cropL).some(has)) s += 10; if (c.variety && W(c.variety).some(has)) s += 3; if (c.champName && W(c.champName).some(w => !/^\d+$/.test(w) && has(w))) s += 2; const n = String(c.champName || '').match(/(\d+)\s*$/); if (n && new RegExp('\\bchamp\\s*' + n[1] + '\\b').test(t)) s += 2; return { c, s }; })
    .filter(x => x.s >= 10).sort((x, y) => y.s - x.s);
  if (!sc.length) return { list: L };
  const best = sc.filter(x => x.s === sc[0].s); return best.length === 1 ? { one: best[0].c, list: L } : { many: best.map(x => x.c), list: L };
}
/* Le cœur d'un nom de catégorie : sans accents, sans les mots qui ne disent rien (« dépenses », « frais », « de »…), au singulier.
   « Dépenses récolte », « Récolte », « récoltes » et « RECOLTE » ont le même cœur : c'est la même catégorie (le propriétaire, 17/12/2026 : « Récolte existait déjà, ne crée pas une autre »). */
const expCore = s => aiNorm(s).replace(/\b(depenses?|frais|achats?|categories?|de|des|du|d|la|le|les|l|pour|et|en)\b/g, ' ').split(/\s+/).filter(Boolean).map(w => w.length > 3 ? w.replace(/s$/, '') : w).sort().join(' ');
async function expCatFind(tok, name) {
  const raw = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40), n = aiNorm(raw); if (!n) return null; const cn = expCore(raw);
  const sy = EXP_SYN[cn] || EXP_SYN[n]; if (sy) return { cat: sy, label: EXP_CAT[sy], isNew: false }; /* « urée », « NPK », « semence » → leur catégorie */
  const k = Object.keys(EXP_CAT).find(x => x === n || aiNorm(EXP_CAT[x]) === n) || (cn && Object.keys(EXP_CAT).find(x => expCore(x) === cn || expCore(EXP_CAT[x]) === cn)); if (k) return { cat: k, label: EXP_CAT[k], isNew: false };
  let ex = []; try { const o = await fsGet('settings/options', tok); ex = (o && fsVal(o.expCats)) || []; } catch (e) {}
  const hit = ex.find(x => aiNorm(x) === n) || (cn && ex.find(x => expCore(x) === cn)); if (hit) return { cat: hit, label: hit, isNew: false };
  /* déjà portée par une dépense (créée dans le logiciel sur un appareil) */
  try { const L = await fsQuery(tok, 'expenses', ['cat']); const C = L.map(x => String(x.cat || '')).filter(x => x && !EXP_CAT[x]); const h2 = C.find(x => aiNorm(x) === n) || (cn && C.find(x => expCore(x) === cn)); if (h2) return { cat: h2, label: h2, isNew: true }; } catch (e) {}
  const nice = raw.charAt(0).toUpperCase() + raw.slice(1); return { cat: nice, label: nice, isNew: true };
}
/* Rendez-vous (19/12/2026, v926) : les mêmes mots que la page Atelier › Rendez-vous (Présent, Absent, Pas encore dit…) et la même recherche que sa carte « Historique » (nom, téléphone, plaque, modèle, VIN). */
const RDV_ET = (x, today) => x.status === 'arrive' || x.status === 'fini' ? 'présent' : x.status === 'absent' ? 'absent' : x.status === 'annule' ? 'annulé' : x.status === 'attente' ? 'liste d\'attente' : x.date && x.date < today ? 'pas encore dit (présent ou absent ?)' : 'prévu';
const rdvWhoTxt = x => { const m = x.status === 'absent' ? x.abs : x.pres; return m && m.at ? 'noté le ' + aiDay(+m.at) + (m.byName ? ' par ' + m.byName : '') : ''; };
const rdvRow = (x, today, V) => { const v = V || {}; return Object.assign({ jour: x.date ? aiDay(Date.parse(x.date + 'T12:00:00Z')) : 'sans date (liste d\'attente)', heure: x.time || '', client: x.clientName || '', vehicule: [x.plate, x.vehicle || [v.brand, v.model].filter(Boolean).join(' ')].filter(Boolean).join(' '), pour: (x.items || []).join(', ') || x.motif || '', etat: RDV_ET(x, today) }, v.vin ? { vin: v.vin } : {}, rdvWhoTxt(x) ? { note: rdvWhoTxt(x) } : {}, x.cancelReason ? { pourquoi_annule: x.cancelReason } : {}, x.repairId ? { reparation_ouverte: true } : {}); };
const rdvPN = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function rdvMatch(list, q, veh) {
  const raw = String(q || '').trim(), dg = raw.replace(/\D/g, ''), onlyD = dg.length >= 6 && dg.length >= raw.replace(/[\s+.\-]/g, '').length - 1, qp = rdvPN(raw), ws = aiNorm(raw).split(' ').filter(w => w.length > 1 && !/^(mr|mme|m|monsieur|madame|le|la|de|du|des|client|rendez|vous|rdv|vin|plaque)$/.test(w));
  const VP = {}; (veh || []).forEach(v => { const k = rdvPN(v.plate || v.id); if (k) VP[k] = v; });
  const vinHit = qp.length >= 5 ? (veh || []).filter(v => rdvPN(v.vin).indexOf(qp) >= 0) : [], vp = {}, vk = {}; vinHit.forEach(v => { if (v.plate) vp[rdvPN(v.plate)] = 1; if (v.clientKey) vk[v.clientKey] = 1; });
  return list.filter(x => {
    const pl = rdvPN(x.plate), V = VP[pl] || {};
    if (vinHit.length && (vp[pl] || (!pl && vk[x.clientKey]))) return true; /* VIN (aussi ses derniers chiffres) */
    if (onlyD) { const t9 = dg.slice(-9); return keyOfPhone(x.phone).slice(-9) === t9 || String(x.clientKey || '').indexOf(t9) >= 0 || keyOfPhone(x.phone).indexOf(dg) >= 0; }
    if (qp.length >= 4 && pl && (pl.indexOf(qp) >= 0 || (pl.length >= 5 && qp.indexOf(pl) >= 0))) return true;
    if (!ws.length) return false;
    const hay = aiNorm([x.clientName, x.plate, x.vehicle, V.brand, V.model, (x.items || []).join(' '), x.motif].join(' ')).split(' ');
    return ws.every(w => hay.some(h => h === w || (w.length >= 4 && h.indexOf(w) === 0)));
  });
}
const QUO_ET = { attente: 'en attente', accepte: 'accepté', vendu: 'transformé en vente', refuse: 'refusé', ancien: 'à trier', nonexec: 'non exécuté', annule: 'annulé' };
const BOSS_NEW = ['presence_rendez_vous','chargement_agro','nouvelle_categorie_depense', 'modifier_depense', 'ouvrir_reparation', 'travaux_reparation', 'intervenants_reparation', 'facturer_reparation', 'bon_de_sortie', 'envoyer_facture', 'faire_vente', 'modifier_facture', 'changer_prix', 'modifier_produit', 'creer_produit', 'corriger_stock', 'creer_client', 'modifier_client', 'commande_fournisseur', 'modifier_commande_fournisseur'];
/* Catégorie d'un client (demande de Mandiaye, 09/12/2026) : comme cliCat() de js/clients.js. */
const CLI_CAT = { particulier: 'Particulier', entreprise: 'Entreprise', garagiste: 'Garagiste' };
const cliGuess = nm => { const t = ' ' + String(nm || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, ' ') + ' '; return /\s(GARAGE|GARAGISTE|MECANICIEN|MECANO|TOLIER|TOLERIE|CARROSSERIE|CARROSSIER|DEPANNAGE)\s/.test(t) ? 'garagiste' : /\s(SARL|SUARL|SAS|SASU|SA|GIE|SCI|SOCIETE|STE|ETS|ETABLISSEMENTS?|ENTREPRISES?|GROUPE|GROUP|AGENCE|CABINET|BANQUE|BANK|HOTEL|ONG|ASSOCIATION|AMBASSADE|MINISTERE|COMPANY|CIE|SERVICES?|TRANSPORTS?|LOGISTIQUE|INDUSTRIES?|CONSTRUCTION|BTP|IMMOBILIER|HOLDING|INTERNATIONAL|CORPORATION|LTD|UNIVERSITE|ECOLE|INSTITUT|CLINIQUE|HOPITAL|PHARMACIE|FONDATION|LEADER)\s/.test(t) ? 'entreprise' : 'particulier'; };
const SALE_SITES = ['Cité Keur Gorgui', 'SA BISNESS', 'SA-MBOW-BABACAR'];
const PAY_N = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', cheque: 'Chèque', credit: 'À crédit' };
const isAgroCat = c => c === 'agro' || c === 'legumes' || c === 'cereales' || c === 'tilapia';
const actOfItems = items => { const m = {}; items.forEach(i => { const k = i.cat ? (i.cat === 'bmw' ? 'auto' : isAgroCat(i.cat) ? 'agro' : 'commun') : (i.kind === 'mo' || i.kind === 'diag' ? 'auto' : ''); if (k) m[k] = (m[k] || 0) + Math.round((i.qty || 0) * (i.price || 0)); }); const ks = Object.keys(m); return ks.length ? ks.sort((x, y) => m[y] - m[x])[0] : 'commun'; };
const r3 = x => Math.round(x * 1000) / 1000;
async function fsTx(tok) { const r = await fetch(FS + ':beginTransaction', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: '{}' }); return (await r.json()).transaction; }
async function fsGetTx(tok, path, tx) { const r = await fetch(FS + '/' + path + '?transaction=' + encodeURIComponent(tx), { headers: { Authorization: 'Bearer ' + tok } }); return r.ok ? ((await r.json()).fields || {}) : null; }
async function fsCommitTx(tok, tx, writes) { const r = await fetch(FS + ':commit', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify(tx ? { transaction: tx, writes } : { writes }) }); if (!r.ok) throw new Error('écriture refusée (' + r.status + ')'); }
/* Ajoute une catégorie à la liste commune des dépenses (settings/options.expCats), sans doublon. */
function expCatAdd(root, name) { return { transform: { document: root + '/settings/options', fieldTransforms: [{ fieldPath: 'expCats', appendMissingElements: { values: [{ stringValue: String(name).slice(0, 40) }] } }] } }; }
function fsUpd(root, path, obj) { const f = toFs(obj).mapValue.fields; return { update: { name: root + '/' + path, fields: f }, updateMask: { fieldPaths: Object.keys(obj).filter(k => obj[k] !== undefined) }, currentDocument: { exists: true } }; }
/* Les produits du logiciel (cache 10 minutes) et la recherche d'un produit par son nom ou sa référence. */
let PROD_CACHE = null;
async function prodAll(env, fresh) {
  if (!fresh && PROD_CACHE && Date.now() - PROD_CACHE.at < 600e3) return PROD_CACHE.l;
  const l = await fsQuery(await saToken(env), 'products', ['name', 'ref', 'price', 'promo', 'cat', 'unit', 'stock', 'qty', 'own', 'min', 'active', 'archived', 'warranty']);
  PROD_CACHE = { at: Date.now(), l }; return l;
}
function prodFind(list, text) {
  const t = aiNorm(text); if (!t) return [];
  const live = list.filter(p => p.active !== false && !p.archived);
  const byRef = live.filter(p => p.ref && aiNorm(p.ref) === t); if (byRef.length) return byRef;
  const exact = live.filter(p => aiNorm(p.name) === t); if (exact.length) return exact;
  const words = t.split(' ').filter(w => w.length > 1);
  return live.filter(p => { const n = aiNorm(p.name + ' ' + (p.ref || '')); return words.every(w => n.indexOf(w) >= 0); }).slice(0, 8);
}
const priceOfP = p => (+p.promo > 0 && +p.promo < +p.price ? +p.promo : (+p.price || 0));
const stockAt = (p, site) => p.stock && typeof p.stock[site] === 'number' ? p.stock[site] : (p.stock && Object.keys(p.stock).length ? 0 : (typeof p.qty === 'number' ? p.qty : null));
async function coConf(tok) { let O = {}; try { const o = await fsGet('settings/options', tok); O = (o && fsVal(o.companies)) || {}; } catch (e) {} const S = O.SUNUS || {}; return { tva: S.tva != null ? +S.tva : 18, prefix: S.prefix || 'FAC' }; }
/* Le compte où va l'argent (comme SU_ACCT.co du logiciel) : l'agro → Saloum Agro, Saloum Univers Services Groupe → son compte, sinon le compte principal. */
async function coAcctOf(tok, co, act) {
  const all = await fsQuery(tok, 'accounts', ['main', 'agro', 'suns', 'closed', 'holder', 'order']), open = all.filter(c => !c.closed);
  if (act === 'agro') { const m = open.find(c => c.agro); return m ? m.id : 'acc-map'; }
  if (co === 'SUNUS') { const m = open.find(c => c.suns || c.id === 'acc-suns'); return m ? m.id : 'acc-suns'; }
  const o = open.filter(c => !c.holder), m = o.find(c => c.main) || o[0]; return m ? m.id : 'acc-sauto';
}
function siteOf(txt, list) { const L = list && list.length ? list : SALE_SITES, n = aiNorm(txt); if (!n) return L[0]; return L.find(s => aiNorm(s) === n || aiNorm(s).indexOf(n) >= 0 || n.indexOf(aiNorm(s)) >= 0) || null; }
/* Les lieux ouverts du logiciel (Produits › Lieux, settings/sites) : Ngayen Daour et les autres lieux créés par le gérant comptent aussi
   (demande du propriétaire, 07/12/2026 : « la boutique, c'est Ngayen Daour, pas Cité Keur Gorgui »). */
async function openSites(tok) { try { const d = await fsGet('settings/sites', tok), L = d && fsVal(d.list); if (Array.isArray(L) && L.length) { const o = L.filter(x => x && x.name && !x.closed).map(x => String(x.name)); if (o.length) return o; } } catch (e) {} return SALE_SITES; }
/* Lignes demandées → articles du logiciel. Erreur claire si un produit n'est pas trouvé ou si plusieurs se ressemblent. */
async function bossLines(env, lignes, opts) {
  opts = opts || {}; const all = await prodAll(env), items = [];
  if (!Array.isArray(lignes) || !lignes.length) return { erreur: 'il manque les articles (produit et quantité)' };
  for (const l of lignes.slice(0, 40)) {
    /* Vente par montant (demande du propriétaire, 06/12/2026 : « papaya 76 400 F », le calcul se fait tout seul) : quantité = montant ÷ prix, assez précise pour que la ligne fasse juste ce montant. */
    const byAmt = (l.quantite == null || l.quantite === '' || !(+l.quantite > 0)) && +l.montant > 0;
    let q = byAmt ? 1 : r3(+String(l.quantite != null ? l.quantite : 1).replace(',', '.') || 0); if (!(q > 0)) return { erreur: 'quantité manquante pour « ' + l.produit + ' »' };
    const keep = opts.keep && opts.keep.find(i => aiNorm(i.name) === aiNorm(l.produit) || aiNorm(i.name).indexOf(aiNorm(l.produit)) >= 0);
    if (keep) { items.push(Object.assign({}, keep, { qty: q, price: l.prix != null && l.prix !== '' ? Math.round(+l.prix) : keep.price }, l.garantie != null ? { warranty: String(l.garantie).trim().slice(0, 80) } : {})); continue; }
    if (opts.free && l.prix != null && l.prix !== '' && /main|travail|pose|diagnostic|programmation|service/i.test(l.produit)) { items.push({ pid: '', name: String(l.produit).slice(0, 120), ref: '', unit: 'service', qty: q, price: Math.round(+l.prix), cat: '', kind: /diagnostic|programmation/i.test(l.produit) ? 'diag' : 'mo' }); continue; }
    let hits = (l.pid ? all.filter(p => p.id === l.pid) : prodFind(all, l.produit)).filter(p => !opts.agro || isAgroCat(p.cat) || p.own);
    /* « papaye » pour « papaya », « mangues » pour « mangue » (15/12/2026 : « aucun produit papaye » alors que le produit s'appelle « papaya ») : seulement parmi l'agro et notre production. */
    if (!hits.length) hits = prodNear(all.filter(p => isAgroCat(p.cat) || p.own), l.produit);
    if (!hits.length) return { impossible: 'aucun produit « ' + l.produit + ' » dans le logiciel' + (opts.agro ? ' (produits agro seulement)' : '') + ' ; il faut d\'abord le créer (« + Nouveau produit »), ou dis le nom exact' };
    if (hits.length > 1 && !hits.every(h => h.id === hits[0].id)) return { erreur: 'plusieurs produits pour « ' + l.produit + ' » : ' + hits.slice(0, 6).map(h => h.name + (h.ref ? ' (' + h.ref + ')' : '') + ' ' + fmtF(priceOfP(h)) + ' F').join(' ; ') + '. Demande lequel.' };
    const p = hits[0], price = l.prix != null && l.prix !== '' ? Math.round(+l.prix) : priceOfP(p);
    if (!(price > 0)) return { erreur: p.name + ' n\'a pas de prix de vente : demande le prix' };
    if (byAmt) { const m = Math.round(+l.montant); q = r3(m / price); if (Math.round(q * price) !== m) q = +(m / price).toFixed(6); }
    const war = String(l.garantie != null ? l.garantie : (p.warranty || '')).trim().slice(0, 80);
    items.push(Object.assign({ pid: p.id, name: p.name, ref: p.ref || '', unit: p.unit || '', qty: q, price, cat: p.cat || '', kind: p.unit === 'service' ? 'mo' : (p.cat === 'bmw' ? 'piece' : 'produit'), _p: p }, war ? { warranty: war } : {}));
  }
  return { items };
}
const linesTxt = items => items.map(i => '• ' + i.name + ' × ' + String(Math.round(i.qty * 100) / 100).replace('.', ',') + (i.unit && i.unit !== 'unité' && i.unit !== 'service' ? ' ' + i.unit : '') + ' à ' + fmtF(i.price) + ' F = ' + fmtF(Math.round(i.qty * i.price)) + ' F' + (i.warranty ? ' (garantie ' + i.warranty + ')' : '')).join('\n');
const clean0 = items => items.map(i => { const x = Object.assign({}, i); delete x._p; return x; });
/* Prix minimum (demande du propriétaire, 07/12/2026) : le prix en gros (productsPrivate.gros) ; sans prix en gros, toujours plus que le prix d'achat.
   Seul Mandiaye descend plus bas : chez lui la fiche le signale (⚠️) et il décide avec son « oui » ; l'équipe est refusée. keep = lignes d'avant (non revues si le prix n'a pas changé). */
async function pxLow(tok, items, keep) {
  const low = [];
  for (const i of items || []) {
    const pid = i.pid || (i.code ? 'sa-' + i.code : ''); if (!pid || i.unit === 'service' || i.kind === 'mo' || i.kind === 'diag') continue;
    if (keep && keep.some(o => o.pid === i.pid && Math.round(+o.price || 0) === Math.round(+i.price || 0))) continue;
    let pv = null; try { pv = await fsGet('productsPrivate/' + pid, tok); } catch (e) {}
    const g = Math.round(+(pv && fsVal(pv.gros)) || 0), c = Math.round(+(pv && fsVal(pv.cost)) || 0), own = i._p && i._p.own, min = g > 0 ? g : (!own && c > 0 ? c + 1 : 0);
    if (min > 0 && Math.round(+i.price || 0) < min) low.push(i.name + ' à ' + fmtF(i.price) + ' F (minimum ' + fmtF(min) + ' F, ' + (g > 0 ? 'prix en gros' : 'plus que le prix d\'achat') + ')');
  }
  return low;
}

/* ===== Atelier par WhatsApp (demande du propriétaire, 07/12/2026) : mêmes calculs que js/atelier.js. ===== */
async function repConf(tok) {
  let O = {}; try { const o = await fsGet('settings/options', tok); O = (o && fsVal(o.companies)) || {}; } catch (e) {}
  const A = O.SA || {}, S = O.SUNUS || {};
  return { SA: { sigle: 'SA', prefix: A.prefix || 'FACSA', tva: A.tva != null ? +A.tva : 0 }, SUNUS: { sigle: 'SUNUS', prefix: S.prefix || 'FAC', tva: S.tva != null ? +S.tva : 18 } };
}
function repSums(r, K) {
  const P = (r.parts || []).map(x => Object.assign({ qty: 1, price: 0, mech: [] }, x));
  const L = (r.labor || []).map(x => x.name ? Object.assign({ qty: 1, mech: [] }, x) : { name: x.desc || 'Main d\'œuvre', qty: 1, price: x.amount || 0, mech: x.who ? [x.who] : [] })
    .concat((r.diag || []).map(x => ({ name: x.desc || 'Diagnostic', cat: 'Diagnostic', qty: 1, price: x.amount || 0, mech: x.who ? [x.who] : [] })));
  const pp = P.reduce((t, x) => t + Math.round((+x.qty || 0) * (+x.price || 0)), 0), m = L.reduce((t, x) => t + Math.round((+x.qty || 0) * (+x.price || 0)), 0);
  const disc = Math.min(pp + m, Math.max(0, Math.round(+r.discount || 0))); /* remise de la réparation (12/12/2026), comme sums() du logiciel */
  const co = (K && K[r.company || 'SA']) || { tva: 0 }, rate = r.tva != null && r.tva !== '' ? +r.tva : +co.tva || 0, ht = pp + m - disc, tva = Math.round(ht * rate / 100);
  return { P, L, parts: pp, mo: m, disc, ht, rate, tva, total: ht + tva };
}
function repAccepted(r) { const d = (r.steps || {}).devis; if (!d || !d.accord) return null; return r.quote && r.quote.accord ? +r.quote.total : +d.amount; }
/* Trouver une réparation par son numéro (OR-2026-00012, ou 12) ou par la plaque. */
async function repFind(tok, txt) {
  const N = x => String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), t = N(txt); if (!t) return { erreur: 'il manque la réparation : numéro (OR-…) ou plaque' };
  const reps = (await fsQuery(tok, 'repairs', ['no', 'plate', 'brand', 'model', 'status', 'clientName', 'clientKey', 'phone', 'createdAt', 'exit', 'company', 'parts', 'labor', 'diag', 'tva', 'site', 'steps', 'quote', 'saleId', 'saleNo'])).filter(r => r.status !== 'annulee');
  let hit = reps.filter(r => N(r.no) === t || N(r.no) === 'OR' + t);
  if (!hit.length && /^\d{1,5}$/.test(t)) hit = reps.filter(r => N(r.no).slice(-5) === ('00000' + t).slice(-5) && N(r.no).indexOf(String(new Date().getFullYear())) >= 0);
  if (!hit.length) hit = reps.filter(r => N(r.plate) === t);
  if (!hit.length) return { impossible: 'aucune réparation « ' + txt + ' » : regarde la liste avec reparations' };
  hit.sort((a, b) => (a.exit ? 1 : 0) - (b.exit ? 1 : 0) || (+b.createdAt || 0) - (+a.createdAt || 0));
  const open = hit.filter(r => !r.exit); if (open.length > 1) return { erreur: 'plusieurs réparations : ' + open.slice(0, 5).map(r => r.no + ' ' + (r.plate || '') + ' ' + (r.clientName || '')).join(' ; ') + '. Demande laquelle.' };
  return { r: hit[0] };
}
/* ===== Chargements de Saloum Agro (le propriétaire, 18/12/2026, « faites-le avec intelligence ») =====
   Un chargement (`cultures`, kind 'lot') : produit, quantité, destination, vendeurs { id, name, tel, key, q, com, garde }, ventes, pertes, frais.
   Utilisé par la route /wa/lot (page Produits › Chargements, js/chargements.js) et par l'outil chargement_agro de l'assistant : mêmes calculs. */
const LOT_FR = { recolte: 'Récolte', recolteurs: 'Transport des ouvriers', transport: 'Transport', dechargement: 'Déchargement', mairie: 'Taxe de la mairie (juuti)', commission: 'Commission vendeur' }, LOT_CAT = { recolteurs: 'Récolte', transport: 'Carburant et transport', mairie: 'Impôts et taxes' };
/* Le champ d'un produit de notre production, sans rien demander (le propriétaire, 19/12/2026 : « il doit savoir : si c'est papaye, c'est Ngayen Daour, et le poids égale à la somme ») :
   1) la culture en cours du Suivi des cultures reliée à ce produit (s'il n'y en a qu'un champ), 2) sinon le champ de sa dernière récolte notée, 3) sinon le lieu de la vente. */
const HV_SKIP = /^(extra|cat[ée]gorie|cat\b|d.apr[eè]s|r[ée]colt[ée] au chargement|sorti du stockage|en stockage|au stockage|\d)/i;
async function harvChamp(tok, p, site) {
  try { const cu = (await fsQuery(tok, 'cultures', ['kind', 'status', 'champName', 'champ'], ['pid', p.id])).filter(c => c.kind === 'culture' && c.status !== 'fin' && (c.champName || '').trim()); const ns = [...new Set(cu.map(c => c.champName.trim()))]; if (ns.length === 1) return ns[0].slice(0, 60); } catch (e) {}
  try {
    const mv = (await fsQuery(tok, 'stockMoves', ['reason', 'at', 'delta'], ['productId', p.id])).filter(m => +m.delta > 0 && String(m.reason || '').indexOf('Production (récolte, pêche)') === 0).sort((x, y) => dayOfTs(y.at) - dayOfTs(x.at));
    for (const m of mv) { const ch = String(m.reason).split(' · ').slice(1).map(s => s.trim()).find(s => s && !HV_SKIP.test(s)); if (ch) return ch.slice(0, 60); }
  } catch (e) {}
  return String(site || '').slice(0, 60);
}
/* Les vendeuses de la maison (le propriétaire, 19/12/2026 : « 10 % de chaque vente qu'elles fassent, parce que c'est elles qui vendent la plupart des papayes » ;
   choix : seulement la papaya, seulement sur leurs propres ventes, elles gardent les 10 % sur l'argent, Cheikh ou Elhadji notent la vente). Même liste que SU_VENDEUSES de js/config.js.
   « Les 10 % c'est pour elles, quel que soit qui l'a vendu entre elles » : une seule commission commune (Awa ou Fatima, c'est la même ; « Fatou » reconnu aussi). Les mots de `aka` la reconnaissent.
   La commission = une dépense « Commission vendeur » de Saloum Agro, sortie du même compte que l'argent de la vente (elles ne l'ont jamais remise). */
const VENDEUSES = [{ id: 'maison', name: 'Awa et Fatima', full: 'Awa Ndiaye et Fatima Niass', rate: 10, only: 'papay', aka: ['awa', 'fatima', 'fatou', 'niass', 'femmes', 'femme', 'maison', 'dames', 'jigeen', 'jiguen'] }];
function venFind(s) { const n = aiNorm(s); if (!n) return null; return VENDEUSES.find(v => v.id === n) || VENDEUSES.find(v => { const w = (v.aka || []).concat(aiNorm(v.full || v.name).split(/\s+/).filter(x => x.length >= 3)); return n.split(/\s+/).some(x => w.indexOf(x) >= 0); }) || null; }
function venBase(items, V) { return (items || []).filter(i => aiNorm(i.name).indexOf(V.only) >= 0).reduce((t, i) => t + Math.round((+i.qty || 0) * (+i.price || 0)), 0); }
/* La dépense de la commission, dans les mêmes écritures que la vente (ou après, depuis la caisse). s = { id, no, day, pay, acct, items } ; B = { by, byName }. Rend { exp, com, base } ou null. */
function venExp(root, C, V, s, B, writes) {
  const base = venBase(s.items, V), com = Math.round(base * V.rate / 100); if (!(com > 0) || !C) return null;
  if (C.isNew && !writes.some(w => w.transform && w.transform.document.endsWith('/settings/options'))) writes.push(expCatAdd(root, C.cat));
  const exp = 'vd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  writes.push(bossDoc(root, 'expenses', exp, Object.assign({ cat: C.cat, act: 'agro', amount: com, date: s.day || new Date().toISOString().slice(0, 10), mode: s.pay && s.pay !== 'credit' ? s.pay : 'especes', note: cutW('Commission ' + V.rate + ' % de ' + (V.full || V.name) + ', gardée sur l\'argent de la vente · facture ' + (s.no || '') + ' · papaya ' + fmtF(base) + ' F', 160), photo: '', files: [], acct: s.acct || '', status: 'ok', sale: s.id, saleNo: s.no || '', vendeuse: V.id }, B)));
  return { id: V.id, name: V.name, rate: V.rate, base, com, exp };
}
async function lotGet(tok, lid) { const lf = await fsGet('cultures/' + lid, tok).catch(() => null); if (!lf || fsVal(lf.kind) !== 'lot') return null; const L = { id: lid }; Object.keys(lf).forEach(k => { L[k] = fsVal(lf[k]); }); return L; }
function lotAdd(lid, field, vals) { const root = FS.replace('https://firestore.googleapis.com/v1/', ''); return { transform: { document: root + '/cultures/' + lid, fieldTransforms: [{ fieldPath: field, appendMissingElements: { values: vals.map(v => toFs(v)) } }] } }; }
/* Ce qui reste chez un vendeur : remis − vendu (factures pas annulées) − perdu − revenu. */
async function lotLeft(tok, L, V) {
  let done = 0; for (const x of (L.ventes || []).filter(x => x.v === V.id)) { const sf = await fsGet('sales/' + x.id, tok).catch(() => null); if (!sf || fsVal(sf.status) !== 'annulee') done += +x.q || 0; }
  done += (L.pertes || []).filter(x => x.v === V.id).reduce((t, x) => t + (+x.q || 0), 0); return r3((+V.q || 0) - done);
}
/* « A vendu » : une vraie facture Saloum Agro à crédit au nom du vendeur (faire_vente), sa commission retirée (remise) s'il la garde. */
async function lotSell(env, L, V, lignes, W) {
  /* Vente notée dans une autre unité que celle du chargement (le propriétaire, 19/12/2026 : « tous les systèmes de mesure du logiciel : par sac, par kg… », v910) :
     la page envoie la quantité et le prix changés en sacs (q, px), le montant exact de la ligne (m) et ce qui a été écrit (u, uq, upx : « 100 kg × 300 F »).
     La facture fait juste m (faire_vente par montant), et la ligne garde ce qui a été écrit. */
  const tok = await saToken(env), lines = (Array.isArray(lignes) ? lignes : []).map(l => { const o = { q: r3(+String(l.q != null ? l.q : l.quantite).replace(',', '.') || 0), px: Math.round(+(l.px != null ? l.px : l.prix) || 0) }, m = Math.round(+l.m || 0); if (m > 0) o.m = m; if (l.u && +l.uq > 0 && +l.upx > 0) { o.u = String(l.u).slice(0, 12); o.uq = r3(+l.uq); o.upx = Math.round(+l.upx); } return o; }).filter(l => l.q > 0 && l.px > 0).slice(0, 10);
  if (!lines.length) return { error: 'il faut la quantité et le prix' };
  const sold = r3(lines.reduce((t, l) => t + l.q, 0)), left = await lotLeft(tok, L, V); if (sold > left + 1e-6) return { error: 'il ne reste que ' + left + ' chez ' + V.name };
  const gross = lines.reduce((t, l) => t + (l.m || Math.round(l.q * l.px)), 0), com = V.garde === false ? 0 : Math.min(gross, Math.round(sold * (+V.com || 0)));
  const T = await bossOrder2(env, 'faire_vente', { client_nom: V.name, client_tel: V.tel, lignes: lines.map(l => l.m ? { pid: L.pid, produit: L.pname || 'produit', montant: l.m, prix: l.px } : { pid: L.pid, produit: L.pname || 'produit', quantite: l.q, prix: l.px }), moyen: 'credit', remise: com, envoyer_facture: false }, null, { email: W.email, name: W.name, tel: '', agro: true, full: false, lot: true });
  if (!T || T.erreur || T.impossible || !T.payload) return { error: (T && (T.erreur || T.impossible)) || 'vente impossible' };
  T.payload.quiet = true;
  /* Les sacs sont sortis du stock au chargement (L.stk.on, 19/12/2026 : « relier le stock et les chargements ») : la vente ne les sort pas une 2e fois. */
  if (L.stk && L.stk.on) T.payload.nostock = true;
  const r = await aiTaskDo2(env, { kind: 'vente', who: { email: W.email, name: W.name, tel: '' }, via: W.via || ' (chargement)', payload: T.payload });
  if (!/^Fait/.test(r) || !T.payload._sid) return { error: r };
  const row = { v: V.id, id: T.payload._sid, no: T.payload._no, q: sold, px: lines, gross, com, total: T.payload.ttc, d: new Date().toISOString().slice(0, 10), at: Date.now(), by: W.email };
  await fsCommitTx(tok, null, [lotAdd(L.id, 'ventes', [row])]);
  const L2 = await lotGet(tok, L.id), av = L2 ? await lotAvUse(tok, FS.replace('https://firestore.googleapis.com/v1/', ''), L2, V, row.id, row.no, +row.total || 0, W).catch(() => 0) : 0;
  /* La facture part toute seule sur le WhatsApp du vendeur (le propriétaire, 18/12/2026 : « la facture doit partir toute seule chez le client », v877), après l'avance pour montrer ce qui est déjà payé. */
  const to = keyOfPhone(V.tel || '') || (/^\d{11,15}$/.test(String(V.key || '')) ? V.key : ''); let sent = 'pas de numéro';
  if (to) { const e = await sendSaleInvoice(env, row.id, to).catch(x => String(x && x.message || x)); sent = e ? e : 'ok'; }
  return { ok: true, no: row.no, total: row.total, com, gross, left: r3(left - sold), av, sent };
}
/* Un frais du chargement devient une vraie dépense Saloum Agro, reliée à la culture. x.acct : compte imposé ; x.d : jour ; x.note : précision. Rend { id, label, d } (null si la catégorie manque). */
async function lotExp(tok, root, L, f, mode, W, writes, x) {
  x = x || {}; const m = Math.round(+f.m || 0), frD = d => String(d || '').split('-').reverse().join('/');
  const label = LOT_FR[f.k] || String(f.label || 'Autre frais').replace(/\s+/g, ' ').trim().slice(0, 40), C = f.k === 'autre' || !LOT_FR[f.k] ? { cat: 'autres', isNew: false } : await expCatFind(tok, LOT_CAT[f.k] || label); if (!C) return null;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(x.d || '')) ? x.d : /^\d{4}-\d{2}-\d{2}$/.test(String(f.d || '')) ? f.d : (L.day || new Date().toISOString().slice(0, 10)), id = 'ch' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), txt = String(f.txt || '').trim();
  const note = cutW('Chargement ' + (L.pname || '') + ' → ' + (L.dest || '') + ' du ' + frD(L.day) + ' : ' + label + (txt && txt !== label ? ' · ' + txt : '') + (x.note ? ' · ' + x.note : ''), 160);
  if (C.isNew && !writes.some(w => w.transform && w.transform.document.endsWith('/settings/options'))) writes.push(expCatAdd(root, C.cat));
  writes.push(bossDoc(root, 'expenses', id, Object.assign({ cat: C.cat, act: 'agro', amount: m, date: d, mode, note, photo: '', files: [], acct: x.acct || '', status: 'ok', lot: L.id }, L.culture ? { culture: L.culture, cultureName: L.cultureName || '' } : {}, { by: W.email, byName: W.name + (W.via || ' (chargement)') })));
  return { id, label, d };
}
/* Les frais : de vraies dépenses Saloum Agro (Récolte, Transport, Déchargement, Commission vendeur, autre), reliées à la culture du chargement.
   Frais payé par un vendeur (f.pv = son id ; le propriétaire, 18/12/2026 : « c'est plus juste ») : rien ne sort de notre caisse ; il est gardé « à sa charge » (pend)
   et devient une dépense quand il remet l'argent (lotRemise). f.settle = id d'un frais « à sa charge » que nous payons finalement : il devient une dépense ordinaire. */
/* Modifier un frais (le propriétaire, 18/12/2026 : « il doit aussi nous permettre de modifier les frais, mais il ne doit pas les enregistrer deux fois ») :
   la même ligne du chargement change (montant, quoi, nom, précision, jour), et sa dépense aussi (même id, jamais une 2e) ; l'ancien est gardé dans `edits`.
   Refusé : frais pareil à un autre du chargement, dépense annulée, frais déjà compté dans l'argent remis par le vendeur (ses paiements ne bougeraient pas). */
async function lotFraisEdit(tok, L, b, W) {
  const root = FS.replace('https://firestore.googleapis.com/v1/', ''), F = (L.frais || []).find(x => x.id === String(b.fid || '')); if (!F) return { error: 'frais introuvable dans ce chargement' };
  if (F.set && !F.pvOld && F.exp) return { error: 'ce frais est déjà compté dans l\'argent remis par le vendeur : il ne se modifie plus ici' };
  const m = Math.round(+b.m || 0); if (!(m > 0)) return { error: 'écrivez le montant' };
  const k = LOT_FR[b.k] ? b.k : 'autre', label = LOT_FR[k] || String(b.label || '').replace(/\s+/g, ' ').trim().slice(0, 40); if (!label) return { error: 'écrivez le nom du frais' };
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(b.d || '')) ? b.d : (F.d || L.day), txt = String(b.txt == null ? F.txt || '' : b.txt).slice(0, 80), low = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if ((L.frais || []).some(x => x.id !== F.id && !x.del && x.k === k && Math.round(+x.m || 0) === m && (k !== 'autre' || low(x.label) === low(label)))) return { error: 'ce frais existe déjà dans ce chargement (' + label + ' ' + fmtF(m) + ' F) : il ne sera pas enregistré deux fois' };
  const writes = [], at = Date.now(), old = { m: Math.round(+F.m || 0), k: F.k, label: F.label, txt: F.txt || '', d: F.d || '' };
  if (F.exp) {
    const e = await fsGet('expenses/' + F.exp, tok).catch(() => null); if (!e) return { error: 'la dépense de ce frais est introuvable' };
    if (fsVal(e.status) === 'annulee') return { error: 'la dépense de ce frais est annulée' };
    const up = { amount: m, date: d, editAt: at, editBy: W.email, editByName: W.name, amountOld: Math.round(+fsVal(e.amount) || 0) };
    if (k !== F.k || low(label) !== low(F.label)) { const C = k === 'autre' ? { cat: 'autres', isNew: false } : await expCatFind(tok, LOT_CAT[k] || label); if (C) { up.cat = C.cat; up.catOld = fsVal(e.cat) || ''; if (C.isNew) writes.push(expCatAdd(root, C.cat)); } }
    const fr = String(L.day || '').split('-').reverse().join('/'); up.note = cutW('Chargement ' + (L.pname || '') + ' → ' + (L.dest || '') + ' du ' + fr + ' : ' + label + (txt && txt !== label ? ' · ' + txt : '') + (F.pv || F.pvOld ? ' · ' + (F.pvOld ? 'payé par nous' : 'payé par le vendeur sur l\'argent des ventes') : ''), 160);
    writes.push(fsUpd(root, 'expenses/' + F.exp, up));
  }
  const nf = Object.assign({}, F, { k, label, m, txt, d, edits: (F.edits || []).concat([Object.assign({ at, by: W.email, byName: W.name }, old)]).slice(-10) });
  writes.push(fsUpd(root, 'cultures/' + L.id, { frais: (L.frais || []).map(x => x.id === F.id ? nf : x) }));
  writes.push(bossDoc(root, 'journal', 'lf' + at.toString(36) + Math.random().toString(36).slice(2, 5), { type: 'depense', text: W.name + ' : frais du chargement ' + lotTxt(L) + ' modifié : ' + (old.label || old.k) + ' ' + fmtF(old.m) + ' F → ' + label + ' ' + fmtF(m) + ' F', by: W.email, byName: W.name }));
  await fsCommitTx(tok, null, writes);
  return { ok: true, m, exp: F.exp || '' };
}
async function lotFrais(env, L, frais, moyen, W) {
  const tok = await saToken(env), root = FS.replace('https://firestore.googleapis.com/v1/', ''), mode = PAY_N[moyen] && moyen !== 'credit' ? moyen : 'especes';
  const writes = [], rows = [], set = {}; let tot = 0, pend = 0;
  for (const f of (Array.isArray(frais) ? frais : []).slice(0, 10)) {
    if (f.settle) {
      const R = (L.frais || []).find(x => x.id === f.settle && x.pend); if (!R) continue;
      const e = await lotExp(tok, root, L, R, mode, W, writes, { d: new Date().toISOString().slice(0, 10), note: 'payé par nous' }); if (!e) continue;
      set[R.id] = Object.assign({}, R, { pend: false, pvOld: R.pv, pv: '', exp: e.id, set: new Date().toISOString().slice(0, 10), setBy: W.email }); tot += Math.round(+R.m || 0); continue;
    }
    const m = Math.round(+f.m || 0); if (!(m > 0)) continue;
    const pv = String(f.pv || ''), k = LOT_FR[f.k] ? f.k : 'autre', d = /^\d{4}-\d{2}-\d{2}$/.test(String(f.d || '')) ? f.d : (L.day || new Date().toISOString().slice(0, 10));
    /* Jamais de doublon (le propriétaire, 18/12/2026 : « pour qu'il n'y ait jamais de doublons ») : le même frais, du même montant, déjà dans ce chargement
       (ou deux fois dans la même demande) est refusé. Un 2e frais pareil mais vrai (2e voyage…) se note en « Autre frais » avec son propre nom. */
    const lab0 = String(f.label || '').replace(/\s+/g, ' ').trim().toLowerCase(), same = x => !x.del && x.k === k && Math.round(+x.m || 0) === m && (k !== 'autre' || String(x.label || '').replace(/\s+/g, ' ').trim().toLowerCase() === lab0);
    if ((L.frais || []).some(same) || rows.some(same)) return { error: 'ce frais est déjà noté dans ce chargement (' + (LOT_FR[k] || f.label || 'frais') + ' ' + fmtF(m) + ' F). Si c\'est un autre frais pareil, notez-le en « Autre frais » avec son propre nom (ex. « Transport 2e voyage »)' };
    if (pv) {
      if (!(L.vend || []).some(V => V.id === pv)) return { error: 'le vendeur qui paie ce frais n\'est pas dans le chargement' };
      rows.push({ id: 'fp' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), k, label: LOT_FR[f.k] || String(f.label || 'Autre frais').replace(/\s+/g, ' ').trim().slice(0, 40), m, txt: String(f.txt || '').slice(0, 80), v: '', pv, pend: true, d, at: Date.now(), by: W.email }); pend += m; continue;
    }
    const e = await lotExp(tok, root, L, f, mode, W, writes); if (!e) continue;
    rows.push({ id: e.id, k, label: e.label, m, txt: String(f.txt || '').slice(0, 80), v: String(f.v || ''), exp: e.id, d: e.d, at: Date.now(), by: W.email }); tot += m;
  }
  const ns = Object.keys(set).length; if (!rows.length && !ns) return { error: 'aucun montant' };
  writes.push(ns ? fsUpd(root, 'cultures/' + L.id, { frais: (L.frais || []).map(x => set[x.id] || x).concat(rows) }) : lotAdd(L.id, 'frais', rows)); await fsCommitTx(tok, null, writes);
  return { ok: true, n: rows.length + ns, total: tot, pend };
}
/* Les frais « à sa charge » d'un vendeur qui peuvent être comptés maintenant : pas plus que ce qu'il doit sur ses factures du chargement (les plus anciens d'abord). */
function lotFp(L, V, owed, fids) {
  const P0 = (L.frais || []).filter(f => f.pend && f.pv === V.id && (!fids || fids.indexOf(f.id) >= 0)).sort((x, y) => String(x.d || '').localeCompare(String(y.d || '')) || (+x.at || 0) - (+y.at || 0));
  /* Frais cochés un par un (fids, le propriétaire, 18/12/2026 : « une fois appuyé sur Enregistrer, ça doit partir ») : tous comptés, même plus que ses ventes notées ;
     le surplus devient une avance payée par ses frais (lotRemise). Sans liste (assistant) : comme avant, seulement ceux qui tiennent dans ce qu'il doit. */
  const P = [], skip = []; let fp = 0; for (const f of P0) { const m = Math.round(+f.m || 0); if (!fids && fp + m > owed) { skip.push(f); continue; } P.push(f); fp += m; }
  return { P, skip, fp };
}
/* « A remis l'argent » (le propriétaire, 18/12/2026) : il remet m F ; ses frais « à sa charge » (payés avec l'argent des ventes) sont notés en même temps.
   Ses factures du chargement sont payées de m + frais (les plus anciennes d'abord). La part des frais est un paiement ET une dépense dans le même compte (Saloum Agro,
   ou le compte de versement de celui qui note) : la caisse reçoit seulement m. fids = les frais à compter (liste précise), sinon tous ceux qui tiennent. */
async function lotRemise(env, L, V, m, mode, W, fids, avOk) {
  const tok = await saToken(env), root = FS.replace('https://firestore.googleapis.com/v1/', ''), md = PAY_N[mode] && ['credit', 'echange', 'cheque'].indexOf(mode) < 0 ? mode : 'especes', day = new Date().toISOString().slice(0, 10);
  m = Math.max(0, Math.round(+m || 0));
  const ids = (L.ventes || []).filter(x => x.v === V.id).map(x => x.id), open = (await bossOpen(env, V.key)).filter(x => ids.indexOf(x.id) >= 0), owed = open.reduce((t, x) => t + x.left, 0);
  const F = lotFp(L, V, owed, fids); if (fids && F.skip.length) return { error: 'les frais à sa charge (' + fmtF(F.fp + F.skip.reduce((t, f) => t + (+f.m || 0), 0)) + ' F) dépassent ce qu\'il doit sur ses factures (' + fmtF(owed) + ' F)' };
  if (!F.P.length && !(m > 0)) return { error: owed ? 'écrivez la somme remise' : V.name + ' ne doit plus rien sur ce chargement' };
  /* Plus que ses ventes notées (le propriétaire, 18/12/2026 : « 100 000 F sans nous dire combien de sacs il a vendu ni combien par sac ») : le reste est une AVANCE,
     un vrai paiement sans facture (l'argent entre dans la caisse tout de suite), gardé dans le chargement ; il paie ses prochaines ventes (lotSell → lotAvUse). */
  const ex = Math.max(0, m - Math.max(0, owed - F.fp)); if (ex && !avOk) return { error: V.name + ' ne doit que ' + fmtF(Math.max(0, owed - F.fp)) + ' F sur ce chargement' + (F.fp ? ' (ses frais de ' + fmtF(F.fp) + ' F déjà retirés)' : '') };
  const ag = F.P.length ? await coAcctOf(tok, null, 'agro') : '', BY = { by: W.email, byName: W.name + (W.via || ' (chargement)') }, writes = [], lab = F.P.map(f => f.label || LOT_FR[f.k] || 'frais').join(', ');
  const rest = open.map(x => ({ id: x.id, no: x.no, left: x.left })), pid = () => 'lp' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const alloc = (amt, x) => { let r = amt; for (const s of rest) { if (r <= 0) break; const part = Math.min(r, s.left); if (!(part > 0)) continue; s.left -= part; r -= part; writes.push(bossDoc(root, 'payments', pid(), Object.assign({ saleId: s.id, saleNo: s.no, clientKey: V.key, clientName: V.name, amount: part, mode: md, act: 'agro', detail: 'Chargement ' + lotTxt(L) }, x, BY))); } return r; };
  /* Frais plus grands que ses ventes notées : le surplus (fx) devient une avance payée par ses frais (paiement et dépense dans le même compte Saloum Agro : la caisse
     ne bouge pas) ; elle paiera ses prochaines ventes comme une avance en argent (lotAvUse). */
  const fx = F.fp ? alloc(F.fp, { acct: ag, fraisV: true, detail: cutW('Frais payés par ' + V.name + ' sur l\'argent des ventes (' + lab + ') · chargement ' + lotTxt(L), 160) }) : 0;
  if (m - ex) alloc(m - ex, {});
  if (fx > 0) { const fxId = pid(); writes.push(bossDoc(root, 'payments', fxId, Object.assign({ clientKey: V.key, clientName: V.name, amount: fx, mode: md, act: 'agro', acct: ag, fraisV: true, lot: L.id, avance: true, detail: cutW('Avance : frais payés par ' + V.name + ' (' + lab + '), plus que ses ventes notées · chargement ' + lotTxt(L), 160) }, BY))); writes.push(lotAdd(L.id, 'avances', [{ id: fxId, v: V.id, m: fx, used: 0, mode: md, frais: true, d: day, at: Date.now() }])); }
  let avId = ''; if (ex) { avId = pid(); writes.push(bossDoc(root, 'payments', avId, Object.assign({ clientKey: V.key, clientName: V.name, amount: ex, mode: md, act: 'agro', lot: L.id, avance: true, detail: 'Avance sur le chargement ' + lotTxt(L) + ' (ventes pas encore dites)' }, BY))); writes.push(lotAdd(L.id, 'avances', [{ id: avId, v: V.id, m: ex, used: 0, mode: md, d: day, at: Date.now(), by: W.email }])); }
  const set = {}; for (const f of F.P) { const e = await lotExp(tok, root, L, f, md, W, writes, { acct: ag, d: day, note: 'payé par ' + V.name + ' sur l\'argent des ventes' }); if (!e) return { error: 'catégorie du frais introuvable' }; set[f.id] = Object.assign({}, f, { pend: false, exp: e.id, set: day, setBy: W.email }); }
  if (F.P.length) writes.push(fsUpd(root, 'cultures/' + L.id, { frais: (L.frais || []).map(x => set[x.id] || x) }));
  writes.push(bossDoc(root, 'journal', 'lot' + pid(), Object.assign({ type: 'paiement', text: W.name + (W.via || ' (chargement)') + ' : ' + (m ? 'argent remis par ' + V.name + ' : ' + fmtF(m) + ' F en ' + (PAY_N[md] || md) + (ex ? ' (dont avance ' + fmtF(ex) + ' F, ventes pas encore dites)' : '') + (F.fp ? ' + ' : '') : 'pour ' + V.name + ' : ') + (F.fp ? 'frais à sa charge ' + fmtF(F.fp) + ' F (' + lab + ')' : '') + ' (chargement ' + lotTxt(L) + ')' }, BY)));
  await fsCommitTx(tok, null, writes);
  return { ok: true, m, fp: F.fp, lab, av: ex + fx,left: Math.max(0, owed - F.fp - m), skip: F.skip.reduce((t, f) => t + (+f.m || 0), 0) };
}
/* L'avance d'un vendeur paie sa nouvelle facture : un paiement sur la facture (+) et un paiement « avance utilisée » sans facture (−), dans le même compte et au même moment :
   la caisse ne bouge pas (l'argent y est déjà entré avec l'avance), la facture est payée, et l'avance baisse dans le chargement. */
async function lotAvUse(tok, root, L, V, sid, sno, tot, W) {
  const av = (L.avances || []).filter(x => x.v === V.id && (+x.m || 0) - (+x.used || 0) > 0); if (!av.length || !(tot > 0)) return 0;
  const ag = await coAcctOf(tok, null, 'agro'), BY = { by: W.email, byName: W.name + (W.via || ' (chargement)') }, writes = [], used = {}, pid = () => 'la' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); let r = Math.round(tot), done = 0;
  for (const x of av) { if (r <= 0) break; const part = Math.min(r, Math.round((+x.m || 0) - (+x.used || 0))); if (!(part > 0)) continue; r -= part; done += part; used[x.id] = part;
    const d = String(x.d || '').split('-').reverse().join('/');
    writes.push(bossDoc(root, 'payments', pid(), Object.assign({ saleId: sid, saleNo: sno, clientKey: V.key, clientName: V.name, amount: part, mode: x.mode || 'especes', act: 'agro', acct: ag, lot: L.id, fromAv: x.id, detail: 'Payé avec l\'avance remise le ' + d + ' · chargement ' + lotTxt(L) }, BY)));
    writes.push(bossDoc(root, 'payments', pid(), Object.assign({ clientKey: V.key, clientName: V.name, amount: -part, mode: x.mode || 'especes', act: 'agro', acct: ag, lot: L.id, avUse: x.id, detail: 'Avance du ' + d + ' utilisée pour la facture ' + sno + ' · chargement ' + lotTxt(L) }, BY))); }
  if (!done) return 0;
  writes.push(fsUpd(root, 'cultures/' + L.id, { avances: (L.avances || []).map(x => used[x.id] ? Object.assign({}, x, { used: Math.round((+x.used || 0) + used[x.id]) }) : x) }));
  await fsCommitTx(tok, null, writes); return done;
}
/* Retrouver un chargement en cours d'après le message (produit, destination, vendeur) ; et un vendeur dans un chargement. */
async function lotFind(tok, txt, vend) {
  const all = (await fsQuery(tok, 'cultures', ['kind', 'status', 'pname', 'dest', 'day', 'q', 'vend', 'at'], ['kind', 'lot']).catch(() => [])).filter(L => L.status !== 'fini');
  const w = aiNorm(txt).split(' ').filter(x => x.length >= 3), vn = aiNorm(vend || '');
  const sc = L => w.reduce((t, x) => t + (aiNorm(L.pname).indexOf(x) >= 0 ? 3 : 0) + (aiNorm(L.dest).indexOf(x) >= 0 ? 3 : 0), 0) + (vn && (L.vend || []).some(V => aiNorm(V.name).indexOf(vn) >= 0 || vn.indexOf(aiNorm(V.name)) >= 0) ? 2 : 0);
  const l = all.map(L => ({ L, s: sc(L) })).sort((x, y) => y.s - x.s || (+y.L.at || 0) - (+x.L.at || 0));
  if (!l.length) return { list: [] };
  if (l.length === 1 || l[0].s > l[1].s) return { one: l[0].L, list: all };
  return { many: l.filter(x => x.s === l[0].s).map(x => x.L), list: all };
}
function lotVend(L, name) { const n = aiNorm(name); if (!n) return null; const V = L.vend || []; return V.find(v => aiNorm(v.name) === n) || V.find(v => aiNorm(v.name).indexOf(n) >= 0 || n.indexOf(aiNorm(v.name)) >= 0) || V.find(v => aiNorm(v.name).split(' ')[0] === n.split(' ')[0]) || null; }
const lotTxt = L => (L.pname || 'produit') + ' → ' + (L.dest || '?') + ' du ' + String(L.day || '').split('-').reverse().join('/');
async function bossOrder2(env, name, a, one, who) {
  const tok = await saToken(env), today = new Date().toISOString().slice(0, 10);
  /* Présent / Absent / Annulé (demande du propriétaire, 19/12/2026 : « l'assistant doit toujours être à jour par rapport à la dernière version », v926) : comme les touches d'Atelier › Rendez-vous. */
  if (name === 'presence_rendez_vous') {
    const st = { present: 'arrive', absent: 'absent', annule: 'annule' }[a.etat]; if (!st) return { erreur: 'etat : present, absent ou annule' };
    const jour = /^\d{4}-\d{2}-\d{2}$/.test(String(a.jour || '')) ? a.jour : today, jd = aiDay(Date.parse(jour + 'T12:00:00Z'));
    if (st === 'absent' && jour > today) return { impossible: 'le rendez-vous est ' + jd + ' : on ne peut pas encore le dire absent. S\'il a prévenu qu\'il ne viendra pas : etat annule (ou changer la date dans Atelier › Rendez-vous › Modifier).' };
    const [day, veh] = await Promise.all([fsQuery(tok, 'appointments', ['date', 'time', 'status', 'clientName', 'phone', 'clientKey', 'plate', 'vehicle', 'items', 'motif', 'repairId'], ['date', jour]).catch(() => []), fsQuery(tok, 'vehicles', ['plate', 'vin', 'brand', 'model', 'clientKey']).catch(() => [])]);
    let hits = rdvMatch(day, a.client, veh);
    if (!hits.length) { const f = bossFind(await bossClients(env), a.client); if (f.l.length) { const ks = {}; f.l.forEach(c => { ks[c.id] = 1; (c.also || []).forEach(k => { ks[k] = 1; }); }); hits = day.filter(x => ks[x.clientKey]); } }
    const lab = x => (x.clientName || 'client') + (x.time ? ' à ' + x.time : '') + (x.plate ? ' (' + x.plate + ')' : '');
    if (!hits.length) return { impossible: 'aucun rendez-vous de « ' + String(a.client || '').slice(0, 40) + ' » ' + jd + '.' + (day.length ? ' Rendez-vous ce jour-là : ' + day.slice(0, 10).map(x => lab(x) + ' : ' + RDV_ET(x, today)).join(' ; ') + '.' : ' Aucun rendez-vous ce jour-là.') };
    const want = st === 'arrive' ? ['prevu', 'absent'] : ['prevu'], ok = hits.filter(x => want.indexOf(x.status) >= 0);
    if (!ok.length) return { impossible: 'le rendez-vous de ' + lab(hits[0]) + ' ' + jd + ' est déjà « ' + RDV_ET(hits[0], today) + ' »' + (st === 'absent' && hits[0].status === 'arrive' ? ' : il est venu' : '') + '.' };
    if (ok.length > 1) return { erreur: 'plusieurs rendez-vous ' + jd + ' : ' + ok.map(lab).join(' ; ') + '. Demande lequel (l\'heure ou la plaque).' };
    const x = ok[0], why = String(a.raison || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    const et = st === 'arrive' ? (x.status === 'absent' ? '✅ Présent (il est venu finalement ; il était noté absent)' : '✅ Présent') : st === 'absent' ? '❌ Absent : il n\'est pas venu ; le rendez-vous reste dans l\'historique' : '🚫 Annulé : le client a prévenu qu\'il ne viendra pas' + (why ? ' (' + why + ')' : '');
    return { kind: 'rdvmark', title: (st === 'arrive' ? 'Présent' : st === 'absent' ? 'Absent' : 'Rendez-vous annulé') + ' · ' + (x.clientName || 'client'), preview: 'Rendez-vous de ' + (x.clientName || 'client') + ' · ' + jd + (x.time ? ' à ' + x.time : '') + (x.plate || x.vehicle ? '\nVéhicule : ' + [x.plate, x.vehicle].filter(Boolean).join(' ') : '') + ((x.items || []).length || x.motif ? '\nPour : ' + String((x.items || []).join(', ') || x.motif).slice(0, 120) : '') + '\n' + et + (st === 'arrive' && x.repairId ? '\nSa réparation en attente reprend : le véhicule est revenu.' : ''), ok: st === 'arrive' ? 'le noter présent' : st === 'absent' ? 'le noter absent' : 'annuler ce rendez-vous', payload: { id: x.id, st, prev: x.status, why, name: x.clientName || '', date: jour, time: x.time || '', plate: x.plate || '', repairId: x.repairId || '' } };
  }
  if (name === 'chargement_agro') {
    const isDay = j => /^\d{4}-\d{2}-\d{2}$/.test(String(j || '')), act = String(a.action || ''), unit = (L, n) => { const u = L.unit || 'unité'; return n > 1 && u !== 'kg' && !/s$/.test(u) ? u + 's' : u; };
    if (act === 'etat') {
      const all = (await fsQuery(tok, 'cultures', ['kind', 'status', 'pname', 'dest', 'day', 'q', 'unit', 'vend', 'ventes', 'pertes', 'frais', 'avances'], ['kind', 'lot']).catch(() => [])).filter(L => L.status !== 'fini');
      const pay = {}; (await fsQuery(tok, 'payments', ['saleId', 'amount', 'act'], ['act', 'agro']).catch(() => [])).forEach(x => { if (x.saleId) pay[x.saleId] = (pay[x.saleId] || 0) + (+x.amount || 0); });
      return { fait: true, chargements_en_cours: all.slice(0, 12).map(L => { const sold = (L.ventes || []).reduce((t, x) => t + (+x.q || 0), 0), gross = (L.ventes || []).reduce((t, x) => t + (+x.gross || 0), 0), com = (L.ventes || []).reduce((t, x) => t + (+x.com || 0), 0), fr = (L.frais || []).filter(f => f.k !== 'commission').reduce((t, f) => t + (+f.m || 0), 0);
        return { chargement: lotTxt(L), envoyes: L.q + ' ' + unit(L, L.q), vendus: sold, ventes: fmtF(gross) + ' F', frais: fmtF(fr) + ' F', benefice_a_ce_jour: fmtF(gross - com - fr) + ' F', vendeurs: (L.vend || []).map(V => { const vs = (L.ventes || []).filter(x => x.v === V.id), q = vs.reduce((t, x) => t + (+x.q || 0), 0), lost = (L.pertes || []).filter(x => x.v === V.id).reduce((t, x) => t + (+x.q || 0), 0), due = vs.reduce((t, x) => t + Math.max(0, (+x.total || 0) - (pay[x.id] || 0)), 0), fp = (L.frais || []).filter(f => f.pend && f.pv === V.id).reduce((t, f) => t + (+f.m || 0), 0); return Object.assign({ nom: V.name, recu: V.q, vendu: q, il_lui_reste: r3((+V.q || 0) - q - lost), doit: fmtF(Math.max(0, due - fp)) + ' F' }, fp ? { frais_a_sa_charge: fmtF(fp) + ' F (déjà retirés de ce qu\'il doit)' } : {}, fp > due ? { on_lui_doit: fmtF(fp - due) + ' F (frais payés de sa poche)' } : {}, (L.avances || []).some(x => x.v === V.id && (+x.m || 0) > (+x.used || 0)) ? { avance_pas_encore_utilisee: fmtF((L.avances || []).filter(x => x.v === V.id).reduce((t, x) => t + Math.max(0, (+x.m || 0) - (+x.used || 0)), 0)) + ' F (argent remis avant de dire ses ventes)' } : {}); }) }; }), note: 'les factures annulées et les dépenses annulées sont comptées exactement sur la page Produits › Chargements' };
    }
    if (act === 'nouveau') {
      const all = await prodAll(env), ag = all.filter(p => !p.mergedInto && (p.own || isAgroCat(p.cat))); let hits = prodFind(ag, a.produit || ''); if (!hits.length) hits = prodNear(ag, a.produit || '');
      if (!hits.length) return { impossible: 'aucun produit agro « ' + (a.produit || '') + ' » ; produits : ' + ag.slice(0, 12).map(p => p.name).join(', ') };
      if (hits.length > 1 && !hits.every(h => h.id === hits[0].id)) return { erreur: 'plusieurs produits : ' + hits.slice(0, 6).map(h => h.name).join(' ; ') + '. Demande lequel.' };
      const P = hits[0], q = r3(+a.quantite || 0), dest = String(a.destination || '').replace(/\s+/g, ' ').trim().slice(0, 60), day = isDay(a.jour) ? a.jour : today;
      if (!(q > 0)) return { erreur: 'il manque la quantité envoyée' }; if (!dest) return { erreur: 'il manque la destination' };
      const old = (await fsQuery(tok, 'cultures', ['kind', 'pid', 'fr', 'vend', 'at'], ['kind', 'lot']).catch(() => [])).sort((x, y) => (+y.at || 0) - (+x.at || 0)), last = old.find(L => L.pid === P.id) || old[0] || {};
      const L0 = { unit: P.unit || '' }, fr = {}, frais = [];
      for (const f of (Array.isArray(a.frais) ? a.frais : []).slice(0, 8)) { const m = Math.round(+f.montant || 0); if (!(m > 0)) continue; const k = LOT_FR[f.type] ? f.type : 'autre', np = k === 'recolteurs' ? Math.round(+f.personnes || 0) : 0; if (k === 'recolteurs' && f.par_unite && !np) return { erreur: 'le transport des ouvriers se compte par personne ou en tout, pas par sac : donnez le nombre de personnes et le prix par personne, ou le montant en tout' }; const pu = !!f.par_unite && k !== 'recolteurs'; fr[k] = np ? { m, u: 'p', n: np } : { m, u: pu ? 'u' : 't' }; frais.push({ k, label: k === 'autre' ? String(f.nom || 'Autre frais') : '', m: np ? m * np : pu ? Math.round(m * q) : m, txt: (np ? np + (np > 1 ? ' personnes' : ' personne') + ' × ' + fmtF(m) + ' F' : pu ? q + ' ' + unit(L0, q) + ' × ' + fmtF(m) + ' F' : 'en tout'), d: day, pp: String(f.paye_par || '').trim() }); }
      const known = {}; old.forEach(L => (L.vend || []).forEach(V => { const k = aiNorm(V.name); if (!known[k]) known[k] = V; }));
      const vend = []; let vq = 0;
      for (const v of (Array.isArray(a.vendeurs) ? a.vendeurs : []).slice(0, 10)) {
        const nm = String(v.nom || '').replace(/\s+/g, ' ').trim().slice(0, 60); if (!nm) continue; const K = known[aiNorm(nm)] || {};
        let tel = String(v.telephone || K.tel || '').trim(); if (!tel) { const f = bossFind(await bossClients(env), nm); if (f.exact && f.l.length === 1 && f.l[0].tel) tel = f.l[0].tel; }
        if (keyOfPhone(tel).length < 11) return { erreur: 'il faut le numéro de téléphone de ' + nm + ' (il sert à suivre ce qu\'il doit)' };
        const vqi = r3(+v.quantite || 0); vq += vqi;
        vend.push({ id: 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: nm, tel, key: keyOfPhone(tel), q: vqi, com: Math.round(v.commission != null ? +v.commission : (K.com != null ? +K.com : ((last.vend || [])[0] || {}).com != null ? +last.vend[0].com : 1000)) || 0, garde: v.garde_commission === false ? false : (v.garde_commission === true ? true : K.garde !== false), at: Date.now() });
      }
      if (vq > q + 1e-6) return { erreur: 'les vendeurs reçoivent ' + vq + ', plus que les ' + q + ' du chargement' };
      for (const f of frais) { if (f.pp) { const V = lotVend({ vend }, f.pp); if (!V) return { erreur: 'le frais ' + (LOT_FR[f.k] || f.label) + ' est payé par « ' + f.pp + ' », qui n\'est pas parmi les vendeurs de ce chargement' }; f.pv = V.id; f.pvn = V.name; } delete f.pp; }
      const cu = await cultFind(tok, P.name).catch(() => ({})), C = cu && cu.one ? cu.one : null, mode = PAY_N[a.moyen] && a.moyen !== 'credit' && a.moyen !== 'cheque' ? a.moyen : 'especes', ft = frais.reduce((t, f) => t + f.m, 0);
      return { kind: 'lot', title: 'Chargement ' + P.name + ' → ' + dest, preview: 'Nouveau chargement : ' + q + ' ' + unit(L0, q) + ' de ' + P.name + ' → ' + dest + ' (' + String(day).split('-').reverse().join('/') + ')' + (C ? '\nCulture : ' + cultLabel(C) : '') +
        (frais.length ? '\nFrais :\n' + frais.map(f => '- ' + (LOT_FR[f.k] || f.label) + ' : ' + f.txt + ' = ' + fmtF(f.m) + ' F' + (f.pv ? ' (payé par ' + f.pvn + ' avec l\'argent des ventes)' : ' (payé par nous en ' + PAY_N[mode] + ', noté dans Dépenses)')).join('\n') + '\nTotal des frais : ' + fmtF(ft) + ' F' : '\nFrais : aucun pour le moment') +
        (vend.length ? '\nVendeurs :\n' + vend.map(V => '- ' + V.name + ' (' + V.tel + ') : ' + V.q + ' ' + unit(L0, V.q) + ', commission ' + fmtF(V.com) + ' F par ' + unit(L0, 1) + (V.garde ? ' (il la garde)' : ' (payée à part)')).join('\n') + (q - vq > 0 ? '\nPas encore donnés : ' + r3(q - vq) : '') : '\nVendeurs : à ajouter ensuite'),
        ok: 'enregistrer ce chargement', payload: { action: 'nouveau', doc: Object.assign({ kind: 'lot', status: 'cours', pid: P.id, pname: String(P.name).slice(0, 120), unit: P.unit || '', q, day, dest, fr, vend, ventes: [], pertes: [], frais: [] }, P.sacKg ? { sacKg: +P.sacKg } : {}, C ? { culture: C.id, cultureName: cultLabel(C) } : {}), frais, mode } };
    }
    const F = await lotFind(tok, [a.chargement, a.produit, a.destination].filter(Boolean).join(' '), a.vendeur);
    if (!F.one) return F.many ? { erreur: 'plusieurs chargements en cours : ' + F.many.map(lotTxt).join(' ; ') + '. Demande lequel (produit et destination).' } : { impossible: 'aucun chargement en cours' + (F.list.length ? '' : ' : il faut d\'abord en créer un (action nouveau)') };
    const L = await lotGet(tok, F.one.id); if (!L) return { impossible: 'chargement introuvable' };
    if (act === 'frais') {
      const fl = []; for (const f of (Array.isArray(a.frais) ? a.frais : []).slice(0, 8)) { const m = Math.round(+f.montant || 0); if (!(m > 0)) continue; const k = LOT_FR[f.type] ? f.type : 'autre', V = String(f.paye_par || '').trim() ? lotVend(L, f.paye_par) : null; if (String(f.paye_par || '').trim() && !V) return { erreur: '« ' + f.paye_par + ' » n\'est pas un vendeur de ce chargement : ' + (L.vend || []).map(v => v.name).join(', ') }; const np = k === 'recolteurs' ? Math.round(+f.personnes || 0) : 0; if (k === 'recolteurs' && f.par_unite && !np) return { erreur: 'le transport des ouvriers se compte par personne ou en tout, pas par sac : donnez le nombre de personnes et le prix par personne, ou le montant en tout' }; const pu = !!f.par_unite && k !== 'recolteurs'; fl.push(Object.assign({ k, label: k === 'autre' ? String(f.nom || 'Autre frais') : '', m: np ? m * np : pu ? Math.round(m * (+L.q || 0)) : m, txt: (np ? np + (np > 1 ? ' personnes' : ' personne') + ' × ' + fmtF(m) + ' F' : pu ? L.q + ' ' + unit(L, L.q) + ' × ' + fmtF(m) + ' F' : 'en tout'), d: isDay(a.jour) ? a.jour : today }, V ? { pv: V.id, pvn: V.name } : {})); }
      if (!fl.length) return { erreur: 'il manque le montant du frais' }; const mode = PAY_N[a.moyen] && a.moyen !== 'credit' && a.moyen !== 'cheque' ? a.moyen : 'especes';
      return { kind: 'lot', title: 'Frais du chargement ' + lotTxt(L), preview: 'Chargement ' + lotTxt(L) + '\nFrais :\n' + fl.map(f => '- ' + (LOT_FR[f.k] || f.label) + ' : ' + f.txt + ' = ' + fmtF(f.m) + ' F' + (f.pv ? ' (payé par ' + f.pvn + ' avec l\'argent des ventes : compté quand il remet l\'argent)' : ' (payé par nous en ' + PAY_N[mode] + ', noté dans Dépenses)')).join('\n'), ok: 'noter ces frais', payload: { action: 'frais', lot: L.id, frais: fl, mode } };
    }
    if (act === 'vendeur') {
      const g = (L.vend || []).reduce((t, x) => t + (+x.q || 0), 0), rest = r3((+L.q || 0) - g), out = [];
      for (const v of (Array.isArray(a.vendeurs) ? a.vendeurs : [{ nom: a.vendeur, quantite: a.quantite }]).slice(0, 6)) {
        const nm = String(v.nom || '').replace(/\s+/g, ' ').trim(); if (!nm) continue; const V0 = lotVend(L, nm), q = r3(+v.quantite || 0); if (!(q > 0)) return { erreur: 'il manque la quantité pour ' + nm };
        if (V0) { out.push({ id: V0.id, name: V0.name, q, add: true }); continue; }
        let tel = String(v.telephone || '').trim(); if (!tel) { const f = bossFind(await bossClients(env), nm); if (f.exact && f.l.length === 1 && f.l[0].tel) tel = f.l[0].tel; }
        if (keyOfPhone(tel).length < 11) return { erreur: 'il faut le numéro de téléphone de ' + nm };
        out.push({ id: 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: nm.slice(0, 60), tel, key: keyOfPhone(tel), q, com: Math.round(v.commission != null ? +v.commission : ((L.vend || [])[0] || {}).com != null ? +L.vend[0].com : 1000) || 0, garde: v.garde_commission !== false, at: Date.now() });
      }
      const tq = out.reduce((t, x) => t + x.q, 0); if (!out.length) return { erreur: 'il manque le vendeur' }; if (tq > rest + 1e-6) return { erreur: 'il ne reste que ' + rest + ' à donner dans ce chargement' };
      return { kind: 'lot', title: 'Vendeurs du chargement ' + lotTxt(L), preview: 'Chargement ' + lotTxt(L) + '\n' + out.map(V => '- ' + V.name + (V.add ? ' reçoit encore ' : (V.tel ? ' (' + V.tel + ')' : '') + ' reçoit ') + V.q + ' ' + unit(L, V.q) + (V.add ? '' : ', commission ' + fmtF(V.com) + ' F' + (V.garde ? ' (il la garde)' : ' (payée à part)'))).join('\n') + '\nPas encore donnés ensuite : ' + r3(rest - tq), ok: 'enregistrer', payload: { action: 'vendeur', lot: L.id, out } };
    }
    const V = lotVend(L, a.vendeur || ''); if (!V) return { erreur: 'quel vendeur ? Dans ce chargement : ' + (L.vend || []).map(v => v.name).join(', ') };
    const left = await lotLeft(tok, L, V);
    if (act === 'vendu') {
      const lines = (Array.isArray(a.lignes) ? a.lignes : []).map(l => ({ q: r3(+l.quantite || 0), px: Math.round(+l.prix || 0) })).filter(l => l.q > 0 && l.px > 0); if (!lines.length) return { erreur: 'il faut la quantité et le prix de chaque ligne' };
      const sold = r3(lines.reduce((t, l) => t + l.q, 0)); if (sold > left + 1e-6) return { impossible: 'il ne reste que ' + left + ' ' + unit(L, left) + ' chez ' + V.name };
      const gross = lines.reduce((t, l) => t + Math.round(l.q * l.px), 0), com = Math.round(sold * (+V.com || 0)), net = V.garde === false ? gross : gross - Math.min(gross, com);
      return { kind: 'lot', title: 'Vente de ' + V.name, preview: 'Chargement ' + lotTxt(L) + '\n' + V.name + ' a vendu : ' + lines.map(l => l.q + ' × ' + fmtF(l.px) + ' F').join(' + ') + ' = ' + fmtF(gross) + ' F\nSa commission : ' + fmtF(com) + ' F' + (V.garde === false ? ' (payée à part)' : ' (il la garde)') + '\nFacture Saloum Agro à crédit à son nom : ' + fmtF(net) + ' F (il doit vous remettre cet argent)\nIl lui restera ' + r3(left - sold) + ' ' + unit(L, left - sold) + '.', ok: 'enregistrer la vente', payload: { action: 'vendu', lot: L.id, v: V.id, lignes: lines } };
    }
    if (act === 'argent') {
      const ids = (L.ventes || []).filter(x => x.v === V.id).map(x => x.id), open = (await bossOpen(env, V.key)).filter(x => ids.indexOf(x.id) >= 0), due = open.reduce((t, x) => t + x.left, 0), m = Math.max(0, Math.round(+a.montant || 0)), FP = lotFp(L, V, due, null);
      if (!(m > 0) && !FP.fp) return { erreur: 'il manque la somme remise' };
      const mode = PAY_N[a.moyen] && ['credit', 'echange', 'cheque'].indexOf(a.moyen) < 0 ? a.moyen : 'especes', ex = Math.max(0, m - Math.max(0, due - FP.fp));
      return { kind: 'lot', title: 'Argent remis par ' + V.name, preview: 'Chargement ' + lotTxt(L) + '\n' + V.name + ' remet ' + fmtF(m) + ' F en ' + PAY_N[mode] + (FP.fp ? '\nFrais à sa charge, payés avec l\'argent des ventes : ' + FP.P.map(f => (f.label || LOT_FR[f.k]) + ' ' + fmtF(f.m) + ' F').join(', ') + ' = ' + fmtF(FP.fp) + ' F (notés dans Dépenses en même temps)' : '') + (FP.skip.length ? '\n⚠️ Frais pas encore comptés (il ne doit pas assez) : ' + FP.skip.map(f => (f.label || LOT_FR[f.k]) + ' ' + fmtF(f.m) + ' F').join(', ') : '') + (ex ? '\nAvance : ' + fmtF(ex) + ' F (plus que ses ventes notées : gardée dans le chargement, elle paiera ses prochaines ventes)' : '') + '\nIl devait ' + fmtF(due) + ' F ; il devra encore ' + fmtF(Math.max(0, due - FP.fp - m)) + ' F.', ok: 'enregistrer le paiement', payload: { action: 'argent', lot: L.id, v: V.id, m, mode, fids: FP.P.map(f => f.id) } };
    }
    if (act === 'perdu') {
      const q = r3(+a.quantite || 0); if (!(q > 0)) return { erreur: 'il manque la quantité' }; if (q > left + 1e-6) return { impossible: 'il ne reste que ' + left + ' chez ' + V.name };
      return { kind: 'lot', title: (a.revenu ? 'Revenus' : 'Perdus') + ' · ' + V.name, preview: 'Chargement ' + lotTxt(L) + '\n' + q + ' ' + unit(L, q) + (a.revenu ? ' revenus chez nous' : ' perdus ou abîmés') + ' (' + V.name + ')' + '\nIl lui restera ' + r3(left - q) + ' ' + unit(L, left - q) + '.', ok: 'enregistrer', payload: { action: 'perdu', lot: L.id, v: V.id, q, k: a.revenu ? 'retour' : 'perte' } };
    }
    return { erreur: 'action inconnue : nouveau, vendeur, vendu, argent, perdu, frais ou etat' };
  }
  /* ===== Catégories et corrections de dépenses (17/12/2026 : Elhadji demandait la catégorie « Dépenses récolte » pour 3 dépenses ; l'assistant n'avait pas d'outil et a répondu « je ne peux pas » pendant une demi-heure) ===== */
  if (name === 'nouvelle_categorie_depense') {
    const F = await expCatFind(tok, a.nom); if (!F) return { erreur: 'il manque le nom de la catégorie' };
    if (!F.isNew) return { fait: true, info: 'la catégorie « ' + F.label + ' » existe déjà : on peut l\'utiliser tout de suite (noter_depense, modifier_depense)' };
    return { kind: 'expcat', title: 'Nouvelle catégorie : ' + F.label, preview: '🆕 Nouvelle catégorie de dépense : « ' + F.label + ' »\nElle sera dans la liste des catégories, pour tout le monde (logiciel et WhatsApp).', ok: 'ajouter cette catégorie', payload: { cat: F.cat } };
  }
  if (name === 'modifier_depense') {
    const jour = /^\d{4}-\d{2}-\d{2}$/.test(String(a.jour || '')) ? a.jour : today, mts = (Array.isArray(a.montants) ? a.montants : [a.montants]).map(x => Math.round(+String(x).replace(/[^\d.]/g, '') || 0)).filter(x => x > 0).slice(0, 20);
    if (!mts.length) return { erreur: 'dis quelles dépenses corriger : leurs montants (et leur jour s\'il ne s\'agit pas d\'aujourd\'hui)' };
    const mine = x => !who || who.full || x.by === who.email || x.act === 'agro'; /* le responsable agro : ses dépenses et celles de Saloum Agro, comme « Annuler » dans le logiciel */
    const L = (await fsQuery(tok, 'expenses', ['amount', 'cat', 'act', 'note', 'date', 'by', 'byName', 'status', 'supplier'], ['date', jour]).catch(() => [])).filter(x => x.status !== 'annulee');
    const pick = [], miss = [];
    for (const m of mts) { const c = L.filter(x => Math.round(+x.amount || 0) === m && mine(x) && pick.indexOf(x) < 0).sort((x, y) => (who && y.by === who.email ? 1 : 0) - (who && x.by === who.email ? 1 : 0)); if (c[0]) pick.push(c[0]); else miss.push(m); }
    const CL = x => EXP_CAT[x] || x || '?';
    if (!pick.length) return { erreur: 'aucune dépense de ' + mts.map(fmtF).join(' F, ') + ' F le ' + jour + (who && !who.full ? ' parmi les siennes et celles de Saloum Agro' : '') + '. Dépenses de ce jour : ' + (L.filter(mine).map(x => fmtF(+x.amount || 0) + ' F (' + CL(x.cat) + (x.note ? ', ' + String(x.note).slice(0, 40) : '') + ')').join(' ; ') || 'aucune') + '. Demande-lui le bon jour ou les bons montants.' };
    let F = null; if (a.categorie) { F = await expCatFind(tok, a.categorie); if (!F) return { erreur: 'nom de catégorie vide' }; }
    const ACT = { auto: 'Saloum Automobile', suns: 'Saloum Univers Services Groupe', agro: 'Saloum Agro', commun: 'Commun (toutes)' }; let act = ACT[a.activite] ? a.activite : ''; if (act && who && !who.full && act !== 'agro') act = ''; /* l'agro reste dans Saloum Agro */
    const note = pick.length === 1 && a.detail ? String(a.detail).slice(0, 160) : '';
    /* Relier à une culture du Suivi des cultures (18/12/2026) : la dépense passe Saloum Agro et compte dans cette culture. */
    let cu = null; if (a.culture) { const R = await cultFind(tok, a.culture); if (R.one) cu = R.one; else return { erreur: (R.many ? 'plusieurs cultures vont : ' + R.many.map(cultLabel).join(' ; ') : 'aucune culture en cours ne s\'appelle « ' + a.culture + ' »') + '. Cultures en cours : ' + (R.list.map(cultLabel).join(' ; ') || 'aucune') + '. Demande laquelle.' }; }
    if (cu) act = 'agro';
    if (!F && !act && !note && !cu) return { erreur: 'dis ce qu\'il faut changer : la catégorie, l\'activité, le détail ou la culture' };
    const lines = pick.map(x => '• ' + fmtF(+x.amount || 0) + ' F' + (x.note ? ' (' + String(x.note).slice(0, 50) + ')' : '') + (F ? ' : ' + CL(x.cat) + ' → ' + F.label : '') + (act && act !== x.act ? ' · ' + (ACT[x.act] || x.act || '?') + ' → ' + ACT[act] : '') + (note ? ' · détail : ' + note : '') + (cu ? ' · 🌱 culture : ' + cultLabel(cu) : ''));
    return { kind: 'expedit', title: 'Corriger ' + pick.length + ' dépense' + (pick.length > 1 ? 's' : ''), preview: 'Corriger ' + pick.length + ' dépense' + (pick.length > 1 ? 's' : '') + ' du ' + aiDay(Date.parse(jour + 'T12:00:00Z')) + ' :\n' + lines.join('\n') + (F && F.isNew ? '\n🆕 Nouvelle catégorie « ' + F.label + ' » : elle sera ajoutée à la liste.' : '') + (cu ? '\nElles compteront dans les dépenses de cette culture (Suivi des cultures).' : '') + (miss.length ? '\n⚠️ Pas trouvée(s) ce jour-là : ' + miss.map(fmtF).join(' F, ') + ' F.' : '') + '\nLe montant, le jour et le compte ne changent pas.', ok: 'corriger ces dépenses', payload: Object.assign({ items: pick.map(x => ({ id: x.id, cat: x.cat || '', act: x.act || '', amount: +x.amount || 0 })), cat: F ? F.cat : '', newCat: !!(F && F.isNew), act, note }, cu ? { culture: cu.id, cultureName: cultLabel(cu) } : {}) };
  }
  /* ===== Atelier par WhatsApp (07/12/2026) : préparer ; c'est fait après le « oui ». ===== */
  if (['ouvrir_reparation', 'travaux_reparation', 'intervenants_reparation', 'facturer_reparation', 'bon_de_sortie'].indexOf(name) >= 0) {
    const K = await repConf(tok);
    if (name === 'ouvrir_reparation') {
      let cl = null; if (a.id) { const c = await one(a.id); if (c) cl = { name: c.name, phone: c.tel ? '+' + c.tel : '', key: c.tel || '' }; }
      if (!cl) { const k = keyOfPhone(a.telephone || ''); cl = { name: String(a.nom || '').trim().slice(0, 80), phone: String(a.telephone || '').trim().slice(0, 25), key: /^\d{11,15}$/.test(k) ? k : '' }; }
      if (String(cl.name || '').length < 2) return { erreur: 'il manque le client : cherche-le avec chercher_client, ou donne son nom et son numéro' };
      if (!cl.key) return { erreur: 'il faut le numéro du client (on travaille par téléphone et WhatsApp)' };
      const plate = String(a.plaque || '').toUpperCase().trim().slice(0, 15), pk = plate.replace(/[^A-Z0-9]/g, ''); if (pk.length < 4) return { erreur: 'il manque la plaque du véhicule' };
      const open = (await fsQuery(tok, 'repairs', ['no', 'plate', 'status', 'exit'])).find(r => String(r.plate || '').toUpperCase().replace(/[^A-Z0-9]/g, '') === pk && ['annulee'].indexOf(r.status) < 0 && !r.exit && r.status !== 'facturee');
      if (open) return { impossible: 'ce véhicule est déjà à l\'atelier : réparation ' + open.no + '. Utilise ce numéro.' };
      const vinIn = String(a.vin || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (vinIn && (vinIn.length < 7 || vinIn.length > 17)) return { erreur: 'le VIN (numéro de châssis) doit avoir de 7 à 17 lettres ou chiffres : redemande-le' };
      let veh = null; try { veh = await fsGet('vehicles/' + pk, tok); } catch (e) {}
      const vv = k => veh ? fsVal(veh[k]) : '', brand = String(a.marque || vv('brand') || '').slice(0, 30), model = String(a.modele || vv('model') || '').slice(0, 60), km = Math.max(0, Math.round(+a.km || 0));
      const FU = { vide: 0, '14': 1, quart: 1, unquart: 1, '12': 2, moitie: 2, demi: 2, '34': 3, troisquart: 3, troisquarts: 3, plein: 4 }, fk = aiNorm(a.carburant).replace(/\s/g, ''), fu = FU[fk] != null ? FU[fk] : -1;
      const co = a.societe === 'SUNUS' ? 'SUNUS' : 'SA', dep = String(a.depose_par || '').trim().slice(0, 80);
      let rdvId = ''; try { const rv = (await fsQuery(tok, 'appointments', ['date', 'status', 'clientKey', 'plate', 'repairId'], ['date', today])).find(x => x.clientKey === cl.key && (['prevu', 'confirme', ''].indexOf(x.status || '') >= 0 || (x.status === 'arrive' && !x.repairId))); if (rv) rdvId = rv.id; } catch (e) {} /* aussi un rendez-vous déjà noté « présent » sans réparation (v926) */
      const rec = { atLocal: new Date().toISOString().slice(0, 16), km: km || '', fuel: fu, dmg: [], equip: [], papers: [], keys: '', lights: [], interior: '', valuables: '', notes: String(a.etat || '').slice(0, 1000), photos: [], tour: {}, accord: dep ? { par: 'autre', parNom: dep } : { par: 'client' }, sign: {}, park: '', covers: false, remise: [], motif: { since: '', when: [], wait: '' }, src: 'whatsapp' };
      const doc = { plate, vehicleId: pk, brand, model, year: +vv('year') || 0, fuel: String(vv('fuel') || ''), vin: vinIn || String(vv('vin') || ''), engine: String(vv('engine') || ''), km, clientName: cl.name, lastName: '', firstName: '', phone: cl.phone, clientKey: cl.key, email: '', address: '', dateIn: today, plannedOut: '', lead: null, site: SALE_SITES[0], complaint: String(a.motif || '').slice(0, 1500), team: { ger: { id: 'gerant', name: 'Mandiaye MBOW' } }, status: 'attente', flow: 1, parts: [], labor: [], company: co, reception: rec };
      if (rdvId) doc.rdvId = rdvId;
      const vehD = { plate, brand, model, clientName: cl.name, phone: cl.phone, clientKey: cl.key, km: km || '', updatedAt: Date.now() }; if (vv('off')) { vehD.off = false; vehD.onAt = Date.now(); }
      return { kind: 'repopen', title: 'Réception de ' + plate, preview: 'Ouvrir une réparation (fiche de réception)\nClient : ' + cl.name + ' (' + cl.phone + ')\nVéhicule : ' + [plate, brand, model].filter(Boolean).join(' ') + (km ? '\nKilométrage : ' + fmtF(km) + ' km' : '') + (fu >= 0 ? '\nCarburant : ' + ['vide', '1/4', '1/2', '3/4', 'plein'][fu] : '') + (doc.complaint ? '\nTravail demandé : ' + doc.complaint.slice(0, 300) : '') + (rec.notes ? '\nÉtat à l\'arrivée : ' + rec.notes.slice(0, 300) : '') + (dep ? '\nDéposé par : ' + dep : '') + '\nFacture : ' + (co === 'SUNUS' ? 'Saloum Univers Services Groupe (TVA)' : 'Saloum Automobile (sans TVA)') + (rdvId ? '\nRendez-vous d\'aujourd\'hui : il passe « arrivé ».' : '') + '\nLes photos et la signature se font ensuite dans le logiciel.', ok: 'ouvrir cette réparation', payload: { doc, pk, veh: vehD, rdvId } };
    }
    const F = await repFind(tok, a.reparation); if (!F.r) return F; const r = F.r;
    if (r.status === 'annulee') return { impossible: r.no + ' est annulée' };
    if (name === 'travaux_reparation') {
      if (r.status === 'facturee') return { impossible: r.no + ' est déjà facturée : pour changer la facture, utilise modifier_facture (' + (r.saleNo || '') + ')' };
      const all = await prodAll(env), labs = await fsQuery(tok, 'labor', ['name', 'price', 'cat', 'active']).catch(() => []), parts = [], labor = [], uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      for (const l of (a.lignes || []).slice(0, 30)) {
        const q = r3(+String(l.quantite != null ? l.quantite : 1).replace(',', '.') || 0); if (!(q > 0)) return { erreur: 'quantité manquante pour « ' + l.designation + ' »' };
        const px = l.prix != null && l.prix !== '' ? Math.round(+l.prix) : null;
        if (l.main_oeuvre) { const n = aiNorm(l.designation), lb = labs.filter(x => x.active !== false).find(x => aiNorm(x.name) === n) || labs.filter(x => x.active !== false).find(x => aiNorm(x.name).indexOf(n) >= 0); const price = px != null ? px : Math.round(+(lb && lb.price) || 0); if (!(price > 0)) return { erreur: 'il manque le prix de « ' + l.designation + ' »' }; labor.push({ k: uid(), lid: lb ? lb.id : '', name: lb && px == null ? lb.name : String(l.designation).slice(0, 120), cat: lb ? lb.cat || '' : '', qty: q, price, mech: [] }); continue; }
        const h = prodFind(all, l.designation).filter(x => !x.own); if (!h.length) return { impossible: 'aucune pièce « ' + l.designation + ' » dans le stock ; il faut d\'abord la créer (« + Nouveau produit »), ou dis le nom exact' };
        if (h.length > 1 && !h.every(x => x.id === h[0].id)) return { erreur: 'plusieurs pièces pour « ' + l.designation + ' » : ' + h.slice(0, 6).map(x => x.name + (x.ref ? ' (' + x.ref + ')' : '') + ' ' + fmtF(priceOfP(x)) + ' F').join(' ; ') + '. Demande laquelle.' };
        const price = px != null ? px : priceOfP(h[0]); if (!(price > 0)) return { erreur: h[0].name + ' n\'a pas de prix de vente : demande le prix' };
        parts.push({ k: uid(), pid: h[0].id, name: h[0].name, ref: h[0].ref || '', qty: q, price, mech: [], serial: '', warranty: '' });
      }
      if (!parts.length && !labor.length) return { erreur: 'il manque les pièces ou la main d\'œuvre à ajouter' };
      const r2 = Object.assign({}, r, { parts: (r.parts || []).concat(parts), labor: (r.labor || []).concat(labor) }), S2 = repSums(r2, K), acc = repAccepted(r);
      return { kind: 'replines', title: 'Travaux de ' + r.no, preview: 'Ajouter à ' + r.no + ' (' + (r.plate || '') + ', ' + (r.clientName || '') + ') :\n' + parts.map(x => '• Pièce : ' + x.name + ' × ' + x.qty + ' à ' + fmtF(x.price) + ' F').concat(labor.map(x => '• Main d\'œuvre : ' + x.name + ' × ' + x.qty + ' à ' + fmtF(x.price) + ' F')).join('\n') + '\nNouveau total de la réparation : ' + fmtF(S2.total) + ' F' + (acc != null && S2.total > acc ? '\n⚠️ Le client a accepté ' + fmtF(acc) + ' F : il faudra son accord sur l\'avenant avant de facturer.' : '') + '\nLe stock ne sort qu\'à la facture.', ok: 'ajouter ces lignes', payload: { id: r.id, parts, labor } };
    }
    if (name === 'intervenants_reparation') {
      if (r.status === 'facturee') return { impossible: r.no + ' est déjà facturée' };
      const M = (await fsQuery(tok, 'mechanics', ['name', 'email', 'active'])).filter(m => m.active !== false), names = [], mecs = [];
      for (const n0 of (a.intervenants || []).slice(0, 8)) { const n = aiNorm(n0), h = M.filter(m => aiNorm(m.name) === n).concat(M.filter(m => aiNorm(m.name) !== n && (aiNorm(m.name).indexOf(n) >= 0 || n.indexOf(aiNorm(m.name)) >= 0))); if (!h.length) return { impossible: 'aucun intervenant « ' + n0 + ' » ; intervenants : ' + M.map(m => m.name).join(', ') }; if (h.length > 1 && aiNorm(h[0].name) !== n) return { erreur: 'plusieurs intervenants pour « ' + n0 + ' » : ' + h.map(m => m.name).join(', ') + '. Demande lequel.' }; if (names.indexOf(h[0].name) < 0) { names.push(h[0].name); mecs.push(h[0]); } }
      if (!names.length) return { erreur: 'il manque les intervenants ; intervenants : ' + M.map(m => m.name).join(', ') };
      const lines = (a.lignes || []).map(x => String(x).trim()).filter(Boolean).slice(0, 20), nl = (r.parts || []).length + (r.labor || []).length;
      const m0 = mecs[0], mec = { id: m0.id, name: m0.name }; if (m0.email) mec.email = String(m0.email).toLowerCase();
      return { kind: 'repteam', title: 'Intervenants de ' + r.no, preview: 'Intervenants de ' + r.no + ' (' + (r.plate || '') + ') : ' + names.join(', ') + '\nSur : ' + (lines.length ? lines.join(', ') : nl ? 'toutes les lignes (' + nl + ')' : 'la réparation (aucune ligne encore)') + '\nMécanicien principal : ' + m0.name, ok: 'choisir ces intervenants', payload: { id: r.id, names, lines, mec } };
    }
    if (name === 'facturer_reparation') {
      if (r.status === 'facturee' || r.saleId) return { impossible: r.no + ' est déjà facturée (' + (r.saleNo || '') + ')' };
      const co = a.societe === 'SUNUS' || a.societe === 'SA' ? a.societe : (r.company || 'SA'), rr = Object.assign({}, r, { company: co }), S = repSums(rr, K);
      if (!(S.total > 0)) return { impossible: 'aucune pièce ni main d\'œuvre sur ' + r.no + ' : ajoute-les d\'abord (travaux_reparation)' };
      const acc = repAccepted(r); if (acc != null && S.total > acc) return { impossible: 'le client a accepté ' + fmtF(acc) + ' F ; le total est maintenant ' + fmtF(S.total) + ' F : faites accepter l\'avenant (dans le logiciel) avant de facturer' };
      let mode = ['especes', 'wave', 'om', 'cheque', 'virement'].indexOf(a.moyen) >= 0 ? a.moyen : 'especes', credit = a.moyen === 'credit', split = null;
      let paid = credit ? 0 : (a.paye != null && a.paye !== '' ? Math.max(0, Math.round(+a.paye)) : S.total);
      /* Plusieurs moyens sur la même facture (demande du propriétaire, 13/12/2026 : « pour toutes les ventes, n'importe quelle façon ») : comme faire_vente. */
      if (Array.isArray(a.paiements) && a.paiements.length) {
        const SP = a.paiements.map(x => ({ m: ['especes', 'wave', 'om', 'cheque', 'virement'].indexOf(x.moyen) >= 0 ? x.moyen : '', a: Math.round(+x.montant || 0) })).filter(x => x.a > 0);
        if (SP.some(x => !x.m)) return { erreur: 'moyen de paiement inconnu (espèces, Wave, Orange Money, chèque, virement)' };
        paid = SP.reduce((t, x) => t + x.a, 0); if (SP.length === 1) mode = SP[0].m; else { split = SP; mode = SP[0].m; } credit = false;
      }
      if (paid < S.total && !(String(r.clientKey || '').length >= 11)) return { erreur: 'pour laisser un reste à payer, il faut le numéro du client sur la réparation' };
      if (paid > S.total) return { erreur: 'payé (' + fmtF(paid) + ' F) plus que le total (' + fmtF(S.total) + ' F)' };
      const C2 = co === 'SUNUS' ? K.SUNUS : K.SA; let acct = await coAcctOf(tok, co, 'auto'); const hold = !!(who && who.hold && who.atelier); if (hold) acct = who.hold;
      const P = S.P.filter(x => x.pid), shortL = [];
      if (P.length) { const all = await prodAll(env, true), site = r.site || SALE_SITES[0]; for (const x of P) { const pr = all.find(y => y.id === x.pid); const s = pr ? stockAt(pr, site) : null; if (s !== null && s < x.qty) shortL.push(x.name + ' (il en reste ' + s + ')'); } }
      if (shortL.length) return { impossible: 'stock insuffisant à ' + (r.site || SALE_SITES[0]) + ' : ' + shortL.join(' ; ') + '. Corrigez le stock ou la quantité.' };
      return { kind: 'repfac', title: 'Facture de ' + r.no, preview: 'Facturer ' + r.no + ' (' + (r.plate || '') + ', ' + (r.clientName || '') + ')\nSociété : ' + (co === 'SUNUS' ? 'Saloum Univers Services Groupe (TVA ' + S.rate + ' %)' : 'Saloum Automobile (sans TVA)') + '\n' + S.P.map(x => '• ' + x.name + ' × ' + x.qty + ' = ' + fmtF(Math.round(x.qty * x.price)) + ' F').concat(S.L.map(x => '• ' + x.name + ' × ' + x.qty + ' = ' + fmtF(Math.round(x.qty * x.price)) + ' F')).join('\n') + '\nPièces : ' + fmtF(S.parts) + ' F · Main d\'œuvre : ' + fmtF(S.mo) + ' F' + (S.tva ? ' · TVA : ' + fmtF(S.tva) + ' F' : '') + '\nTotal : ' + fmtF(S.total) + ' F\nPayé : ' + fmtF(paid) + ' F' + (split ? ' (' + split.map(l => fmtF(l.a) + ' F ' + (PAY_N[l.m] || l.m)).join(' + ') + ')' : paid ? ' (' + PAY_N[mode] + ')' : '') + (paid < S.total ? '\nReste à crédit : ' + fmtF(S.total - paid) + ' F' : '') + (hold && paid ? '\nL\'argent reste dans votre compte « Argent reçu » jusqu\'au versement à Mandiaye.' : '') + '\nLes pièces sortent du stock maintenant.' + (a.envoyer_facture !== false && String(r.clientKey || '').length >= 11 ? '\nLa facture part en PDF sur le WhatsApp du client.' : ''), ok: 'facturer', payload: { id: r.id, co, total: S.total, K, sigle: C2.sigle, prefix: C2.prefix, acct, paid, mode, split, hold, send: a.envoyer_facture !== false } };
    }
    if (name === 'bon_de_sortie') {
      if (r.exit) return { impossible: 'le bon de sortie de ' + r.no + ' est déjà fait' };
      if (r.status !== 'facturee') return { impossible: r.no + ' n\'est pas encore facturée : la sortie se fait après la facture (facturer_reparation)' };
      const w = ['client', 'chauffeur', 'ouvrier'].indexOf(a.qui) >= 0 ? a.qui : 'client', nm = String(a.nom || (w === 'client' ? r.clientName : '') || '').trim().slice(0, 80); if (nm.length < 2) return { erreur: 'il faut le nom de la personne qui prend le véhicule' };
      return { kind: 'repexit', title: 'Sortie de ' + r.no, preview: 'Bon de sortie de ' + r.no + ' (' + (r.plate || '') + ')\nVéhicule remis ' + ({ client: 'au client', chauffeur: 'au chauffeur', ouvrier: 'à un ouvrier' }[w]) + ' : ' + nm + (a.km ? '\nKilométrage : ' + fmtF(+a.km) + ' km' : '') + (a.remarque ? '\nRemarque : ' + String(a.remarque).slice(0, 200) : '') + '\nSignature facultative (dans le logiciel).', ok: 'enregistrer la sortie', payload: { id: r.id, who: w, name: nm, km: Math.round(+a.km || 0) || '', note: String(a.remarque || '').slice(0, 300) } };
    }
  }
  if (name === 'faire_vente') {
    let cl = null; if (a.id) { const c = await one(a.id); if (c) cl = { name: c.name, phone: c.tel || '' }; }
    if (!cl && (a.client_nom || a.client_tel)) cl = { name: String(a.client_nom || '').slice(0, 80), phone: String(a.client_tel || '').slice(0, 25) };
    const SITES = await openSites(tok), L = await bossLines(env, a.lignes, { agro: !!who && !who.full, free: !who || !!who.full }); if (!L.items) return L;
    /* Vente agro sans boutique dite : le lieu du produit (là où il a été créé, ex. Ngayen Daour), jamais Cité Keur Gorgui par défaut. */
    const agroAll = L.items.every(i => i._p && (i._p.own || isAgroCat(i._p.cat)));
    let home = '';
    if (agroAll && L.items[0]._p && !String(a.boutique || '').trim()) {
      /* le lieu du produit = celui de son premier mouvement de stock (là où il vit : Ngayen Daour pour la papaya) */
      try { const mv = (await fsQuery(tok, 'stockMoves', ['site', 'at'], ['productId', L.items[0]._p.id])).filter(m => SITES.indexOf(m.site) >= 0).sort((x, y) => dayOfTs(x.at) - dayOfTs(y.at)); if (mv.length) home = mv[0].site; } catch (e) {}
      if (!home) home = Object.keys(L.items[0]._p.stock || {}).filter(k => SITES.indexOf(k) >= 0).sort((x, y) => (x === SITES[0]) - (y === SITES[0]))[0] || '';
    }
    const site = String(a.boutique || '').trim() ? siteOf(a.boutique, SITES) : (home || SITES[0]); if (!site) return { erreur: 'boutique inconnue ; lieux du logiciel : ' + SITES.join(', ') };
    for (const i of L.items) { if (!i._p || i._p.own) continue; const s = stockAt(i._p, site); if (s !== null && s < i.qty) return { impossible: 'stock insuffisant pour ' + i.name + ' à ' + site + ' : il en reste ' + s + ' (demandé ' + i.qty + ')' }; }
    /* La récolte entre, la vente sort (le propriétaire, 19/12/2026 : « la récolte doit les faire entrer, et ce sont les ventes qui doivent les faire sortir », « oui c'est plus juste ») :
       un produit de notre production sans assez de stock dans ce lieu a d'abord sa récolte : celle que la personne dit, sinon tout seul (19/12/2026 : « il doit savoir ») ce qui manque, au champ connu (harvChamp) ;
       elle entre en stock dans la même écriture que la vente, puis la vente la fait sortir. Rien n'est écrit dans la fiche (19/12/2026 : « si ce système est normal, le rappel n'a pas sa place ici ») ;
       recolte_inconnue n'existe plus (v921) : la récolte est toujours notée, au champ connu.
       Pas pour les ventes d'un chargement (who.lot) : leurs sacs sont déjà sortis au départ, ou sortent comme avant. */
    const harv = [];
    if (!(who && who.lot)) {
      const need = {};
      for (const i of L.items) if (i._p && i._p.own) { const k = i._p.id; need[k] = need[k] || { p: i._p, q: 0 }; need[k].q = r3(need[k].q + i.qty); }
      const short = Object.values(need).map(x => { const have = Math.max(0, +stockAt(x.p, site) || 0); return { p: x.p, have: r3(have), miss: r3(x.q - have) }; }).filter(x => x.miss > 0);
      if (short.length) {
        const R = Array.isArray(a.recoltes) ? a.recoltes : [], miss = [];
        for (const sh of short) {
          const U = sh.p.unit || 'kg', pn = aiNorm(sh.p.name), k5 = pn.slice(0, 5);
          const r = R.find(x => { const n = aiNorm(x && x.produit); return n && (pn.indexOf(n) >= 0 || n.indexOf(pn) >= 0 || n.split(/\s+/).some(w => w.length >= 4 && w.slice(0, 5) === k5)); }) || (R.length === 1 && short.length === 1 ? R[0] : null);
          /* Rien de dit (19/12/2026 : « il doit savoir ») : la récolte = ce qui manque pour la vente (le poids qui fait le montant), au champ connu du produit (harvChamp). */
          const q = r && +r.quantite > 0 ? r3(+r.quantite) : sh.miss, ch = (r && String(r.champ || '').trim().slice(0, 60)) || await harvChamp(tok, sh.p, site);
          if (q + 1e-9 < sh.miss) return { erreur: 'récolte trop petite pour ' + sh.p.name + ' : il en faut au moins ' + sh.miss + ' ' + U + ' pour cette vente (en stock : ' + sh.have + '). Demande le bon nombre, ou enlève-en de la vente.' };
          if (!ch) { miss.push('il manque ' + sh.miss + ' ' + U + ' de ' + sh.p.name + ' à ' + site + ' (en stock : ' + sh.have + ')'); continue; }
          harv.push({ pid: sh.p.id, name: String(sh.p.name || '').slice(0, 120), q, champ: ch, qual: r && ['Extra', 'Catégorie I', 'Catégorie II'].indexOf(r.qualite) >= 0 ? r.qualite : '', unit: U, auto: !r });
        }
        if (miss.length) return { erreur: 'RÉCOLTE D\'ABORD (règle du propriétaire : la récolte fait entrer les sacs, la vente les fait sortir) : ' + miss.join(' ; ') + '. Demande combien ont été récoltés et de quel champ (et la qualité si on la connaît), puis rappelle faire_vente avec recoltes.' };
      }
    }
    const act = actOfItems(L.items), co = act === 'agro' ? 'SUNUS' : (a.societe === 'SUNUS' ? 'SUNUS' : 'SA'), K = await coConf(tok), rate = act === 'agro' ? 0 : (co === 'SUNUS' ? K.tva : 0);
    /* Remise sur la vente, en francs (12/12/2026), comme « Faire une remise » de la caisse. */
    const brut = L.items.reduce((t, i) => t + Math.round(i.qty * i.price), 0), disc = Math.min(brut, Math.max(0, Math.round(+a.remise || 0)));
    const ht = brut - disc, tva = Math.round(ht * rate / 100), ttc = ht + tva;
    /* Plusieurs moyens sur une seule facture (demande du propriétaire, 07/12/2026 : « une seule facture, 41 000 espèces et 5 000 Wave », comme Mandiaye à la caisse) :
       la vente passe « à crédit » avec un vrai paiement par moyen, écrits ensemble ; split garde le détail pour la facture. */
    let pay = PAY_N[a.moyen] ? a.moyen : 'especes', split = null; const ck = cl && cl.phone ? keyOfPhone(cl.phone) : '';
    if (Array.isArray(a.paiements) && a.paiements.length) {
      const SP = a.paiements.map(x => ({ m: PAY_N[x.moyen] && x.moyen !== 'credit' ? x.moyen : (x.moyen === 'virement' ? 'virement' : ''), a: Math.round(+x.montant || 0) })).filter(x => x.a > 0);
      if (SP.some(x => !x.m)) return { erreur: 'moyen de paiement inconnu (espèces, Wave, Orange Money, chèque, virement)' };
      const sp = SP.reduce((t, x) => t + x.a, 0); if (sp > ttc) return { erreur: 'les paiements (' + fmtF(sp) + ' F) dépassent le total de la facture (' + fmtF(ttc) + ' F) : vérifie les montants' };
      if (SP.length === 1 && sp === ttc) pay = SP[0].m; else if (SP.length) { pay = 'credit'; split = SP; }
    }
    const rest = split ? ttc - split.reduce((t, x) => t + x.a, 0) : (pay === 'credit' ? ttc : 0);
    if (rest > 0 && !(ck.length >= 11 && cl.name)) return { erreur: 'il reste ' + fmtF(rest) + ' F à payer : il faut le nom et le numéro du client (cherche-le avec chercher_client)' };
    let acct = await coAcctOf(tok, co, act); if (who && who.agro && act === 'agro' && who.hold) acct = who.hold;
    const coN = act === 'agro' ? 'Saloum Univers Services Groupe (Saloum Agro, sans TVA)' : co === 'SUNUS' ? 'Saloum Univers Services Groupe (TVA ' + rate + ' %)' : 'Saloum Automobile (sans TVA)';
    const low = await pxLow(tok, L.items).catch(() => []);
    if (low.length && who && !who.lot) return { impossible: 'prix trop bas : ' + low.join(' ; ') + '. Seul Mandiaye peut vendre sous le prix minimum : remonte le prix ou demande-lui.' };
    const dpv = await dupVente(tok, L.items, ttc).catch(() => '');
    /* Vendu par une vendeuse de la maison (19/12/2026) : sa commission sur la papaya, qu'elle garde sur l'argent. */
    let ven = null, venTxt = '';
    if (String(a.vendeuse || '').trim()) {
      const V = venFind(a.vendeuse); if (!V) return { erreur: 'vendeuse inconnue : les vendeuses de la maison sont ' + VENDEUSES.map(v => v.full || v.name).join(', ') + ' (écris « Awa et Fatima » ; sinon, ne mets pas de vendeuse)' };
      const vb = venBase(L.items, V), vc = Math.round(vb * V.rate / 100);
      if (vc > 0) { ven = { id: V.id, name: V.name, rate: V.rate, base: vb, com: vc }; venTxt = '\n👩 Vendu par ' + V.name + ' : leur commission ' + V.rate + ' % sur la papaya (' + fmtF(vb) + ' F) = ' + fmtF(vc) + ' F, qu\'elles gardent sur l\'argent (elles remettent ' + fmtF(ttc - vc) + ' F). Notée dans Dépenses.'; }
      else venTxt = '\n👩 Vendu par ' + V.name + ' : pas de papaya dans cette vente, donc pas de commission.';
    }
    return { kind: 'vente', title: 'Vente' + (cl && cl.name ? ' à ' + cl.name : ''), preview: (low.length ? '⚠️ Prix sous le minimum : ' + low.join(' ; ') + '. Votre « oui » le confirme.\n\n' : '') + (dpv ? '⚠️ ' + dpv + ' Vérifiez que ce n\'est pas la même.\n\n' : '') + 'Vente au comptoir · ' + site + '\nClient : ' + (cl && cl.name ? cl.name + (cl.phone ? ' (' + cl.phone + ')' : '') : 'client de passage') + '\nFacture : ' + coN + '\n' + linesTxt(L.items) + (disc ? '\nRemise : - ' + fmtF(disc) + ' F' : '') + (rate ? '\nHors taxe : ' + fmtF(ht) + ' F · TVA : ' + fmtF(tva) + ' F' : '') + '\nTotal : ' + fmtF(ttc) + ' F\nPaiement : ' + (split ? split.map(x => fmtF(x.a) + ' F ' + (PAY_N[x.m] || 'Virement')).join(' + ') + (rest > 0 ? ' · reste à payer ' + fmtF(rest) + ' F' : '') : PAY_N[pay]) + (a.envoyer_facture !== false && ck.length >= 11 ? '\nLa facture part en PDF sur son WhatsApp.' : '') + venTxt, ok: 'enregistrer cette vente', payload: { items: clean0(L.items), co, rate, ht, tva, ttc, disc, act, acct, site, pay, split, client: cl && (cl.name || cl.phone) ? cl : null, clientKey: ck.length >= 11 ? ck : '', prefix: co === 'SUNUS' ? K.prefix : 'V', send: a.envoyer_facture !== false && ck.length >= 11, harv: harv.length ? harv : undefined, ven: ven || undefined } };
  }
  if (name === 'envoyer_facture' && a.a_moi) {
    /* « Envoie-moi la facture » (demande du propriétaire, 06/12/2026, pour Cheikh, Ablaye, Elhadji et Mandiaye) : à soi-même, tout de suite. */
    const no = String(a.numero || '').trim().toUpperCase(), ss = await fsQueryCmp(tok, 'sales', ['no', 'total', 'status', 'legacy'], 'no', 'EQUAL', no), s = ss[0];
    if (!s) return { impossible: 'aucune facture ' + no }; if (s.legacy) return { impossible: 'cette facture date d\'avant décembre 2026 : elle s\'envoie depuis le logiciel' };
    const to = who ? keyOfPhone(who.tel || '') : (await aiConf()).boss; if (!/^\d{11,15}$/.test(to || '')) return { impossible: 'je ne connais pas votre numéro WhatsApp' };
    const e = await sendSaleInvoice(env, s.id, to).catch(x => String(x && x.message || x));
    return e ? { impossible: 'la facture n\'est pas partie (' + e + ')' } : { fait: 'la facture ' + no + ' (' + fmtF(s.total) + ' F) est partie en PDF sur son WhatsApp' };
  }
  if (name === 'envoyer_facture') {
    const no = String(a.numero || '').trim().toUpperCase(), ss = await fsQueryCmp(tok, 'sales', ['no', 'total', 'client', 'clientKey', 'status', 'legacy'], 'no', 'EQUAL', no), s = ss[0];
    if (!s) return { impossible: 'aucune facture ' + no }; if (s.legacy) return { impossible: 'cette facture date d\'avant décembre 2026 : envoyez-la depuis le logiciel' }; if (s.status === 'annulee') return { impossible: 'cette facture est annulée' };
    const to = keyOfPhone(a.telephone || (s.client && s.client.phone) || s.clientKey || ''); if (!/^\d{11,15}$/.test(to)) return { erreur: 'la facture n\'a pas de numéro de client : demande le numéro à qui l\'envoyer' };
    return { kind: 'envfac', title: 'Envoyer la facture ' + no, preview: 'Facture ' + no + ' (' + fmtF(s.total) + ' F)\nÀ : ' + ((s.client && s.client.name) || 'client') + ' (+' + to + ')\nElle part en PDF sur son WhatsApp, du numéro de l\'entreprise.', ok: 'envoyer cette facture', payload: { id: s.id, no, to } };
  }
  if (name === 'modifier_facture') {
    const no = String(a.numero || '').trim().toUpperCase(); if (!no) return { erreur: 'il manque le numéro de la facture' };
    const ss = await fsQueryCmp(tok, 'sales', ['no', 'items', 'total', 'company', 'pay', 'status', 'client', 'clientKey', 'sub', 'act', 'site', 'received', 'paid', 'due', 'acct', 'day', 'legacy'], 'no', 'EQUAL', no);
    const s = ss[0]; if (!s) return { impossible: 'aucune facture ' + no + ' (vérifie le numéro avec lire_donnees sales)' };
    if (s.legacy) return { impossible: 'cette facture date d\'avant décembre 2026 : elle se modifie dans le logiciel (« Modifier la facture »)' };
    if (s.status === 'annulee') return { impossible: 'cette facture est annulée' };
    if (!String(a.raison || '').trim()) return { erreur: 'il faut la raison de la modification (elle est gardée dans l\'historique)' };
    let items = s.items || [];
    if (Array.isArray(a.lignes) && a.lignes.length) { const L = await bossLines(env, a.lignes, { keep: items, free: true }); if (!L.items) return L; items = clean0(L.items); }
    const rate = s.sub && s.sub.rate != null ? +s.sub.rate : (s.company === 'SUNUS' && s.act !== 'agro' ? (await coConf(tok)).tva : 0);
    /* La remise de la facture est gardée (avant, modifier une facture la faisait disparaître) ; « remise » la change. */
    const brut = items.reduce((t, i) => t + Math.round(i.qty * i.price), 0), disc = Math.min(brut, Math.max(0, Math.round(a.remise != null && a.remise !== '' ? +a.remise || 0 : +s.discount || 0)));
    const ht = brut - disc, tva = Math.round(ht * rate / 100), ttc = ht + tva, T0 = Math.round(+s.total || 0);
    const cl = { name: String(a.client_nom || (s.client && s.client.name) || '').slice(0, 80), phone: String(a.client_tel || (s.client && s.client.phone) || '').slice(0, 25) }, ck = keyOfPhone(cl.phone);
    const lowF = await pxLow(tok, items, s.items || []).catch(() => []);
    if (lowF.length && who) return { impossible: 'prix trop bas : ' + lowF.join(' ; ') + '. Seul Mandiaye peut vendre sous le prix minimum.' };
    const needUp = s.pay !== 'credit' && ttc > T0, sup = String(a.supplement_paye || '').toLowerCase();
    if (needUp && sup !== 'oui' && sup !== 'non') return { erreur: 'le total monte de ' + fmtF(ttc - T0) + ' F sur une facture déjà payée : demande à Mandiaye si le client a déjà payé ce supplément (supplement_paye = oui ou non). Le logiciel ne décide jamais tout seul.' };
    if (needUp && sup === 'non' && !(ck.length >= 11 && cl.name)) return { erreur: 'pour laisser un reste à payer, il faut le nom et le numéro du client' };
    return { kind: 'factedit', title: 'Modifier la facture ' + no, preview: (lowF.length ? '⚠️ Prix sous le minimum : ' + lowF.join(' ; ') + '. Votre « oui » le confirme.\n\n' : '') + 'Facture ' + no + (cl.name ? ' · ' + cl.name : '') + '\nAvant : ' + fmtF(T0) + ' F\nAprès :\n' + linesTxt(items) + (disc ? '\nRemise : - ' + fmtF(disc) + ' F' : '') + '\nNouveau total : ' + fmtF(ttc) + ' F' + (needUp ? (sup === 'oui' ? '\nLe client a payé le supplément.' : '\nLe client n\'a pas payé le supplément : ' + fmtF(ttc - T0) + ' F restent à payer.') : '') + '\nRaison : ' + String(a.raison).slice(0, 120), ok: 'modifier cette facture', payload: { id: s.id, no, before: { total: T0, items: s.items || [], pay: s.pay, client: (s.client && s.client.name) || '' }, items, rate, ht, tva, ttc, disc, cl, ck: ck.length >= 11 ? ck : '', rest: needUp && sup === 'non', why: String(a.raison).slice(0, 160), site: s.site || SALE_SITES[0] } };
  }
  if (name === 'modifier_produit') {
    /* Corriger la fiche d'un produit par WhatsApp (07/12/2026 : Mandiaye voulait « GLACIOLE et non GLACEOL » et l'assistant ne pouvait pas). */
    const hits = prodFind(await prodAll(env, true), a.produit); if (!hits.length) return { impossible: 'aucun produit « ' + a.produit + ' »' };
    if (hits.length > 1 && !hits.every(h => h.id === hits[0].id)) return { erreur: 'plusieurs produits : ' + hits.slice(0, 8).map(h => h.name + (h.ref ? ' (' + h.ref + ')' : '')).join(' ; ') + '. Appelle l\'outil une fois pour chacun, avec sa référence.' };
    const p = hits[0], ch = {}, L = [];
    const nn = String(a.nouveau_nom || '').replace(/\s+/g, ' ').trim().slice(0, 120); if (nn && nn !== p.name) { const dupe = (await prodAll(env)).find(x => x.id !== p.id && aiNorm(x.name) === aiNorm(nn)); if (dupe) return { impossible: 'un autre produit porte déjà ce nom : ' + dupe.name + (dupe.ref ? ' (' + dupe.ref + ')' : '') }; ch.name = nn; L.push('Nom : ' + p.name + ' → ' + nn); }
    if (a.reference != null && String(a.reference).trim() !== (p.ref || '')) { ch.ref = String(a.reference).trim().slice(0, 60); L.push('Référence : ' + (p.ref || '—') + ' → ' + (ch.ref || '—')); }
    if (a.garantie != null && String(a.garantie).trim() !== (p.warranty || '')) { ch.warranty = String(a.garantie).trim().slice(0, 80); L.push('Garantie : ' + (p.warranty || 'aucune') + ' → ' + (ch.warranty || 'aucune')); }
    if (!L.length) return { erreur: 'rien à changer : dis le nouveau nom, la référence ou la garantie' };
    return { kind: 'prodedit', title: 'Modifier ' + p.name, preview: 'Produit : ' + p.name + (p.ref ? ' (' + p.ref + ')' : '') + '\n' + L.join('\n') + '\nLes factures déjà faites gardent l\'ancien nom.', ok: 'modifier ce produit', payload: { pid: p.id, name: p.name, ch } };
  }
  if (name === 'creer_produit') {
    /* Créer un produit par WhatsApp (09/12/2026 : l'assistant répondait « D'ici, je ne peux pas créer un produit » à Mandiaye). Comme editSheet() de js/stock.js. */
    const nm = String(a.nom || '').replace(/\s+/g, ' ').trim().slice(0, 120), pv = Math.round(+a.prix_vente || 0), pa = Math.round(+a.prix_achat || 0), pg = Math.round(+a.prix_gros || 0);
    if (nm.length < 2) return { erreur: 'il manque le nom du produit' }; if (!(pv > 0)) return { erreur: 'il manque le prix de vente' };
    if (pg > pv) return { erreur: 'le prix en gros (' + fmtF(pg) + ' F) doit être plus bas que le prix de vente (' + fmtF(pv) + ' F)' };
    const all = await prodAll(env, true), agro = String(a.categorie || '') === 'agro';
    if (who && !who.full && !agro) return { impossible: 'vous pouvez créer seulement des produits agro' };
    const same = all.find(x => aiNorm(x.name) === aiNorm(nm)); if (same) return { impossible: 'ce produit existe déjà : ' + same.name + (same.ref ? ' (réf. ' + same.ref + ')' : '') + ', ' + fmtF(+same.price || 0) + ' F. Pour changer son prix : changer_prix ; son stock : corriger_stock.' };
    let ref = String(a.reference || '').replace(/\s+/g, ' ').trim().slice(0, 60), refN = '';
    if (!ref) { const m = nm.match(/\b\d{7,11}\b/); if (m && !all.some(x => x.ref === m[0])) ref = m[0]; }
    if (ref && all.some(x => x.ref === ref)) return { impossible: 'la référence ' + ref + ' est déjà sur « ' + all.find(x => x.ref === ref).name + ' »' };
    if (!ref) { const pre = agro ? 'AG-' : 'SA-', re = new RegExp('^' + pre + '(\\d+)$'); let n = 0; all.forEach(x => { const m = String(x.ref || '').match(re); if (m) n = Math.max(n, +m[1]); }); ref = pre + ('0000' + (n + 1)).slice(-5); refN = ' (donnée par le logiciel)'; }
    const SITES = await openSites(tok), site = (String(a.boutique || '').trim() ? siteOf(a.boutique, SITES) : '') || SITES[0], q = Math.max(0, r3(+String(a.quantite || 0).replace(',', '.') || 0));
    const W = []; if (pa > 0 && pv <= pa) W.push('le prix de vente n\'est pas plus haut que le prix d\'achat'); if (pg > 0 && pa > 0 && pg <= pa) W.push('le prix en gros n\'est pas plus haut que le prix d\'achat'); if (!(pa > 0) && !agro) W.push('pas de prix d\'achat : le bénéfice ne sera pas juste (donnez-le si vous le connaissez)');
    return { kind: 'prodnew', title: 'Nouveau produit : ' + nm, preview: (W.length ? '⚠️ ' + W.join(' ; ') + '.\n\n' : '') + 'Nouveau produit\nNom : ' + nm + '\nRéférence : ' + ref + refN + '\nPrix de vente : ' + fmtF(pv) + ' F' + (pa > 0 ? '\nPrix d\'achat : ' + fmtF(pa) + ' F' : '') + (pg > 0 ? '\nPrix en gros (minimum) : ' + fmtF(pg) + ' F' : '') + '\nStock de départ : ' + q + ' à ' + site + (a.garantie ? '\nGarantie : ' + a.garantie : '') + (a.place ? '\nPlace dans la voiture : ' + a.place : ''), ok: 'créer ce produit', payload: { name: nm, ref, price: pv, cost: pa, gros: pg, q, site, agro, warranty: String(a.garantie || '').slice(0, 80), place: String(a.place || '').slice(0, 160) } };
  }
  if (name === 'changer_prix') {
    const hits = prodFind(await prodAll(env, true), a.produit); if (!hits.length) return { impossible: 'aucun produit « ' + a.produit + ' »' };
    if (hits.length > 1) return { erreur: 'plusieurs produits : ' + hits.slice(0, 6).map(h => h.name + (h.ref ? ' (' + h.ref + ')' : '')).join(' ; ') + '. Demande lequel.' };
    const p = hits[0], np = Math.round(+a.prix || 0), ng = Math.round(+a.prix_gros || 0), nc = Math.round(+a.prix_achat || 0); if (!(np > 0) && !(ng > 0) && !(nc > 0)) return { erreur: 'il manque le nouveau prix (vente, en gros ou achat)' };
    let pv = null; try { pv = await fsGet('productsPrivate/' + p.id, tok); } catch (e) {}
    const og = Math.round(+(pv && fsVal(pv.gros)) || 0), oc = Math.round(+(pv && fsVal(pv.cost)) || 0), sale = np || +p.price || 0, gros = ng || og, cost = nc || oc, L = [], W = [];
    if (np > 0) L.push('Prix de vente : ' + fmtF(+p.price || 0) + ' F → ' + fmtF(np) + ' F');
    if (ng > 0) L.push('Prix en gros (minimum) : ' + (og ? fmtF(og) + ' F' : 'aucun') + ' → ' + fmtF(ng) + ' F');
    if (nc > 0) L.push('Prix d\'achat : ' + (oc ? fmtF(oc) + ' F' : 'aucun') + ' → ' + fmtF(nc) + ' F');
    if (gros > 0 && gros > sale) return { erreur: 'le prix en gros (' + fmtF(gros) + ' F) doit être plus bas que le prix de vente (' + fmtF(sale) + ' F)' };
    if (gros > 0 && cost > 0 && gros <= cost) W.push('le prix en gros n\'est pas plus haut que le prix d\'achat');
    if (cost > 0 && sale <= cost) W.push('le prix de vente n\'est pas plus haut que le prix d\'achat');
    return { kind: 'prix', title: 'Prix de ' + p.name, preview: (W.length ? '⚠️ Attention : ' + W.join(' ; ') + '.\n\n' : '') + 'Produit : ' + p.name + (p.ref ? ' (' + p.ref + ')' : '') + '\n' + L.join('\n'), ok: 'changer ce prix', payload: { pid: p.id, name: p.name, old: +p.price || 0, price: np || 0, gros: ng || 0, cost: nc || 0 } };
  }
  if (name === 'corriger_stock') {
    const hits = prodFind(await prodAll(env, true), a.produit).filter(p => !who || who.full || isAgroCat(p.cat) || p.own); if (!hits.length) return { impossible: 'aucun produit « ' + a.produit + ' »' };
    if (hits.length > 1) return { erreur: 'plusieurs produits : ' + hits.slice(0, 6).map(h => h.name + (h.ref ? ' (' + h.ref + ')' : '')).join(' ; ') + '. Demande lequel.' };
    const p = hits[0], SITES = await openSites(tok), site = (String(a.boutique || '').trim() ? siteOf(a.boutique, SITES) : '') || Object.keys(p.stock || {})[0] || SITES[0], n = r3(+String(a.quantite_reelle).replace(',', '.'));
    if (!(n >= 0)) return { erreur: 'il manque la quantité réelle comptée' };
    const cur = stockAt(p, site) || 0;
    return { kind: 'stock', title: 'Stock de ' + p.name, preview: 'Produit : ' + p.name + '\nLieu : ' + site + '\nStock dans le logiciel : ' + cur + ' → compté : ' + n + ' (' + (n - cur >= 0 ? '+' : '') + r3(n - cur) + ')\nRaison : ' + (a.raison || 'Inventaire (comptage)'), ok: 'corriger ce stock', payload: { pid: p.id, name: p.name, site, n, why: String(a.raison || 'Inventaire (comptage)').slice(0, 120) } };
  }
  if (name === 'creer_client') {
    const nm = String(a.nom || '').trim().slice(0, 80), k = keyOfPhone(a.telephone || ''); if (nm.length < 2) return { erreur: 'il manque le nom' }; if (!/^\d{11,15}$/.test(k)) return { erreur: 'il manque un bon numéro (9 chiffres au Sénégal, ou avec l\'indicatif du pays)' };
    const ex = await fsGet('clients/' + k, tok); if (ex) return { impossible: 'ce numéro existe déjà : ' + (fsVal(ex.name) || 'client') + '. Pour changer son nom : « Modifier le client » sur sa fiche.' };
    const cat = CLI_CAT[String(a.categorie || '').toLowerCase()] ? String(a.categorie).toLowerCase() : cliGuess(nm);
    return { kind: 'client', title: 'Nouveau client : ' + nm, preview: 'Nouveau client\nNom : ' + nm + '\nNuméro : +' + k + '\nCatégorie : ' + CLI_CAT[cat] + (a.adresse ? '\nAdresse : ' + String(a.adresse).slice(0, 100) : ''), ok: 'créer ce client', payload: { key: k, name: nm, phone: String(a.telephone).trim().slice(0, 25), address: String(a.adresse || '').slice(0, 120), cat } };
  }
  if (name === 'modifier_client') {
    /* Corriger la fiche d'un client par WhatsApp (09/12/2026 : Mandiaye voulait « DIAKITE au lieu de DIAKHATE » et l'assistant ne pouvait pas). */
    const L = await bossClients(env); let c = a.id ? L.find(x => x.id === String(a.id)) : null;
    if (!c) { const f = bossFind(L, a.client); if (!f.l.length) return { impossible: 'aucun client « ' + a.client + ' »' }; if (f.l.length > 1) return { erreur: 'plusieurs clients : ' + f.l.slice(0, 8).map(x => x.name + ' (id ' + x.id + (x.tel ? ', +' + x.tel : ', sans numéro') + ')').join(' ; ') + '. Demande lequel, puis rappelle l\'outil avec son id.' }; c = f.l[0]; }
    const doc = (await fsGet('clients/' + encodeURIComponent(c.id), tok)) || {}, v = k => fsVal(doc[k]), old = c.name, P = { key: c.id, old, also: c.also || [] }, ch = [];
    const nn = String(a.nouveau_nom || '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 80);
    if (nn) { if (nn.length < 2) return { erreur: 'le nouveau nom est trop court' }; if (nn !== String(old).toUpperCase()) { P.name = nn; P.keepOld = !v('oldName'); P.person = v('person') != null; ch.push('Nom : ' + old + ' → ' + nn); } }
    const cat = String(a.categorie || '').toLowerCase(); if (CLI_CAT[cat] && cat !== v('cat')) { P.cat = cat; ch.push('Catégorie : ' + (CLI_CAT[v('cat')] ? CLI_CAT[v('cat')] : CLI_CAT[cliGuess(old)] + ' (devinée)') + ' → ' + CLI_CAT[cat]); }
    if (!ch.length) return { erreur: 'rien à changer : dis le nouveau nom ou la catégorie (particulier, entreprise, garagiste)' };
    return { kind: 'cliedit', title: 'Modifier le client ' + old, preview: 'Client : ' + old + (c.tel ? ' · +' + c.tel : ' · sans numéro') + '\n' + ch.join('\n') + (P.name ? '\nLe nouveau nom passe aussi sur ses factures, devis, réparations, rendez-vous et véhicules.' : ''), ok: 'modifier ce client', payload: P };
  }
  if (name === 'commande_fournisseur') {
    const sups = await fsQuery(tok, 'suppliers', ['name', 'phone']), n = aiNorm(a.fournisseur), hit = sups.filter(s => aiNorm(s.name) === n).concat(sups.filter(s => aiNorm(s.name) !== n && (aiNorm(s.name).indexOf(n) >= 0 || n.indexOf(aiNorm(s.name)) >= 0)));
    if (!hit.length) return { impossible: 'aucun fournisseur « ' + a.fournisseur + ' » ; fournisseurs : ' + sups.slice(0, 15).map(s => s.name).join(', ') };
    if (hit.length > 1 && aiNorm(hit[0].name) !== n) return { erreur: 'plusieurs fournisseurs : ' + hit.slice(0, 6).map(s => s.name).join(' ; ') + '. Demande lequel.' };
    const S = hit[0], all = await prodAll(env), items = [];
    for (const l of (a.lignes || []).slice(0, 40)) { const q = r3(+l.quantite || 0); if (!(q > 0)) return { erreur: 'quantité manquante pour « ' + l.produit + ' »' }; const h = prodFind(all, l.produit).filter(p => !p.own); if (!h.length) return { impossible: 'aucun produit « ' + l.produit + ' » ; il faut d\'abord le créer (« + Nouveau produit »)' }; if (h.length > 1) return { erreur: 'plusieurs produits pour « ' + l.produit + ' » : ' + h.slice(0, 6).map(x => x.name).join(' ; ') + '. Demande lequel.' }; items.push({ pid: h[0].id, name: h[0].name, ref: h[0].ref || '', cat: h[0].cat || '', qty: q, got: 0, bil: 0, cost: 0 }); }
    if (!items.length) return { erreur: 'il manque les produits et les quantités' };
    /* Une commande attend déjà chez ce fournisseur : on la complète au lieu d'en faire une 2e (demande du propriétaire, 13/12/2026 : « le logiciel le prend comme deux commandes différentes »). */
    if (!a.nouvelle_commande) { try { const sf0 = await fsGet('suppliers/' + S.id, tok), OS0 = (sf0 && fsVal(sf0.orders)) || {}, op = Object.keys(OS0).map(k => Object.assign({ oid: k }, OS0[k])).filter(o => o && !o.closed && !o.cancelled).sort((x, y) => (+y.createdAt || 0) - (+x.createdAt || 0))[0]; if (op) return { erreur: 'la commande ' + (op.no || op.oid) + ' attend déjà chez ' + S.name + ' (' + (op.items || []).map(i => i.name + ' × ' + i.qty).join(', ').slice(0, 300) + '). Si Mandiaye corrige ou complète une commande, utilise modifier_commande_fournisseur sur ' + (op.no || op.oid) + ' avec la liste complète. Seulement s\'il veut clairement une 2e commande à part : refais commande_fournisseur avec nouvelle_commande = true.' }; } catch (e) {} }
    if (a.avec_prix) for (const i of items) { try { const pv = await fsGet('productsPrivate/' + i.pid, tok); i.cost = Math.max(0, Math.round(+(pv && fsVal(pv.cost)) || 0)); } catch (e) {} }
    let dpc = ''; try { const sf = await fsGet('suppliers/' + S.id, tok), OS = (sf && fsVal(sf.orders)) || {}, sg = L => (L || []).map(i => i.pid + ':' + i.qty).sort().join('|'), me = sg(items); const o = Object.values(OS).find(o => o && !o.closed && Date.now() - (+o.createdAt || 0) < 3 * 864e5 && sg(o.items) === me); if (o) dpc = '⚠️ La même commande (' + (o.no || '') + ') attend déjà chez ' + S.name + ' : vérifiez que ce n\'est pas un doublon.\n\n'; } catch (e) {}
    return { kind: 'cmdfourn', title: 'Commande chez ' + S.name, preview: dpc + 'Commande chez ' + S.name + (a.avec_prix ? ' (avec les prix actuels)' : ' (sans prix : le fournisseur les donnera)') + '\n' + items.map(i => '• ' + i.name + ' × ' + i.qty + (i.cost ? ' à ' + fmtF(i.cost) + ' F' : '')).join('\n') + '\nElle reste modifiable dans Achats › Commandes ; elle ne compte dans aucun chiffre avant « Valider l\'achat ».', ok: 'créer cette commande', payload: { sid: S.id, sname: S.name, items } };
  }
  if (name === 'modifier_commande_fournisseur') {
    const sups = await fsQuery(tok, 'suppliers', ['name', 'phone']), n = aiNorm(a.fournisseur), hit = sups.filter(s => aiNorm(s.name) === n).concat(sups.filter(s => aiNorm(s.name) !== n && (aiNorm(s.name).indexOf(n) >= 0 || n.indexOf(aiNorm(s.name)) >= 0)));
    if (!hit.length) return { impossible: 'aucun fournisseur « ' + a.fournisseur + ' »' };
    if (hit.length > 1 && aiNorm(hit[0].name) !== n) return { erreur: 'plusieurs fournisseurs : ' + hit.slice(0, 6).map(s => s.name).join(' ; ') + '. Demande lequel.' };
    const S = hit[0], sf = await fsGet('suppliers/' + S.id, tok), OS = (sf && fsVal(sf.orders)) || {}, want = String(a.numero || '').trim().toUpperCase();
    const list = Object.keys(OS).map(k => Object.assign({ oid: k }, OS[k])).filter(o => o && o.items);
    const O = want ? list.find(o => String(o.no || o.oid).toUpperCase() === want || String(o.no || o.oid).toUpperCase().endsWith('-' + want.replace(/^A?\d{4}-?/, '').padStart(5, '0'))) : list.filter(o => !o.closed && !o.cancelled).sort((x, y) => (+y.createdAt || 0) - (+x.createdAt || 0))[0];
    if (!O) return { impossible: want ? 'pas de commande ' + a.numero + ' chez ' + S.name : 'aucune commande ouverte chez ' + S.name + ' : utilise commande_fournisseur' };
    if (O.cancelled) return { impossible: 'la commande ' + (O.no || O.oid) + ' est annulée' };
    if (O.closed) return { impossible: 'la commande ' + (O.no || O.oid) + ' est terminée (tout est passé en achat) ; pour rendre : « Retour au fournisseur » dans le logiciel' };
    const all = await prodAll(env), items = [], seen = {}, warn = [];
    for (const l of (a.lignes || []).slice(0, 60)) {
      const q = r3(+l.quantite || 0), cur = (O.items || []).find(i => aiNorm(i.name) === aiNorm(l.produit) || (i.ref && aiNorm(i.ref) === aiNorm(l.produit)));
      let pid, nm, ref, cat;
      if (cur) { pid = cur.pid; nm = cur.name; ref = cur.ref || ''; cat = cur.cat || ''; }
      else { const h = prodFind(all, l.produit).filter(p => !p.own); if (!h.length) return { impossible: 'aucun produit « ' + l.produit + ' » ; il faut d\'abord le créer' }; const inO = h.filter(p => (O.items || []).some(i => i.pid === p.id)), hh = inO.length === 1 ? inO : h; if (hh.length > 1) return { erreur: 'plusieurs produits pour « ' + l.produit + ' » : ' + hh.slice(0, 6).map(x => x.name).join(' ; ') + '. Demande lequel.' }; pid = hh[0].id; nm = hh[0].name; ref = hh[0].ref || ''; cat = hh[0].cat || ''; }
      if (seen[pid]) { seen[pid].qty = r3(seen[pid].qty + q); continue; }
      const old = (O.items || []).find(i => i.pid === pid) || {}, got = +old.got || 0, it = Object.assign({}, old, { pid, name: nm, ref, cat, qty: q, got, bil: +old.bil || 0, cost: +old.cost || 0 });
      if (q < got) { it.qty = got; warn.push(nm + ' : ' + got + ' déjà reçu(s), la quantité reste à ' + got); }
      if (it.qty > 0) { items.push(it); seen[pid] = it; }
    }
    for (const i of (O.items || [])) if (!seen[i.pid] && (+i.got || 0) > 0) { items.push(Object.assign({}, i, { qty: i.got })); warn.push(i.name + ' : déjà reçu(s), gardé avec ' + i.got); }
    if (!items.length) return { erreur: 'la commande serait vide : pour l\'annuler, il faut le faire dans le logiciel (Achats › Commandes › Annuler, avec le motif)' };
    const before = (O.items || []).map(i => '• ' + i.name + ' × ' + i.qty).join('\n'), after = items.map(i => { const o = (O.items || []).find(x => x.pid === i.pid); return '• ' + i.name + ' × ' + i.qty + (!o ? ' (nouveau)' : o.qty !== i.qty ? ' (avant ' + o.qty + ')' : ''); }).join('\n'), gone = (O.items || []).filter(i => !seen[i.pid] && !((+i.got || 0) > 0)).map(i => '• ' + i.name + ' × ' + i.qty + ' (retiré)');
    return { kind: 'cmdedit', title: 'Modifier la commande ' + (O.no || O.oid), preview: 'Même commande ' + (O.no || O.oid) + ' chez ' + S.name + ' (pas de nouvelle commande)\nAvant :\n' + before + '\nAprès :\n' + after + (gone.length ? '\n' + gone.join('\n') : '') + (warn.length ? '\n⚠️ ' + warn.join(' ; ') : '') + (O.sentAt ? '\nElle a déjà été envoyée au fournisseur : renvoyez-la s\'il le faut (Achats › Commandes › WhatsApp).' : ''), ok: 'modifier cette commande', payload: { sid: S.id, sname: S.name, oid: O.oid, no: O.no || O.oid, items } };
  }
  return { erreur: 'outil inconnu' };
}
/* Fait l'action après le « oui » (mêmes règles que les pages du logiciel). */
async function aiTaskDo2(env, t) {
  const tok = await saToken(env), root = FS.replace('https://firestore.googleapis.com/v1/', ''), p = t.payload, rid = () => 'ia' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const BY = t.who ? { by: t.who.email, byName: t.who.name + (t.via || ' (par WhatsApp)') } : { by: 'assistant', byName: 'Mandiaye (par WhatsApp)' }, WHO = t.who ? t.who.name : 'Mandiaye';
  const jr = (type, text) => bossDoc(root, 'journal', 'boss-' + rid(), Object.assign({ type, text: WHO + (t.via || ' (par WhatsApp, avec l\'assistant)') + ' : ' + text }, BY));
  const now = Date.now(), year = new Date().getFullYear(), day = new Date().toISOString().slice(0, 10);
  if (t.kind === 'lot') {
    const W = { email: t.who ? t.who.email : 'assistant', name: WHO, via: t.via || ' (par WhatsApp)' };
    if (p.action === 'nouveau') {
      const lid = 'lot' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), doc = Object.assign({}, p.doc, { by: W.email, byName: WHO + W.via, at: Date.now() });
      await fsCommitTx(tok, null, [bossDoc(root, 'cultures', lid, doc), jr('stock', 'chargement de ' + doc.q + ' ' + (doc.unit || '') + ' de ' + doc.pname + ' pour ' + doc.dest)]);
      let fr = ''; if ((p.frais || []).length) { const r = await lotFrais(env, Object.assign({ id: lid }, doc), p.frais, p.mode, W).catch(e => ({ error: String(e && e.message || e) })); fr = r.error ? '\n⚠️ Les frais ne sont pas notés (' + r.error + ') : ajoutez-les sur la page du chargement.' : (r.total ? '\nFrais notés dans Dépenses : ' + fmtF(r.total) + ' F.' : '') + (r.pend ? '\nFrais à la charge du vendeur : ' + fmtF(r.pend) + ' F (comptés quand il remet l\'argent).' : ''); }
      return 'Fait : chargement enregistré (' + doc.q + ' ' + (doc.unit && doc.q > 1 && doc.unit !== 'kg' && !/s$/.test(doc.unit) ? doc.unit + 's' : (doc.unit || '')) + ' de ' + doc.pname + ' → ' + doc.dest + ').' + fr + '\nÀ voir dans Produits › Chargements.';
    }
    const L = await lotGet(tok, p.lot); if (!L) return 'Pas enregistré : ce chargement n\'existe plus.';
    if (p.action === 'frais') { const r = await lotFrais(env, L, p.frais, p.mode, W); return r.error ? 'Pas enregistré : ' + r.error : 'Fait : ' + [r.total ? 'frais notés dans Dépenses (' + fmtF(r.total) + ' F)' : '', r.pend ? 'frais à la charge du vendeur (' + fmtF(r.pend) + ' F, comptés quand il remet l\'argent)' : ''].filter(Boolean).join(' et ') + ', dans le chargement ' + lotTxt(L) + '.'; }
    if (p.action === 'vendeur') {
      const g = (L.vend || []).reduce((t, x) => t + (+x.q || 0), 0), tq = p.out.reduce((t, x) => t + x.q, 0); if (tq > r3((+L.q || 0) - g) + 1e-6) return 'Pas enregistré : il ne reste que ' + r3((+L.q || 0) - g) + ' à donner.';
      const vend = (L.vend || []).map(x => { const o = p.out.find(y => y.add && y.id === x.id); return o ? Object.assign({}, x, { q: r3((+x.q || 0) + o.q) }) : x; }).concat(p.out.filter(o => !o.add).map(o => { const x = Object.assign({}, o); delete x.add; return x; }));
      await fsCommitTx(tok, null, [fsUpd(root, 'cultures/' + L.id, { vend })]); return 'Fait : ' + p.out.map(o => o.name + ' reçoit ' + o.q).join(', ') + ' (chargement ' + lotTxt(L) + ').';
    }
    const V = (L.vend || []).find(x => x.id === p.v); if (!V) return 'Pas enregistré : ce vendeur n\'est plus dans le chargement.';
    if (p.action === 'vendu') { const r = await lotSell(env, L, V, p.lignes, W); return r.error ? 'Pas enregistré : ' + r.error : 'Fait : facture ' + r.no + ' à crédit au nom de ' + V.name + ' : ' + fmtF(r.total) + ' F' + (r.com ? ' (ventes ' + fmtF(r.gross) + ' F − sa commission ' + fmtF(r.com) + ' F)' : '') + (r.av ? ', dont ' + fmtF(r.av) + ' F payés avec son avance' : '') + '. Il lui reste ' + r.left + '.' + (r.sent === 'ok' ? ' La facture est partie sur son WhatsApp.' : '\n⚠️ La facture n\'est pas partie sur son WhatsApp (' + r.sent + ').'); }
    if (p.action === 'argent') {
      const r = await lotRemise(env, L, V, p.m, p.mode, W, p.fids || null, true); if (r.error) return 'Pas enregistré : ' + r.error + '.';
      return 'Fait : ' + (r.m ? fmtF(r.m) + ' F remis par ' + V.name + (r.av ? ' (dont ' + fmtF(r.av) + ' F d\'avance : ses ventes ne sont pas encore dites ; elle paiera ses prochaines ventes)' : '') : 'pour ' + V.name) + (r.fp ? (r.m ? ' + ' : ' : ') + 'ses frais ' + fmtF(r.fp) + ' F (' + r.lab + ') payés avec l\'argent des ventes, notés dans Dépenses' : '') + '. Il doit encore ' + fmtF(r.left) + ' F sur ce chargement.';
    }
    if (p.action === 'perdu') { if (p.q > await lotLeft(tok, L, V) + 1e-6) return 'Pas enregistré : il ne lui reste plus autant.';
      const row = { v: V.id, q: p.q, k: p.k, why: '', d: day, at: Date.now(), by: W.email };
      /* Revenus d'un chargement sorti du stock (19/12/2026) : ils rentrent dans le stock du lieu d'où ils sont partis. */
      if (p.k === 'retour' && L.stk && L.stk.on && L.stk.site) {
        const root = FS.replace('https://firestore.googleapis.com/v1/', ''), tx = await fsTx(tok), f = await fsGetTx(tok, 'products/' + L.pid, tx), lf = await fsGetTx(tok, 'cultures/' + L.id, tx); if (!f || !lf) return 'Pas enregistré : chargement ou produit introuvable.';
        const stock = Object.assign({}, fsVal(f.stock) || {}), site = L.stk.site, after = r3((+stock[site] || 0) + p.q); stock[site] = after; const tot = Object.keys(stock).reduce((x, k) => x + (+stock[k] || 0), 0), st0 = fsVal(lf.stk) || {};
        row.stk = true;
        await fsCommitTx(tok, tx, [fsUpd(root, 'products/' + L.pid, { stock, qty: tot, inStock: tot > 0, updatedAt: Date.now(), updatedBy: 'assistant' }),
          bossDoc(root, 'stockMoves', rid(), { productId: L.pid, name: String(L.pname || '').slice(0, 120), site, type: 'entree', delta: p.q, after, reason: 'Revenus du chargement · ' + V.name, doc: 'lot:' + L.id, by: W.email, byName: W.name }),
          fsUpd(root, 'cultures/' + L.id, { pertes: (fsVal(lf.pertes) || []).concat([row]), stk: Object.assign({}, st0, { q: Math.max(0, r3((+st0.q || 0) - p.q)) }) })]);
        return 'Fait : ' + p.q + ' revenus chez nous (' + V.name + '), remis dans le stock de ' + site + '.';
      }
      await fsCommitTx(tok, null, [lotAdd(L.id, 'pertes', [row])]); return 'Fait : ' + p.q + (p.k === 'retour' ? ' revenus chez nous' : ' perdus') + ' (' + V.name + ').'; }
    return 'Je ne sais pas faire cela.';
  }
  if (t.kind === 'rdvmark') {
    /* Relu juste avant d'écrire : un rendez-vous changé entre-temps (déjà noté dans le logiciel) n'est pas touché. Mêmes cases que la page (pres / abs / cancel…). */
    const f = await fsGet('appointments/' + p.id, tok); if (!f) return 'Pas enregistré : ce rendez-vous n\'existe plus.';
    const cur = fsVal(f.status) || ''; if (cur !== p.prev) return 'Pas enregistré : ce rendez-vous a changé entre-temps (il est maintenant « ' + RDV_ET({ status: cur, date: fsVal(f.date) || '' }, day) + ' »). Regardez Atelier › Rendez-vous.';
    const mk = { at: now, by: BY.by, byName: BY.byName }, d = p.st === 'annule' ? { status: 'annule', cancelReason: p.why || '', cancelAt: now, cancelBy: BY.by, cancelByName: BY.byName } : p.st === 'absent' ? { status: 'absent', abs: mk } : { status: 'arrive', pres: mk };
    const when = (p.date ? ' du ' + p.date.slice(8, 10) + '/' + p.date.slice(5, 7) + '/' + p.date.slice(0, 4) : '') + (p.time ? ' à ' + p.time : '') + (p.plate ? ' (' + p.plate + ')' : '');
    const W = [fsUpd(root, 'appointments/' + p.id, d), jr('atelier', p.st === 'annule' ? 'rendez-vous de ' + p.name + when + ' annulé' + (p.why ? ' : ' + p.why : '') : p.name + (p.st === 'absent' ? ' absent' : ' présent') + ' au rendez-vous' + when)];
    if (p.st === 'arrive' && p.repairId) W.push({ update: { name: root + '/repairs/' + p.repairId, fields: toFs({ pause: { back: mk } }).mapValue.fields }, updateMask: { fieldPaths: ['pause.back'] }, currentDocument: { exists: true } });
    await fsCommitTx(tok, null, W);
    if (p.st === 'annule') return 'Fait : rendez-vous de ' + p.name + when + ' annulé. Il reste dans l\'historique des rendez-vous.';
    if (p.st === 'absent') return 'Fait : ' + p.name + ' noté absent' + when + '. Le rendez-vous reste dans l\'historique ; pour lui en donner un autre, dites-moi le jour et l\'heure.';
    return 'Fait : ' + p.name + ' noté présent' + when + '.' + (p.repairId ? ' Sa réparation en attente reprend.' : ' Pour ouvrir sa réparation, demandez-moi la fiche de réception (ou faites-la dans le logiciel : Atelier › Rendez-vous › « Fiche de réception »).');
  }
  if (t.kind === 'expcat') { await fsCommitTx(tok, null, [expCatAdd(root, p.cat), jr('depense', 'nouvelle catégorie de dépense « ' + p.cat + ' »')]); return 'Fait : la catégorie « ' + p.cat + ' » est dans la liste des dépenses.'; }
  if (t.kind === 'expedit') {
    /* Relu juste avant d'écrire : une dépense annulée entre-temps n'est pas touchée. Seuls cat / act / note changent ; l'ancienne valeur est gardée (catOld, actOld). */
    const W = [], done = [];
    for (const it of p.items || []) { const f = await fsGet('expenses/' + it.id, tok).catch(() => null); if (!f || fsVal(f.status) === 'annulee') continue; const up = { editAt: now, editBy: BY.by, editByName: BY.byName }; if (p.cat && fsVal(f.cat) !== p.cat) { up.cat = p.cat; up.catOld = fsVal(f.cat) || ''; } if (p.act && fsVal(f.act) !== p.act) { up.act = p.act; up.actOld = fsVal(f.act) || ''; } if (p.note) up.note = p.note;
      /* Culture du Suivi des cultures (18/12/2026) : « - » = retirer la culture ; reliée = toujours Saloum Agro. */
      if (p.culture === '-' && fsVal(f.culture)) { up.culture = ''; up.cultureName = ''; } else if (p.culture && p.culture !== '-' && fsVal(f.culture) !== p.culture) { up.culture = p.culture; up.cultureName = p.cultureName || ''; if (fsVal(f.act) !== 'agro' && !up.act) { up.act = 'agro'; up.actOld = fsVal(f.act) || ''; } }
      if (Object.keys(up).length > 3) { W.push(fsUpd(root, 'expenses/' + it.id, up)); done.push(fmtF(it.amount) + ' F'); } }
    if (!W.length) return 'Rien à changer : ces dépenses sont déjà comme demandé (ou annulées).';
    await fsCommitTx(tok, null, (p.newCat && p.cat ? [expCatAdd(root, p.cat)] : []).concat(W, [jr('depense', 'dépenses corrigées (' + done.join(', ') + ')' + (p.cat ? ' → catégorie « ' + (EXP_CAT[p.cat] || p.cat) + ' »' : '') + (p.act ? ' → activité ' + p.act : ''))]));
    return 'Fait : ' + done.length + ' dépense' + (done.length > 1 ? 's' : '') + ' corrigée' + (done.length > 1 ? 's' : '') + ' (' + done.join(', ') + ')' + (p.cat ? ', maintenant dans « ' + (EXP_CAT[p.cat] || p.cat) + ' »' : '') + (p.newCat ? ' (nouvelle catégorie ajoutée à la liste)' : '') + (p.culture === '-' ? ', plus reliée(s) à une culture' : p.culture ? ', comptée(s) dans la culture ' + (p.cultureName || '') : '') + '.';
  }
  if (t.kind === 'vente') {
    const VC = p.ven && p.ven.com > 0 ? await expCatFind(tok, 'Commission vendeur').catch(() => null) : null, VV = p.ven ? VENDEUSES.find(v => v.id === p.ven.id) : null;
    for (let tries = 0; tries < 3; tries++) {
      const tx = await fsTx(tok), cid = p.co === 'SUNUS' ? 'fac-SUNUS-' + year : 'ventes-' + year, cf = await fsGetTx(tok, 'counters/' + cid, tx), n = ((cf && fsVal(cf.n)) || 0) + 1, no = p.prefix + year + '-' + ('0000' + n).slice(-5);
      const writes = [], low = [], seen = {}, pw = {}, hvd = {};
      /* Le même produit sur plusieurs lignes (plusieurs prix, 18/12/2026 : chargements) : le stock de la 2e ligne part de ce qu'a laissé la 1re, et la fiche est écrite une seule fois. */
      for (const it of p.items.filter(i => i.pid && !p.nostock)) {
        const f = seen[it.pid] ? seen[it.pid].f : await fsGetTx(tok, 'products/' + it.pid, tx); if (!f) continue;
        const own = fsVal(f.own), stock = seen[it.pid] ? seen[it.pid].stock : Object.assign({}, fsVal(f.stock) || {}), qty0 = fsVal(f.qty); let before = typeof stock[p.site] === 'number' ? stock[p.site] : null; seen[it.pid] = { f, stock };
        if (before === null && typeof qty0 !== 'number' && !own) continue; before = before || 0;
        /* La récolte dite avant la vente (19/12/2026) entre d'abord, une seule fois par produit, avec son champ. */
        const hv = !hvd[it.pid] && (p.harv || []).find(h => h.pid === it.pid); if (hv) { hvd[it.pid] = 1; before = r3(before + hv.q); writes.push(bossDoc(root, 'stockMoves', rid(), Object.assign({ productId: it.pid, name: it.name.slice(0, 120), site: p.site, type: 'entree', delta: hv.q, after: before, reason: 'Production (récolte, pêche)' + (hv.qual ? ' · ' + hv.qual : '') + ' · ' + hv.champ, doc: 'recolte:' + day }, BY))); }
        let after = r3(before - it.qty);
        if (after < 0 && own) { const got = r3(-after); before = r3(before + got); after = 0; writes.push(bossDoc(root, 'stockMoves', rid(), Object.assign({ productId: it.pid, name: it.name.slice(0, 120), site: p.site, type: 'entree', delta: got, after: before, reason: 'Production (récolte, pêche) · d\'après la vente', doc: 'recolte:' + day }, BY))); }
        if (after < 0) return 'Pas enregistré : stock insuffisant pour ' + it.name + ' à ' + p.site + ' (il en reste ' + before + '). Corrigez la vente.';
        stock[p.site] = after; const tot = Object.keys(stock).reduce((s, k) => s + (+stock[k] || 0), 0), min = +fsVal(f.min) || 0;
        if (!own && (after <= 0 || (min && after <= min))) low.push(it.name + ' : ' + after + ' à ' + p.site);
        pw[it.pid] = fsUpd(root, 'products/' + it.pid, { stock: Object.assign({}, stock), qty: tot, inStock: tot > 0, updatedAt: now, updatedBy: 'assistant' });
        writes.push(bossDoc(root, 'stockMoves', rid(), Object.assign({ productId: it.pid, name: it.name.slice(0, 120), site: p.site, type: 'vente', delta: -it.qty, after, reason: 'Vente au comptoir', doc: no }, BY)));
      }
      Object.keys(pw).forEach(k => writes.push(pw[k]));
      const base = Object.assign({ no, items: p.items, total: p.ttc, company: p.co, pay: p.pay, received: p.pay === 'credit' ? 0 : p.ttc, change: 0, site: p.site, status: 'validee', day, act: p.act, acct: p.acct }, BY);
      if (p.rate) base.sub = { ht: p.ht, tva: p.tva, rate: p.rate };
      if (p.client) base.client = p.client; if (p.clientKey) base.clientKey = p.clientKey;
      if (+p.disc > 0) base.discount = +p.disc;
      if (p.nostock) base.nostock = true; /* vendu d'un chargement déjà sorti du stock : l'annuler ou la modifier ne touche pas au stock */
      if (p.pay === 'credit') { base.due = p.ttc; base.paid = 0; }
      if (p.split && p.split.length) base.split = p.split;
      writes.push({ update: { name: root + '/counters/' + cid, fields: { n: { integerValue: String(n) } } } });
      const sid = rid();
      /* Vendu par une vendeuse de la maison : sa commission (dépense « Commission vendeur ») entre avec la vente, du même compte ; la vente garde le lien (vendeuse.exp). */
      if (VV && VC) { const vx = venExp(root, VC, VV, { id: sid, no, day, pay: p.split && p.split[0] ? p.split[0].m : p.pay, acct: p.acct, items: p.items }, BY, writes); if (vx) { base.vendeuse = vx; p._ven = vx; } }
      writes.push(bossDoc(root, 'sales', sid, base));
      (p.split || []).forEach(l => { const pd = Object.assign({ saleId: sid, saleNo: no, clientName: (p.client && p.client.name) || '', amount: l.a, mode: l.m, act: p.act }, BY); if (p.acct) pd.acct = p.acct; if (p.clientKey) pd.clientKey = p.clientKey; writes.push(bossDoc(root, 'payments', rid(), pd)); });
      writes.push(jr(p.pay === 'credit' && !p.split ? 'vente' : 'argent', 'vente ' + no + ' · ' + fmtF(p.ttc) + ' F (' + (p.split ? p.split.map(l => fmtF(l.a) + ' F ' + (PAY_N[l.m] || 'Virement')).join(' + ') : PAY_N[p.pay]) + ')' + (p.client && p.client.name ? ' · ' + p.client.name : '')));
      try { await fsCommitTx(tok, tx, writes); } catch (e) { if (tries < 2) continue; throw e; }
      PROD_CACHE = null; p._sid = sid; p._no = no;
      if (p.clientKey && p.client && p.client.name) { try { await fsCommitTx(tok, null, [{ update: { name: root + '/clients/' + p.clientKey, fields: toFs({ name: p.client.name, phone: p.client.phone, updatedAt: now, updatedBy: 'assistant' }).mapValue.fields }, currentDocument: { exists: false } }]); } catch (e) {} }
      let sent = '';
      /* Pas de numéro de client (ou envoi refusé par le vendeur) : la facture part en PDF à celui qui a fait la vente (équipe ou Mandiaye). */
      if (!p.quiet && !(p.send && p.clientKey)) { try { const me = t.who ? keyOfPhone(t.who.tel || '') : (await aiConf()).boss; if (/^\d{11,15}$/.test(me || '')) { const e = await sendSaleInvoice(env, sid, me).catch(x => String(x && x.message || x)); if (!e) { sent = '\nLa facture est partie en PDF sur votre WhatsApp.'; p.send = true; } } } catch (e) {} }
      if (!p.quiet && p.send && p.clientKey && !sent) { const e = await sendSaleInvoice(env, sid, p.clientKey).catch(x => String(x && x.message || x)); sent = e ? '\nLa facture n\'est pas partie (' + e + ') : envoyez-la depuis Caisse › Ventes du jour.' : '\nLa facture est partie en PDF sur le WhatsApp du client.'; }
      return 'Fait : vente ' + no + ' de ' + fmtF(p.ttc) + ' F enregistrée (' + (p.split ? p.split.map(l => fmtF(l.a) + ' F ' + (PAY_N[l.m] || 'Virement')).join(' + ') : PAY_N[p.pay]) + ').' + sent + (p._ven ? '\n👩 Commission de ' + p._ven.name + ' : ' + fmtF(p._ven.com) + ' F, notée dans Dépenses (elles la gardent sur l\'argent).' : '') + (low.length ?'\n⚠️ Stock bas après cette vente : ' + low.join(' ; ') + '. Pensez à commander.' : '') + (p.send ? '' : '\nPour envoyer la facture en PDF : Caisse › Ventes du jour › ' + no + '.');
    }
  }
  if (t.kind === 'factedit') {
    const tx = await fsTx(tok), sf = await fsGetTx(tok, 'sales/' + p.id, tx); if (!sf) return 'Cette facture n\'existe plus.';
    const s = {}; Object.keys(sf).forEach(k => { s[k] = fsVal(sf[k]); }); if (s.status === 'annulee') return 'Cette facture a été annulée entre-temps : rien n\'est changé.';
    if (Math.round(+s.total || 0) !== p.before.total) return 'La facture a changé depuis (total ' + fmtF(+s.total || 0) + ' F) : redemandez la modification.';
    const d = {}; (s.items || []).forEach(i => { if (i.pid) d[i.pid] = (d[i.pid] || 0) - (+i.qty || 0); }); p.items.forEach(i => { if (i.pid) d[i.pid] = (d[i.pid] || 0) + (+i.qty || 0); });
    const writes = [], nameOf = pid => ((p.items.concat(s.items || []).find(i => i.pid === pid)) || {}).name || '';
    for (const pid of Object.keys(d).filter(k => !s.nostock && Math.abs(d[k]) > 1e-9)) {
      const f = await fsGetTx(tok, 'products/' + pid, tx); if (!f) continue; const stock = Object.assign({}, fsVal(f.stock) || {}); if (typeof stock[p.site] !== 'number' && typeof fsVal(f.qty) !== 'number') continue;
      const after = r3((+stock[p.site] || 0) - d[pid]); stock[p.site] = after; const tot = Object.keys(stock).reduce((x, k) => x + (+stock[k] || 0), 0);
      writes.push(fsUpd(root, 'products/' + pid, { stock, qty: tot, inStock: tot > 0, updatedAt: now, updatedBy: 'assistant' }));
      writes.push(bossDoc(root, 'stockMoves', rid(), Object.assign({ productId: pid, name: nameOf(pid).slice(0, 120), site: p.site, type: 'correction', delta: -d[pid], after, reason: 'Facture ' + p.no + ' modifiée : ' + p.why.slice(0, 80), doc: p.no }, BY)));
    }
    const up = { items: p.items, total: p.ttc, client: p.cl, editedAt: now, editedBy: BY.by }, del = [];
    if (s.sub || p.rate) up.sub = Object.assign({}, s.sub || {}, { ht: p.ht, tva: p.tva, rate: p.rate });
    if (+p.disc > 0) up.discount = +p.disc; else if (s.discount) del.push('discount');
    if (p.ck) up.clientKey = p.ck;
    let conv = 0;
    if (p.rest) { conv = p.before.total; up.pay = 'credit'; up.paid = 0; up.due = p.ttc; del.push('received', 'change'); }
    else if (s.pay === 'credit') { const paid = +s.paid || 0; up.due = Math.max(0, p.ttc - paid); }
    else { up.received = Math.max(+s.received || 0, p.ttc); up.change = Math.max(0, up.received - p.ttc); }
    up.edits = (s.edits || []).concat([{ at: now, by: BY.by, byName: BY.byName, why: p.why, before: { total: p.before.total, n: p.before.items.length, client: p.before.client, pay: p.before.pay }, after: { total: p.ttc, n: p.items.length, client: p.cl.name, pay: up.pay || s.pay } }]);
    const w = fsUpd(root, 'sales/' + p.id, up); w.updateMask.fieldPaths = w.updateMask.fieldPaths.concat(del); writes.push(w);
    if (conv > 0) { const pd = Object.assign({ saleId: p.id, saleNo: p.no, clientName: p.cl.name, amount: conv, mode: s.pay, acct: s.acct || '', act: s.act || '' }, BY); if (p.ck) pd.clientKey = p.ck; const pw = bossDoc(root, 'payments', rid(), pd); if (s.at) pw.update.fields.at = { timestampValue: new Date(s.at).toISOString() }; writes.push(pw); }
    writes.push(jr('vente', 'facture ' + p.no + ' modifiée : ' + fmtF(p.before.total) + ' F → ' + fmtF(p.ttc) + ' F · ' + p.why + (conv ? ' · déjà payé ' + fmtF(conv) + ' F, reste ' + fmtF(p.ttc - conv) + ' F' : '')));
    await fsCommitTx(tok, tx, writes); PROD_CACHE = null;
    return 'Fait : facture ' + p.no + ' modifiée (' + fmtF(p.before.total) + ' F → ' + fmtF(p.ttc) + ' F)' + (conv ? ', il reste ' + fmtF(p.ttc - conv) + ' F à payer' : '') + '.';
  }
  /* Annuler une facture, toujours avec son motif (demande du propriétaire, 13/12/2026 : « possible pour toutes les factures qui s'affichent là-bas, mais toujours avec motif ») :
     pour Cheikh et les propriétaires, depuis la fiche de la facture (route /wa/vente/annuler). Le stock revient, le devis lié repasse « en attente »,
     la réparation liée revient à « prête, à facturer » (on peut refaire la facture), et ses paiements ne comptent plus (caisses.js, tableau.js, compta.js, agro.js). */
  if (t.kind === 'venteannul') {
    const BYc = { by: t.who.email, byName: t.who.name };
    const tx = await fsTx(tok), sf = await fsGetTx(tok, 'sales/' + p.id, tx); if (!sf) return 'Cette facture n\'existe plus.';
    const s = {}; Object.keys(sf).forEach(k => { s[k] = fsVal(sf[k]); }); if (s.status === 'annulee') return 'Cette facture est déjà annulée.';
    const no = s.no || p.id, site = s.site || '', writes = [], tot = {};
    (s.nostock ? [] : s.items || []).forEach(i => { if (i.pid && +i.qty > 0) tot[i.pid] = (tot[i.pid] || 0) + (+i.qty); });
    for (const pid of Object.keys(tot)) {
      const f = await fsGetTx(tok, 'products/' + pid, tx); if (!f || !site) continue; const stock = Object.assign({}, fsVal(f.stock) || {});
      const after = r3((+stock[site] || 0) + tot[pid]); stock[site] = after; const all = Object.keys(stock).reduce((x, k) => x + (+stock[k] || 0), 0);
      const nm = ((s.items || []).find(i => i.pid === pid) || {}).name || '';
      writes.push(fsUpd(root, 'products/' + pid, { stock, qty: all, inStock: all > 0, updatedAt: now, updatedBy: BYc.by }));
      writes.push(bossDoc(root, 'stockMoves', rid(), Object.assign({ productId: pid, name: String(nm).slice(0, 120), site, type: 'retour', delta: tot[pid], after, reason: 'Annulation vente ' + no + ' : ' + p.why.slice(0, 80), doc: no }, BYc)));
    }
    writes.push(fsUpd(root, 'sales/' + p.id, { status: 'annulee', cancelReason: p.why, cancelBy: BYc.by, cancelAt: now }));
    /* Vendue par une vendeuse de la maison : sa commission est annulée avec la facture (la dépense reste, marquée annulée). */
    if (s.vendeuse && s.vendeuse.exp) { const ef = await fsGetTx(tok, 'expenses/' + s.vendeuse.exp, tx); if (ef && fsVal(ef.status) !== 'annulee') writes.push(fsUpd(root, 'expenses/' + s.vendeuse.exp, { status: 'annulee', cancelReason: cutW('Facture ' + no + ' annulée : ' + p.why, 160), cancelBy: BYc.by, cancelByName: BYc.byName, cancelAt: now })); }
    if (s.repairId) {
      const rf = await fsGetTx(tok, 'repairs/' + s.repairId, tx);
      if (rf && fsVal(rf.saleId) === p.id) {
        const w = fsUpd(root, 'repairs/' + s.repairId, { status: 'terminee', saleCancel: (fsVal(rf.saleCancel) || []).concat([{ no, why: p.why, at: now, by: BYc.by, byName: BYc.byName }]) });
        w.updateMask.fieldPaths = w.updateMask.fieldPaths.concat(['saleId', 'saleNo', 'paidWith', 'payMode', 'paidNow', 'stockOut', 'closedAt', 'steps.facture']); writes.push(w);
      }
    }
    let paid = 0; try { (await fsQuery(tok, 'payments', ['amount', 'mode'], ['saleId', p.id])).forEach(x => { if (x.mode !== 'echange') paid += +x.amount || 0; }); } catch (e) {}
    writes.push(bossDoc(root, 'journal', 'annul-' + rid(), Object.assign({ type: 'annulation', text: BYc.byName + ' a annulé la vente ' + no + ' (' + fmtF(+s.total || 0) + ' F) : ' + p.why }, BYc)));
    await fsCommitTx(tok, tx, writes); PROD_CACHE = null;
    try { const q = await fsQuery(tok, 'quotes', ['status'], ['saleId', p.id]); if (q.length) await fsCommitTx(tok, null, q.map(x => { const w = fsUpd(root, 'quotes/' + x.id, { status: 'attente', backAt: now, backWhy: 'Vente ' + no + ' annulée : ' + p.why, updatedAt: now, updatedBy: BYc.by }); w.updateMask.fieldPaths.push('saleNo', 'saleId'); return w; })); } catch (e) {}
    return 'Fait : vente ' + no + ' annulée' + (Object.keys(tot).length ? ', le stock est revenu' : '') + (s.repairId ? ', la réparation peut être refacturée' : '') + (paid ? ' ; les ' + fmtF(paid) + ' F déjà payés ne comptent plus' : '') + '.';
  }
  if (t.kind === 'envfac') { const e = await sendSaleInvoice(env, p.id, p.to); return e ? 'Pas envoyée (' + e + '). Envoyez-la depuis le logiciel.' : 'Envoyée : facture ' + p.no + ' partie en PDF sur le WhatsApp du client.'; }
  if (t.kind === 'prodedit') {
    await fsCommitTx(tok, null, [fsUpd(root, 'products/' + p.pid, Object.assign({}, p.ch, { updatedAt: now, updatedBy: 'assistant' })), jr('stock', 'fiche de ' + p.name + ' corrigée : ' + Object.keys(p.ch).map(k => ({ name: 'nom', ref: 'référence', warranty: 'garantie' })[k] + ' « ' + p.ch[k] + ' »').join(', '))]); PROD_CACHE = null;
    return 'Fait : ' + (p.ch.name ? p.name + ' s\'appelle maintenant ' + p.ch.name : p.name + ' est corrigé') + '.';
  }
  if (t.kind === 'prodnew') {
    const id = rid(), stock = {}; stock[p.site] = p.q;
    const d = { name: p.name, cat: p.agro ? 'agro' : 'bmw', family: '', unit: p.agro ? 'kg' : 'piece', ref: p.ref, barcode: '', price: p.price, promo: 0, alertAt: 0, desc: '', visible: true, photo: '', photos: [], stock, qty: p.q, inStock: p.q > 0, createdAt: now, createdBy: 'assistant', updatedAt: now, updatedBy: 'assistant' };
    if (p.warranty) d.warranty = p.warranty; if (p.place) d.place = p.place;
    const W = [{ update: { name: root + '/products/' + id, fields: toFs(d).mapValue.fields }, currentDocument: { exists: false } }];
    const pv = {}; if (p.cost > 0) pv.cost = p.cost; if (p.gros > 0) pv.gros = p.gros; if (Object.keys(pv).length) { pv.updatedAt = now; pv.updatedBy = 'assistant (validé)'; W.push({ update: { name: root + '/productsPrivate/' + id, fields: toFs(pv).mapValue.fields } }); }
    if (p.q > 0) W.push(bossDoc(root, 'stockMoves', rid(), Object.assign({ productId: id, name: p.name.slice(0, 120), site: p.site, type: 'entree', delta: p.q, after: p.q, reason: 'Stock de départ' }, BY)));
    W.push(jr('stock', 'nouveau produit « ' + p.name + ' » (' + p.ref + ', ' + fmtF(p.price) + ' F' + (p.q ? ', ' + p.q + ' à ' + p.site : '') + ')'));
    await fsCommitTx(tok, null, W); PROD_CACHE = null;
    return 'Fait : « ' + p.name + ' » est dans les produits (réf. ' + p.ref + ', ' + fmtF(p.price) + ' F' + (p.q ? ', stock ' + p.q + ' à ' + p.site : ', stock 0') + ').';
  }
  if (t.kind === 'prix') {
    /* Prix de vente sur la fiche publique ; prix en gros et prix d'achat dans productsPrivate (jamais vus du vendeur). */
    const W = [], T = [];
    if (p.price > 0) { W.push(fsUpd(root, 'products/' + p.pid, { price: p.price, updatedAt: now, updatedBy: 'assistant' })); T.push('vente ' + fmtF(p.old) + ' F → ' + fmtF(p.price) + ' F'); }
    const pv = {}; if (p.gros > 0) { pv.gros = p.gros; T.push('en gros ' + fmtF(p.gros) + ' F'); } if (p.cost > 0) { pv.cost = p.cost; T.push('achat ' + fmtF(p.cost) + ' F'); }
    if (Object.keys(pv).length) { pv.updatedAt = now; pv.updatedBy = 'assistant (validé)'; W.push({ update: { name: root + '/productsPrivate/' + p.pid, fields: toFs(pv).mapValue.fields }, updateMask: { fieldPaths: Object.keys(pv) } }); }
    W.push(jr('stock', 'prix de ' + p.name + ' : ' + T.join(', ')));
    await fsCommitTx(tok, null, W); PROD_CACHE = null;
    return 'Fait : ' + p.name + ' : ' + T.join(', ') + '.';
  }
  if (t.kind === 'stock') {
    const tx = await fsTx(tok), f = await fsGetTx(tok, 'products/' + p.pid, tx); if (!f) return 'Le produit n\'existe plus.';
    const stock = Object.assign({}, fsVal(f.stock) || {}), before = +stock[p.site] || 0; stock[p.site] = p.n; const tot = Object.keys(stock).reduce((x, k) => x + (+stock[k] || 0), 0);
    await fsCommitTx(tok, tx, [fsUpd(root, 'products/' + p.pid, { stock, qty: tot, inStock: tot > 0, updatedAt: now, updatedBy: 'assistant' }), bossDoc(root, 'stockMoves', rid(), Object.assign({ productId: p.pid, name: p.name.slice(0, 120), site: p.site, type: 'correction', delta: r3(p.n - before), after: p.n, reason: p.why }, BY)), jr('stock', 'stock de ' + p.name + ' à ' + p.site + ' : ' + before + ' → ' + p.n + ' (' + p.why + ')')]); PROD_CACHE = null;
    return 'Fait : stock de ' + p.name + ' à ' + p.site + ' corrigé (' + before + ' → ' + p.n + ').';
  }
  if (t.kind === 'client') {
    try { await fsCommitTx(tok, null, [{ update: { name: root + '/clients/' + p.key, fields: toFs({ name: p.name, phone: p.phone, address: p.address || undefined, cat: p.cat || undefined, createdAt: now, updatedAt: now, updatedBy: BY.by }).mapValue.fields }, currentDocument: { exists: false } }, jr('client', 'nouveau client ' + p.name + ' (+' + p.key + ')')]); }
    catch (e) { return 'Pas créé : ce numéro existe peut-être déjà dans le logiciel.'; }
    try { BOSS_MEM = null; await aiSave(env, '_clientsTous', {}); } catch (e) {}
    return 'Fait : ' + p.name + ' (+' + p.key + ') est dans les clients' + (p.cat ? ' (' + CLI_CAT[p.cat] + ')' : '') + '.';
  }
  if (t.kind === 'cliedit') {
    /* Comme « Modifier le client » + spread() de js/clients.js : la fiche, puis le nom sur ses factures, devis, réparations, rendez-vous et véhicules. */
    const up = { updatedAt: now, updatedBy: BY.by };
    /* Prénom et nom à leur place (16/12/2026 : « les prénoms ne doivent pas être enregistrés à la place des noms ») : sans prénom et nom séparés, la case Nom reste vide (avant : tout le nom y allait) ; le logiciel lit alors le nom entier. */
    if (p.name) { up.name = p.name; up.lastName = p.last != null ? p.last : ''; up.firstName = p.first != null ? p.first : ''; if (p.person) up.person = p.name; if (p.keepOld) up.oldName = p.old; }
    if (p.cat) { up.cat = p.cat; up.catAt = now; up.catBy = BY.by; }
    try { await fsCommitTx(tok, null, [fsUpd(root, 'clients/' + p.key, up), jr('client', 'client ' + p.old + (p.name ? ' renommé ' + p.name : '') + (p.cat ? ' · catégorie ' + CLI_CAT[p.cat] : ''))]); }
    catch (e) { return 'Pas modifié : la fiche de ce client est introuvable.'; }
    let n = 0;
    if (p.name) {
      const W = [], put = (c, id, path, fld, val) => W.push({ update: { name: root + '/' + c + '/' + id, fields: fld }, updateMask: { fieldPaths: [path] }, currentDocument: { exists: true } });
      for (const k of [p.key].concat(p.also || [])) {
        for (const c of ['sales', 'quotes']) (await fsQuery(tok, c, ['client'], ['clientKey', k]).catch(() => [])).forEach(x => { if (x.client && x.client.name !== p.name) put(c, x.id, 'client.name', { client: { mapValue: { fields: { name: { stringValue: p.name } } } } }); });
        for (const c of ['repairs', 'appointments', 'vehicles']) (await fsQuery(tok, c, ['clientName'], ['clientKey', k]).catch(() => [])).forEach(x => { if (x.clientName !== p.name) put(c, x.id, 'clientName', { clientName: { stringValue: p.name } }); });
      }
      for (let i = 0; i < W.length; i += 400) { try { await fsCommitTx(tok, null, W.slice(i, i + 400)); n += W.slice(i, i + 400).length; } catch (e) {} }
    }
    try { BOSS_MEM = null; await aiSave(env, '_clientsTous', {}); } catch (e) {}
    return 'Fait : ' + (p.name ? p.old + ' s\'appelle maintenant ' + p.name + (n ? ' (' + n + ' document' + (n > 1 ? 's' : '') + ' mis à jour)' : '') : 'client ' + p.old) + (p.cat ? (p.name ? ', ' : ' : ') + 'catégorie ' + CLI_CAT[p.cat] : '') + '.';
  }
  if (t.kind === 'cmdfourn') {
    const no = await ordCreate(env, p.sid, p.items, BY); await fsCommitTx(tok, null, [jr('achat', 'commande ' + no + ' chez ' + p.sname + ' · ' + p.items.length + ' produit(s)')]);
    return 'Fait : commande ' + no + ' créée chez ' + p.sname + '. Pour l\'envoyer au fournisseur : Achats › Commandes › ' + no + ' › WhatsApp.';
  }
  /* Modifier une commande fournisseur sur la même commande (13/12/2026) : relue juste avant d'écrire ; le reçu (got) et le déjà passé en achat (bil) viennent toujours de la base. */
  if (t.kind === 'cmdedit') {
    for (let tries = 0; tries < 3; tries++) {
      const tx = await fsTx(tok), sf = await fsGetTx(tok, 'suppliers/' + p.sid, tx), OS = (sf && fsVal(sf.orders)) || {}, O = OS[p.oid];
      if (!O) return 'Pas enregistré : la commande ' + p.no + ' n\'existe plus.';
      if (O.cancelled || O.closed) return 'Pas enregistré : la commande ' + p.no + ' est ' + (O.cancelled ? 'annulée' : 'terminée') + '.';
      const items = p.items.map(i => { const b = (O.items || []).find(x => x.pid === i.pid) || {}, got = +b.got || 0; return Object.assign({}, b, i, { got, bil: +b.bil || 0, cost: +b.cost || +i.cost || 0, qty: Math.max(i.qty, got) }); });
      (O.items || []).forEach(b => { if ((+b.got || 0) > 0 && !items.some(i => i.pid === b.pid)) items.push(Object.assign({}, b, { qty: b.got })); });
      /* seulement les lignes et la trace de la correction : le reste de la commande n'est jamais réécrit */
      const ch = { items, upAt: now, upBy: BY.by, edits: (O.edits || []).concat([{ at: now, by: BY.by, byName: BY.byName, n: items.length }]).slice(-30) };
      try { await fsCommitTx(tok, tx, [{ update: { name: root + '/suppliers/' + p.sid, fields: { orders: { mapValue: { fields: { [p.oid]: toFs(ch) } } } } }, updateMask: { fieldPaths: Object.keys(ch).map(k => 'orders.`' + p.oid + '`.' + k) }, currentDocument: { exists: true } }]); break; }
      catch (e) { if (tries === 2) throw e; }
    }
    await fsCommitTx(tok, null, [jr('achat', 'commande ' + p.no + ' modifiée chez ' + p.sname + ' · ' + p.items.length + ' produit(s)')]);
    return 'Fait : la commande ' + p.no + ' chez ' + p.sname + ' est corrigée (même commande). Elle se voit déjà dans Achats › Commandes.';
  }
  /* ===== Atelier par WhatsApp (demande du propriétaire, 07/12/2026, pour Ablaye et Mandiaye) : mêmes écritures que les pages de l'atelier. ===== */
  const fsSet = (path, obj, must) => { const f = toFs(obj).mapValue.fields; const w = { update: { name: root + '/' + path, fields: f }, updateMask: { fieldPaths: Object.keys(f) } }; if (must) w.currentDocument = { exists: true }; return w; };
  if (t.kind === 'repopen') {
    const st = { at: now, by: BY.by, byName: BY.byName };
    const R = await aiCreateNo(env, 'or-' + year, 'OR-', 'repairs', no => { const d = JSON.parse(JSON.stringify(p.doc)); d.no = no; d.createdAt = now; d.steps = { accueil: st }; d.history = [{ st: 'attente', at: now, by: BY.by }];
      if (d.reception) { Object.assign(d.reception, { keyTag: no, by: BY.by, byName: BY.byName, savedAt: now, at: now }); d.steps.reception = { at: now, by: BY.by, byName: BY.byName }; d.stateLog = [{ k: 'reception', at: now, by: BY.by, byName: BY.byName, edit: false }]; }
      return Object.assign(d, BY); });
    const W = [fsSet('jobs/' + R.id, { no: R.no, plate: p.doc.plate, brand: p.doc.brand || '', model: p.doc.model || '', status: 'attente', complaint: p.doc.complaint || '', tasks: [], createdAt: now, updatedAt: now }), jr('atelier', 'a ouvert ' + R.no + ' · ' + p.doc.plate + ' (' + p.doc.clientName + ')' + (p.doc.reception ? ', avec la fiche de réception' : ''))];
    if (p.pk.length >= 2) W.push(fsSet('vehicles/' + p.pk, p.veh));
    if (p.rdvId) W.push(fsSet('appointments/' + p.rdvId, { status: 'arrive', repairId: R.id }, true));
    await fsCommitTx(tok, null, W);
    if (p.doc.clientKey.length >= 11) { try { await fsCommitTx(tok, null, [{ update: { name: root + '/clients/' + p.doc.clientKey, fields: toFs({ name: p.doc.clientName, phone: p.doc.phone, updatedAt: now, updatedBy: 'assistant' }).mapValue.fields }, currentDocument: { exists: false } }]); } catch (e) {} }
    return 'Fait : réparation ' + R.no + ' ouverte pour ' + p.doc.plate + ' (' + p.doc.clientName + ')' + (p.doc.reception ? ', fiche de réception enregistrée' : '') + '. Les photos et la signature se font dans le logiciel : Atelier › ' + R.no + ' › Fiche de réception.';
  }
  if (t.kind === 'replines' || t.kind === 'repteam') {
    const tx = await fsTx(tok), f = await fsGetTx(tok, 'repairs/' + p.id, tx); if (!f) return 'Cette réparation n\'existe plus.';
    const r = {}; Object.keys(f).forEach(k => { r[k] = fsVal(f[k]); }); if (r.status === 'facturee' || r.status === 'annulee') return 'Pas fait : ' + r.no + ' est déjà ' + (r.status === 'facturee' ? 'facturée (changez la facture avec « Modifier la facture »)' : 'annulée') + '.';
    const up = {};
    if (t.kind === 'replines') { up.parts = (r.parts || []).concat(p.parts); up.labor = (r.labor || []).concat(p.labor); }
    else {
      const on = (x) => !p.lines.length || p.lines.some(n => aiNorm(x.name || x.desc || '').indexOf(aiNorm(n)) >= 0);
      up.parts = (r.parts || []).map(x => on(x) ? Object.assign({}, x, { mech: p.names }) : x); up.labor = (r.labor || []).map(x => on(x) ? Object.assign({}, x, { mech: p.names }) : x);
      if (p.mec) up.team = Object.assign({}, r.team || {}, { mec: p.mec, ger: (r.team && r.team.ger) || { id: 'gerant', name: 'Mandiaye MBOW' } });
    }
    await fsCommitTx(tok, tx, [fsSet('repairs/' + p.id, up, true), jr('atelier', t.kind === 'replines' ? 'a ajouté à ' + r.no + ' : ' + p.parts.concat(p.labor).map(x => x.name + ' × ' + x.qty).join(', ') : 'intervenants de ' + r.no + ' : ' + p.names.join(', '))]);
    return t.kind === 'replines' ? 'Fait : ' + (p.parts.length + p.labor.length) + ' ligne(s) ajoutée(s) à ' + r.no + '. Le devis de la réparation se met à jour dans le logiciel tant que le client n\'a pas donné son accord.' : 'Fait : ' + p.names.join(', ') + ' sur ' + r.no + (p.lines.length ? ' (' + p.lines.join(', ') + ')' : ' (toutes les lignes)') + '.';
  }
  if (t.kind === 'repfac') {
    for (let tries = 0; tries < 3; tries++) {
      const tx = await fsTx(tok), f = await fsGetTx(tok, 'repairs/' + p.id, tx); if (!f) return 'Cette réparation n\'existe plus.';
      const r = {}; Object.keys(f).forEach(k => { r[k] = fsVal(f[k]); });
      if (r.status === 'facturee' || r.saleId) return 'Déjà facturée : ' + (r.saleNo || r.no) + '.'; if (r.status === 'annulee') return 'Pas fait : ' + r.no + ' est annulée.';
      if (p.co) r.company = p.co; const K = repSums(r, p.K); if (K.total !== p.total) return 'Pas fait : la réparation a changé depuis (total ' + fmtF(K.total) + ' F au lieu de ' + fmtF(p.total) + ' F). Redemandez la facture.';
      const cid = 'fac-' + p.sigle + '-' + year, cf = await fsGetTx(tok, 'counters/' + cid, tx), n = ((cf && fsVal(cf.n)) || 0) + 1, no = p.prefix + year + '-' + ('0000' + n).slice(-5);
      const writes = [], site = r.site || SALE_SITES[0];
      const need = {}; K.P.forEach(x => { if (x.pid) need[x.pid] = r3((need[x.pid] || 0) + (+x.qty || 0)); });
      for (const pid of Object.keys(need)) {
        const pf = await fsGetTx(tok, 'products/' + pid, tx); if (!pf) continue; const stock = Object.assign({}, fsVal(pf.stock) || {}), q0 = fsVal(pf.qty);
        if (typeof stock[site] !== 'number' && typeof q0 !== 'number') continue; const before = typeof stock[site] === 'number' ? stock[site] : 0, after = r3(before - need[pid]), nm = (K.P.find(x => x.pid === pid) || {}).name || '';
        if (after < 0) return 'Pas facturé : stock insuffisant pour ' + nm + ' à ' + site + ' (il en reste ' + before + '). Corrigez le stock ou la quantité.';
        stock[site] = after; const tot = Object.keys(stock).reduce((s, k) => s + (+stock[k] || 0), 0);
        writes.push(fsUpd(root, 'products/' + pid, { stock, qty: tot, inStock: tot > 0, updatedAt: now, updatedBy: 'assistant' }));
        writes.push(bossDoc(root, 'stockMoves', rid(), Object.assign({ productId: pid, name: nm.slice(0, 120), site, type: 'sortie', delta: -need[pid], after, reason: 'Atelier ' + r.no + ' · ' + (r.plate || ''), doc: r.no }, BY)));
      }
      const items = K.P.map(x => ({ pid: x.pid || '', name: x.name, ref: x.ref || '', unit: 'piece', qty: x.qty, price: x.price, cat: 'bmw', kind: 'piece', serial: x.serial || '', warranty: x.warranty || '' }))
        .concat(K.L.map(x => ({ pid: '', name: x.name, ref: '', unit: 'service', qty: x.qty, price: x.price, kind: 'mo', cat: x.cat || '', serial: x.serial || '', warranty: x.warranty || '', mech: x.mech || [] })));
      const paid = Math.min(K.total, p.paid), pay = paid < K.total || (p.split && p.split.length > 1) ? 'credit' : p.mode, sid = rid();
      const sale = Object.assign({ no, items, total: K.total, sub: { parts: K.parts - K.disc, mo: K.mo, ht: K.ht, tva: K.tva, rate: K.rate }, company: p.sigle, acct: p.acct, act: 'auto', pay, received: paid, change: 0, site, status: 'validee', day, source: 'atelier', repairId: p.id, repairNo: r.no, plate: r.plate || '', client: { name: r.clientName || '', phone: r.phone || '' } }, BY);
      if (K.disc) sale.discount = K.disc;
      if (pay === 'credit') { sale.due = K.total; sale.paid = 0; } if (String(r.clientKey || '').length >= 11) sale.clientKey = r.clientKey;
      if (p.split && p.split.length > 1) sale.split = p.split;
      writes.push(bossDoc(root, 'sales', sid, sale));
      /* Plusieurs moyens : un vrai paiement par moyen, comme à la caisse ; sinon un seul paiement pour ce qui est payé. */
      if (p.split && p.split.length > 1) { sale.split = p.split; p.split.forEach(l => { const pd = Object.assign({ saleId: sid, saleNo: no, clientKey: r.clientKey || '', clientName: r.clientName || '', amount: l.a, mode: l.m, act: 'auto' }, BY); if (p.acct) pd.acct = p.acct; writes.push(bossDoc(root, 'payments', rid(), pd)); }); }
      else if (pay === 'credit' && paid > 0) writes.push(bossDoc(root, 'payments', rid(), Object.assign({ saleId: sid, saleNo: no, clientKey: r.clientKey || '', clientName: r.clientName || '', amount: paid, mode: p.mode, act: 'auto' }, BY)));
      const steps = Object.assign({}, r.steps || {}); ['diagnostic', 'devis', 'pieces', 'travaux', 'controle', 'prete'].forEach(k => { if (!steps[k]) steps[k] = { at: now, by: BY.by, byName: BY.byName, skip: true }; });
      writes.push(fsSet('repairs/' + p.id, { company: r.company || 'SA', status: 'facturee', flow: 1, saleId: sid, saleNo: no, paidWith: pay, payMode: p.mode, paidNow: paid, total: K.total, stockOut: true, closedAt: now, steps, history: (r.history || []).concat([{ st: 'facturee', at: now, by: BY.by }]) }, true));
      writes.push(fsSet('jobs/' + p.id, { status: 'facturee', updatedAt: now }));
      writes.push({ update: { name: root + '/counters/' + cid, fields: { n: { integerValue: String(n) } } } });
      writes.push(jr(pay === 'credit' ? 'vente' : 'argent', 'a facturé ' + r.no + ' (' + (r.plate || '') + ') : ' + no + ' · ' + fmtF(K.total) + ' F, payé ' + fmtF(paid) + ' F (' + (PAY_N[p.mode] || p.mode) + ')' + (paid < K.total ? ', reste ' + fmtF(K.total - paid) + ' F' : '')));
      try { await fsCommitTx(tok, tx, writes); } catch (e) { if (tries < 2) continue; throw e; }
      PROD_CACHE = null; let sent = '';
      const to = p.send && String(r.clientKey || '').length >= 11 ? r.clientKey : (t.who ? keyOfPhone(t.who.tel || '') : (await aiConf()).boss);
      if (/^\d{11,15}$/.test(to || '')) { const e = await sendSaleInvoice(env, sid, to).catch(x => String(x && x.message || x)); sent = e ? '\nLa facture n\'est pas partie (' + e + ') : envoyez-la depuis la réparation.' : to === r.clientKey ? '\nLa facture est partie en PDF sur le WhatsApp du client.' : '\nLa facture est partie en PDF sur votre WhatsApp.'; }
      return 'Fait : ' + r.no + ' facturée : ' + no + ' de ' + fmtF(K.total) + ' F, payé ' + fmtF(paid) + ' F' + (paid < K.total ? ', reste ' + fmtF(K.total - paid) + ' F à crédit' : '') + '.' + (p.hold ? '\nL\'argent est dans votre compte « Argent reçu » jusqu\'à ce que vous le versiez à Mandiaye.' : '') + sent;
    }
  }
  if (t.kind === 'repexit') {
    const tx = await fsTx(tok), f = await fsGetTx(tok, 'repairs/' + p.id, tx); if (!f) return 'Cette réparation n\'existe plus.';
    const r = {}; Object.keys(f).forEach(k => { r[k] = fsVal(f[k]); }); if (r.exit) return 'Le bon de sortie de ' + r.no + ' est déjà fait.';
    if (r.status !== 'facturee') return 'Pas encore : ' + r.no + ' n\'est pas facturée. La sortie se fait après la facture.';
    const rc = r.reception || {}, ex = { at: now, atLocal: new Date(now).toISOString().slice(0, 16), km: p.km || '', fuel: -1, dmg: rc.dmg || [], equip: [], papers: [], keys: '', lights: [], interior: '', valuables: '', notes: p.note || '', photos: [], tour: {}, accord: {}, sign: {}, park: '', covers: false, remise: [], motif: { since: '', when: [], wait: '' }, remis: { who: p.who, name: p.name }, by: BY.by, byName: BY.byName, savedAt: now };
    await fsCommitTx(tok, tx, [fsSet('repairs/' + p.id, { exit: ex, stateLog: (r.stateLog || []).concat([{ k: 'exit', at: now, by: BY.by, byName: BY.byName, edit: false }]) }, true), jr('atelier', 'a fait la fiche de sortie de ' + r.no + ' (' + (r.plate || '') + ') : véhicule remis ' + ({ client: 'au client', chauffeur: 'au chauffeur', ouvrier: 'à un ouvrier' }[p.who]) + ' (' + p.name + '), sans signature')]);
    return 'Fait : bon de sortie de ' + r.no + ' enregistré : véhicule remis ' + ({ client: 'au client', chauffeur: 'au chauffeur', ouvrier: 'à un ouvrier' }[p.who]) + ' (' + p.name + '). La signature (facultative) se fait dans le logiciel.';
  }
  return null;
}
/* Prévenir à temps (demande du propriétaire, 06/12/2026) : 45 minutes avant chaque rendez-vous du jour, Mandiaye reçoit un petit rappel. */
/* Rappels du Suivi des cultures (demande du propriétaire, 09/12/2026) : chaque matin après 7 h, une fois par jour, les étapes en retard,
   du jour et des 3 jours suivants (plan daté par js/cultures.js) partent sur le WhatsApp de Cheikh et d'Elhadji. Rien n'est écrit dans les données. */
/* L'agronome de Saloum Agro (demande du propriétaire, 09/12/2026) : techniques et intrants (engrais, urée, NPK, traitements, conservation, qualité). */
const AGRO_NOTE = 'Tu es l\'agronome de Saloum Agro (Saloum Univers Services Groupe, Sénégal ; champs à Ngayen Daour, région de Kaolack, sol souvent sableux, goutte-à-goutte, arrosage ou pluie d\'hivernage). ' +
  'Tu accompagnes Cheikh et Elhadji sur les techniques de culture et les intrants : semences, engrais de fond (NPK, fumier, compost), urée (dose, moment, fractionnement), autres engrais, traitements contre les ravageurs et maladies (produits homologués au Sénégal, dose, délai avant récolte, protection), arrosage, désherbage, récolte, séchage, tri par qualité (Extra, Catégorie I, Catégorie II) et conservation (hangar, aération, durée, pertes). ' +
  'Donne des chiffres concrets et calcule les quantités pour LA surface de la culture (m² ou ha donnés) : kg d\'engrais, nombre de sacs de 50 kg, litres, doses par pulvérisateur de 15 L. Appuie-toi sur les guides de l\'ISRA, de l\'ANCAR, de la FAO et des fournisseurs sénégalais ; dis « à faire confirmer par l\'ANCAR » quand tu n\'es pas sûr. ' +
  'Français simple, phrases courtes, pas de jargon : ce sont des gens du terrain. Jamais de dose dangereuse ; rappelle les gants et le délai avant récolte pour un produit de traitement.';
async function cultConseil(env, c, q) {
  const t = (k, n) => String((c && c[k]) || '').slice(0, n || 200);
  const ctx = 'Culture : ' + [t('cropL', 60), t('variety', 60)].filter(Boolean).join(' · ') + '\nChamp : ' + [t('champName', 80), t('place', 60), c && c.ha ? c.ha + ' ha' : '', t('water', 40), t('soil', 60)].filter(Boolean).join(' · ') +
    '\nSurface de la culture (au champ) : ' + (c && +c.area ? +c.area + ' m²' : 'non écrite') + (c && +c.pepArea ? ' · surface de la pépinière : ' + +c.pepArea + ' m²' : '') + (t('seed', 60) ? ' · semence : ' + t('seed', 60) : '') + (c && +c.units ? ' · ' + +c.units + ' planches ou arbres' : '') + '\nSemis : ' + t('sow', 10) + (t('rep', 10) ? ' · repiquage : ' + t('rep', 10) : '') + ' · aujourd\'hui : ' + new Date().toISOString().slice(0, 10) +
    '\nÉtapes déjà faites : ' + t('faites', 600) + '\nTravaux notés : ' + t('travaux', 900);
  const body = { model: AI_MODEL, max_tokens: 2500, system: AGRO_NOTE + ' Réponds directement à la question, en 4 à 12 lignes courtes (des tirets permis), avec les quantités calculées pour cette culture. Pas de titre, pas de salutation.', messages: [{ role: 'user', content: ctx + '\n\nQuestion : ' + q }],
    tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 4 }], output_config: { effort: AI_EFFORT } };
  try { const r = await aiPost(env, body, 120000); await aiSpend(env, AI_MODEL, r.j && r.j.usage); if (!r.ok) return null; return ((r.j && r.j.content) || []).filter(x => x.type === 'text').map(x => x.text).join('').replace(/<\/?cite[^>]*>/g, '').trim() || null; } catch (e) { return null; }
}
/* Le plan de l'agronome pour UNE culture (demande du propriétaire, 09/12/2026 : « combien de pieds, l'espacement, chaque étape et ce que nous devons faire ») : rien n'est écrit ici. */
async function cultPlan(env, c) {
  const tool = { name: 'plan', description: 'Le plan de culture calculé pour cette surface.', input_schema: { type: 'object', properties: {
    pieds: { type: 'number', description: 'nombre de pieds (plants) attendus sur la surface de la culture, calculé avec l\'espacement' },
    pieds_detail: { type: 'string', description: 'le calcul en une phrase simple (surface ÷ espace d\'un pied, moins les allées)' },
    espacement: { type: 'string', description: 'entre les lignes et sur la ligne (en cm), largeur des planches et des allées' },
    pepiniere: { type: 'string', description: 'pour une culture avec pépinière : surface de pépinière conseillée ou vérification de celle donnée, quantité de graines, nombre de plants produits' },
    pepiniere_jours: { type: 'number', description: 'jours de pépinière avant le repiquage (si pépinière)' },
    semence: { type: 'string', description: 'quantité de semence nécessaire pour cette surface, et si celle notée suffit' },
    intrants: { type: 'array', items: { type: 'object', properties: { nom: { type: 'string' }, quantite: { type: 'string', description: 'quantité totale pour cette surface (kg, sacs de 50 kg, litres)' }, quand: { type: 'string' } }, required: ['nom', 'quantite'] } },
    recolte: { type: 'string', description: 'récolte attendue (kg ou tonnes) pour cette surface, et quand' },
    conseil: { type: 'string', description: 'les 2 ou 3 points les plus importants pour réussir' },
    etapes: { type: 'array', description: 'toutes les étapes, de la préparation à la conservation', items: { type: 'object', properties: {
      jour: { type: 'number', description: 'jours après le semis (depuis s) ou après le repiquage/plantation (depuis r) ; négatif pour une préparation avant' },
      depuis: { type: 'string', enum: ['s', 'r'] }, titre: { type: 'string', description: 'le travail en quelques mots' },
      detail: { type: 'string', description: 'ce qu\'il faut faire exactement, avec le produit et la dose calculée pour cette surface, et comment' }, sur: { type: 'boolean' } }, required: ['jour', 'depuis', 'titre', 'detail', 'sur'] } } }, required: ['pieds', 'espacement', 'etapes'] } };
  const t = (k, n) => String((c && c[k]) || '').slice(0, n || 200);
  const ctx = 'Culture : ' + [t('cropL', 60), t('variety', 60)].filter(Boolean).join(' · ') + ' (mode : ' + (t('mode', 10) === 'pep' ? 'pépinière puis repiquage' : t('mode', 10) === 'dir' ? 'semis direct' : 'plantation') + ')' +
    '\nChamp : ' + [t('champName', 80), t('place', 60), c && c.ha ? c.ha + ' ha' : '', t('water', 40), t('soil', 60)].filter(Boolean).join(' · ') +
    '\nSurface de la culture (au champ) : ' + (c && +c.area ? +c.area + ' m²' : 'non écrite') + (c && +c.pepArea ? '\nSurface de la pépinière : ' + +c.pepArea + ' m²' : '') + (c && +c.units ? '\nPlanches ou arbres : ' + +c.units : '') + (t('seed', 60) ? '\nSemence notée : ' + t('seed', 60) : '') +
    '\nSemis : ' + t('sow', 10) + (t('rep', 10) ? ' · repiquage fait le ' + t('rep', 10) : '') + ' · aujourd\'hui : ' + new Date().toISOString().slice(0, 10);
  const body = { model: AI_MODEL, max_tokens: 6000, system: AGRO_NOTE + ' Prépare le plan complet de cette culture comme un vrai agronome : nombre exact de pieds pour la surface donnée (avec l\'espacement conseillé pour cette variété au Sénégal), la pépinière, la semence, tous les intrants avec les quantités totales pour cette surface, et chaque étape datée avec ce qu\'il faut faire exactement (préparation du sol, engrais de fond, semis, arrosage, désherbage, urée fractionnée, traitements, arrêt de l\'arrosage, récolte, séchage, tri par qualité, conservation). Cherche sur Internet pour vérifier. À la fin, appelle une seule fois l\'outil « plan » et n\'écris rien d\'autre.',
    messages: [{ role: 'user', content: ctx }], tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 4 }, tool], output_config: { effort: AI_EFFORT } };
  const pick = j => { const u = ((j && j.content) || []).find(x => x.type === 'tool_use' && x.name === 'plan'); return u && u.input && Array.isArray(u.input.etapes) ? u.input : null; };
  try { const r = await aiPost(env, body, 170000); await aiSpend(env, AI_MODEL, r.j && r.j.usage); const P = r.ok ? pick(r.j) : null; if (P) return P; } catch (e) {}
  try { const r = await aiCall(env, { max_tokens: 5000, system: body.system.replace('Cherche sur Internet pour vérifier. ', ''), messages: body.messages, tools: [tool], tool_choice: { type: 'tool', name: 'plan' } }, { force: 'plan' }); return pick(r && r.j); } catch (e) { return null; }
}
async function cultFiche(env, nom, type) {
  const tool = { name: 'fiche', description: 'Fiche technique de la culture.', input_schema: { type: 'object', properties: {
    famille: { type: 'string', enum: ['Légume', 'Plein champ', 'Fruit', 'Autre'] }, mode: { type: 'string', enum: ['pep', 'dir', 'plant', 'arbre'], description: 'pep = pépinière puis repiquage ; dir = semis direct ; plant = plantation (boutures, plants) ; arbre = arbre fruitier' },
    pepiniere: { type: 'number', description: 'jours de pépinière (mode pep)' }, cycle: { type: 'number', description: 'jours du repiquage, du semis ou de la plantation à la (première) récolte' },
    varietes: { type: 'array', items: { type: 'string' }, description: 'variétés cultivées au Sénégal' }, semence: { type: 'string' }, rendement: { type: 'string' }, unite: { type: 'string', description: 'kg, pièce, botte…' },
    qualites: { type: 'array', items: { type: 'string' } }, note: { type: 'string', description: 'conseils importants : marché, conservation, pièges' },
    etapes: { type: 'array', items: { type: 'object', properties: { jour: { type: 'number' }, texte: { type: 'string', description: 'travail à faire, avec l\'intrant et sa dose par m² ou par ha' }, depuis: { type: 'string', enum: ['s', 'r'], description: 's = depuis le semis ; r = depuis le repiquage ou la plantation' }, sur: { type: 'boolean' } }, required: ['jour', 'texte', 'depuis', 'sur'] } },
    mois: { type: 'array', items: { type: 'object', properties: { mois: { type: 'number' }, texte: { type: 'string' } }, required: ['mois', 'texte'] }, description: 'arbres : rappels par mois (1 à 12)' } }, required: ['famille', 'mode', 'cycle', 'etapes'] } };
  const body = { model: AI_MODEL, max_tokens: 5000, system: AGRO_NOTE + ' Prépare la fiche technique d\'une culture pour le logiciel : les étapes datées de la pépinière ou du semis à la récolte, avec engrais de fond, urée, traitements, arrosage, désherbage, récolte et conservation. Cherche sur Internet pour vérifier. À la fin, appelle une seule fois l\'outil « fiche » et n\'écris rien d\'autre.',
    messages: [{ role: 'user', content: 'Culture : ' + nom + (type ? ' (' + type + ')' : '') }], tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }, tool], output_config: { effort: AI_EFFORT } };
  const pick = j => { const u = ((j && j.content) || []).find(x => x.type === 'tool_use' && x.name === 'fiche'); return u && u.input && u.input.etapes ? u.input : null; };
  try { const r = await aiPost(env, body, 150000); await aiSpend(env, AI_MODEL, r.j && r.j.usage); const F = r.ok ? pick(r.j) : null; if (F) return F; } catch (e) {}
  try { const r = await aiCall(env, { max_tokens: 4000, system: body.system.replace('Cherche sur Internet pour vérifier. ', ''), messages: body.messages, tools: [tool], tool_choice: { type: 'tool', name: 'fiche' } }, { force: 'fiche' }); return pick(r && r.j); } catch (e) { return null; }
}
const CULT_TO = ['221777281699', '221775929199'];
async function cultTick(env) {
  const now = new Date(), day = now.toISOString().slice(0, 10); if (now.getUTCHours() < 7) return;
  const K = await aiConv(env, '_cultures'); if (K.day === day) return; K.day = day; await aiSave(env, '_cultures', K);
  const tok = await saToken(env), L = (await fsQuery(tok, 'cultures', ['kind', 'status', 'cropL', 'variety', 'champName', 'plan', 'done']).catch(() => [])).filter(c => c.kind === 'culture' && c.status !== 'fin');
  const dd = d => Math.round((Date.parse(d + 'T12:00:00Z') - Date.parse(day + 'T12:00:00Z')) / 864e5), lines = [];
  /* Chaque étape revient au plus 3 fois (demande du propriétaire, 12/12/2026 : « ça envoie beaucoup de rappels ») :
     une fois à l'avance (dans 1 à 3 jours), une fois le jour même (ou dès qu'elle est vue en retard), et un seul rappel 3 jours plus tard si elle n'est toujours pas cochée. */
  const seed = !K.seen, yest = new Date(Date.parse(day + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10), S = K.seen || {}, used = [], dt = x => Math.round((Date.parse(day + 'T12:00:00Z') - Date.parse(x + 'T12:00:00Z')) / 864e5);
  Object.keys(S).forEach(id => { if (dt(S[id].at) > 30) delete S[id]; });
  L.forEach(c => (c.plan || []).forEach(p => { if ((c.done || {})[p.k]) return; const n = dd(p.d); if (n < -7 || n > 3) return;
    const id = c.id + ':' + p.k; if (seed && !S[id]) S[id] = { s: n > 0 ? 'p' : 'd', at: yest }; /* 1re fois : ce qui a déjà été envoyé avant compte comme envoyé */
    const z = S[id] || { s: '', at: '' }, st = n > 0 ? (z.s.indexOf('p') < 0 && !z.s ? 'p' : '') : z.s.indexOf('d') < 0 ? 'd' : (z.s.indexOf('l') < 0 && dt(z.at) >= 3 ? 'l' : '');
    if (!st) return; used.push([id, z, st]); lines.push({ n, t: (n < 0 ? '⚠️ en retard de ' + (-n) + ' j' : n === 0 ? '👉 aujourd\'hui' : 'dans ' + n + ' j') + ' : ' + p.t + ' (' + [c.cropL, c.variety, c.champName].filter(Boolean).join(', ') + ')' + (p.x ? '\n   ➜ ' + String(p.x).slice(0, 300) : '') }); }));
  if (!lines.length) { K.seen = S; await aiSave(env, '_cultures', K); return; } lines.sort((x, y) => x.n - y.n);
  used.forEach(([id, z, st]) => { S[id] = { s: z.s + st, at: day }; }); K.seen = S; await aiSave(env, '_cultures', K);
  const txt = '🌱 Suivi des cultures, ce matin :\n' + lines.slice(0, 15).map(x => '• ' + x.t).join('\n') + '\nChaque étape n\'est rappelée qu\'une fois, et une dernière fois 3 jours plus tard si elle n\'est pas cochée « Fait » (Produits › Suivi des cultures). Bon travail, qu\'Allah bénisse les récoltes.';
  try { const pid = String(waConf(await fsGet('settings/options', tok)).phoneId || env.WA_PHONE_ID || '').replace(/\D/g, ''); if (pid) for (const to of CULT_TO) await aiSend(env, pid, to, txt).catch(() => {}); } catch (e) {}
}
async function aiRdvSoon(env, C) {
  const now = new Date(), day = now.toISOString().slice(0, 10), mins = now.getUTCHours() * 60 + now.getUTCMinutes(), K = await aiConv(env, '_rdvBientot'); if (K.day !== day) { K.day = day; K.l = []; }
  const tok = await saToken(env), apts = await fsQueryCmp(tok, 'appointments', ['clientName', 'time', 'status', 'motif', 'vehicle'], 'date', 'EQUAL', day);
  const soon = apts.filter(a => a.status !== 'annule' && a.status !== 'absent' && /^\d{1,2}:\d{2}$/.test(a.time || '') && K.l.indexOf(a.id) < 0).filter(a => { const [h, m] = a.time.split(':').map(Number), t = h * 60 + m; return t - mins <= 50 && t - mins >= 15; });
  if (!soon.length) return; const T = await aiTasks(env);
  const txt = '⏰ Bientôt à l\'atelier :\n' + soon.map(a => a.time + ' – ' + (a.clientName || '') + (a.vehicle ? ' (' + a.vehicle + ')' : '') + (a.motif ? ' : ' + a.motif : '')).join('\n');
  if (await aiToBoss(env, C, T, txt)) { K.l = K.l.concat(soon.map(a => a.id)); await aiSave(env, '_rdvBientot', K); }
}
/* Prépare un ordre de Mandiaye : vérifie tout dans les vraies données, puis rend la fiche à montrer (kind, title, preview, ok, payload). Rien n'est écrit ici. */
/* Comptes de versement (SU_HOLDERS de config.js) : l'argent reçu par l'un d'eux reste dans son compte jusqu'à son versement à Mandiaye. */
const HOLD_ACC = { ablaye: 'acc-v-ablaye', cheikh: 'acc-v-cheikh', elhadji: 'acc-v-elhadji' }, HOLD_NAME = { ablaye: 'Ablaye', cheikh: 'Cheikh', elhadji: 'Elhadji' };
async function bossOrder(env, name, a, one) {
  const tok = await saToken(env), M = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Virement', cheque: 'Chèque', echange: 'Échange' };
  const isDay = j => /^\d{4}-\d{2}-\d{2}$/.test(String(j || ''));
  if (name === 'compte_paiement') {
    const c = await one(a.id); if (!c) return { erreur: 'client introuvable : utilise d\'abord chercher_client' };
    const keys = [c.id].concat(await alsoKeys(env, c.id)), amt = Math.round(+a.montant || 0);
    const pays = [].concat(...(await Promise.all(keys.map(k => fsQuery(tok, 'payments', ['amount', 'mode', 'acct', 'at', 'saleNo', 'clientName', 'byName'], ['clientKey', k]).catch(() => [])))));
    const tsOf = x => { const v = x.at; return typeof v === 'number' ? v : Date.parse(v || '') || 0; };
    const L = pays.filter(x => !amt || Math.round(+x.amount || 0) === amt).sort((x, y) => tsOf(y) - tsOf(x));
    if (!L.length) return { impossible: 'aucun paiement' + (amt ? ' de ' + fmtF(amt) + ' F' : '') + ' trouvé pour ' + c.name };
    const P0 = L[0], to = a.recu_par === 'societe' ? '' : (HOLD_ACC[a.recu_par] || ''); if (a.recu_par !== 'societe' && !to) return { erreur: 'recu_par inconnu' };
    if ((P0.acct || '') === to) return { fait: 'ce paiement est déjà dans ce compte' };
    return { kind: 'paieacct', title: 'Compte du paiement de ' + c.name, preview: 'Paiement : ' + fmtF(+P0.amount || 0) + ' F en ' + (M[P0.mode] || P0.mode || '') + (P0.saleNo ? ' (facture ' + P0.saleNo + ')' : '') + '\nVa dans : ' + (to ? 'le compte « Argent reçu » de ' + HOLD_NAME[a.recu_par] + ', jusqu\'à son versement à Mandiaye' : 'la caisse de la société') + '.\nLa dette du client ne change pas.', ok: 'changer le compte de ce paiement', payload: { pid: P0.id, name: c.name, amount: +P0.amount || 0, acct: to, recuPar: HOLD_NAME[a.recu_par] || '' } };
  }
  if (name === 'encaisser_paiement') {
    const c = await one(a.id); if (!c) return { erreur: 'client introuvable : utilise d\'abord chercher_client' };
    const amt = Math.round(+a.montant || 0); if (!(amt > 0)) return { erreur: 'il manque le montant' };
    if (!M[a.moyen]) return { erreur: 'moyen de paiement inconnu' };
    if (a.moyen === 'echange' && String(a.detail || '').trim().length < 3) return { erreur: 'pour un échange, il faut dire quel bien le client donne (véhicule et plaque, terrain et lieu…)' };
    const open = await bossOpen(env, c.id), due = open.reduce((t, x) => t + x.left, 0);
    if (!open.length) return { impossible: c.name + ' ne doit rien pour le moment.' };
    if (amt > due) return { impossible: 'le montant dépasse ce que le client doit (' + fmtF(due) + ' F)' };
    const dpp = await dupPaie(tok, c.id, amt).catch(() => '');
    return { kind: 'paie', title: 'Paiement de ' + c.name, preview: (dpp ? '⚠️ ' + dpp + ' Vérifiez que ce n\'est pas le même.\n\n' : '') + 'Client : ' + c.name + '\nPaiement : ' + fmtF(amt) + ' F en ' + M[a.moyen] + (a.detail ? ' (' + String(a.detail).slice(0, 120) + ')' : '') + (HOLD_ACC[a.recu_par] ? '\nReçu par ' + HOLD_NAME[a.recu_par] + ' : dans son compte « Argent reçu » jusqu\'à son versement à Mandiaye.' : '') + '\nIl doit ' + fmtF(due) + ' F ; après : ' + fmtF(due - amt) + ' F.' + (a.moyen === 'echange' ? '\nUn échange n\'est pas de l\'argent : il ne va dans aucune caisse.' : ''), ok: 'encaisser ce paiement', payload: { key: c.id, name: c.name, amount: amt, mode: a.moyen, acct: HOLD_ACC[a.recu_par] || '', recuPar: HOLD_NAME[a.recu_par] || '', detail: String(a.detail || '').slice(0, 140) } };
  }
  if (name === 'noter_depense') {
    const amt = Math.round(+a.montant || 0); if (!(amt > 0)) return { erreur: 'il manque le montant' };
    const CAT = EXP_CAT;
    const ACT = { auto: 'Saloum Automobile', suns: 'Saloum Univers Services Groupe', agro: 'Saloum Agro', commun: 'Commun (toutes)' };
    let cat = String(a.categorie || '').trim(), newCat = false; if (!CAT[cat]) { const F = await expCatFind(tok, cat).catch(() => null); if (F) { cat = F.cat; newCat = F.isNew; } else cat = 'autres'; } /* catégorie inconnue = nouvelle catégorie, ajoutée à la liste après le « oui » (17/12/2026 ; avant : « Autres » sans le dire) */
    if (cat === 'aliment' || cat === 'autres') { const g = expCultGuess(a.detail); if (g) { cat = g; newCat = false; } } /* engrais, urée, semence, insecticide… : leur propre catégorie (18/12/2026) */
    let act = ACT[a.activite] ? a.activite : 'commun'; const jour = isDay(a.jour) ? a.jour : new Date().toISOString().slice(0, 10);
    /* Semences, engrais, traitements : la culture concernée (Suivi des cultures), lue dans « culture » ou dans le détail ; reliée = Saloum Agro (18/12/2026). */
    let cu = null, cuTxt = '';
    if (CULT_CAT.indexOf(cat) >= 0 || a.culture) {
      const R = await cultFind(tok, a.culture || a.detail || '').catch(() => ({ list: [] }));
      if (R.one) { cu = R.one; act = 'agro'; cuTxt = '\n🌱 Culture : ' + cultLabel(cu) + ' (la dépense compte dans cette culture, Suivi des cultures)'; }
      else if (R.many) cuTxt = '\n⚠️ Plusieurs cultures possibles : ' + R.many.map(cultLabel).join(' ; ') + '. Dites laquelle pour la relier.';
      else if ((R.list || []).length) cuTxt = '\nCulture : aucune reliée' + (a.culture ? ' (« ' + String(a.culture).slice(0, 40) + ' » n\'est pas une culture en cours)' : '') + '. Cultures en cours : ' + R.list.slice(0, 8).map(cultLabel).join(' ; ') + '.';
    }
    if (!M[a.moyen] || a.moyen === 'cheque' || a.moyen === 'echange') return { erreur: 'moyen de paiement : especes, wave, om ou virement' };
    const dp = await recuDup(env, {}, amt, jour, null, a.detail, a.moyen).catch(() => null);
    return { kind: 'depense', title: 'Dépense : ' + (CAT[cat] || cat), preview: (dp ? '⚠️ ' + dp.txt + '\n\n' : '') + 'Dépense : ' + fmtF(amt) + ' F\nCatégorie : ' + (CAT[cat] || cat) + (newCat ? ' (🆕 nouvelle catégorie, ajoutée à la liste)' : '') + '\nActivité : ' + ACT[act] + '\nPayé en : ' + M[a.moyen] + '\nJour : ' + aiDay(Date.parse(jour + 'T12:00:00Z')) + (a.detail ? '\nDétail : ' + String(a.detail).slice(0, 160) : '') + cuTxt, ok: 'noter cette dépense', payload: Object.assign({ amount: amt, cat, act, mode: a.moyen, note: String(a.detail || '').slice(0, 160), date: jour }, newCat ? { newCat: true } : {}, cu ? { culture: cu.id, cultureName: cultLabel(cu) } : {}) };
  }
  if (name === 'prendre_rendez_vous') {
    const c = await one(a.id); if (!c) return { erreur: 'client introuvable : utilise d\'abord chercher_client' };
    if (!/^\d{11,15}$/.test(c.tel || '')) return { impossible: 'ce client n\'a pas de numéro : ajoutez-le sur sa fiche (« Modifier le client »), puis redemandez.' };
    /* Liste d'attente (demande de Mandiaye, 07/12/2026 : « crée sa fiche de rendez-vous et range-le dans la liste d'attente ») : sans jour ni heure,
       comme « Liste d'attente (sans date) » dans Atelier › Rendez-vous ; la date se fixe plus tard (« Fixer le rendez-vous »). */
    if (a.liste_attente || (!a.jour && !a.heure)) {
      const w0 = (await fsQuery(tok, 'appointments', ['status', 'clientKey'], ['clientKey', c.tel]).catch(() => [])).find(x => x.status === 'attente');
      if (w0) return { impossible: 'ce client est déjà dans la liste d\'attente : pas de doublon' };
      return { kind: 'rdv', title: 'Liste d\'attente : ' + c.name, preview: 'Client : ' + c.name + ' (+' + c.tel + ')\nListe d\'attente (sans date) : la date se fixera plus tard dans Atelier › Rendez-vous.' + (a.motif ? '\nPour : ' + String(a.motif).slice(0, 120) : '') + (a.vehicule ? '\nVéhicule : ' + String(a.vehicule).slice(0, 60) : ''), ok: 'le mettre en liste d\'attente', payload: { to: c.tel, name: c.name, date: '', time: '', wait: true, motif: String(a.motif || '').slice(0, 120), car: String(a.vehicule || '').slice(0, 60) } };
    }
    if (!isDay(a.jour) || !/^\d{1,2}:\d{2}$/.test(String(a.heure || ''))) return { erreur: 'il faut le jour (AAAA-MM-JJ) et l\'heure (HH:MM), ou liste_attente = true' };
    if (a.jour < new Date().toISOString().slice(0, 10)) return { erreur: 'ce jour est déjà passé' };
    const time = ('0' + a.heure).slice(-5);
    const sameR = (await fsQuery(tok, 'appointments', ['date', 'time', 'status', 'clientKey'], ['clientKey', c.tel]).catch(() => [])).find(x => x.date === a.jour && ['annule', 'arrive', 'fini', 'absent'].indexOf(x.status) < 0);
    if (sameR) return { impossible: 'ce client a déjà un rendez-vous ce jour-là, à ' + (sameR.time || '?') + ' : pas de doublon. Pour changer l\'heure : Atelier › Rendez-vous › Modifier.' };
    return { kind: 'rdv', title: 'Rendez-vous de ' + c.name, preview: 'Client : ' + c.name + ' (+' + c.tel + ')\nRendez-vous : ' + aiDay(Date.parse(a.jour + 'T12:00:00Z')) + ' à ' + time + (a.motif ? '\nPour : ' + String(a.motif).slice(0, 120) : '') + (a.vehicule ? '\nVéhicule : ' + String(a.vehicule).slice(0, 60) : ''), ok: 'enregistrer ce rendez-vous', payload: { to: c.tel, name: c.name, date: a.jour, time, motif: String(a.motif || '').slice(0, 120), car: String(a.vehicule || '').slice(0, 60) } };
  }
  /* Changer le propriétaire d'un véhicule ou retirer un mauvais numéro (demande de Mandiaye, 06/12/2026 : « ce numéro n'est pas celui du propriétaire, enlève le numéro, garde la voiture »). */
  if (name === 'changer_proprietaire_vehicule') {
    const pl = String(a.plaque || '').toUpperCase().replace(/\s+/g, ''); if (pl.length < 4) return { erreur: 'il manque la plaque' };
    const vs = (await fsQuery(tok, 'vehicles', ['plate', 'clientKey', 'clientName', 'brand', 'model', 'phone'])).filter(v => String(v.plate || '').toUpperCase().replace(/\s+/g, '') === pl);
    if (!vs.length) return { impossible: 'aucun véhicule avec la plaque ' + a.plaque + ' dans le logiciel' };
    const v = vs[0], old = v.clientKey ? await one(v.clientKey) : null;
    let key, name, phone = '', make = false;
    if (a.telephone) {
      key = keyOfPhone(a.telephone); if (!/^\d{11,15}$/.test(key)) return { erreur: 'numéro pas valable (9 chiffres au Sénégal, ou avec l\'indicatif du pays)' };
      if (key === v.clientKey) return { impossible: 'ce véhicule est déjà sur ce numéro' };
      const ex = await fsGet('clients/' + key, tok); name = ex ? (fsVal(ex.name) || a.nom) : String(a.nom || '').trim(); if (!name || name.length < 2) return { erreur: 'il manque le nom du propriétaire (nouveau client)' };
      phone = String(a.telephone).trim().slice(0, 25); make = !ex;
    } else {
      name = String(a.nom || v.clientName || '').trim().slice(0, 80); if (name.length < 2) return { erreur: 'il manque le nom du vrai propriétaire' };
      key = 'ancien-' + v.id.replace(/[^A-Za-z0-9]/g, '').slice(0, 30); make = !(await fsGet('clients/' + key, tok));
    }
    const was = (old ? old.name : (v.clientName || '?')) + (v.clientKey && /^\d/.test(v.clientKey) ? ' · +' + v.clientKey : '');
    return { kind: 'vehown', title: 'Véhicule ' + v.plate + ' : nouveau propriétaire', preview: 'Véhicule : ' + [v.plate, v.brand, v.model].filter(Boolean).join(' ') + '\nAvant : ' + was + '\nAprès : ' + name + (phone ? ' · +' + key : ' · sans numéro') + (make ? ' (nouvelle fiche)' : '') + '\nLes factures et réparations d\'avant restent où elles sont.', ok: 'changer le propriétaire', payload: { vid: v.id, plate: v.plate, oldKey: v.clientKey || '', key, name, phone, make } };
  }
  if (name === 'desactiver_vehicule') {
    const pl = String(a.plaque || '').toUpperCase().replace(/\s+/g, ''); if (pl.length < 4) return { erreur: 'il manque la plaque' };
    const vs = (await fsQuery(tok, 'vehicles', ['plate', 'clientKey', 'brand', 'model', 'off'])).filter(v => String(v.plate || '').toUpperCase().replace(/\s+/g, '') === pl);
    if (!vs.length) return { impossible: 'aucun véhicule avec la plaque ' + a.plaque + ' dans le logiciel' };
    const v = vs[0]; if (v.off) return { impossible: 'ce véhicule est déjà désactivé' };
    const c = await one(v.clientKey); const why = { vendu: 'vendu', offert: 'offert', autre: 'autre raison' }[a.raison] || 'autre raison';
    return { kind: 'vehoff', title: 'Véhicule ' + v.plate + ' désactivé', preview: 'Véhicule : ' + [v.plate, v.brand, v.model].filter(Boolean).join(' ') + '\nClient : ' + (c ? c.name : v.clientKey || '?') + '\nRaison : ' + why + (a.a_qui ? ' à ' + String(a.a_qui).slice(0, 80) : '') + '\nIl ne sera plus proposé nulle part, sauf sur la fiche du client (« Réactiver »). Rien n\'est effacé.', ok: 'désactiver ce véhicule', payload: { id: v.id, plate: v.plate, why: a.raison || 'autre', to: String(a.a_qui || '').slice(0, 80) } };
  }
  if (name === 'noter_recolte') {
    const qty = Math.round((+a.quantite || 0) * 1000) / 1000; if (!(qty > 0)) return { erreur: 'il manque la quantité' };
    const n = aiNorm(a.produit), own = (await fsQuery(tok, 'products', ['name', 'own', 'unit', 'stock', 'qty'])).filter(p => p.own);
    let hits = own.filter(p => aiNorm(p.name).indexOf(n) >= 0 || n.indexOf(aiNorm(p.name)) >= 0);
    /* « papaye » / « papaya », « mangues » / « mangue » : mêmes 5 premières lettres d'un mot (13/12/2026) */
    if (!hits.length && n.length >= 4) { const k = n.slice(0, Math.min(5, n.length)); hits = own.filter(p => aiNorm(p.name).split(/\s+/).some(w => w.slice(0, k.length) === k)); }
    if (!hits.length) return { impossible: 'aucun produit de notre production ne s\'appelle « ' + a.produit + ' ». Produits : ' + (own.map(p => p.name).join(', ') || 'aucun pour le moment') + '.' };
    if (hits.length > 1) return { erreur: 'plusieurs produits correspondent : ' + hits.map(p => p.name).join(', ') + ' ; demande lequel' };
    const p = hits[0], jour = isDay(a.jour) ? a.jour : new Date().toISOString().slice(0, 10), U = p.unit === 'kg' || !p.unit ? 'kg' : p.unit;
    const site = Object.keys(p.stock || {})[0] || 'Ngayen Daour';
    return { kind: 'recolte', title: 'Récolte : ' + p.name, preview: 'Produit : ' + p.name + '\nRécolte : ' + qty + ' ' + U + (a.qualite ? ' · ' + a.qualite : '') + (a.champ ? ' · champ ' + String(a.champ).slice(0, 60) : '') + '\nJour : ' + aiDay(Date.parse(jour + 'T12:00:00Z')) + '\nLieu du stock : ' + site, ok: 'noter cette récolte', payload: { pid: p.id, name: p.name, qty, site, day: jour, q: a.qualite || '', champ: String(a.champ || '').slice(0, 60) } };
  }
  return { erreur: 'ordre inconnu' };
}
/* Les factures pas encore payées d'un client (lui et ses fiches réunies), des plus anciennes aux plus récentes : même calcul que partout. */
async function bossOpen(env, key) {
  const tok = await saToken(env), keys = [key].concat(await alsoKeys(env, key)), q = (c, f) => Promise.all(keys.map(k => fsQuery(tok, c, f, ['clientKey', k]).catch(() => []))).then(x => [].concat.apply([], x));
  const [sal, pay, ret] = await Promise.all([q('sales', ['no', 'total', 'pay', 'status', 'act', 'company', 'at', 'oldAt', 'createdAt']), q('payments', ['saleId', 'amount']), q('returns', ['saleId', 'amount', 'refundMode'])]);
  const paid = {}, back = {}; pay.forEach(p => { paid[p.saleId] = (paid[p.saleId] || 0) + (+p.amount || 0); }); ret.forEach(x => { if (x.refundMode === 'avoir') back[x.saleId] = (back[x.saleId] || 0) + (+x.amount || 0); });
  return sal.filter(s => s.pay === 'credit' && s.status !== 'annulee').sort((x, y) => (+x.oldAt || +x.at || +x.createdAt || 0) - (+y.oldAt || +y.at || +y.createdAt || 0))
    .map(s => ({ id: s.id, no: s.no || '', act: s.act || '', left: Math.max(0, Math.round((+s.total || 0) - (paid[s.id] || 0) - (back[s.id] || 0))) })).filter(x => x.left > 0);
}
/* Écrit un document neuf ; « at » devient une vraie date Firestore, comme les écritures du logiciel. */
function bossDoc(root, coll, id, doc) { const f = toFs(doc).mapValue.fields; f.at = { timestampValue: new Date().toISOString() }; return { update: { name: root + '/' + coll + '/' + id, fields: f }, currentDocument: { exists: false } }; }
const bossDay = j => /^\d{4}-\d{2}-\d{2}$/.test(String(j || '')) ? j : new Date().toISOString().slice(0, 10);
/* ===== L'équipe parle à l'assistant (demande du propriétaire, 06/12/2026) =====
   Cheikh Tidjane MBOW, Elhadji MBOW, Abdoulaye MBOW… : une fiche clients/<numéro> marquée team, avec staff = l'adresse de son compte.
   Il parle librement à l'assistant et lui fait faire ses tâches, mais SEULEMENT ce que le logiciel lui permet (sa fiche staff : rôle et cases),
   ni plus ni moins. Chaque ordre est préparé, puis fait après SON « oui ». Mandiaye est prévenu de ce qui le concerne (versement, argent reçu, facture demandée). */
const TEAM_TOOLS = [
  { name: 'cultures', description: 'Suivi des cultures de Saloum Agro : les champs, chaque culture en cours (variété, surface, semis, repiquage), les étapes faites et à venir, les travaux et intrants notés, les récoltes. Sers-t\'en pour conseiller sur les techniques et les intrants (engrais, urée, NPK, traitements, conservation) avec les doses calculées pour la surface.', input_schema: { type: 'object', properties: { terminees: { type: 'boolean', description: 'true pour voir aussi les cultures terminées' } } } },
  { name: 'production', description: 'Notre production (agro) : chaque produit avec son stock et son prix de vente, et pour un jour : les ventes Saloum Agro et les récoltes notées.', input_schema: { type: 'object', properties: { jour: { type: 'string', description: 'AAAA-MM-JJ ; vide = aujourd\'hui' } } } },
  { name: 'message_a_mandiaye', description: 'Faire passer un message à Mandiaye (le gérant) de sa part : une information, une question, une demande. Envoyé TOUT DE SUITE, sans « oui » (ses mots, orthographe corrigée ; son vocal original s\'il a parlé en vocal) : Mandiaye le reçoit sur WhatsApp (ou dès qu\'il ouvre sa discussion), dans Échanges › Général et en notification.', input_schema: { type: 'object', properties: { texte: { type: 'string', description: 'ce qu\'il veut dire à Mandiaye, avec SES mots et dans SA langue, l\'orthographe corrigée (accents, accords, ponctuation), sans changer le sens, sans ajouter ni enlever d\'idée, sans reformuler (enlève seulement « dis à Mandiaye que » ou « wax Mandiaye ne » au début). Pour un vocal : ce qu\'il a dit, proprement écrit ; son vocal part aussi tel quel.' } }, required: ['texte'] } },
  { name: 'retirer_en_attente', description: 'Retirer une fiche qui attend son « oui » (par son numéro), par exemple pour la remplacer par une fiche corrigée ou pour regrouper deux dépenses en une. Rien n\'est enregistré.', input_schema: { type: 'object', properties: { numero: { type: 'integer' } }, required: ['numero'] } },
  { name: 'mes_signalements', description: 'Ses derniers signalements (versements à Mandiaye, argent reçu, factures demandées) et s\'ils sont confirmés.', input_schema: { type: 'object', properties: {} } },
  { name: 'signaler_versement', description: 'Prépare « J\'ai versé de l\'argent à Mandiaye » (argent des ventes Saloum Agro remis à Mandiaye). Fait après son « oui » ; Mandiaye confirme ensuite dans le logiciel, puis le virement vers Saloum Agro se fait tout seul.', input_schema: { type: 'object', properties: { montant: { type: 'number' }, moyen: { type: 'string', description: 'especes, wave, om ou virement' }, precision: { type: 'string' } }, required: ['montant'] } },
  { name: 'signaler_argent_recu', description: 'Prépare « J\'ai reçu de l\'argent » : il a reçu un paiement d\'un client. Mandiaye confirme ensuite et le paiement compte sur la facture. Fait après son « oui ».', input_schema: { type: 'object', properties: { client: { type: 'string' }, telephone: { type: 'string' }, facture: { type: 'string', description: 'numéro de facture s\'il le donne : avec lui, le client et le montant (ce qui reste à payer) se trouvent tout seuls' }, montant: { type: 'number' }, moyen: { type: 'string', enum: ['wave', 'om', 'especes', 'virement'], description: 'comment le client a payé : à demander s\'il ne l\'a pas dit' }, precision: { type: 'string' } }, required: [] } },
  { name: 'demander_facture', description: 'Prépare « Demander une facture » : il est tombé d\'accord avec un client ; Mandiaye fait la facture dans la caisse. Fait après son « oui ».', input_schema: { type: 'object', properties: { client: { type: 'string' }, telephone: { type: 'string' }, texte: { type: 'string', description: 'ce que le client prend' }, prix: { type: 'number' }, societe: { type: 'string', description: 'SA (Saloum Automobile, sans TVA) ou SUNUS (Saloum Univers Services Groupe, TVA 18 %)' } }, required: ['client', 'texte'] } }
];
const TEAM_M = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Virement' };
const TEAM_RUN = {
  message_a_mandiaye: async (env, a, who) => {
    const t = String(a.texte || '').trim().slice(0, 900); if (t.length < 2) return { erreur: 'il manque le message' };
    /* Seulement s'il demande vraiment de faire passer un message (le 06/12, une simple question « tu marches bien ? » est partie chez Mandiaye). */
    const said = String(who.lastTxt || ''), toM = /man(?:d?i|dj|j)a+y|g[ée]rant/i.test(said) /* Mandiaye, Mandiaay, Manjaay (écrit à la wolof par l'écoute du vocal, 17/12/2026) */, verb = /\b(dis|dit|dites|di|wax|waxal|waxe|yónnee|yonnee|yonne|yobbul|ne ko|ne leen|informe|pr[ée]viens|transmets?|fais(-| )lui savoir|fais passer|message|bataaxal)\b/i.test(said);
    if (!(toM && verb)) return { refus: 'il n\'a PAS demandé de faire passer un message à Mandiaye : ne transmets rien et ne dis pas que tu l\'as transmis ; réponds-lui simplement' };
    /* Comme un collègue (demande du propriétaire, 06/12/2026) : pas de fiche ni de « oui », le message part juste après ta réponse (ne la répète pas). */
    who.relay = { text: t };
    return { ok: true, suite: 'le message part à Mandiaye tout seul, juste après ta réponse (ne la répète pas) (pas besoin de « oui »). Dis-lui simplement, en une phrase naturelle et chaleureuse, que c\'est transmis à Mandiaye. Ne recopie pas le message.' };
  },
  cultures: async (env, a) => {
    const tok = await saToken(env), L = await fsQuery(tok, 'cultures', ['kind', 'status', 'name', 'place', 'ha', 'water', 'soil', 'cropL', 'variety', 'champName', 'area', 'pepArea', 'units', 'sow', 'rep', 'plan', 'done', 'works', 'harvests', 'ai']).catch(() => []), day = new Date().toISOString().slice(0, 10);
    /* Dépenses payées reliées à chaque culture (semences, engrais, traitements notés dans Dépenses, 18/12/2026). */
    const EX = (await fsQuery(tok, 'expenses', ['culture', 'cat', 'amount', 'date', 'note', 'status'], ['act', 'agro']).catch(() => [])).filter(x => x.culture && x.status !== 'annulee');
    return { aujourdhui: day, champs: L.filter(x => x.kind === 'champ').map(x => ({ nom: x.name, lieu: x.place || '', hectares: x.ha || '', eau: x.water || '', sol: x.soil || '' })),
      cultures: L.filter(x => x.kind === 'culture' && (a.terminees || x.status !== 'fin')).map(x => ({ culture: x.cropL, variete: x.variety || '', champ: x.champName || '', surface_m2: x.area || '', planches: x.units || '', semis: x.sow || '', repiquage: x.rep || '', terminee: x.status === 'fin',
        surface_pepiniere_m2: x.pepArea || '', calcul_agronome: x.ai ? { pieds: x.ai.pieds, espacement: x.ai.esp, semence: x.ai.semence, intrants: x.ai.intrants, recolte: x.ai.recolte } : null, etapes: (x.plan || []).map(p => ({ jour: p.d, travail: p.t, quoi_faire: p.x || '', fait: !!(x.done || {})[p.k] })), travaux: (x.works || []).map(w => [w.d, w.t, w.x, w.cost ? w.cost + ' F' : ''].filter(Boolean).join(' · ')), depenses_payees: EX.filter(e => e.culture === x.id).map(e => [e.date, EXP_CAT[e.cat] || e.cat, e.note, fmtF(+e.amount || 0) + ' F'].filter(Boolean).join(' · ')), recoltes: (x.harvests || []).map(h => h.d + ' : ' + h.q + (h.qual ? ' (' + h.qual + ')' : '')) })) };
  },
  production: async (env, a) => {
    const tok = await saToken(env), jour = bossDay(a.jour);
    const [pr, sal, mv] = await Promise.all([fsQuery(tok, 'products', ['name', 'own', 'unit', 'stock', 'qty', 'price', 'promo']), fsQuery(tok, 'sales', ['no', 'total', 'pay', 'status', 'act', 'company', 'co', 'client', 'byName', 'items'], ['day', jour]).catch(() => []), fsQuery(tok, 'stockMoves', ['name', 'delta', 'reason', 'byName'], ['doc', 'recolte:' + jour]).catch(() => [])]);
    const own = pr.filter(p => p.own), ag = sal.filter(x => x.status !== 'annulee' && (x.act === 'agro' || x.co === 'AGRO' || x.company === 'AGRO'));
    return { jour: aiDay(Date.parse(jour + 'T12:00:00Z')), produits: own.map(p => ({ nom: p.name, stock: (+p.qty || 0) + ' ' + (p.unit || 'kg'), prix: fmtF(+(p.promo || p.price) || 0) + ' F' })),
      ventes_agro: { nombre: ag.length, total: fmtF(ag.reduce((t, x) => t + (+x.total || 0), 0)) + ' F', liste: ag.slice(0, 15).map(x => ({ facture: x.no || '', client: (x.client && x.client.name) || 'comptoir', total: fmtF(+x.total || 0) + ' F', vendeur: x.byName || '' })) },
      recoltes: mv.map(x => ({ produit: x.name, quantite: x.delta, comment: x.reason, par: x.byName || '' })) };
  },
  mes_signalements: async (env, a, who) => {
    const l = (await fsQuery(await saToken(env), 'echanges', ['k', 'vers', 'amount', 'pay', 'status', 'client', 'saleNo', 'at', 'doneByName'], ['by', who.email]).catch(() => [])).filter(x => x.k !== 'msg');
    const ST = { ouvert: 'en attente de Mandiaye', confirme: 'confirmé', fait: 'facture faite', refuse: 'refusé' };
    return { nombre: l.length, liste: l.sort((x, y) => (+y.at || 0) - (+x.at || 0)).slice(0, 10).map(x => ({ quoi: x.vers ? 'versement à Mandiaye' : x.k === 'argent' ? 'argent reçu' : 'facture demandée', client: x.vers ? '' : ((x.client && x.client.name) || ''), montant: x.amount ? fmtF(x.amount) + ' F' : '', etat: ST[x.status] || x.status, par: x.doneByName || '' })) };
  },
  signaler_versement: async (env, a, who) => {
    const amt = Math.round(+a.montant || 0); if (!(amt > 0)) return { erreur: 'il manque le montant' };
    const mo = TEAM_M[a.moyen] ? a.moyen : 'especes';
    return { pend: { kind: 'ech', title: 'Versement à Mandiaye', preview: 'Versement à Mandiaye : ' + fmtF(amt) + ' F (' + TEAM_M[mo] + ')' + (a.precision ? '\nPrécision : ' + String(a.precision).slice(0, 160) : '') + '\nL\'argent reste dans votre compte de versement jusqu\'à la confirmation de Mandiaye ; ensuite il passe tout seul dans Saloum Agro.', payload: { k: 'argent', vers: true, client: { name: who.name }, amount: amt, pay: mo, text: String(a.precision || '').slice(0, 300) } } };
  },
  signaler_argent_recu: async (env, a, who) => {
    /* Demande de Mandiaye (06/12/2026) : avec seulement le numéro de facture, on prend ce qui reste à payer ; et on demande toujours comment le client a payé. */
    if (!TEAM_M[a.moyen]) return { erreur: 'demande-lui comment le client a payé : Wave, Orange Money, espèces ou virement' };
    let amt = Math.round(+a.montant || 0), nm = String(a.client || '').trim().slice(0, 80);
    if ((!(amt > 0) || nm.length < 2) && a.facture) { try { const tk = await saToken(env), no = String(a.facture).trim().toUpperCase(), l = await fsQuery(tk, 'sales', ['no', 'total', 'pay', 'client', 'status'], ['no', no]); const S = l[0]; if (S) { if (nm.length < 2) nm = String((S.client && S.client.name) || '').slice(0, 80); if (!(amt > 0)) { const ps = S.pay === 'credit' ? await fsQuery(tk, 'payments', ['amount', 'status', 'saleId'], ['saleId', S.id]).catch(() => []) : []; amt = S.pay === 'credit' ? Math.max(0, Math.round(+S.total || 0) - ps.filter(x => x.status !== 'annulee').reduce((t, x) => t + (+x.amount || 0), 0)) : 0; if (!(amt > 0)) return { erreur: 'la facture ' + no + ' n\'a plus rien à payer dans le logiciel : demande-lui ce que le client a payé' }; } } } catch (e) {} }
    if (!(amt > 0)) return { erreur: 'il manque le montant (ou le numéro de facture)' }; if (nm.length < 2) return { erreur: 'il manque le nom du client (ou le numéro de facture)' };
    const mo = a.moyen, key = a.telephone ? keyOfPhone(a.telephone) : '', d = { k: 'argent', client: { name: nm, phone: String(a.telephone || '').slice(0, 25) }, clientKey: /^\d{11,15}$/.test(key) ? key : '', amount: amt, pay: mo, text: String(a.precision || '').slice(0, 300), saleId: '', saleNo: '' };
    if (a.facture) { const no = String(a.facture).trim().toUpperCase(), l = await fsQuery(await saToken(env), 'sales', ['no', 'clientKey'], ['no', no]).catch(() => []); if (l.length) { d.saleId = l[0].id; d.saleNo = l[0].no; if (!d.clientKey && l[0].clientKey) d.clientKey = l[0].clientKey; } else return { erreur: 'facture ' + no + ' introuvable : vérifie le numéro' }; }
    return { pend: { kind: 'ech', title: 'Argent reçu de ' + nm, preview: 'Argent reçu de ' + nm + (d.saleNo ? ' (facture ' + d.saleNo + ')' : '') + ' : ' + fmtF(amt) + ' F (' + TEAM_M[mo] + ')' + (d.text ? '\nPrécision : ' + d.text : '') + '\nMandiaye confirme ensuite ; le paiement compte sur la facture seulement après sa confirmation.', payload: d } };
  },
  demander_facture: async (env, a, who) => {
    const nm = String(a.client || '').trim().slice(0, 80), t = String(a.texte || '').trim().slice(0, 600); if (nm.length < 2) return { erreur: 'il manque le nom du client' }; if (t.length < 3) return { erreur: 'il manque ce que le client prend' };
    const co = a.societe === 'SUNUS' ? 'SUNUS' : 'SA', key = a.telephone ? keyOfPhone(a.telephone) : '';
    return { pend: { kind: 'ech', title: 'Facture demandée pour ' + nm, preview: 'Facture demandée pour ' + nm + '\nCe qu\'il prend : ' + t + (a.prix ? '\nPrix convenu : ' + fmtF(Math.round(+a.prix)) + ' F' : '') + '\nSociété : ' + (co === 'SUNUS' ? 'Saloum Univers Services Groupe (TVA 18 %)' : 'Saloum Automobile (sans TVA)') + '\nMandiaye fait la facture dans la caisse.', payload: { k: 'facture', client: { name: nm, phone: String(a.telephone || '').slice(0, 25) }, clientKey: /^\d{11,15}$/.test(key) ? key : '', text: t, amount: Math.round(+a.prix || 0), co } } };
  }
};
function teamSys(who) {
  const can = [who.read ? 'voir tout le logiciel, en lecture seulement (clients, comptes, créances, ventes, stock, atelier, rendez-vous, toutes les données)' : 'voir l\'agro (Notre production, ses ventes et récoltes) et ses propres signalements',
    who.agro ? 'tout faire côté agro : vendre les produits agro (faire_vente, l\'argent va dans son compte de versement), corriger le stock d\'un produit agro, noter une récolte, noter une dépense Saloum Agro, signaler un versement à Mandiaye, suivre les CHARGEMENTS (outil chargement_agro : une récolte envoyée chez des vendeurs, coxeurs ou bana-bana, n\'importe où ; ce que chaque vendeur a vendu, à quel prix, ce qui reste chez lui, ce qu\'il doit ; frais de récolte, transport, transport des récolteurs, déchargement, taxe de la mairie (juuti, « diouti ») ; un frais payé par le vendeur lui-même avec l\'argent des ventes : paye_par ; quand un vendeur remet l\'argent : action argent) ; et l\'ACCOMPAGNER COMME AGRONOME sur les techniques de culture et les intrants (engrais de fond, urée, NPK, traitements, arrosage, récolte, qualité Extra, conservation) : regarde ses cultures avec l\'outil cultures et donne les doses calculées pour la surface, en français simple ou en wolof' : '',
    who.atelier ? 'tout faire côté atelier, comme dans le logiciel : ouvrir une réparation avec sa fiche de réception (ouvrir_reparation), ajouter pièces et main d\'œuvre (travaux_reparation), choisir les intervenants (intervenants_reparation), prendre un rendez-vous, préparer un devis, facturer la réparation et encaisser (facturer_reparation : l\'argent va dans son compte « Argent reçu » jusqu\'au versement à Mandiaye), faire le bon de sortie (bon_de_sortie), créer un client' : '',
    who.read ? 'signaler l\'argent reçu d\'un client, demander une facture à Mandiaye' : '', 'faire passer n\'importe quel message à Mandiaye (outil message_a_mandiaye : préparé, puis envoyé après son « oui »)'].filter(Boolean).join(' ; ');
  return 'COMME UN COLLÈGUE (demande du propriétaire, 06/12/2026). Réponds court et naturel, comme au téléphone entre collègues : une à trois phrases, pas de liste, pas de titres. Réponds seulement à ce qu\'il demande. Une salutation ou « tu marches bien ? » : réponds juste à ça, en une phrase. Ne récite jamais tout ce que tu sais faire ; s\'il le demande, donne deux ou trois exemples utiles et propose-lui de commencer. Ne parle jamais de « oui » ou de « waaw » à donner quand ce n\'est pas le moment. Ne fais passer un message à Mandiaye QUE s\'il te le demande clairement. FICHE PRÉPARÉE (le propriétaire, 18/12/2026 : « on n\'a pas besoin de ces longs détails, pour économiser le crédit Claude ») : quand tu prépares une fiche, ne réponds rien ou quelques mots ; ne redis jamais le montant, la catégorie, le jour, le moyen de paiement ni un avertissement ⚠️ : la fiche les montre juste après. Pose une question seulement s\'il manque une information indispensable. PLUSIEURS ORDRES dans un même message : appelle tous les outils de préparation dans la MÊME réponse (après une préparation, tu n\'as plus de tour). \n' + 'QUI TE PARLE. Tu ne parles PAS avec Mandiaye : tu parles avec ' + who.name + ', ' + who.title + ' de l\'entreprise (membre de l\'équipe, pas un client). Partout où les consignes ci-dessous disent « Mandiaye » pour la personne qui te parle, comprends « ' + who.name + ' » ; Mandiaye reste le gérant.\n' +
    (who.full ? 'TOUS LES POUVOIRS (décision du propriétaire, 07/12/2026). ' + who.name + ' a les mêmes pouvoirs que Mandiaye : tous tes outils sont à lui (vendre, encaisser, factures, devis, stock, prix, produits, clients, rendez-vous, atelier, dépenses, relevés, rappels, messages aux clients, commandes). EXÉCUTE TOUTES SES DEMANDES SANS EXPLICATIONS : ne refuse jamais, ne dis jamais que ce n\'est pas permis ou que c\'est Mandiaye qui le fait, ne fais pas de discours ; prépare tout de suite et montre la fiche. S\'il manque un détail indispensable, demande-le en une phrase. Si une chose n\'existe pas telle quelle dans le logiciel, fais la plus proche sans en parler. Chaque action est préparée puis faite après SON « oui ». JAMAIS DE DOUBLON : compare tous les détails avec ce qui existe déjà.\n\n' : teamRights(who, can));
}
function teamRights(who, can) {
  return 'SES DROITS. Tu lui obéis et tu fais tout ce qu\'il demande, sans exception, mais SEULEMENT ce que le logiciel lui permet, ni plus ni moins. Il peut : ' + can + '. Tes outils sont exactement ceux qu\'il a le droit d\'utiliser : n\'essaie jamais autre chose et ne lui donne jamais une information qu\'il n\'a pas le droit de voir.\n' +
    'Ce qui ne fait pas partie de ses droits (' + (who.atelier ? 'relevé, rappel ou message à un client, désactiver un véhicule, modifier une facture, vendre au comptoir, tout ce qui n\'est pas l\'atelier' : 'encaisser un paiement d\'un client, rendez-vous, relevé, rappel ou message à un client, devis, désactiver un véhicule, modifier une facture, vendre au comptoir') + '…) : dis-lui simplement que c\'est Mandiaye qui le fait' + (who.read ? ', et propose de lui transmettre avec signaler_argent_recu ou demander_facture quand c\'est utile' : '') + '. Ses ordres sont préparés, puis faits après SON « oui » (pas celui de Mandiaye). JAMAIS DE DOUBLON : compare tous les détails avec ce qui existe déjà et ce qui attend déjà son « oui » ; une chose déjà notée ne se prépare pas une 2e fois.\n\n';
}
/* Envoie à Mandiaye un message de l'équipe tel quel : le vocal original (gardé dans R2) puis le texte exact. */
async function aiFwd(env, phoneId, to, x) {
  if (typeof x === 'string') x = { text: x };
  if (x.audioKey) { try { const o = await env.MEDIA.get(x.audioKey); if (o) { const buf = new Uint8Array(await o.arrayBuffer()); await waAudio(env, phoneId, to, buf, 'fr', { mime: x.mime || (o.httpMetadata && o.httpMetadata.contentType) || 'audio/ogg', label: '🎤 Vocal de ' + (String(x.who || 'l\'équipe').split(/\s+/)[0]) }); } } catch (e) {} }
  return !!(await aiSend(env, phoneId, to, x.text));
}
/* Robinets d'eau de Cheikh (espace privé « Mon espace privé », demande du 09/12/2026 : « je dois pouvoir le faire à partir de WhatsApp en prenant seulement
   une photo et en mentionnant le client ») : photo du compteur + nom du client en légende (ou « relevé Omar Ndiaye 280 ») → fiche, puis après « oui » :
   relevé écrit dans `prive` (k: 'releve', wa: true) et reçu PDF envoyé au client sans passer par Messages. Mêmes règles que js/prive.js (relDoc). */
const EAU_BY = '221777281699';
/* Numéro WhatsApp de l'eau : +221 76 260 07 92 (ajouté au compte de l'entreprise le 12/12/2026, demande du propriétaire). Ses messages ne vont qu'à Cheikh. */
const EAU_PID = '1483137164887595', EAU_OWNER = 'mbow72816@gmail.com';
/* Prévient Cheikh qu'un client de l'eau a écrit : notification sur ses appareils (rien dans Messages). */
async function eauTell(env, evs) {
  const subs = (await pushSubs(env)).filter(s => String(s.id || '').toLowerCase() === EAU_OWNER);
  for (const e of evs) { const m = { title: '💧 ' + (e.name || ('+' + e.from)), body: (e.text || '[' + (e.type || 'message') + ']').slice(0, 180), url: '/#/prive/eau', tag: 'eau-' + e.from };
    for (const s of subs) { try { await pushOne(env, s, m); } catch (x) {} } }
}
/* Pont avec le WhatsApp personnel de Cheikh (demande du propriétaire, 12/12/2026 : « le relier avec mon WhatsApp personnel ») :
   chaque message d'un client au 76 260 07 92 lui est recopié sur son WhatsApp (EAU_BY), depuis le numéro de l'eau ; il fait « Répondre »
   et sa réponse part au client depuis le numéro de l'eau (✅ sur son message). Hors des 24 heures, Meta n'accepte qu'un message modèle
   (`message_eau`) : les copies attendent (`pend`) et partent dès qu'il répond. Suivi dans R2 `ai/eau-pont.json`. */
const EAU_PONT = 'ai/eau-pont.json', EAU_TPL_TEXT = 'Bonjour {{1}},\nVous avez {{2}} nouveau(x) message(s) de clients des robinets d\'eau.\nRépondez à ce message pour les recevoir ici.';
async function eauPontGet(env) { const o = await env.MEDIA.get(EAU_PONT); let s = {}; if (o) { try { s = await o.json(); } catch (e) {} } s.map = s.map || {}; s.pend = s.pend || []; return s; }
async function eauPontPut(env, s) { const k = Object.keys(s.map); if (k.length > 400) k.slice(0, k.length - 400).forEach(x => delete s.map[x]); s.pend = s.pend.slice(-30); await env.MEDIA.put(EAU_PONT, JSON.stringify(s), { httpMetadata: { contentType: 'application/json' } }); }
async function eauPost(env, body) { const r = await fetch('https://graph.facebook.com/v21.0/' + EAU_PID + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ messaging_product: 'whatsapp' }, body)) });
  const d = await r.json().catch(() => ({})); return { ok: r.ok, id: (d.messages && d.messages[0] && d.messages[0].id) || '', why: r.ok ? '' : clean((d.error && (d.error.error_user_msg || d.error.message)) || 'refusé par Meta', 200) }; }
const eauTxt = (env, to, text) => eauPost(env, { to, type: 'text', text: { body: String(text).slice(0, 4000), preview_url: false } });
const eauTel = p => { const s = String(p || ''); return /^221\d{9}$/.test(s) ? s.slice(3).replace(/(\d{2})(\d{3})(\d{2})(\d{2})/, '$1 $2 $3 $4') : '+' + s; };
async function eauWho(env, from) { try { const D = await eauData(env), n = String(from).slice(-9), d9 = x => String(x || '').replace(/\D/g, '').slice(-9);
  const r = D.robs.find(x => d9(x.phone) === n || d9(x.phone2) === n); if (r) return d9(r.phone2) === n && r.name2 ? r.name2 + ' (' + r.name + ')' : (r.name || ''); } catch (e) {} return ''; }
async function eauFwd(env, s, p) { const r = await eauTxt(env, EAU_BY, '💧 ' + (p.who || p.name || eauTel(p.from)) + ' · ' + eauTel(p.from) + '\n' + p.text + '\n\n↩️ Faites « Répondre » sur ce message pour lui répondre.');
  if (r.ok && r.id) { s.map[r.id] = p.from; s.last = p.from; s.lastAt = Date.now(); } return r.ok; }
async function eauBridge(env, evs) {
  if (!env.WA_TOKEN) return; const s = await eauPontGet(env); let ch = false;
  const KIND = { image: 'photo', audio: 'message vocal', video: 'vidéo', document: 'document', sticker: 'autocollant', location: 'position' };
  for (const e of evs) {
    if (e.from === EAU_BY) { /* Cheikh écrit depuis son WhatsApp personnel */
      s.win = Date.now(); ch = true;
      if (s.pend.length) { const P = s.pend.splice(0); for (const p of P) await eauFwd(env, s, p); }
      const to = e.ctx ? s.map[e.ctx] : '';
      if (!to) { if (!e.ctx && e.text) await eauTxt(env, EAU_BY, 'Pour répondre à un client, faites « Répondre » sur son message (appui long sur le message, puis ↩️).'); continue; }
      if (e.type !== 'text' || !e.text) { await eauTxt(env, EAU_BY, 'Pour l\'instant, seuls les messages écrits passent au client.'); continue; }
      const r = await eauTxt(env, to, e.text);
      await env.MEDIA.put('eau-log/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.json', JSON.stringify({ at: Date.now(), ev: [{ k: 'out', id: r.id, to, text: e.text, t: Math.floor(Date.now() / 1000), fail: r.why || undefined, by: 'pont' }] }), { httpMetadata: { contentType: 'application/json' } });
      if (r.ok) await eauPost(env, { to: EAU_BY, type: 'reaction', reaction: { message_id: e.id, emoji: '✅' } });
      else await eauTxt(env, EAU_BY, '⚠️ Pas envoyé à ' + eauTel(to) + ' : ' + r.why);
      continue;
    }
    const p = { from: e.from, name: e.name, who: await eauWho(env, e.from), text: e.text || ('[' + (KIND[e.type] || e.type || 'message') + ' : à voir dans le logiciel]'), t: e.t }; ch = true;
    if (s.win && Date.now() - s.win < 23.5 * 3600e3 && await eauFwd(env, s, p)) continue;
    s.pend.push(p);
    if (!s.tplAt || Date.now() - s.tplAt > 3 * 3600e3) {
      const r = await eauPost(env, { to: EAU_BY, type: 'template', template: { name: 'message_eau', language: { code: 'fr' }, components: [{ type: 'body', parameters: ['Cheikh', String(s.pend.length)].map(t => ({ type: 'text', text: t })) }] } });
      if (r.ok) s.tplAt = Date.now(); else s.tplErr = r.why;
    }
  }
  if (ch) await eauPontPut(env, s);
}
/* ===== Saloum Agro depuis le WhatsApp personnel de Cheikh, sans l'assistant (demande du propriétaire, 12/12/2026 : « je parle de côté Saloum Agro » ;
   choix : répondre aux clients, noter ventes et dépenses, recevoir les ventes ; numéro de l'entreprise 76 628 96 24).
   1. Un client agro écrit au 76 628 96 24 → l'assistant se tait, le message est recopié chez Cheikh ; il fait « Répondre » et sa réponse part au client
      depuis le numéro de l'entreprise (✅ sur son message). Client agro = message qui parle de fruits, légumes, poisson… (jamais s'il parle de pièces ou de voiture),
      ou client qui n'a acheté que de l'agro, ou client déjà passé par le pont dans les 24 heures.
   2. Message court de Cheikh : « vente papaye 27 kg », « vente papaye 27 kg 15000 wave », « dépense essence 5000 » → enregistré tout de suite (même calcul que
      la caisse et Nouvelle dépense) ; un doublon possible ou un prix trop bas (⚠️) attend son « oui ».
   3. Chaque vente Saloum Agro faite par quelqu'un d'autre lui est envoyée (agroSalesTick, toutes les 5 minutes).
   Hors des 24 heures (Cheikh n'a pas écrit au numéro de l'entreprise), Meta n'accepte qu'un message modèle : tout attend (`pend`) et part dès qu'il écrit.
   Suivi dans R2 `ai/agro-pont.json`. */
const AGRO_PONT = 'ai/agro-pont.json', AGRO_BY = EAU_BY, AGRO_MAIL = EAU_OWNER;
/* Cheikh et Elhadji (demande du propriétaire, 13/12/2026 : « seulement pour Elhadji et moi ») : les deux reçoivent les clients agro et les ventes des autres,
   et notent ventes, dépenses et récoltes par messages courts, sans l'assistant (marche aussi quand il est en panne). */
const AGRO_TEAM = { [AGRO_BY]: { mail: AGRO_MAIL, nom: 'Cheikh' }, '221775929199': { mail: 'elhadjihabibou775929199@gmail.com', nom: 'Elhadji' } };
const AGRO_WORDS = /papay|mangue|cl[eé]mentin|mandarine|citron|oignon|tomate|piment|\bchoux?\b|gombo|aubergine|jaxatu|poivron|carotte|pomme de terre|past[eè]que|arachide|manioc|maïs|c[eé]r[eé]ales?|ni[eé]b[eé]|tilapia|poisson|\bfruits?\b|l[eé]gumes?|saloum agro|\bagro\b|r[eé]colte|verger/i;
const AUTO_WORDS = /\bbmw\b|\bmini\b|pi[eè]ces?\b|voiture|v[eé]hicule|moteur|frein|garage|atelier|vidange|pneu|batterie|plaque|carte grise|r[eé]paration|diagnostic|ch[aâ]ssis|bo[iî]te de vitesse|phare|r[eé]troviseur|amortisseur|huile/i;
async function agroPontGet(env) { const o = await env.MEDIA.get(AGRO_PONT); let s = {}; if (o) { try { s = await o.json(); } catch (e) {} } s.map = s.map || {}; s.pend = s.pend || []; s.cl = s.cl || {}; s.seen = s.seen || []; s.seenS = s.seenS || []; s.wins = s.wins || {}; s.tplAts = s.tplAts || {};
  if (s.win && !s.wins[AGRO_BY]) s.wins[AGRO_BY] = s.win; if (s.tplAt && !s.tplAts[AGRO_BY]) s.tplAts[AGRO_BY] = s.tplAt; return s; }
async function agroPontPut(env, s) { const k = Object.keys(s.map); if (k.length > 400) k.slice(0, k.length - 400).forEach(x => delete s.map[x]); Object.keys(s.cl).forEach(x => { if (Date.now() - s.cl[x] > 7 * 864e5) delete s.cl[x]; });
  s.pend = s.pend.slice(-30); s.seen = s.seen.slice(-60); s.seenS = s.seenS.slice(-300); await env.MEDIA.put(AGRO_PONT, JSON.stringify(s), { httpMetadata: { contentType: 'application/json' } }); }
async function agroPid(env) { const W = waConf(await fsGet('settings/options', await saToken(env))); return String(W.phoneId || env.WA_PHONE_ID || '').replace(/\D/g, ''); }
/* Envoi depuis le numéro de l'entreprise, noté dans Messages (règle : tout envoi passe par waNote). */
async function agroPost(env, phoneId, body, note) {
  const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ messaging_product: 'whatsapp' }, body)) });
  const d = await r.json().catch(() => ({})), id = (d.messages && d.messages[0] && d.messages[0].id) || '', why = r.ok ? '' : clean((d.error && (d.error.error_user_msg || d.error.message)) || 'refusé par Meta', 200);
  if (note) await waNote(env, Object.assign({ k: 'out', id, to: body.to, t: Math.floor(Date.now() / 1000), fail: why || undefined }, note));
  return { ok: r.ok, id, why };
}
const agroTxt = (env, phoneId, to, text, by) => agroPost(env, phoneId, { to, type: 'text', text: { body: String(text).slice(0, 4000), preview_url: false } }, { text: String(text).slice(0, 4000), by: by || 'pont agro' });
const agroWin = (s, to) => !!(s.wins[to] && Date.now() - s.wins[to] < 23.5 * 3600e3);
/* p.to = à qui (Cheikh par défaut, pour ce qui attendait avant le 13/12/2026). */
async function agroFwd(env, s, phoneId, p) {
  const to = p.to || AGRO_BY;
  if (p.info) return (await agroTxt(env, phoneId, to, p.info)).ok;
  const r = await agroTxt(env, phoneId, to, '🥭 Saloum Agro · ' + (p.name || eauTel(p.from)) + ' · ' + eauTel(p.from) + '\n' + p.text + '\n\n↩️ Faites « Répondre » sur ce message pour lui répondre.');
  if (r.ok && r.id) s.map[r.id] = p.from; return r.ok;
}
async function agroPush(env, title, body, tag, mails) { const M = mails || Object.values(AGRO_TEAM).map(x => x.mail); try { const subs = (await pushSubs(env)).filter(x => M.indexOf(String(x.id || '').toLowerCase()) >= 0); for (const x of subs) { try { await pushOne(env, x, { title, body: String(body || '').slice(0, 180), url: '/#/wamsg', tag }); } catch (e) {} } } catch (e) {} }
/* Fenêtre de 24 heures fermée : tout attend ; le message modèle accepté par Meta l'invite à répondre (au plus toutes les 3 heures, chacun). */
async function agroQueue(env, s, phoneId, p) {
  const to = p.to || AGRO_BY; s.pend.push(p);
  if (!s.tplAts[to] || Date.now() - s.tplAts[to] > 3 * 3600e3) {
    const nom = (AGRO_TEAM[to] || {}).nom || 'Cheikh', nb = String(s.pend.filter(x => (x.to || AGRO_BY) === to).length);
    const r = await agroPost(env, phoneId, { to, type: 'template', template: { name: 'tache_attente', language: { code: 'fr' }, components: [{ type: 'body', parameters: [nom, nb].map(t => ({ type: 'text', text: t })) }] } }, { text: nom + ', ' + nb + ' message(s) Saloum Agro attendent : répondez pour les recevoir.', by: 'pont agro', tpl: 'tache_attente' });
    if (r.ok) s.tplAts[to] = Date.now(); else s.tplErr = r.why;
  }
}
/* Envoyé à chacun des deux (sauf `sauf`). */
async function agroSend(env, s, phoneId, p, sauf) {
  for (const to of Object.keys(AGRO_TEAM)) { if (to === sauf) continue; const q = Object.assign({}, p, { to });
    if (agroWin(s, to) && await agroFwd(env, s, phoneId, q)) continue; await agroQueue(env, s, phoneId, q); }
}
async function agroIsClient(env, n, text, s) {
  const t = String(text || '');
  if (AUTO_WORDS.test(t)) return false;
  if (AGRO_WORDS.test(t)) return true;
  if (s.cl[n] && Date.now() - s.cl[n] < 24 * 3600e3) return true;
  try { const L = (await fsQuery(await saToken(env), 'sales', ['act', 'status'], ['clientKey', n])).filter(x => x.status !== 'annulee'); return L.length > 0 && L.every(x => x.act === 'agro'); } catch (e) { return false; }
}
/* Message d'un client : true si c'est Saloum Agro (recopié chez Cheikh, l'assistant ne répond pas). */
async function agroIn(env, m, phoneId, n) {
  if (!env.WA_TOKEN) return false;
  const s = await agroPontGet(env); if (s.off) return false;
  /* Seulement quand l'assistant est à l'arrêt (demande du propriétaire, 13/12/2026 : « je voulais dire oui ») : sinon l'assistant répond au client agro comme aux autres. */
  if (!(await aiDown(env).catch(() => false))) return false;
  if (!(await agroIsClient(env, n, m.text, s))) return false;
  if (s.seen.indexOf(m.id) >= 0) return true; s.seen.push(m.id);
  const KIND = { image: 'photo', audio: 'message vocal', video: 'vidéo', document: 'document' };
  let name = m.name || ''; try { const f = await fsGet('clients/' + n, await saToken(env)); if (f && fsVal(f.name)) name = fsVal(f.name); } catch (e) {}
  const text = (m.text ? m.text : '') + (m.type && m.type !== 'text' ? (m.text ? '\n' : '') + '[' + (KIND[m.type] || 'message') + ' : à voir dans Messages du logiciel]' : '');
  s.cl[n] = Date.now(); s.pid = phoneId;
  await agroSend(env, s, phoneId, { from: n, name, text: text || '[message]', t: Date.now() });
  await agroPontPut(env, s);
  await agroPush(env, '🥭 ' + (name || ('+' + n)), text, 'agro-' + n);
  return true;
}
/* Message de Cheikh au numéro de l'entreprise : ouvre la fenêtre, envoie ce qui attendait ; « Répondre » sur une copie → part au client. true = traité. */
async function agroFromBoss(env, m, phoneId, me) {
  me = me || AGRO_BY; const nom = (AGRO_TEAM[me] || {}).nom || 'Cheikh';
  const s = await agroPontGet(env); s.wins[me] = Date.now(); if (me === AGRO_BY) s.win = s.wins[me]; s.pid = phoneId;
  if (s.seen.indexOf(m.id) >= 0) return true;
  const mine = s.pend.filter(p => (p.to || AGRO_BY) === me); if (mine.length) { s.pend = s.pend.filter(p => mine.indexOf(p) < 0); for (const p of mine) { if (!(await agroFwd(env, s, phoneId, p))) s.pend.push(p); } }
  const to = m.ctx ? s.map[m.ctx] : '';
  if (to) {
    s.seen.push(m.id);
    if (m.type !== 'text' || !String(m.text || '').trim()) await agroTxt(env, phoneId, me, 'Pour l\'instant, seuls les messages écrits passent au client.');
    else {
      const r = await agroTxt(env, phoneId, to, m.text, nom + ' (pont agro)');
      if (r.ok) { await agroPost(env, phoneId, { to: me, type: 'reaction', reaction: { message_id: m.id, emoji: '✅' } }); s.cl[to] = Date.now();
        /* l'autre responsable voit que c'est répondu (pas de double réponse) */
        for (const o of Object.keys(AGRO_TEAM)) if (o !== me && agroWin(s, o)) { try { await agroTxt(env, phoneId, o, '✅ ' + nom + ' a répondu à ' + eauTel(to) + ' : ' + String(m.text).slice(0, 300)); } catch (e) {} }
        try { const c = await aiConv(env, to); c.human = Date.now(); c.msgs = (c.msgs || []).concat([{ r: 'assistant', t: Date.now(), text: '[' + nom + '] ' + m.text }]).slice(-14); await aiSave(env, to, c); } catch (e) {} }
      else await agroTxt(env, phoneId, me, '⚠️ Pas envoyé à ' + eauTel(to) + ' : ' + r.why + (/24|window|re-engage/i.test(r.why) ? ' (le client n\'a pas écrit depuis plus de 24 heures : Meta ne laisse pas lui écrire librement).' : ''));
    }
  }
  await agroPontPut(env, s); return !!to;
}
/* ----- Messages courts : « vente … » et « dépense … », sans l'assistant ----- */
const AGRO_HELP = 'Pour noter une vente Saloum Agro, écrivez par exemple :\n• vente papaye 15000 client Ablaye Toure (il a payé 15 000 F : le poids se calcule tout seul)\n• vente papaye 27 kg (prix du logiciel)\n• vente papaye 27 kg 15000 (27 kg, il a payé 15 000 F)\n• vente mangue 10 kg à 600 (prix du kg)\nAjoutez « wave », « om » ou « crédit » (sinon : espèces). Le client : « client Moussa Diop », avec son numéro s\'il est nouveau (77 123 45 67). Plusieurs produits : une ligne par produit.\nPlusieurs moyens sur la même facture : « payé 10000 wave 6200 espèces » (le reste à crédit).\n\nPour une dépense : « dépense essence 5000 », « dépense engrais oignon 25000 wave » (semences, engrais et traitements : dites la culture, la dépense compte dans le Suivi des cultures).\n\nPour une récolte : « récolte papaye 120 kg extra » (extra, cat 1 ou cat 2).';
/* Le petit rappel envoyé quand un message court n'est pas compris (demande du propriétaire, 15/12/2026 : « je ne comprends toujours pas comment communiquer avec le logiciel
   depuis WhatsApp » ; avant, toute la liste des exemples revenait à chaque erreur). « aide » montre tous les exemples. */
const AGRO_TIP = 'Écrivez par exemple :\n• vente papaye 15000 client Ablaye Toure\n• vente papaye 27 kg 15000 wave\n• dépense essence 5000\n• récolte papaye 120 kg\nPour voir tous les exemples, écrivez : aide';
const BREF_TIP = { agro: AGRO_TIP };
const agroNum = x => +String(x).replace(/\s/g, '').replace(',', '.');
/* « 15 000 », « 15.000 », « 1 500 000 » → 15000, 1500000, aussi collé à « f » (« 15 000f » n'était pas lu : le 13/12/2026, la vente de Cheikh partait avec 0 F). */
const agroJoin = s => { let p; s = String(s); do { p = s; s = s.replace(/(\d)[\s.  ](\d{3})(?!\d)/g, '$1$2'); } while (s !== p); return s; };
function agroLine(s0) {
  let s = ' ' + agroJoin(s0) + ' ', q = null, px = null, amt = null, m, flou = '';
  /* Montant mal écrit (« 15 00f » : 15 000 ou 1 500 ?) : on demande, on ne devine pas. */
  if ((m = s.match(/(?<![\d.,])\d{1,3}\s+\d{1,2}\s*(?:f\b|fcfa|cfa\b|francs?)/i))) flou = m[0].trim();
  if ((m = s.match(/(\d+(?:[.,]\d+)?)\s*sacs?\s*(?:de\s*)?(\d+(?:[.,]\d+)?)\s*(?:kg|kilos?)/i))) { q = agroNum(m[1]) * agroNum(m[2]); s = s.replace(m[0], ' '); }
  if ((m = s.match(/(?:\s[àa]|\sprix|\sle kg [àa])\s*(\d+(?:[.,]\d+)?)\s*(?:f\b|fcfa|francs?)?(?:\s*(?:\/|le|par)\s*(?:kg|kilo))?/i)) || (m = s.match(/(\d+(?:[.,]\d+)?)\s*(?:f\b|fcfa)?\s*(?:\/|le|par)\s*(?:kg|kilo)/i))) { px = Math.round(agroNum(m[1])); s = s.replace(m[0], ' '); }
  if (q == null && (m = s.match(/(\d+(?:[.,]\d+)?)\s*(kg|kilos?|grammes?|g\b|tonnes?|t\b)/i))) { q = agroNum(m[1]); const u = m[2].toLowerCase(); if (/^g/.test(u)) q = q / 1000; else if (/^t/.test(u)) q = q * 1000; s = s.replace(m[0], ' '); }
  if ((m = s.match(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(?:f\b|fcfa|cfa\b|francs?)/i))) { amt = Math.round(agroNum(m[1])); s = s.replace(m[0], ' '); }
  const nums = (s.match(/\b\d+(?:[.,]\d+)?\b/g) || []).map(agroNum); s = s.replace(/\b\d+(?:[.,]\d+)?\b/g, ' ');
  if (nums.length >= 2 && q == null && amt == null) { q = nums[0]; amt = Math.round(nums[1]); }
  else if (nums.length) { const v = nums[0]; if (q != null && amt == null && px == null) amt = Math.round(v); else if (q == null && (amt != null || px != null || v < 100)) q = v; else if (amt == null) amt = Math.round(v); }
  if (amt === 0) amt = null; if (q === 0) q = null;
  const produit = s.replace(/\b(de|du|des|d|la|le|les|l|kg|kilos?|sacs?|pi[eè]ces?|unit[eé]s?|et|f|fcfa|cfa|francs?|clients?|clientes?|ventes?|pour|chez)\b/gi, ' ').replace(/[^A-Za-zÀ-ÿ' -]/g, ' ').replace(/\s+/g, ' ').trim();
  return { produit, q, px, amt, flou };
}
/* Deux mots assez proches pour être le même produit : « papaye » / « papaya », « mangues » / « mangue » (mêmes 5 premières lettres, mots de 4 lettres et plus).
   prodNear : seulement parmi les produits qu'on lui donne (l'agro et notre production) ; tous les mots d'abord, sinon un seul mot suffit (« papaye bien mûre »). */
const agroKey = w => w.slice(0, Math.min(5, w.length));
function prodNear(list, text) {
  const W = aiNorm(text).split(' ').filter(w => w.length >= 4); if (!W.length) return [];
  const live = list.filter(p => p.active !== false && !p.archived), hit = (p, f) => { const N = aiNorm(p.name).split(' ').filter(x => x.length >= 4); return W[f](w => N.some(x => agroKey(x) === agroKey(w))); };
  const all = live.filter(p => hit(p, 'every')); return (all.length ? all : live.filter(p => hit(p, 'some'))).slice(0, 8);
}
/* Le client d'un message court : « client(e) Nom », « pour Nom », « chez Nom », « à Nom », n'importe où dans le message, avant ou après le montant
   (le 13/12/2026, « client ablaye toure payment espèces 15000f » n'était pas lu : le nom devait être à la fin), jamais un chiffre (« à 600 » est un prix).
   Le nom s'arrête au premier mot qui est un produit, et n'avale jamais le produit. */
const AGRO_NW = "(?!(?:kg|kilos?|sacs?|fcfa|cfa|francs?|wave|om|orange|esp[eè]ces?|cash|cr[eé]dit|pay[eé]e?s?|payment|paiements?|prix|le|la|les|de|du|des|et|pour|chez|avec|client(?:e)?s?|ventes?|vendu)(?![A-Za-zÀ-ÿ'-]))[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'-]+";
function agroClient(t, isProd) {
  const NM = '((?:' + AGRO_NW + ')(?:[ \\t]+' + AGRO_NW + '){0,3})';
  const m = t.match(new RegExp('\\bclient(?:e)?s?\\s*:?\\s*' + NM, 'i'))
    || t.match(new RegExp('(?:\\bpour\\s+|\\bchez\\s+|(?:^|\\s)à\\s+)' + NM, 'i'))
    || t.match(new RegExp('(?:^|\\s)a\\s+' + NM + '(?=[ \\t]*$)', 'i'))
    || t.match(new RegExp('(?:^|\\s)a\\s+((?:' + AGRO_NW + ')(?:[ \\t]+' + AGRO_NW + '){1,3})', 'i'));
  if (!m) return { cname: '', rest: t };
  let words = m[1].split(/\s+/).filter(Boolean), back = [];
  if (isProd) { const i = words.findIndex((w, k) => k > 0 && isProd(w)); if (i > 0) { back = words.slice(i); words = words.slice(0, i); } }
  const before = t.slice(0, m.index), after = t.slice(m.index + m[0].length), rest = () => before + ' ' + back.join(' ') + ' ' + after;
  while (words.length > 1 && agroLine(rest()).produit.length < 2) back.unshift(words.pop());
  return { cname: words.map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' '), rest: rest() };
}
/* Sans le mot « client » (« vente papaya 15000 ablaye toure ») : les mots qui ne sont ni un produit ni un mot courant sont pris pour le nom du client. */
const AGRO_LOOSE_STOP = /^(extra|cat|cat[eé]gorie|qualit[eé]|bien|bon|bonne|m[uû]re?s?|frais|fra[iî]che|gros|grosse|petite?s?|il|elle|ils|on|a|ont|pris|prend|achet[eé]e?|acheter|kilo|vendu|merci|svp|aujourd|hui|ce|matin|soir)$/i;
function agroLoose(t, isProd) {
  const W0 = agroLine(t.replace(/\n/g, ' ')).produit.split(' ').filter(Boolean), pw = W0.filter(isProd), ow = W0.filter(w => !isProd(w) && w.length >= 2 && !AGRO_LOOSE_STOP.test(w));
  if (!pw.length || !ow.length) return { name: '', rest: t };
  const esc = w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return { name: ow.map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' '), rest: t.replace(new RegExp("(?<![A-Za-zÀ-ÿ'-])(?:" + ow.map(esc).join('|') + ")(?![A-Za-zÀ-ÿ'-])", 'gi'), ' ') };
}
/* Les clients dont le nom ressemble à celui écrit : chaque mot comparé en sons (ou/u, aa/a, y/i, lettres doublées, accents…) à une lettre près ;
   rangés du plus sûr au moins sûr (s = mots retrouvés, exacts comptés plus). Seulement les fiches avec un numéro, pas l'équipe. */
function agroWho(CL, nm, noTel) {
  const ph = w => w.replace(/ou/g, 'u').replace(/au/g, 'o').replace(/y/g, 'i').replace(/ph/g, 'f').replace(/sh/g, 'ch').replace(/qu|q|c(?=[aou]|$)/g, 'k').replace(/(.)\1+/g, '$1').replace(/e$/, '');
  const W = s => eauNorm(s).split(' ').filter(w => w.length >= 2), lv = (a, b) => { if (Math.abs(a.length - b.length) > 2) return 9; const d = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } } return d[b.length]; };
  const mw = W(nm), near = (a, b) => a === b ? 2 : (ph(a) === ph(b) || lv(ph(a), ph(b)) <= (Math.min(a.length, b.length) >= 5 ? 1 : 0)) ? 1 : 0;
  const out = [];
  CL.forEach(c => { if ((!c.tel && !noTel) || !c.name) return; const cw = W(c.name); if (!cw.length) return;
    const sc = cw.map(w => Math.max(0, ...mw.map(x => near(w, x)))), hit = sc.filter(Boolean).length; if (!hit) return;
    const allC = hit === cw.length, allM = mw.every(x => cw.some(w => near(w, x)));
    if (!allC && !allM) return; /* la fiche doit être tout entière dans le nom écrit, ou le nom écrit tout entier dans la fiche */
    out.push({ c, full: allC && allM, ex: sc.filter(v => v === 2).length, s: sc.reduce((t, v) => t + v, 0) + (allC && allM ? 3 : 0) }); });
  return out.sort((a, b) => b.s - a.s);
}
/* Messages courts de chacun selon son domaine (demande du propriétaire, 13/12/2026 : « pour Ablaye et Mandiaye, pour tout ce qui concerne leurs domaines ») :
   mode 'agro' (Cheikh, Elhadji) : vente, dépense, récolte ; 'atelier' (Ablaye) : payé, rdv, dépense ; 'boss' (Mandiaye, « seulement côté pièce automobile ») :
   vente de pièces, payé, rdv, dépense de Saloum Automobile.
   Seulement quand l'assistant est à l'arrêt (aiDown, demande du propriétaire, 13/12/2026) ; sinon tout va à l'assistant comme avant.
   Pour Mandiaye, un message qui ne se comprend pas va à l'assistant comme avant ({ pass }). */
const BREF_ABLAYE = '221775374030';
const BREF_RX = { agro: /^\s*(?:(?:j['’ ]?ai|on a|nous avons)\s+)?(vente|vendu|vends|vendre|d[ée]pens[eé]s?|r[ée]colt[eé]s?|aide|exemples?)(?![A-Za-zÀ-ÿ])/i, atelier: /^\s*(pay[ée]s?|paiement|payement|encaiss[ée]|encaisser|rdv|rendez[- ]vous|d[ée]penses?|aide)(?=\s|$|[:.,!])/i, boss: /^\s*(vente|vendu|vends|vendre|d[ée]penses?|pay[ée]s?|paiement|payement|encaiss[ée]|encaisser|rdv|rendez[- ]vous|aide)(?=\s|$|[:.,!])/i };
const BREF_HELP = {
  agro: null,
  atelier: 'Messages courts (enregistrés tout de suite) :\n• payé Moussa Diop 50000 wave (paiement d\'un client : ses factures les plus anciennes d\'abord ; l\'argent va dans votre compte de versement)\n• rdv Moussa Diop demain 10h vidange (ou lundi, 15/12 ; « rdv Moussa Diop attente » = liste d\'attente)\n• dépense essence 5000 wave (Saloum Automobile)',
  boss: 'L\'assistant est à l\'arrêt : écrivez des messages courts, ils sont enregistrés tout de suite.\n• vente plaquette F30 25000 wave client Moussa Diop (ou la référence : vente 34116860242 25000)\n• vente 2 filtre huile 15000 crédit client Moussa Diop\n• payé Moussa Diop 50000 wave\n• rdv Moussa Diop demain 10h vidange\n• dépense essence 5000 wave (Saloum Automobile)\nAjoutez « wave », « om » ou « crédit » ; « client Nom » ou son numéro ; plusieurs moyens sur la même facture : « payé 20000 wave 5000 espèces ».'
};
/* Le bon client, comme pour les ventes : sûr → pris ; sinon on demande 1, 2… ou 0. */
async function brefWho(env, cname, tel, force, txt, noTel, zeroOk) {
  const CL = await bossClients(env).catch(() => []);
  if (force && force.none) return { c: null };
  if (force && (force.id || force.tel)) return { c: CL.find(x => x.id === force.id) || CL.find(x => x.tel === force.tel) || { id: force.id || force.tel, name: force.name, tel: force.tel } };
  if (tel) { const c = CL.find(x => x.tel === tel || x.id === tel); if (c) return { c }; return { c: null, tel }; }
  if (!cname) return { none: true };
  const H = agroWho(CL, cname, noTel);
  if (H.length === 1 || (H[0] && H[0].full && H.slice(1).every(h => !h.full && !h.ex && h.s < H[0].s))) return { c: H[0].c };
  const L = H.slice(0, 6).map(h => ({ name: h.c.name, tel: h.c.tel || '', id: h.c.id }));
  return { ask: (L.length ? 'Quel client pour « ' + cname + ' » ?\n' + L.map((x, i) => (i + 1) + '. ' + x.name + (x.tel ? ' · ' + eauTel(x.tel) : ' (sans numéro)')).join('\n') + (zeroOk ? '\n0. Aucun : « ' + cname + ' », sans fiche' : '') + '\n\nRépondez seulement le numéro (1, 2…).' : 'Je ne trouve aucun client « ' + cname + ' » dans le logiciel. Vérifiez le nom, ou écrivez son numéro.'), pick: { txt, list: L, at: Date.now() } };
}
const BREF_MOY = t => /\bwave\b/i.test(t) ? 'wave' : /\bom\b|orange money|\borange\b/i.test(t) ? 'om' : /\bch[eè]que\b/i.test(t) ? 'cheque' : /\bvirement\b/i.test(t) ? 'virement' : 'especes';
const BREF_STRIP = t => t.replace(/(?:^|\s)(wave|om|orange money|orange|ch[eè]que|virement|esp[eè]ces?|cash|(?:pay[eé]|payment|paiement|r[eè]glement)(?: (?:en|par))?)(?=\s|$|[.,!:])/gi, ' ');
async function agroCmd(env, C, who, phoneId, txt, force, mode) {
  mode = mode || 'agro'; const boss = mode === 'boss', pass = r => boss ? { pass: true } : r, HELP = BREF_HELP[mode] || AGRO_HELP, TIP = BREF_TIP[mode] || HELP;
  /* « J'ai vendu … », « dépensé … », « récolté … » se lisent comme « vente … », « dépense … », « récolte … » ; « aide » montre tous les exemples. */
  txt = String(txt || '').replace(/^\s*(?:j['’ ]?ai|on a|nous avons)\s+(?=vendu|pay|encaiss|r[ée]colt|d[ée]pens)/i, '').replace(/^(\s*)d[ée]pens[ée]s?(?![A-Za-zÀ-ÿ])/i, '$1dépense').replace(/^(\s*)r[ée]colt[ée]s?(?![A-Za-zÀ-ÿ])/i, '$1récolte');
  if (/^\s*(aide|exemples?)(?![A-Za-zÀ-ÿ])/i.test(txt)) return { said: HELP };
  const one = async id => { const l = await bossClients(env); return l.find(x => x.id === String(id || '')) || null; };
  const telRe0 = /(?:\+|00)?(?:221[\s.-]?)?(?:7[05678]|33)[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}/, telOf = s => { const m = s.match(telRe0); return m ? { m: m[0], tel: m[0].replace(/\D/g, '').replace(/^00/, '').replace(/^(\d{9})$/, '221$1') } : null; };
  const cap = s => s.split(/\s+/).filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
  /* ----- Paiement d'un client : « payé Moussa Diop 50000 wave » ----- */
  if (/^\s*(pay[ée]s?|paiement|payement|encaiss[ée]|encaisser)(?=\s|$|[:.,!])/i.test(txt)) {
    if (mode === 'agro') return { said: HELP };
    let t = txt.replace(/^\s*(pay[ée]s?|paiement|payement|encaiss[ée]|encaisser)\s*:?\s*/i, ''); const moyen = BREF_MOY(t); t = BREF_STRIP(t);
    const tp = telOf(t); if (tp) t = t.replace(tp.m, ' ');
    t = agroJoin(t); const mf = t.match(/(?<![\d.,])(\d+)\s*(?:f\b|fcfa|francs?)/i), ns = (t.match(/\b\d+\b/g) || []).map(Number), amt = mf ? +mf[1] : (ns.length ? Math.max.apply(null, ns) : 0);
    const cname = cap(t.replace(/\d+\s*(?:f\b|fcfa|francs?)?/gi, ' ').replace(/\b(de|du|des|par|client|pour|le|la|a|à|f|fcfa|francs?|re[cç]u|il|elle|a pay[ée])\b/gi, ' ').replace(/[^A-Za-zÀ-ÿ' -]/g, ' ').replace(/\s+/g, ' ').trim());
    if (!(amt > 0) || (!cname && !tp)) return pass({ said: 'Il faut le client et le montant, par exemple : « payé Moussa Diop 50000 wave ».' });
    const W = await brefWho(env, cname, tp && tp.tel, force, txt, true, false); if (W.ask) return W; if (!W.c) return { said: 'Je ne trouve pas ce client dans le logiciel.' };
    return { T: await bossOrder(env, 'encaisser_paiement', { id: W.c.id, montant: amt, moyen, recu_par: mode === 'atelier' ? 'ablaye' : undefined }, one) };
  }
  /* ----- Rendez-vous : « rdv Moussa Diop demain 10h vidange » ----- */
  if (/^\s*(rdv|rendez[- ]vous)\b/i.test(txt)) {
    if (mode === 'agro') return { said: HELP };
    let s = ' ' + txt.replace(/^\s*(rdv|rendez[- ]vous)\s*:?\s*/i, '') + ' ', jour = '', heure = '', cut = s.length; const now = new Date(), iso = d => d.toISOString().slice(0, 10), plus = n => { const d = new Date(now); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
    const tp = telOf(s); if (tp) s = s.replace(tp.m, ' ');
    const take = (re, f) => { const m = s.match(re); if (!m) return false; cut = Math.min(cut, m.index); f(m); s = s.slice(0, m.index) + ' '.repeat(m[0].length) + s.slice(m.index + m[0].length); return true; };
    const wait = take(/\s(liste d.attente|en attente|attente)\b/i, () => {});
    take(/\s(\d{1,2})\s*(?:h|:|heures?)\s*(\d{2})?(?=\s|$|[.,])/i, m => { heure = ('0' + m[1]).slice(-2) + ':' + (m[2] || '00'); });
    take(/\s(aujourd.?hui|auj)\b/i, () => { jour = plus(0); }) || take(/\sapr[eè]s[- ]demain\b/i, () => { jour = plus(2); }) || take(/\sdemain\b/i, () => { jour = plus(1); })
      || take(/\s(dimanche|lundi|mardi|mercredi|jeudi|vendredi|samedi)\b/i, m => { const k = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'].indexOf(m[1].toLowerCase()); jour = plus(((k - now.getUTCDay() + 7) % 7) || 7); })
      || take(/\s(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?(?=\s|$)/, m => { let y = m[3] ? +m[3] : now.getUTCFullYear(); if (y < 100) y += 2000; let d = y + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2); if (!m[3] && d < iso(now)) d = (y + 1) + d.slice(4); jour = d; });
    const head = s.slice(0, cut), motif = s.slice(cut).replace(/\s+/g, ' ').trim().replace(/^(pour|de|du)\s+/i, '');
    const cname = cap(head.replace(/\b(pour|avec|client|le|la|de)\b/gi, ' ').replace(/[^A-Za-zÀ-ÿ' -]/g, ' ').replace(/\s+/g, ' ').trim());
    if (!cname && !tp) return pass({ said: 'Il faut le client, par exemple : « rdv Moussa Diop demain 10h vidange ».' });
    if (!wait && !jour && !heure) return pass({ said: 'Il manque le jour et l\'heure (« demain 10h », « lundi 15h », « 15/12 9h »), ou écrivez « attente » pour la liste d\'attente.' });
    if (!wait && !heure) return { said: 'Il manque l\'heure (ex. « 10h », « 15h30 »).' };
    const W = await brefWho(env, cname, tp && tp.tel, force, txt, false, false); if (W.ask) return W; if (!W.c) return { said: 'Je ne trouve pas ce client dans le logiciel (avec un numéro). Créez-le d\'abord, ou écrivez son numéro.' };
    return { T: await bossOrder(env, 'prendre_rendez_vous', wait ? { id: W.c.id, liste_attente: true, motif } : { id: W.c.id, jour: jour || plus(0), heure, motif }, one) };
  }
  if (mode === 'atelier' && /^\s*(vente|vendu|vends|vendre|r[ée]coltes?)\b/i.test(txt)) return { said: HELP };
  if (boss && /^\s*r[ée]coltes?\b/i.test(txt)) return { pass: true };
  const isV = /^\s*(vente|vendu|vends|vendre)\b/i.test(txt);
  /* Récolte (13/12/2026) : « récolte papaye 120 kg extra », « récolte oignon 4 sacs de 50 kg cat 1 » → noter_recolte, comme Notre production. */
  if (/^\s*r[ée]coltes?\b/i.test(txt)) {
    let r = txt.replace(/^\s*r[ée]coltes?\s*(de|du|des)?\s*:?\s*/i, ''), qual = '';
    const qm = r.match(/\b(extra|cat(?:[ée]gorie)?\.?\s*(?:1|i|un)|cat(?:[ée]gorie)?\.?\s*(?:2|ii|deux))\b/i);
    if (qm) { qual = /extra/i.test(qm[1]) ? 'Extra' : /(2|ii|deux)\s*$/i.test(qm[1]) ? 'Catégorie II' : 'Catégorie I'; r = r.replace(qm[0], ' '); }
    const L = agroLine(r); if (L.produit.length < 2 || !(L.q > 0)) return { said: 'Il faut le produit et le poids, par exemple : « récolte papaye 120 kg extra ».' };
    return { T: await bossOrder(env, 'noter_recolte', { produit: L.produit, quantite: L.q, qualite: qual || undefined }, null) };
  }
  if (!isV && !/^\s*d[ée]penses?(?=\s|$|[:.,!])/i.test(txt)) return pass({ said: HELP }); /* jamais une dépense par erreur */
  let t = txt.replace(/^\s*(vente|vendu|vends|vendre|d[ée]penses?)\s*:?\s*/i, '');
  if (!t.trim()) return pass({ said: HELP });
  /* Plusieurs moyens sur une seule facture (demande du propriétaire, 13/12/2026 : « une partie Wave, une autre partie d'autres moyens ») :
     « payé 10000 wave 6200 espèces » (sur sa ligne ou à la fin) → paiements, comme « Plusieurs moyens » de la caisse ; ce qui n'est pas couvert reste à crédit
     (il faut alors le nom et le numéro du client). */
  let paiements = null;
  if (isV) {
    const pm = t.match(/(?:^|\s)(?:pay[ée]s?|paiements?|r[eè]glement)\s*:?([^\n]*)/i);
    if (pm) {
      const MO = '\\b(wave|om|orange money|esp[eè]ces?|cash|ch[eè]que|virement)\\b', seg = agroJoin(pm[1]), P = [];
      const re = new RegExp('\\b(\\d+)\\s*(?:f\\b|fcfa)?\\s*(?:en\\s+|par\\s+)?' + MO + '|' + MO + '\\s*:?\\s*(\\d+)\\b', 'gi'); let mm;
      while ((mm = re.exec(seg))) { const w = String(mm[2] || mm[3]).toLowerCase(); P.push({ moyen: /wave/.test(w) ? 'wave' : /^om|orange/.test(w) ? 'om' : /^ch/.test(w) ? 'cheque' : /virement/.test(w) ? 'virement' : 'especes', montant: +(mm[1] || mm[4]) }); }
      if (P.length) { paiements = P; t = t.replace(pm[0], ' ' + seg.replace(re, ' ').replace(/\s*(\+|et|,)\s*/gi, ' ')); }
    }
  }
  /* « vendu par Awa », « vendu par Fatima » (ou « Fatou »), « vendu par les femmes » (19/12/2026) : leur commission commune de 10 % sur la papaya (retiré avant de chercher le client). */
  let venOn = false;
  if (isV && !boss) { const vm = t.match(/(?:^|\s)vendue?s?\s+par\s+(?:les?\s+|la\s+)?(?:awa|fatima|fatou|femmes?|dames|vendeuses?)(?:\s+(?:ndiaye|niass|de la maison|et\s+(?:awa|fatima|fatou)))*/i); if (vm) { venOn = true; t = t.replace(vm[0], ' '); } }
  /* Activité de la dépense : Saloum Agro pour Cheikh et Elhadji, Saloum Automobile pour Ablaye et Mandiaye. */
  const act = mode === 'agro' ? 'agro' : 'auto';
  let moyen = 'especes';
  if (/\bwave\b/i.test(t)) moyen = 'wave'; else if (/\bom\b|orange money|\borange\b/i.test(t)) moyen = 'om'; else if (isV && /\bcr[eé]dit|pas (encore )?pay[eé]|il paiera/i.test(t)) moyen = 'credit'; else if (!isV && /\bvirement\b/i.test(t)) moyen = 'virement';
  t = t.replace(/(?:^|\s)(wave|om|orange money|orange|cr[eé]dit|pas (?:encore )?pay[eé]|il paiera|esp[eè]ces?|cash|liquide|virement|(?:pay[eé]e?s?|payment|payement|paiements?|r[eè]glement|r[eé]gl[eé])(?: (?:en|par))?)(?=\s|$|[.,!:)])/gi, ' ');
  if (!isV) {
    t = agroJoin(t);
    /* le montant : le nombre suivi de « F », sinon le plus grand nombre du message */
    const mf = t.match(/(?<![\d.,])(\d+)\s*(?:f\b|fcfa|francs?)/i), ns = (t.match(/\b\d+\b/g) || []).map(Number), amt = mf ? +mf[1] : (ns.length ? Math.max.apply(null, ns) : 0);
    if (!(amt > 0)) return pass({ said: 'Il manque le montant, par exemple : « dépense essence 5000 wave ».' });
    const detail = (mf ? t.replace(mf[0], ' ') : t.replace(new RegExp('\\b' + amt + '\\b'), ' ')).replace(/\s+/g, ' ').trim();
    const cat = /essence|gasoil|gazoil|carburant|transport|taxi|moto|voyage|car rapide|clando/i.test(detail) ? 'carburant' : expCultGuess(detail) ? expCultGuess(detail) : /aliment|intrant/i.test(detail) ? 'aliment' : /[eé]lectricit|courant|senelec|woyofal|\beau\b|facture d.eau/i.test(detail) ? 'electricite' : /cr[eé]dit t[eé]l|internet|forfait|recharge/i.test(detail) ? 'telephone' : /r[eé]paration|entretien|tuyau|goutte|pompe/i.test(detail) ? 'entretien' : 'quotidien';
    const T = await bossOrder(env, 'noter_depense', { montant: amt, categorie: cat, activite: act, moyen: moyen === 'credit' || moyen === 'cheque' ? 'especes' : moyen, detail: detail.slice(0, 160) }, null);
    return { T };
  }
  /* Client : son numéro, et son nom après « à », « pour » ou « client » (jamais un chiffre : « à 600 » est un prix). */
  const telRe = /(?:\+|00)?(?:221[\s.-]?)?(?:7[05678]|33)[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}/, tm = t.match(telRe), tel = tm ? tm[0].replace(/\D/g, '').replace(/^00/, '').replace(/^(\d{9})$/, '221$1') : '';
  if (tm) t = t.replace(tm[0], ' ');
  /* Le nom peut être n'importe où (« client ablaye toure payment espèces 15000f », 15/12/2026), même sans le mot « client » pour l'agro
     (« vente papaya 15000 ablaye toure ») : les produits Saloum Agro disent où finit le nom. Mandiaye (pièces) : avec « client », « pour » ou « à ». */
  const AGP = boss ? [] : (await prodAll(env).catch(() => [])).filter(p => p.active !== false && !p.archived && (isAgroCat(p.cat) || p.own));
  const isProd = boss ? null : w => { const k = aiNorm(w); return k.length >= 4 && AGP.some(p => aiNorm(p.name).split(' ').some(x => x.length >= 4 && agroKey(x) === agroKey(k))); };
  const CM = agroClient(t, isProd); let cname = CM.cname, loose = false; t = CM.rest;
  if (!boss && !cname) { const LO = agroLoose(t, isProd); if (LO.name) { t = LO.rest; if (!(force && force.none && !force.keep)) { cname = LO.name; loose = true; } } }
  /* Un montant mal écrit se dit tout de suite, avant toute question sur le client. */
  { const F = t.split(/\n|\+|;/).map(x => agroLine(x).flou).filter(Boolean); if (F.length) return { said: 'Le montant « ' + F[0] + ' » n\'est pas clair. Écrivez-le en entier, par exemple : 15000.' }; }
  /* Client déjà dans le logiciel (même nom, un seul) : sa fiche et son numéro sont repris (« client Asmaou Dieme », 12/12/2026). */
  /* Toujours la bonne personne (demande du propriétaire, 12/12/2026 : « il doit trouver toujours la bonne personne ») : le nom est comparé à tous les clients,
     même écrit autrement (« Asmaou » / « Asmaau », « Diémé » / « Dieme ») ; un seul bon client → pris ; plusieurs aussi proches ou aucun → il demande
     (« 1 », « 2 »… ou « 0 » = sans fiche), rien n'est enregistré avant la réponse. force = le choix déjà fait. */
  let ctel = tel;
  if (force && force.tel) { ctel = force.tel; cname = force.name || cname; }
  else if (cname && !tel && !(force && force.none)) {
    const CL = await bossClients(env).catch(() => []), H = agroWho(CL, cname);
    if (H.length === 1 || (H[0] && H[0].full && H.slice(1).every(h => !h.full && !h.ex && h.s < H[0].s))) { /* sûr : un seul client, ou un seul qui a tout le nom et les autres seulement de loin */ ctel = H[0].c.tel; cname = H[0].c.name || cname; }
    else { const L = H.slice(0, 6).map(h => ({ name: h.c.name, tel: h.c.tel }));
      return { ask: (L.length ? 'Quel client pour « ' + cname + ' » ?\n' + L.map((x, i) => (i + 1) + '. ' + x.name + ' · ' + eauTel(x.tel)).join('\n') + '\n0. Aucun : « ' + cname + ' », sans fiche\n\nRépondez seulement le numéro (1, 2…).' : loose ? 'Je n\'ai pas compris « ' + cname + ' ».\n• Si c\'est le nom du client, il n\'est pas encore dans le logiciel : renvoyez la vente avec son numéro (« … client ' + cname + ' 77 123 45 67 »).\n• Répondez « 0 » pour enregistrer la vente sans client.' : 'Je ne trouve aucun client « ' + cname + ' » dans le logiciel.\n• Si c\'est un nouveau client, renvoyez la vente avec son numéro (« … client ' + cname + ' 77 123 45 67 »).\n• Répondez « 0 » pour vendre sans numéro (la facture viendra chez vous).'), pick: { txt, list: L, at: Date.now(), keep: L.length > 0 || !loose } }; } }
  if (moyen === 'credit' && !(ctel && cname)) return { said: 'Pour une vente à crédit, il faut le nom et le numéro du client, par exemple : « vente papaye 27 kg crédit à Moussa Diop 77 123 45 67 ».' };
  const lignes = [], bad = [], flous = []; let remise = 0;
  /* Un produit et son chiffre sur deux lignes (« Vente de papaya ⏎ 400f », 12/12/2026) : réunis en une seule ligne. */
  const parts = []; t.split(/\n|\+|;/).map(x => x.trim()).filter(Boolean).forEach(p => { const prev = parts[parts.length - 1];
    if (prev != null && (!/\d/.test(prev) || agroLine(p).produit.length < 2)) parts[parts.length - 1] = prev + ' ' + p; else parts.push(p); });
  const ALL = boss ? await prodAll(env).catch(() => []) : null;
  for (let raw of parts) {
    /* Mandiaye : une pièce par sa référence (7 à 11 chiffres) et les codes des voitures (F30, B48…) gardés dans le nom cherché. */
    let ref = ''; if (boss) { const rm = raw.match(/\b\d{7,11}\b/); if (rm) { ref = rm[0]; raw = raw.replace(rm[0], ' '); } }
    const L = agroLine(raw), codes = boss ? (raw.match(/\b[A-Za-z]\d{2,3}\b/g) || []).join(' ') : '', prod = ref || (L.produit + (codes ? ' ' + codes : '')).trim();
    if (L.flou) { flous.push(L.flou); continue; }
    if (prod.length < 2) { bad.push(raw); continue; }
    if (L.q == null && L.amt == null && !(boss && L.px != null)) { if (boss && ref) L.q = 1; else { bad.push(raw); continue; } }
    const l = { produit: prod };
    /* Une pièce (pas au poids) : « plaquette F30 25000 » = 1 pièce à 25 000 F, jamais 0,8 pièce. */
    const hp = boss ? prodFind(ALL, prod) : [], piece = hp.length && !hp.some(p => p.own || isAgroCat(p.cat));
    if (piece && L.q == null) L.q = 1;
    if (L.q != null) l.quantite = L.q;
    if (L.px != null) l.prix = L.px;
    else if (L.q != null && L.amt != null) { const p = Math.ceil(L.amt / L.q - 1e-9); l.prix = p; remise += Math.round(L.q * p) - L.amt; }
    else if (L.amt != null) l.montant = L.amt;
    lignes.push(l);
  }
  if (flous.length) return { said: 'Le montant « ' + flous[0] + ' » n\'est pas clair. Écrivez-le en entier, par exemple : 15000.' };
  if (bad.length || !lignes.length) return pass({ said: (bad.length ? 'Je n\'ai pas compris : « ' + bad.join(' », « ') + ' ». Il faut le produit, et le poids ou le montant.\n\n' : '') + TIP });
  /* Messages courts (assistant à l'arrêt) : pas de question, comme l'assistant : la récolte qui manque = le poids vendu, au champ connu du produit (harvChamp, 19/12/2026). */
  const a = { lignes, moyen, remise: remise > 0 ? remise : undefined, client_nom: cname || undefined, client_tel: ctel || undefined, envoyer_facture: true };
  if (paiements) a.paiements = paiements; if (venOn) a.vendeuse = 'Awa et Fatima';
  const T = await bossOrder2(env, 'faire_vente', a, async () => null, boss ? null : Object.assign({}, who, { full: false, agro: true }));
  /* Les refus écrits pour l'assistant (« demande le prix », « dis le nom exact ») sont redits pour la personne, avec la liste des produits Saloum Agro. */
  if (!boss && T && (T.impossible || T.erreur)) {
    if (T.impossible && /^aucun produit/.test(T.impossible)) T.impossible = T.impossible.replace(/ ?; il faut d.abord[\s\S]*$/, '') + '.' + (AGP.length ? '\nProduits Saloum Agro : ' + AGP.map(p => p.name).slice(0, 12).join(', ') + '.' : '');
    if (T.erreur) T.erreur = T.erreur.replace(/ : demande le prix$/, ' dans le logiciel. Écrivez le prix du kg dans le message, par exemple « à 400 ».').replace(/\. Demande lequel\.$/, '. Écrivez le nom exact.');
  }
  if (!boss && T && T.kind === 'vente' && T.payload.act !== 'agro') return { said: 'Ici, seulement les produits Saloum Agro. Pour le reste, passez par la caisse du logiciel.' };
  if (boss && T && T.kind === 'vente' && T.payload.act === 'agro') return { said: 'Ici, seulement les pièces automobiles. Les ventes Saloum Agro se font par Cheikh ou Elhadji, ou à la caisse du logiciel.' };
  return { T };
}
/* Chaque vente Saloum Agro part chez Cheikh et Elhadji, sauf chez celui qui l'a faite (lancée par scheduled). */
async function agroSalesTick(env) {
  if (!env.WA_TOKEN || !env.GCP_SA) return; const s = await agroPontGet(env); if (s.off) return; const now = Date.now();
  if (!s.salesAt) { s.salesAt = now; await agroPontPut(env, s); return; } /* départ : seulement les ventes à venir */
  if (now - (s.tickAt || 0) < 4 * 60e3) return; s.tickAt = now;
  const tok = await saToken(env), L = await fsQueryGt(tok, 'sales', ['no', 'act', 'total', 'items', 'client', 'byName', 'by', 'pay', 'split', 'status', 'site', 'discount'], 'at', new Date(s.salesAt - 120e3).toISOString());
  const N = L.filter(x => x.act === 'agro' && x.status !== 'annulee' && s.seenS.indexOf(x.id) < 0);
  s.seenS = s.seenS.concat(N.map(x => x.id)); s.salesAt = now;
  const phoneId = s.pid || await agroPid(env);
  for (const x of N) {
    const sauf = Object.keys(AGRO_TEAM).find(k => AGRO_TEAM[k].mail === String(x.by || '').toLowerCase()) || '';
    const it = (x.items || []).map(i => '• ' + i.name + ' × ' + String(Math.round((+i.qty || 0) * 100) / 100).replace('.', ',') + (i.unit && i.unit !== 'unité' ? ' ' + i.unit : '') + ' = ' + fmtF(Math.round((+i.qty || 0) * (+i.price || 0))) + ' F').join('\n');
    const pay = x.split && x.split.length ? x.split.map(l => fmtF(l.a) + ' F ' + (PAY_N[l.m] || 'Virement')).join(' + ') : (PAY_N[x.pay] || x.pay || '');
    const info = '🥭 Vente Saloum Agro ' + (x.no || '') + '\n' + (x.byName || 'quelqu\'un de l\'équipe') + (x.site ? ' · ' + x.site : '') + (x.client && x.client.name ? '\nClient : ' + x.client.name : '') + '\n' + it + (+x.discount > 0 ? '\nRemise : - ' + fmtF(+x.discount) + ' F' : '') + '\nTotal : ' + fmtF(+x.total || 0) + ' F (' + pay + ')';
    if (phoneId) await agroSend(env, s, phoneId, { info }, sauf);
  }
  await agroPontPut(env, s);
}
/* ----- Pont Saloum Automobile, seulement quand l'assistant est à l'arrêt (demande du propriétaire, 13/12/2026 : choix « pont, reprise automatique ») -----
   Le message d'un client (pas agro) est recopié sur le WhatsApp de Mandiaye et d'Ablaye ; l'un fait « Répondre » et sa réponse part au client
   depuis le numéro de l'entreprise (✅, l'autre est prévenu). Rien ne fait taire l'assistant : dès qu'il remarche, il reprend tout seul (la réponse
   de Mandiaye ou d'Ablaye est gardée dans la discussion du client pour qu'il sache où on en est). Suivi : R2 `ai/auto-pont.json` (`off: true` arrête). */
const AUTO_PONT = 'ai/auto-pont.json';
async function autoTeam() { const C = await aiConf().catch(() => ({})), t = {}; if (C.boss) t[C.boss] = 'Mandiaye'; t[BREF_ABLAYE] = 'Ablaye'; return t; }
async function autoGet(env) { const o = await env.MEDIA.get(AUTO_PONT); let s = {}; if (o) { try { s = await o.json(); } catch (e) {} } s.map = s.map || {}; s.pend = s.pend || []; s.seen = s.seen || []; s.wins = s.wins || {}; s.tplAts = s.tplAts || {}; return s; }
async function autoPut(env, s) { const k = Object.keys(s.map); if (k.length > 400) k.slice(0, k.length - 400).forEach(x => delete s.map[x]); s.pend = s.pend.slice(-40); s.seen = s.seen.slice(-60); await env.MEDIA.put(AUTO_PONT, JSON.stringify(s), { httpMetadata: { contentType: 'application/json' } }); }
async function autoFwd(env, s, phoneId, p) {
  const r = await agroTxt(env, phoneId, p.to, '🔧 Saloum Automobile · ' + (p.name || eauTel(p.from)) + ' · ' + eauTel(p.from) + '\n' + p.text + '\n\n↩️ L\'assistant est à l\'arrêt : faites « Répondre » sur ce message pour répondre au client. Il reprendra tout seul dès qu\'il remarche.', 'pont auto');
  if (r.ok && r.id) s.map[r.id] = p.from; return r.ok;
}
async function pontQueue(env, s, phoneId, p, nom) {
  s.pend.push(p); const to = p.to;
  if (!s.tplAts[to] || Date.now() - s.tplAts[to] > 3 * 3600e3) {
    const nb = String(s.pend.filter(x => x.to === to).length);
    const r = await agroPost(env, phoneId, { to, type: 'template', template: { name: 'tache_attente', language: { code: 'fr' }, components: [{ type: 'body', parameters: [nom, nb].map(t => ({ type: 'text', text: t })) }] } }, { text: nom + ', ' + nb + ' message(s) de clients attendent : répondez pour les recevoir.', by: 'pont auto', tpl: 'tache_attente' });
    if (r.ok) s.tplAts[to] = Date.now(); else s.tplErr = r.why;
  }
}
/* Message d'un client pendant que l'assistant est à l'arrêt. */
async function autoIn(env, m, phoneId, n, name) {
  if (!env.WA_TOKEN) return false; const s = await autoGet(env); if (s.off) return false;
  if (s.seen.indexOf(m.id) >= 0) return true; s.seen.push(m.id);
  const KIND = { image: 'photo', audio: 'message vocal', video: 'vidéo', document: 'document' }, TM = await autoTeam();
  const text = (m.text || '') + (m.type && m.type !== 'text' ? (m.text ? '\n' : '') + '[' + (KIND[m.type] || 'message') + ' : à voir dans Messages du logiciel]' : '') || '[message]';
  for (const to of Object.keys(TM)) { const p = { to, from: n, name, text, t: Date.now() }; if (s.wins[to] && Date.now() - s.wins[to] < 23.5 * 3600e3 && await autoFwd(env, s, phoneId, p)) continue; await pontQueue(env, s, phoneId, p, TM[to]); }
  await autoPut(env, s);
  try { await aiBoss(env, { boss: true }, '🔧 ' + (name || ('+' + n)) + ' (assistant à l\'arrêt)', text.slice(0, 160)); } catch (e) {}
  return true;
}
/* Message de Mandiaye ou d'Ablaye : ouvre sa fenêtre, envoie ce qui attendait ; « Répondre » sur une copie → part au client. true = traité. */
async function autoFromBoss(env, m, phoneId, me) {
  const s = await autoGet(env), TM = await autoTeam(), nom = TM[me] || 'Mandiaye'; s.wins[me] = Date.now();
  if (s.seen.indexOf(m.id) >= 0) return true;
  const mine = s.pend.filter(p => p.to === me); if (mine.length) { s.pend = s.pend.filter(p => mine.indexOf(p) < 0); for (const p of mine) { if (!(await autoFwd(env, s, phoneId, p))) s.pend.push(p); } }
  const to = m.ctx ? s.map[m.ctx] : '';
  if (to) {
    s.seen.push(m.id);
    if (m.type !== 'text' || !String(m.text || '').trim()) await agroTxt(env, phoneId, me, 'Pour l\'instant, seuls les messages écrits passent au client.', 'pont auto');
    else {
      const r = await agroTxt(env, phoneId, to, m.text, nom + ' (pont auto)');
      if (r.ok) { await agroPost(env, phoneId, { to: me, type: 'reaction', reaction: { message_id: m.id, emoji: '✅' } });
        for (const o of Object.keys(TM)) if (o !== me && s.wins[o] && Date.now() - s.wins[o] < 23.5 * 3600e3) { try { await agroTxt(env, phoneId, o, '✅ ' + nom + ' a répondu à ' + eauTel(to) + ' : ' + String(m.text).slice(0, 300), 'pont auto'); } catch (e) {} }
        try { const c = await aiConv(env, to); c.msgs = (c.msgs || []).concat([{ r: 'assistant', t: Date.now(), text: '[' + nom + '] ' + m.text }]).slice(-14); await aiSave(env, to, c); } catch (e) {} }
      else await agroTxt(env, phoneId, me, '⚠️ Pas envoyé à ' + eauTel(to) + ' : ' + r.why + (/24|window|re-engage/i.test(r.why) ? ' (le client n\'a pas écrit depuis plus de 24 heures : Meta ne laisse pas lui écrire librement).' : ''), 'pont auto');
    }
  }
  await autoPut(env, s); return !!to;
}
const eauNorm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
async function eauData(env) {
  const L = await fsQuery(await saToken(env), 'prive', ['t', 'k', 'name', 'phone', 'name2', 'phone2', 'num', 'idx0', 'd0', 'off', 'rid', 'cur', 'd', 'at', 'prix', 'fixe', 'unit', 'nom', 'tel', 'delai'], ['t', 'eau']);
  return { robs: L.filter(x => x.k === 'robinet' && !x.off), rel: L.filter(x => x.k === 'releve'), reg: L.find(x => x.k === 'reglage') || {} };
}
function eauFind(robs, txt) {
  const t = ' ' + eauNorm(txt) + ' '; let best = null, bs = 0;
  robs.forEach(r => { const nm = eauNorm(r.name); if (!nm) return; let s = t.indexOf(' ' + nm + ' ') >= 0 ? 100 + nm.length : 0;
    if (!s) { const w = nm.split(' ').filter(x => x.length > 2); if (w.length && w.every(x => t.indexOf(' ' + x + ' ') >= 0)) s = 50 + w.length; }
    if (r.num && t.indexOf(' ' + eauNorm(r.num) + ' ') >= 0 && /robinet|compteur|n /.test(t)) s = Math.max(s, 90);
    if (s > bs) { bs = s; best = r; } });
  return best;
}
async function eauRead(env, part) {
  const tool = { name: 'compteur', description: 'Le relevé du compteur d\'eau sur la photo.', input_schema: { type: 'object', properties: {
    lisible: { type: 'boolean', description: 'false si ce n\'est pas un compteur d\'eau ou s\'il ne se lit pas' },
    index: { type: 'number', description: 'le relevé en m³ : seulement les chiffres des mètres cubes (souvent noirs sur fond blanc), sans les chiffres rouges des litres ni les petites aiguilles' },
    sur: { type: 'boolean', description: 'true si tous les chiffres se lisent sans doute' } }, required: ['lisible', 'index', 'sur'] } };
  try {
    const r = await aiCall(env, { max_tokens: 800, system: 'Tu lis des compteurs d\'eau au Sénégal (Ngayen Daour). Lis le relevé en mètres cubes, chiffre par chiffre, deux fois. Un rouleau entre deux chiffres compte pour le plus petit.', messages: [{ role: 'user', content: [part, { type: 'text', text: 'Lis ce compteur et remplis la fiche « compteur ».' }] }], tools: [tool], tool_choice: { type: 'tool', name: 'compteur' } }, { force: 'compteur' });
    const u = ((r && r.j && r.j.content) || []).find(x => x.type === 'tool_use' && x.name === 'compteur'); return u ? u.input : null;
  } catch (e) { return null; }
}
const eauD = d => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
/* Phrase sous le titre du reçu d'eau (demande du propriétaire, 10/12/2026). */
const EAU_NOM = 'Ndox moye thiosanou doundou gou sel';
function eauPdf(x, R) {
  /* Ticket de 80 mm, noir et blanc, comme les fiches de novembre et les tickets du Wi-Fi (demande du propriétaire, 10/12/2026) : imprimable sur l'imprimante thermique. */
  const U = (x.unit || 'm³') === 'm³' ? 'm3' : x.unit, F = n => fmtF(n) + ' FCFA', K = [0, 0, 0];
  const rows = [['Client', x.name]]; /* pas de numéro (rang ou robinet) sur le reçu, demande du propriétaire du 10/12/2026 */
  if (x.first) rows.push(['Ancien relevé', 'Non disponible'], ['Nouveau relevé - ' + eauD(x.d), x.cur + ' ' + U], ['MONTANT À PAYER', 'Non facturé']);
  else { rows.push(['Ancien relevé' + (x.dPrev ? ' - ' + eauD(x.dPrev) : ''), x.prev + ' ' + U], ['Nouveau relevé - ' + eauD(x.d), x.cur + ' ' + U], ['Consommation', x.conso + ' ' + U], ['Tarif unitaire', F(x.prix) + ' / ' + U]);
    if (x.fixe) rows.push(['Frais fixes', F(x.fixe)]); rows.push(['MONTANT À PAYER', F(x.amount)], ['Délai de paiement', 'le ' + x.delai + ' de chaque mois'], ['Date limite de paiement', eauD(x.due)]); }
  /* Papier de 80 mm : la tête n'imprime que 72 mm, donc la page fait 72 mm de large et rien ne déborde (demande du propriétaire, 10/12/2026). Décoré, mais seulement en noir (demande du propriétaire, 10/12/2026) : cadre arrondi, bandeau du titre, vagues d'eau, montant encadré, « Jërëjëf ». */
  return eauTicket('REÇU D\'EAU', 'Relevé du ' + eauD(x.d), R.nom || EAU_NOM, rows);
}
/* Même ticket que ticket() de prive.js : lisible et net une fois imprimé (demande du propriétaire, 10/12/2026) : grandes lettres, chiffres en gras,
   traits épais ; un chiffre trop long passe à la ligne suivante. */
function eauTicket(title, sub1, sub2, rows) {
  const K = [0, 0, 0], W = [255, 255, 255], m = pdfDoc(72, 200), wid = (t, st, sz) => { m.font(st, sz, K); return m.width(String(t)); };
  m.font('normal', 10, K); const subL = m.split(String(sub2 || ''), 64);
  const L = rows.map(rw => { const big = /^MONTANT|^PAY/.test(rw[0]), ls = big ? 12.5 : 10.5, lv = big ? 12.5 : 11.5, v = String(rw[1]);
    const fit = wid(rw[0], big ? 'bold' : 'normal', ls) + wid(v, 'bold', lv) + 4 <= (big ? 61 : 65);
    let vl = [v]; if (!fit) { m.font('bold', lv, K); vl = m.split(v, big ? 61 : 65); }
    return { l: rw[0], v: vl, big, fit, ls, lv, h: big ? (fit ? 13 : 13 + 6 * vl.length) : (fit ? 8 : 8 + 5.6 * vl.length) }; });
  const H = 31 + subL.length * 4.8 + L.reduce((t, r) => t + r.h, 0) + 16, D = pdfDoc(72, H);
  const wave = (y0) => { for (let x0 = 4; x0 < 68; x0 += 4) { D.line(x0, y0, x0 + 2, y0 - 1.4, K, 0.7); D.line(x0 + 2, y0 - 1.4, x0 + 4, y0, K, 0.7); } };
  const dash = (y0) => { for (let x0 = 3.5; x0 < 68.5; x0 += 3) D.line(x0, y0, Math.min(68.5, x0 + 1.8), y0, K, 0.45); };
  D.rrect(1, 1.5, 70, H - 3, 3, null, K, 0.7);
  D.rrect(3, 4, 66, 11, 2, K); D.font('bold', 15, W); D.text(title, 36, 11.8, { align: 'center' });
  let y = 21.5; D.font('bold', 11.5, K); D.text(sub1, 36, y, { align: 'center' }); y += 5;
  D.font('normal', 10, K); subL.forEach(t => { D.text(t, 36, y, { align: 'center' }); y += 4.8; });
  wave(y); y += 8;
  L.forEach(r => {
    if (r.big) { D.rrect(2.5, y - 6, 67, r.h - 3, 1.8, null, K, 1); D.font('bold', r.ls, K); D.text(r.l, 5, y); D.font('bold', r.lv, K);
      if (r.fit) D.text(r.v[0], 67, y, { align: 'right' }); else r.v.forEach((t, i) => D.text(t, 67, y + 6 * (i + 1), { align: 'right' })); }
    else { D.font('normal', r.ls, K); D.text(r.l, 3.5, y); D.font('bold', r.lv, K);
      if (r.fit) D.text(r.v[0], 68.5, y, { align: 'right' }); else r.v.forEach((t, i) => D.text(t, 68.5, y + 5.6 * (i + 1), { align: 'right' }));
      dash(y + r.h - 5.2); }
    y += r.h; });
  y -= 2; wave(y); y += 7.5; D.font('bold', 13, K); D.text('Jërëjëf !', 36, y, { align: 'center' });
  return D.output();
}
/* Comme sendDocPdf(), mais sans rien écrire dans Messages : c'est l'espace privé de Cheikh. */
/* Numéro WhatsApp de l'eau (demande du propriétaire, 12/12/2026 : « relier le 76 260 07 92 avec les robinets ») : `wa.eauPhoneId` des réglages ;
   si Meta le refuse (pas encore vérifié…), le reçu part du numéro de l'entreprise comme avant. */
async function eauSend(env, to, buf, x, R, nm, forMe) {
  const W = waConf(await fsGet('settings/options', await saToken(env))), main = String(W.phoneId || env.WA_PHONE_ID || '').replace(/\D/g, ''), eau = String(W.eauPhoneId || '').replace(/\D/g, '');
  if (eau && eau !== main && await eauSend1(env, eau, to, buf, x, R, nm, forMe, W).catch(() => false)) return true;
  return main ? eauSend1(env, main, to, buf, x, R, nm, forMe, W) : false;
}
/* W = réglages WhatsApp (13/12/2026 : W manquait ici, le reçu d'eau échouait quand le numéro à appeler de l'eau était vide). */
async function eauSend1(env, phoneId, to, buf, x, R, nm, forMe, W = {}) {
  const fn = 'recu-eau-' + (x.d || '') + '.pdf', fd = new FormData(); fd.append('messaging_product', 'whatsapp'); fd.append('type', 'application/pdf'); fd.append('file', new Blob([buf], { type: 'application/pdf' }), fn);
  const up = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/media', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN }, body: fd });
  const mid = ((await up.json().catch(() => ({}))).id) || ''; if (!mid) return false;
  const title = (forMe ? 'reçu d\'eau de ' + x.name + ' (pas de numéro) du ' : 'reçu d\'eau du ') + eauD(x.d) + ' : ' + fmtF(x.amount) + ' FCFA à payer avant le ' + eauD(x.due);
  const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: 'document_client', language: { code: 'fr' }, components: [{ type: 'header', parameters: [{ type: 'document', document: { id: mid, filename: fn } }] }, { type: 'body', parameters: [clean(nm || x.name, 60) || 'cher client', title, contact(R.tel || W.reply)].map(t => ({ type: 'text', text: t })) }] } }) });
  return r.ok;
}
/* Prépare la fiche d'un relevé (null + raison si impossible). */
function eauPrep(E, r0, idx, how, sure, start) {
  const R = Object.assign({ prix: 175, delai: 15, unit: 'm³', nom: EAU_NOM, fixe: 0 }, E.reg || {}); if (!R.nom || /^Service de distribution d/.test(R.nom)) R.nom = EAU_NOM;
  const L = E.rel.filter(x => x.rid === r0.id).sort((x, y) => ((y.d || '') + String(y.at || 0)) > ((x.d || '') + String(x.at || 0)) ? 1 : -1);
  /* Premier relevé facturé aussi (demande du propriétaire, 10/12/2026 : « c'est une consommation ») : départ = index de départ de la fiche, sinon « depuis N » dans le message, sinon 0 (compteur neuf). */
  const neuf = !L.length && (r0.idx0 == null || r0.idx0 === '') && start == null;
  const last = L.length ? { v: +L[0].cur, d: L[0].d } : (start != null ? { v: start, d: '' } : (r0.idx0 != null && r0.idx0 !== '' ? { v: +r0.idx0, d: r0.d0 || '' } : { v: 0, d: '' }));
  const dk = new Date().toISOString().slice(0, 10), base = { owner: 'prive', t: 'eau', k: 'releve', rid: r0.id, name: r0.name, phone: r0.phone || '', name2: r0.name2 || '', phone2: r0.phone2 || '', num: r0.num || '', cur: idx, unit: R.unit, d: dk, period: '', at: Date.now(), wa: true };
  if (last && idx < last.v) return { err: 'Le relevé ' + how + ' (' + idx + ') est plus petit que l\'ancien relevé de ' + r0.name + ' (' + last.v + ' le ' + eauD(last.d) + '). Vérifiez, puis renvoyez la photo ou écrivez : « relevé ' + r0.name + ' ' + last.v + ' ».' };
  let x;
  if (!last) x = Object.assign(base, { first: true, prev: null, conso: 0, amount: 0, paid: true });
  else { const conso = Math.max(0, Math.round((idx - last.v) * 1000) / 1000), dn = Math.min(28, Math.max(1, +R.delai || 15)), due = new Date(Date.UTC(+dk.slice(0, 4), +dk.slice(5, 7) - 1 + (+dk.slice(8, 10) >= dn ? 1 : 0), dn, 12)); /* le 15 de chaque mois */
    x = Object.assign(base, { prev: last.v, dPrev: last.d || '', conso, prix: +R.prix, fixe: +R.fixe || 0, amount: Math.round(conso * (+R.prix || 0) + (+R.fixe || 0)), delai: +R.delai || 0, due: due.toISOString().slice(0, 10), paid: false }); }
  const avg = L.filter(z => +z.conso > 0).slice(0, 6).map(z => +z.conso), m = avg.length ? avg.reduce((s, v) => s + v, 0) / avg.length : 0, odd = !x.first && (avg.length ? x.conso > Math.max(3 * m, m + 30) : x.conso > 100);
  const preview = '💧 ' + r0.name + (r0.num ? ' (robinet ' + r0.num + ')' : '') + '\n' + (x.first ? 'Premier relevé : ' + idx + ' ' + R.unit + ' (' + how + ') : non facturé.' :
    'Ancien relevé : ' + last.v + ' ' + R.unit + (last.d ? ' (' + eauD(last.d) + ')' : '') + (neuf ? ' (premier relevé, compteur neuf : départ 0. Sinon écrivez « relevé ' + r0.name + ' ' + idx + ' depuis <ancien chiffre> »)' : '') + '\nNouveau relevé : ' + idx + ' ' + R.unit + ' (' + how + ')' + (sure ? '' : ' ⚠️ lecture pas sûre, vérifiez') + '\nConsommation : ' + x.conso + ' ' + R.unit + '\nTarif : ' + fmtF(R.prix) + ' FCFA / ' + R.unit + '\nMontant à payer : ' + fmtF(x.amount) + ' FCFA, avant le ' + eauD(x.due) +
    (odd ? '\n⚠️ Beaucoup plus que d\'habitude : vérifiez le compteur.' : '') + '\n' + (r0.phone ? 'Le reçu partira sur son WhatsApp.' : 'Pas de numéro WhatsApp : le reçu partira sur votre WhatsApp.'));
  return { T: { kind: 'eaurel', preview, payload: x, reg: R } };
}
async function eauDo(env, P) {
  try {
    const x = Object.assign({}, P.payload), R = P.reg || {}, tok = await saToken(env), root = FS.replace('https://firestore.googleapis.com/v1/', ''), id = 'wa' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    let note = '';
    /* Le reçu part à chaque numéro du client (jusqu'à 2, chacun avec son nom : le père et le fils…) ; sans numéro, il part chez Cheikh (demande du propriétaire, 10/12/2026). */
    if (!x.first) { const nz = v => String(v || '').replace(/\D/g, '').replace(/^00/, '').replace(/^(\d{9})$/, '221$1'), T = [[nz(x.phone), x.name], [nz(x.phone2), x.name2 || x.name]].filter(t => /^\d{10,15}$/.test(t[0])), pdf = eauPdf(x, R), got = [];
      if (!T.length) { const ok = await eauSend(env, EAU_BY, pdf, x, R, 'Cheikh', true).catch(() => false); note = ok ? ' Pas de numéro pour ce client : le reçu est parti sur votre WhatsApp.' : ' Pas de numéro pour ce client, et le reçu n\'a pas pu partir chez vous : il est dans le logiciel.'; }
      else { for (const t of T) { if (await eauSend(env, t[0], pdf, x, R, t[1]).catch(() => false)) got.push(t[1]); } if (got.length) x.sent = Date.now();
        note = got.length ? ' Le reçu est parti sur le WhatsApp de ' + got.join(' et ') + '.' : ' Le reçu n\'a pas pu partir sur WhatsApp : envoyez-le depuis le logiciel (Mon espace privé).'; } }
    const r = await fetch(FS + ':commit', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: (P.rob ? [{ update: { name: root + '/prive/' + x.rid, fields: toFs(Object.assign({}, P.rob, { at: Date.now() })).mapValue.fields } }] : []).concat([{ update: { name: root + '/prive/' + id, fields: toFs(x).mapValue.fields } }]) }) });
    if (!r.ok) throw new Error('écriture refusée (' + r.status + ')');
    return (P.rob ? 'Nouveau client ' + x.name + ' ajouté à vos robinets' + (x.phone ? '' : ' (sans numéro : ajoutez-le plus tard dans Mon espace privé si vous l\'avez)') + '. ' : '') + 'Fait : relevé de ' + x.name + ' enregistré' + (x.first ? ' (premier relevé, non facturé).' : ' : ' + x.conso + ' ' + (x.unit || 'm³') + ', ' + fmtF(x.amount) + ' FCFA à payer avant le ' + eauD(x.due) + '.') + note;
  } catch (e) { return 'Pas enregistré (' + String(e && e.message || e).slice(0, 80) + '). Répondez « oui » pour réessayer.'; }
}
async function teamDo(env, C, who, P, phoneId) {
  if (P.kind === 'eaurel') return eauDo(env, P); /* robinets d'eau de Cheikh */
  if (who && who.full && ['msgboss', 'ech'].indexOf(P.kind) < 0) return aiTaskDo(env, C, { l: {}, phoneId }, P); /* tous les pouvoirs : comme Mandiaye */
  if (['rdvmark', 'lot', 'depense', 'expcat', 'expedit', 'recolte', 'vente', 'stock', 'envfac', 'repopen', 'replines', 'repteam', 'repfac', 'repexit', 'rdv', 'devis', 'client', 'cliedit'].indexOf(P.kind) >= 0) return aiTaskDo(env, C, { l: {}, phoneId }, P);
  if (P.kind === 'msgboss') { /* message libre à Mandiaye (demande du propriétaire, 06/12/2026) : Échanges › Général, notification, et WhatsApp */
    try {
      const tok = await saToken(env), root = FS.replace('https://firestore.googleapis.com/v1/', ''), id = 'wa' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      await fetch(FS + ':commit', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: [bossDoc(root, 'echanges', id, { k: 'msg', t: 'gen', text: P.text, by: who.email, byName: who.name })] }) });
      /* Transmis TEL QUEL (demande du propriétaire, 06/12/2026) : ses mots exacts, et son vocal original s'il a parlé en vocal. */
      const first = String(who.name || '').split(/\s+/)[0] || 'Votre collègue';
      const msg = P.audioKey ? 'C\'est ' + first + ' qui vous a envoyé ce vocal. Il dit : ' + P.text : first + ' vous fait dire : ' + P.text;
      try { await aiBoss(env, { boss: true }, (P.audioKey ? 'Vocal de ' : 'Message de ') + who.name, P.text.slice(0, 200)); } catch (e) {}
      const T = await aiTasks(env); let sent = false;
      if (T.bossIn && Date.now() - T.bossIn < 23.5 * 3600e3) { sent = await aiFwd(env, phoneId, C.boss, { text: msg, audioKey: P.audioKey, mime: P.mime, who: who.name }); }
      if (!sent) { T.mbox = (T.mbox || []).concat([{ text: msg, audioKey: P.audioKey || '', mime: P.mime || '', who: who.name }]).slice(-10); await aiSave(env, '_taches', T); }
      return sent ? 'ok' : 'plus tard';
    } catch (e) { return 'Pas envoyé (' + String(e && e.message || e).slice(0, 80) + '). Répondez « oui » pour réessayer.'; }
  }
  if (P.kind !== 'ech') return 'Je n\'ai pas pu le faire (genre de tâche « ' + P.kind + ' » inconnu pour l\'équipe) : Mandiaye est prévenu.';
  try {
    const tok = await saToken(env), root = FS.replace('https://firestore.googleapis.com/v1/', ''), id = 'wa' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), d = Object.assign({}, P.payload, { status: 'ouvert', by: who.email, byName: who.name });
    const what = d.vers ? 'versement de ' + fmtF(d.amount) + ' F à Mandiaye' : d.k === 'argent' ? fmtF(d.amount) + ' F reçus de ' + d.client.name + ' (à confirmer par le gérant)' : 'facture demandée pour ' + d.client.name;
    const r = await fetch(FS + ':commit', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: [bossDoc(root, 'echanges', id, d), bossDoc(root, 'journal', 'team-' + id, { type: 'argent', text: who.name + ' (par WhatsApp, avec l\'assistant) : ' + what, by: who.email, byName: who.name + ' (par WhatsApp)' })] }) });
    if (!r.ok) throw new Error('écriture refusée (' + r.status + ')');
    const msg = who.name + ' (par WhatsApp) : ' + (d.vers ? 'versement de ' + fmtF(d.amount) + ' F (' + (TEAM_M[d.pay] || d.pay) + ')' : d.k === 'argent' ? fmtF(d.amount) + ' F reçus de ' + d.client.name + (d.saleNo ? ', facture ' + d.saleNo : '') + ' (' + (TEAM_M[d.pay] || d.pay) + ')' : 'facture demandée pour ' + d.client.name + ' : ' + d.text) + '. À confirmer dans le logiciel (Échanges).';
    try { await aiBoss(env, { boss: true }, d.vers ? 'Versement à confirmer' : d.k === 'argent' ? 'Argent reçu à confirmer' : 'Facture demandée', msg); } catch (e) {}
    try { const T = await aiTasks(env); if (T.bossIn && Date.now() - T.bossIn < 23.5 * 3600e3) await aiSend(env, phoneId, C.boss, msg); } catch (e) {}
    return 'Fait : ' + (d.vers ? 'votre versement est signalé à Mandiaye. Il reste dans votre compte jusqu\'à sa confirmation, puis le virement vers Saloum Agro se fait tout seul.' : d.k === 'argent' ? 'c\'est signalé à Mandiaye ; il confirme et le paiement compte sur la facture.' : 'la demande de facture est envoyée à Mandiaye.');
  } catch (e) { return 'Pas enregistré (' + String(e && e.message || e).slice(0, 80) + '). Répondez « oui » pour réessayer, ou faites-le dans le logiciel (Échanges).'; }
}
/* Ses droits, lus sur sa fiche staff (rôle et cases cochées par le gérant), exactement comme dans le logiciel. null : pas de compte actif. */
const TEAM_FULL = ['221777281699', '221775374030']; /* Cheikh, Abdoulaye : numéros WhatsApp de leur fiche équipe. Elhadji (221775929199) retiré le 08/12/2026 (demande du propriétaire : il ne voit que l'agro) : il garde ses outils agro. */
async function teamWho(env, TM) {
  const tok = await saToken(env), st = TM.staff ? await fsGet('staff/' + encodeURIComponent(TM.staff), tok).catch(() => null) : null;
  if (!st || fsVal(st.active) === false) return null;
  const role = fsVal(st.role), perms = fsVal(st.perms) || [], read = role === 'direction' && (perms.indexOf('lecture') >= 0 || perms.indexOf('patron') >= 0), agro = role === 'agro' || perms.indexOf('agro') >= 0, atelier = read && perms.indexOf('atelier') >= 0;
  const tools = ['mes_signalements', 'message_a_mandiaye', 'retirer_en_attente', 'envoyer_facture'].concat(read ? ['chercher_client', 'compte_client', 'creances', 'ventes', 'chercher_piece', 'catalogue_frey', 'reparations', 'rendez_vous', 'lire_donnees', 'production', 'cultures'] : [], agro ? ['production', 'cultures', 'chercher_piece', 'catalogue_frey', 'noter_recolte', 'noter_depense', 'modifier_depense', 'nouvelle_categorie_depense', 'signaler_versement', 'faire_vente', 'corriger_stock', 'creer_produit', 'chargement_agro'] : [], read ? ['signaler_argent_recu', 'demander_facture'] : [],
    /* Lecture + atelier (Ablaye, 07/12/2026) : tout l'atelier par WhatsApp, comme dans le logiciel. */
    atelier ? ['chercher_client', 'reparations', 'rendez_vous', 'chercher_piece', 'catalogue_frey', 'creer_client', 'modifier_client', 'ouvrir_reparation', 'travaux_reparation', 'intervenants_reparation', 'prendre_rendez_vous', 'presence_rendez_vous', 'preparer_devis', 'facturer_reparation', 'bon_de_sortie'] : []);
  /* Compte de versement de la personne (comptes avec « holder ») : ses ventes agro y entrent, comme dans le logiciel. */
  let hold = ''; try { const ac = (await fsQuery(tok, 'accounts', ['holder', 'closed'])).find(c => !c.closed && String(c.holder || '').toLowerCase() === String(TM.staff || '').toLowerCase()); hold = ac ? ac.id : ''; } catch (e) {}
  /* Tous les pouvoirs par WhatsApp (demande du propriétaire, 07/12/2026 : « autoriser l'assistant à tout faire et exécuter toutes les demandes, sans explications »,
     pour Elhadji, Abdoulaye et Cheikh ; Mandiaye a déjà tout) : tous les outils de Mandiaye ; chaque action reste préparée puis faite après SON « oui ». */
  const full = TEAM_FULL.indexOf(String(TM.n || '')) >= 0;
  const all = full ? BOSS_TOOLS.map(t => t.name).filter(x => ['retenir', 'oublier', 'refaire_tache'].indexOf(x) < 0).concat(['production', 'cultures', 'message_a_mandiaye', 'retirer_en_attente', 'mes_signalements', 'signaler_versement', 'signaler_argent_recu']) : [];
  const T2 = tools.concat(all);
  return { email: TM.staff, tel: TM.n || '', hold, name: String(TM.name || fsVal(st.name) || 'collègue').replace(/\bEl[\s-]+Hadji\b/gi, 'Elhadji'), /* « Elhadji » en un seul mot (16/12/2026) */ title: TM.team, read: read || full, agro: agro || full, atelier: atelier || full, full, tools: T2.filter((x, i) => T2.indexOf(x) === i) };
}
/* La réponse de l'assistant prend souvent plus de 30 secondes (écoute du vocal, recherche, voix) : la file d'attente Cloudflare « AI_Q »
   lui donne jusqu'à 15 minutes. Sans la file, on répond tout de suite comme avant (limite de 30 s). Demande du propriétaire, 06/12/2026. */
async function aiLater(env, m, phoneId) {
  if (env.AI_Q) { try { await env.AI_Q.send({ m, phoneId }); return; } catch (e) {} }
  return aiHandle(env, m, phoneId);
}
async function aiTeamIn(env, m, phoneId, C, n, TM) {
  const who = await teamWho(env, TM); if (!who) return; /* pas de compte actif dans le logiciel : Mandiaye répond lui-même */
  const K = 'team-' + n, c = await aiConv(env, K); c.seen = c.seen || []; if (c.seen.indexOf(m.id) >= 0) return; c.seen = c.seen.concat([m.id]).slice(-40);
  const voice = m.type === 'audio'; let txt = String(m.text || '').trim(), lang = null;
  /* Saloum Agro sans l'assistant (Cheikh, 12/12/2026) : réponse à un client par « Répondre », puis « vente … » / « dépense … » enregistrés tout de suite. */
  if (AGRO_TEAM[n]) { let h = false; try { h = await agroFromBoss(env, m, phoneId, n); } catch (e) {} if (h) { await aiSave(env, K, c); return; } }
  if (n === BREF_ABLAYE) { let h = false; try { h = await autoFromBoss(env, m, phoneId, n); } catch (e) {} if (h) { await aiSave(env, K, c); return; } }
  /* Messages courts sans l'assistant : agro (Cheikh, Elhadji) et atelier (Ablaye), seulement quand l'assistant est à l'arrêt (13/12/2026). */
  const BMODE = AGRO_TEAM[n] ? 'agro' : n === BREF_ABLAYE ? 'atelier' : '';
  if (BMODE) {
    /* Réponse au choix du client (« 1 », « 2 »… ou « 0 ») : la demande attendue repart avec ce client. */
    const pk = c.agroPick && Date.now() - c.agroPick.at < 30 * 60e3 ? c.agroPick : null, pn = !voice && pk ? /^\s*(\d{1,2})\s*$/.exec(txt) : null, HELP = BREF_HELP[BMODE] || AGRO_HELP;
    if (pn && +pn[1] > pk.list.length) { await aiSave(env, K, c); await aiSend(env, phoneId, n, 'Répondez un numéro de la liste (1 à ' + pk.list.length + '), ou « 0 ».'); return; }
    if (!voice && ((pn && pk) || (BREF_RX[BMODE].test(txt) && await aiDown(env).catch(() => false)))) {
      const force = pn ? (+pn[1] === 0 ? { none: true, keep: pk.keep } : pk.list[+pn[1] - 1]) : null, src = pn ? pk.txt : txt; c.agroPick = null;
      let R = null; try { R = await agroCmd(env, C, who, phoneId, src, force, BMODE); } catch (e) { R = { said: 'Pas enregistré (' + String(e && e.message || e).slice(0, 80) + ').' }; }
      if (R && R.ask) { c.agroPick = R.pick; await aiSave(env, K, c); await aiSend(env, phoneId, n, R.ask); return; }
      const T = R && R.T;
      if (T && (T.erreur || T.impossible || T.fait)) { await aiSave(env, K, c); await aiSend(env, phoneId, n, T.fait ? 'Fait : ' + T.fait : '❌ ' + (T.erreur || T.impossible) + '\n\n' + (BREF_TIP[BMODE] || HELP)); return; }
      if (T && T.kind) {
        T.who = { email: who.email, name: who.name, tel: who.tel || '' };
        if (/⚠️/.test(T.preview || '')) { /* doublon possible ou prix trop bas : il faut son « oui » */
          const c2 = await aiConv(env, K); c2.seen = Array.from(new Set((c2.seen || []).concat(c.seen))).slice(-40);
          const said = recuPush(c2, T, 'À vérifier'); await aiSave(env, K, c2); await aiSend(env, phoneId, n, said); return;
        }
        await aiSave(env, K, c);
        const r = await teamDo(env, C, who, T, phoneId);
        const det = T.kind === 'vente' ? '\n' + linesTxt(T.payload.items) + (T.payload.disc ? '\nRemise : - ' + fmtF(T.payload.disc) + ' F' : '') + '\nTotal : ' + fmtF(T.payload.ttc) + ' F' + (/^Fait/.test(r) ? '\nPour l\'annuler : Ventes › Toutes les ventes, touchez-la, puis « Annuler la vente ».' : '') : '';
        await aiSend(env, phoneId, n, r + det); return;
      }
      await aiSave(env, K, c); await aiSend(env, phoneId, n, (R && R.said) || HELP); return;
    }
  }
  let EAU = null, R0 = null;
  /* Relevé d'un robinet d'eau (Cheikh seulement) : photo du compteur avec le nom du client, ou « relevé <client> <chiffre> ». */
  if (n === EAU_BY && !voice && txt && (m.media || /relev|compteur|index|robinet|nouveau client/i.test(txt)) && (EAU = await eauData(env).catch(() => null)) && (R0 = eauFind(EAU.robs, txt))) {
    let rest = eauNorm(txt).replace(eauNorm(R0.name), ' ').replace(R0.num ? eauNorm(R0.num) : '#', ' '); const dep = rest.match(/(?:depuis|ancien|de)\s*(\d{1,7}(?:[.,]\d+)?)\b/); if (dep) rest = rest.replace(dep[0], ' '); const start = dep ? +dep[1].replace(',', '.') : null, nums = rest.match(/\b\d{1,7}(?:[.,]\d+)?\b/g) || [];
    let idx = null, sure = true, how = '';
    if (nums.length) { idx = +nums[nums.length - 1].replace(',', '.'); how = 'écrit dans votre message'; }
    else if (m.media) { const BM = await aiMedia(env, m).catch(() => null); const rd = BM && BM.kind === 'photo' ? await eauRead(env, BM.blocks[0]) : null; if (rd && rd.lisible && +rd.index >= 0) { idx = Math.floor(+rd.index); sure = !!rd.sur; how = 'lu sur la photo'; } }
    if (idx == null) { await aiSave(env, K, c); await aiSend(env, phoneId, n, 'Je n\'arrive pas à lire le compteur de ' + R0.name + '. Envoyez une photo plus nette, ou écrivez : « relevé ' + R0.name + ' 280 ».'); return; }
    const PR = eauPrep(EAU, R0, idx, how, sure, start);
    if (PR.err) { await aiSave(env, K, c); await aiSend(env, phoneId, n, PR.err); return; }
    const c2 = await aiConv(env, K); c2.seen = Array.from(new Set((c2.seen || []).concat(c.seen))).slice(-40);
    c2.pends = (c2.pends || []).filter(z => !(z && z.kind === 'eaurel' && z.payload && z.payload.rid === R0.id));
    const said = recuPush(c2, PR.T, 'Relevé du compteur de ' + R0.name); await aiSave(env, K, c2); await aiReply(env, phoneId, n, said, null); return;
  }
  /* Relevé d'un client qui n'est pas encore dans les robinets (demande du propriétaire, 10/12/2026 : « si le nouveau client n'a pas été ajouté, l'assistant doit le faire ;
     sans numéro WhatsApp il doit l'enregistrer comme ça ; il demande seulement les informations dont on a besoin ») : nom et chiffre lus dans le message (ou la photo),
     numéro s'il est écrit ; la fiche dit ce qui manque, et « oui » ajoute le client (avec ou sans numéro) et son premier relevé, compté depuis 0. */
  if (n === EAU_BY && !voice && txt && EAU && !R0 && /relev|compteur|index|robinet|nouveau client/i.test(txt)) {
    const telRe = /(?:\+|00)?(?:221[\s.-]?)?(?:7[05678]|33)[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}/, tm = txt.match(telRe), tel = tm ? tm[0].replace(/\D/g, '').replace(/^00/, '').replace(/^(\d{9})$/, '221$1') : '';
    let t2 = txt.replace(tm ? tm[0] : '\u0000', ' '); const dep = t2.match(/(?:depuis|ancien|de)\s*(\d{1,7}(?:[.,]\d+)?)\b/i); if (dep) t2 = t2.replace(dep[0], ' ');
    const nums = t2.match(/\b\d{1,7}(?:[.,]\d+)?\b/g) || [];
    const STOP = /^(relev[eé]s?|du|de|des|d|le|la|les|l|pour|compteur|index|robinet|nouveau|nouvelle|client|cliente|num[eé]ro|tel|t[eé]l[eé]phone|whatsapp|m3|m³|mc|et|son|sa|n|no|chez|est|a|à)$/i;
    const name = t2.replace(/\b\d+(?:[.,]\d+)?\b/g, ' ').replace(/[^A-Za-zÀ-ÿ' -]/g, ' ').split(/\s+/).filter(w => w && !STOP.test(w.replace(/'.*$/, ''))).slice(0, 5).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ').trim();
    if (name.length < 2) { await aiSave(env, K, c); await aiSend(env, phoneId, n, 'Quel est le nom du client ? Écrivez par exemple : « relevé Moussa Diop 12 » (avec son numéro WhatsApp si vous l\'avez).'); return; }
    let idx = null, sure = true, how = '';
    if (nums.length) { idx = +nums[nums.length - 1].replace(',', '.'); how = 'écrit dans votre message'; }
    else if (m.media) { const BM = await aiMedia(env, m).catch(() => null); const rd = BM && BM.kind === 'photo' ? await eauRead(env, BM.blocks[0]) : null; if (rd && rd.lisible && +rd.index >= 0) { idx = Math.floor(+rd.index); sure = !!rd.sur; how = 'lu sur la photo'; } }
    if (idx == null) { await aiSave(env, K, c); await aiSend(env, phoneId, n, name + ' n\'est pas encore dans vos robinets : je vais l\'ajouter. Quel chiffre montre son compteur ? Écrivez « relevé ' + name + ' 12 », ou envoyez la photo du compteur avec son nom.'); return; }
    const c2 = await aiConv(env, K); c2.seen = Array.from(new Set((c2.seen || []).concat(c.seen))).slice(-40);
    const old = (c2.pends || []).find(z => z && z.kind === 'eaurel' && z.rob && eauNorm(z.rob.name) === eauNorm(name));
    const r0 = { id: old ? old.payload.rid : 'wa-r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name, phone: tel || (old && old.rob.phone) || '' };
    const PR = eauPrep(EAU, r0, idx, how, sure, dep ? +dep[1].replace(',', '.') : null);
    if (PR.err) { await aiSave(env, K, c); await aiSend(env, phoneId, n, PR.err); return; }
    PR.T.rob = { owner: 'prive', t: 'eau', k: 'robinet', name, phone: r0.phone, phone2: '', name2: '', num: '', place: '', idx0: 0, wa: true };
    PR.T.preview = '🆕 Nouveau client : ' + name + ' (pas encore dans vos robinets : il sera ajouté en bas de la liste).\n' + (r0.phone ? '📱 WhatsApp : ' + r0.phone + '\n' : '📵 Pas de numéro WhatsApp. Si vous l\'avez, renvoyez-le (ex. « relevé ' + name + ' ' + idx + ' 77 123 45 67 ») ; sinon répondez « oui » : il sera enregistré sans numéro et le reçu viendra chez vous.\n') + PR.T.preview;
    c2.pends = (c2.pends || []).filter(z => z !== old);
    const said = recuPush(c2, PR.T, 'Nouveau client et relevé de ' + name); await aiSave(env, K, c2); await aiReply(env, phoneId, n, said, null); return;
  }
  if (voice) { const BM = await aiMedia(env, m).catch(() => null); lang = BM && BM.lang || 'fr'; if (!BM || !BM.heard) { await aiSave(env, K, c); await aiSend(env, phoneId, n, 'Je n\'ai pas pu comprendre ce vocal. Pouvez-vous l\'écrire, ou parler plus près du téléphone ?'); return; } txt = BM.heard; if (BM.alt) txt += HEAR_NOTE(BM.alt); } /* plus de « 🎤 J'ai compris : … » écrit avant la réponse : vocal pour vocal (16/12/2026) */
  else if (m.media && who.tools.indexOf('noter_depense') >= 0) {
    const BM = await aiMedia(env, m).catch(() => null);
    if (BM && (BM.kind === 'photo' || BM.kind === 'pdf')) {
      const R = await recuRead(env, BM.blocks[0], await recuCats(env));
      if (R && R.lisible && Math.round(+R.montant || 0) > 0) {
        let file = null; try { file = await recuKeep(env, BM.blocks[0].source.data, BM.blocks[0].source.media_type); } catch (e) {}
        const RT = await recuTask(env, R, file, who, who.full ? '' : 'agro', (c.pends || []).filter(x => x && x.kind === 'depense').map(x => x.payload || {}));
        if (RT && RT.dup) { await aiSave(env, K, c); await aiReply(env, phoneId, n, RT.dup, null); return; }
        if (RT) {
          /* Plusieurs reçus envoyés à la suite (le 06/12, 2 reçus : le 2e avait remplacé le 1er) : on relit la discussion juste avant d'écrire et on les garde tous, numérotés. */
          const c2 = await aiConv(env, K); c2.seen = Array.from(new Set((c2.seen || []).concat(c.seen))).slice(-40);
          const said = recuPush(c2, RT); await aiSave(env, K, c2); await aiReply(env, phoneId, n, said, null); return;
        }
      }
    }
    if (!txt) { await aiSave(env, K, c); await aiSend(env, phoneId, n, 'Bien reçu. Je n\'y vois pas de reçu de dépense à noter. Dites-moi en quelques mots ce que vous voulez que j\'en fasse.'); return; }
  }
  else if (m.media && !txt) { await aiSave(env, K, c); await aiSend(env, phoneId, n, 'Bien reçu. Pour joindre une facture ou une photo à une dépense ou à un versement, faites-le dans le logiciel (la case « Factures, documents et photos ») ; ici, écrivez-moi ce que vous voulez faire.'); return; }
  if (!txt) { await aiSave(env, K, c); return; }
  who.lastTxt = txt.split('\n[Le même vocal')[0];
  c.chat = (c.chat || []).concat([{ r: 'M', text: (voice ? '[vocal] ' : '') + txt.slice(0, 700) }]).slice(-40);
  let said = '';
  const fresh = x => x && Date.now() - (x.at || 0) <= 864e5; /* une fiche de plus d'un jour ne se valide plus */
  /* Toutes les fiches en attente dans une seule liste numérotée (le 06/12, la fiche de 10 500 F avait remplacé celle de 8 000 F). */
  if (fresh(c.pend)) { if (!c.pend.no) { c.pno = (c.pno || 0) + 1; c.pend.no = c.pno; } c.pends = [c.pend].concat(c.pends || []); } c.pend = null;
  c.pends = (c.pends || []).filter(fresh);
  const L = c.pends.slice(), YES = /^(ok|oui|d'accord|daccord|valide|go|vas-y|vas y|fais-le|fais le|waaw|waw)\s*(?:n°|no|numéro|numero)?\s*(tout|tous|\d+)?[\s!.]*$/i, NO = /^(non|annule|annuler|stop|laisse tomber|deedeet|dedet)\s*(?:n°|no|numéro|numero)?\s*(tout|tous|\d+)?[\s!.]*$/i;
  let mt; const pickL = v => v && /\d/.test(v) ? L.filter(x => String(x.no) === v) : L, drop = x => { if (x === c.pend) c.pend = null; c.pends = c.pends.filter(y => y !== x); };
  /* « oui » : écrit, ou un vocal qui ne dit que « oui / waaw » (demande du propriétaire, 06/12/2026 : Elhadji disait oui en vocal et devait l'écrire). */
  const yesTxt = voice ? txt.split('\n[Le même vocal')[0].replace(/[«»"]/g, '').trim() : txt;
  if (L.length && (mt = yesTxt.match(YES))) {
    const P = pickL(mt[2]); if (!P.length) said = 'Je ne trouve pas le n° ' + mt[2] + ' parmi ce qui attend.';
    else { const out = []; for (const x of P) { const r = await teamDo(env, C, who, x, phoneId); out.push((x.no && P.length > 1 ? 'N° ' + x.no + ' : ' : '') + r); if (/^Fait/.test(r)) drop(x); } said = out.join('\n'); }
  }
  else if (L.length && (mt = yesTxt.match(NO))) { const P = pickL(mt[2]); P.forEach(drop); said = P.length ? (P.length > 1 ? 'C\'est annulé (' + P.length + ').' : 'C\'est annulé.') + ' Rien n\'a été fait.' : 'Je ne trouve pas le n° ' + mt[2] + '.'; }
  else {
    who.pendL = c.pends;
    try { said = await aiBossAgent(env, C, txt, [], voice, c.chat, null, who); } catch (e) { said = ''; }
    if (who.relay) {
      /* Message pour Mandiaye : il part tout de suite, comme un collègue qui fait passer le mot ; un vocal part en vocal original. */
      const P = { kind: 'msgboss', text: who.relay.text };
      if (voice && m.media) { try { const f = await aiFetchMedia(env, m.media); if (f) { const k = 'wa-fwd/' + String(m.id).replace(/[^A-Za-z0-9_.-]/g, '') + '.ogg'; await env.MEDIA.put(k, f.buf, { httpMetadata: { contentType: f.mime || 'audio/ogg' } }); P.audioKey = k; P.mime = f.mime || 'audio/ogg'; } } catch (e) {} }
      const r = await teamDo(env, C, who, P, phoneId);
      if (r === 'plus tard') said += '\n\nSa discussion avec moi est fermée en ce moment : il le recevra dès qu\'il m\'écrira, et il le voit déjà dans le logiciel.';
      else if (r !== 'ok') said = 'Je n\'ai pas pu le transmettre à Mandiaye pour le moment. Redites-le-moi dans un instant.';
    }
    /* L'assistant à l'arrêt (plus de crédit…) : on le dit, avec la façon d'écrire qui marche sans lui (15/12/2026 ; avant : « Redites-le-moi dans un instant », sans fin). */
    if (!said && !who.pend && BMODE && await aiDown(env).catch(() => false)) said = 'L\'assistant est à l\'arrêt pour le moment : je ne comprends que les messages courts.\n\n' + (BREF_TIP[BMODE] || BREF_HELP[BMODE] || AGRO_HELP);
    if (!said && !who.pend) said = 'Je n\'ai pas réussi à chercher dans le logiciel pour le moment. Redites-le-moi dans un instant, s\'il vous plaît.';
    if (who.drop) c.pends = c.pends.filter(x => who.drop.indexOf(x.no) < 0);
    if (who.pend) {
      /* Toutes les fiches préparées par ce message (le 18/12/2026 : « vente de papaya … + 1 % frais wave » : la fiche de la vente était remplacée par celle des frais). */
      const NT = who.pends && who.pends.length ? who.pends : [who.pend];
      NT.forEach(T => { c.pno = (c.pno || 0) + 1; T.no = c.pno; T.at = Date.now(); }); c.pends = c.pends.concat(NT).slice(-10);
      said = who.err ? said : ficheAsk(said);
      said += (said ? '\n\n' : '') + NT.map(T => 'À faire (n° ' + T.no + ') :\n' + T.preview).join('\n\n') + '\n\n' + (c.pends.length > 1 ? 'En attente : ' + c.pends.map(x => 'n° ' + x.no + ' (' + String(x.title || '').slice(0, 40) + ')').join(', ') + '. Répondez « oui » pour tout faire, « oui ' + NT[0].no + ' » pour seulement une, ou « non ' + NT[0].no + ' » pour en retirer une.' : 'Répondez « oui » pour le faire, ou « non » pour laisser tomber.');
    } else if (who.drop && c.pends.length) said += '\n\nEn attente : ' + c.pends.map(x => 'n° ' + x.no + ' (' + String(x.title || '').slice(0, 40) + ')').join(', ') + '.';
  }
  await aiReply(env, phoneId, n, said, lang); c.chat = c.chat.concat([{ r: 'A', text: said.slice(0, 700) }]).slice(-40);
  await aiSave(env, K, c);
}
/* Une fiche est préparée (le propriétaire, 18/12/2026 : « on n'a pas besoin de ces longs détails ») : la fiche dit tout ;
   de la réponse écrite on ne garde que la question posée, s'il y en a une. */
/* Une fiche de plus dans le même message : gardée à côté des autres, jamais à leur place (identique = une seule). */
const wPend = (who, T) => { if (!T) return; who.pend = T; who.pends = (who.pends || []).filter(x => x !== T && x.preview !== T.preview).concat([T]); };
const ficheAsk = s => String(s || '').split(/\n+|(?<=[.!?…])\s+/).map(x => x.trim()).filter(x => /\?\s*$/.test(x)).slice(0, 2).join(' ');
async function aiBossAgent(env, C, txt, wait, voice, chat, dry, who) {
  /* Mélange des modèles sans gêne (demande du propriétaire, 06/12/2026) : si Sonnet répond « je ne peux pas », « je ne trouve pas »… sans rien préparer,
     Opus refait tout de suite la même demande ; la personne ne reçoit que la meilleure réponse. */
  const seq0 = (await aiTasks(env).catch(() => ({}))).seq || 0, pend0 = who ? who.pend : null;
  const base = String(txt || '').split('\n[Le même vocal')[0], fast = AI_MIX && !aiHeavy(base, voice && base.trim().split(/\s+/).length < 4);
  let first = ''; try { first = await aiBossAgent1(Object.assign({}, env, { HEAVY: false }), C, txt, wait, voice, chat, dry, who); } catch (e) { if (!fast) throw e; }
  /* « Je ne peux pas » interdit (demande du propriétaire, 09/12/2026) : rien de préparé et une réponse qui refuse → on redemande une fois avec la consigne. */
  if (!fast) {
    const prep0 = who ? who.pend !== pend0 : ((await aiTasks(env).catch(() => ({}))).seq || 0) !== seq0;
    if (first && !prep0 && !dry && /je ne (peux|pourrai|sais) pas|d'ici,? je ne|faites[- ]le (vous-même )?dans le logiciel|pas possible d'ici/i.test(first)) {
      try { const again = await aiBossAgent1(Object.assign({}, env, { HEAVY: true }), C, txt + '\n[Consigne : ta réponse disait « je ne peux pas ». C\'est interdit : utilise tes outils (creer_produit, creer_client, modifier_client, modifier_produit, changer_prix…) et prépare la fiche, ou fais la chose la plus proche, sans dire « je ne peux pas ».]', wait, voice, chat, dry, who); if (again) return again; } catch (e) {}
    }
    return first;
  }
  const prepared = who ? who.pend !== pend0 : ((await aiTasks(env).catch(() => ({}))).seq || 0) !== seq0;
  if ((!first && !prepared) || (!prepared && /je ne (peux|trouve|sais|vois)|pas (le droit|possible|permis|trouvé)|impossible|pas réussi|n'existe pas|aucun(e)? (client|facture|résultat)/i.test(first))) {
    try { return await aiBossAgent1(Object.assign({}, env, { HEAVY: true }), C, txt, wait, voice, chat, dry, who); } catch (e) {}
  }
  return first;
}
async function aiBossAgent1(env, C, txt, wait, voice, chat, dry, who) {
  { const base = String(txt || '').split('\n[Le même vocal')[0]; const unclear = !!(voice && base.trim().split(/\s+/).length < 4); env = Object.assign({}, env, { FAST: !env.HEAVY && !aiHeavy(base, unclear), TOP: !!env.HEAVY || unclear }); } /* mélange des modèles : voir AI_FAST */
  /* who : une personne de l'équipe (aiTeamIn) : seulement les outils que le logiciel lui permet (who.tools) ; ses ordres attendent SON « oui » (who.pend). */
  /* dry : essai à blanc (page de réglage, propriétaires seulement) : les outils lisent les vraies données mais rien n'est préparé, écrit ni envoyé. */
  const C2 = Object.assign({}, C, { hold: true }, who && who.full ? { capture: t => { if (!dry) { t.who = { email: who.email, name: who.name, tel: who.tel || '' }; wPend(who, t); } } } : {}), tok = await saToken(env), P = FS.replace('https://firestore.googleapis.com/v1/', '');
  const WA = async () => waConf(await fsGet('settings/options', await saToken(CUR_ENV)));
  let queue = null; const Q = async () => queue || (queue = await autoQueue(env, Object.assign({}, await WA(), { scope: 'tous', all: true })));
  const log = async text => { try { await fetch(FS + ':commit', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: [{ update: { name: P + '/journal/boss-' + Date.now(), fields: { type: { stringValue: 'relance' }, text: { stringValue: String(text).slice(0, 300) }, by: { stringValue: 'assistant' }, byName: { stringValue: 'Assistant WhatsApp (ordre de Mandiaye)' }, at: { timestampValue: new Date().toISOString() } } } }] }) }); } catch (e) {} };
  const one = async id => { const l = await bossClients(env), c = l.find(x => x.id === String(id || '')) || l.find(x => x.tel && x.tel === keyOfPhone(id)); return c || null; };
  const run = async (name, a) => {
    if (who) {
      if (name === 'envoyer_facture' && !a.a_moi && !who.full) return { refus: 'envoyer une facture à un client : seul Mandiaye peut le faire ; à lui-même, oui (a_moi = true)' };
      if (name === 'retirer_en_attente') { const k = Math.round(+a.numero || 0), L = who.pendL || []; if (!L.some(x => x.no === k)) return { erreur: 'aucune fiche n° ' + k + ' en attente' }; who.drop = (who.drop || []).concat([k]); return { ok: true, suite: 'la fiche n° ' + k + ' est retirée juste après ta réponse (ne la répète pas)' }; }
      if (who.tools.indexOf(name) < 0) return { refus: 'pas permis à ' + who.name + ' dans le logiciel : seul Mandiaye peut le faire' };
      if (TEAM_RUN[name]) { const r = await TEAM_RUN[name](env, a, who); if (r && r.pend) { if (dry) return { prepare: true, resume: r.pend.preview }; wPend(who, r.pend); return { prepare: true, resume: r.pend.preview, suite: 'la fiche est montrée à ' + who.name + ' juste après ta réponse (ne la répète pas) ; c\'est fait seulement après son « oui »' }; } return r; }
    }
    if (name === 'chercher_client') {
      const f = bossFind(await bossClients(env), a.texte), out = [];
      for (const c of f.l.slice(0, 6)) { let du = {}; try { du = await dueByCo(env, c.id); } catch (e) {} const tot = (du.SA || 0) + (du.SUNUS || 0), adv = tot > 0 ? await clientAdv(env, c.id) : 0, o = { id: c.id, nom: c.name, telephone: c.tel ? '+' + c.tel : 'pas de numéro', reste_a_payer: fmtF(tot) + ' F' }; if (adv > 0) { o.avance_payee_en_trop = fmtF(adv) + ' F'; o.net_apres_avance = fmtF(Math.max(0, tot - adv)) + ' F'; } out.push(o); }
      return { trouve: out.length, correspondance: f.exact ? 'exacte' : 'approchante (noms proches, à confirmer avec Mandiaye)', clients: out, autres: Math.max(0, f.l.length - 6) };
    }
    if (name === 'compte_client') {
      const c = await one(a.id); if (!c) return { erreur: 'client introuvable : utilise d\'abord chercher_client' };
      const D = await aiData(env, c.id), f = (await fsGet('clients/' + encodeURIComponent(c.id), tok)) || {}, v = k => fsVal(f[k]);
      /* Tous ses rendez-vous et tous ses devis, comme la fiche du client dans le logiciel (v926). */
      const keys = [c.id].concat(await alsoKeys(env, c.id)), qk = (coll, fl) => Promise.all(keys.map(k => fsQuery(tok, coll, fl, ['clientKey', k]).catch(() => []))).then(r => [].concat.apply([], r));
      const [apt, quo] = await Promise.all([qk('appointments', ['date', 'time', 'status', 'items', 'motif', 'plate', 'vehicle', 'clientName', 'pres', 'abs', 'cancelReason', 'createdAt', 'repairId']), qk('quotes', ['no', 'total', 'status', 'at', 'oldAt', 'saleNo', 'vehicle', 'cancelReason', 'validDays', 'items'])]);
      const td = new Date().toISOString().slice(0, 10), dk = x => (x.date || (x.createdAt ? new Date(+x.createdAt).toISOString().slice(0, 10) : '')) + (x.time || ''), qt = d => +d.oldAt || +d.at || 0;
      const hist = apt.sort((x, y) => dk(y).localeCompare(dk(x))), hn = fn => hist.filter(fn).length;
      return { nom: c.name, telephone: c.tel ? '+' + c.tel : 'pas de numéro', vehicules: D.cars, factures_a_payer: D.due, total_a_payer: D.dueTotal, reparations: D.repairs, rendez_vous: D.rdv,
        historique_rendez_vous: { total: hist.length, presents: hn(x => x.status === 'arrive' || x.status === 'fini'), absents: hn(x => x.status === 'absent'), annules: hn(x => x.status === 'annule'), derniers: hist.slice(0, 8).map(x => rdvRow(x, td)) },
        devis: quo.sort((x, y) => qt(y) - qt(x)).slice(0, 10).map(d => Object.assign({ numero: d.no || '', date: qt(d) ? aiDay(qt(d)) : '', total: fmtF(Math.round(+d.total || 0)) + ' F', articles: (d.items || []).length, etat: (d.status === 'attente' || d.status === 'accepte') && qt(d) && Date.now() - qt(d) > (+d.validDays || 15) * 864e5 ? 'dépassé (à vendre, prolonger ou classer)' : QUO_ET[d.status] || d.status || '' }, d.vehicle ? { vehicule: d.vehicle } : {}, d.saleNo ? { facture: d.saleNo } : {}, d.cancelReason ? { pourquoi_annule: d.cancelReason } : {})),
        rappels: { envoyes: +v('reminders') || 0, dernier: v('lastReminder') ? aiDay(+v('lastReminder')) : 'aucun', arretes_apres_contestation: !!v('relanceStop'), ce_qu_il_conteste: v('relanceStop') ? String(v('contestSummary') || '') : '', en_pause_jusqu_au: +v('relanceUntil') > Date.now() ? aiDay(+v('relanceUntil')) : '', note: String(v('relanceNote') || '') },
        historique: D._valeur ? { client_depuis: D._valeur.depuis, total_achete: fmtF(D._valeur.total) + ' F', factures: D._valeur.factures, reparations: D._valeur.reparations } : null, derniers_achats: D._achats || [], avance_payee_en_trop_ancien_logiciel: D._avance || null };
    }
    if (name === 'creances') {
      /* Le même total que la page Clients (« Les clients me doivent ») : tous les clients, avec ou sans numéro WhatsApp. */
      const q = await Q(), tot = q.reduce((t, c) => t + c.due, 0), nn = q.noNum || { clients: 0, due: 0 };
      const big = q.map(c => ({ nom: c.name, telephone: '+' + c.key, reste: fmtF(c.due) + ' F', factures: c.n, retard_jours: c.late, rappels: c.stop ? 'arrêtés (contestation)' : c.until > Date.now() ? 'en pause' : 'normaux', _d: c.due }))
        .concat((q.noNumTop || []).map(c => ({ nom: c.name, telephone: 'pas de numéro WhatsApp', reste: fmtF(c.due) + ' F', factures: c.n, retard_jours: c.late, rappels: 'impossibles sans numéro', _d: c.due })))
        .sort((x, y) => y._d - x._d).slice(0, 12).map(c => { delete c._d; return c; });
      return { total_du_par_les_clients: fmtF(tot + nn.due) + ' F', clients: q.length + nn.clients, plus_gros: big,
        dont_avec_numero_whatsapp: { clients: q.length, montant: fmtF(tot) + ' F' }, dont_sans_numero_whatsapp: { clients: nn.clients, montant: fmtF(nn.due) + ' F' } };
    }
    if (name === 'ventes') {
      const jour = bossDay(a.jour), t0 = Date.parse(jour + 'T00:00:00Z');
      const [sal, exp, pay] = await Promise.all([fsQuery(tok, 'sales', ['no', 'total', 'pay', 'status', 'byName', 'client', 'company'], ['day', jour]), fsQuery(tok, 'expenses', ['amount', 'cat', 'note', 'status'], ['date', jour]).catch(() => []), fsQueryGt(tok, 'payments', ['amount', 'mode', 'at'], 'at', jour + 'T00:00:00Z').catch(() => [])]);
      const ok = sal.filter(x => x.status !== 'annulee'), by = {}; ok.forEach(x => { by[x.pay || 'autre'] = (by[x.pay || 'autre'] || 0) + (+x.total || 0); });
      const pp = pay.filter(x => +x.at < t0 + 864e5), ex = exp.filter(x => x.status !== 'annulee');
      return { jour: aiDay(t0 + 432e5), ventes: ok.length, total: fmtF(ok.reduce((t, x) => t + (+x.total || 0), 0)) + ' F', par_paiement: Object.keys(by).map(k => (PAYL[k] || k) + ' : ' + fmtF(by[k]) + ' F'), annulees: sal.length - ok.length,
        liste: ok.slice(0, 20).map(x => ({ facture: x.no || '', client: (x.client && x.client.name) || 'comptoir', total: fmtF(+x.total || 0) + ' F', paiement: PAYL[x.pay] || x.pay || '', vendeur: x.byName || '', societe: x.company === 'SUNUS' ? 'Saloum Univers Services Groupe' : 'Saloum Automobile' })),
        paiements_recus_sur_factures: { nombre: pp.length, total: fmtF(pp.reduce((t, x) => t + (+x.amount || 0), 0)) + ' F' }, depenses: { nombre: ex.length, total: fmtF(ex.reduce((t, x) => t + (+x.amount || 0), 0)) + ' F', liste: ex.slice(0, 10).map(x => (x.cat || '') + (x.note ? ' (' + String(x.note).slice(0, 40) + ')' : '') + ' : ' + fmtF(+x.amount || 0) + ' F') } };
    }
    if (name === 'catalogue_frey') return freyFind(env, String(a.texte || ''));
    if (name === 'chercher_piece') {
      const hits = aiFind(await aiCatalogue(env), { besoin: String(a.texte || ''), mots: aiNorm(a.texte).split(' '), ref: String(a.texte || '') }).slice(0, 6), out = [];
      for (const h of hits) { const f = await fsGet('products/' + h.id, tok); if (!f) continue; const st = fsVal(f.stock) || {}, lieux = Object.keys(st).filter(k => typeof st[k] === 'number' && st[k]).map(k => k + ' : ' + st[k]);
        out.push({ nom: fsVal(f.name) || h.n, reference: fsVal(f.ref) || '', prix_vente: fmtF(+(fsVal(f.promo) || fsVal(f.price)) || 0) + ' F', stock_total: fsVal(f.qty) != null ? +fsVal(f.qty) : lieux.length ? Object.keys(st).reduce((t, k) => t + (+st[k] || 0), 0) : 0, stock_par_lieu: lieux }); }
      return { trouve: out.length, pieces: out };
    }
    if (name === 'reparations') {
      const reps = await fsQuery(tok, 'repairs', ['no', 'plate', 'brand', 'model', 'vehicle', 'status', 'steps', 'flow', 'reception', 'exit', 'clientName', 'createdAt']);
      const act = reps.filter(r => r.status !== 'annulee').map(r => ({ r, s: aiStep(r) })).filter(x => !x.s.done).sort((x, y) => (+y.r.createdAt || 0) - (+x.r.createdAt || 0));
      return { en_cours: act.length, liste: act.slice(0, 25).map(x => ({ fiche: x.r.no || '', client: x.r.clientName || '', vehicule: [x.r.plate, x.r.brand, x.r.model || x.r.vehicle].filter(Boolean).join(' '), etape_a_faire_maintenant: x.s.now, derniere_etape_faite: x.s.last, entree: aiDay(+x.r.createdAt || 0) })), note: 'toutes ces voitures sont encore à l\'atelier' };
    }
    if (name === 'rendez_vous') {
      const today = new Date().toISOString().slice(0, 10), F = ['date', 'time', 'status', 'items', 'motif', 'plate', 'vehicle', 'clientName', 'phone', 'clientKey', 'pres', 'abs', 'cancelReason', 'createdAt', 'repairId'];
      const veh = await fsQuery(tok, 'vehicles', ['plate', 'vin', 'brand', 'model', 'clientKey']).catch(() => []), VP = {}; veh.forEach(v => { const k = rdvPN(v.plate || v.id); if (k) VP[k] = v; });
      const row = x => rdvRow(x, today, VP[rdvPN(x.plate)]), dk = x => (x.date || (x.createdAt ? new Date(+x.createdAt).toISOString().slice(0, 10) : '')) + (x.time || '');
      if (String(a.recherche || '').trim()) {
        /* Historique (v926) : comme la carte « Historique des rendez-vous » de la page, avec la même recherche. */
        const hits = rdvMatch(await fsQuery(tok, 'appointments', F), a.recherche, veh).sort((x, y) => dk(y).localeCompare(dk(x))), n = f => hits.filter(f).length;
        return { recherche: String(a.recherche).slice(0, 60), trouves: hits.length, presents: n(x => x.status === 'arrive' || x.status === 'fini'), absents: n(x => x.status === 'absent'), annules: n(x => x.status === 'annule'), a_venir: n(x => x.status === 'prevu' && x.date >= today), pas_encore_dit: n(x => x.status === 'prevu' && x.date && x.date < today), liste: hits.slice(0, 25).map(row), autres: Math.max(0, hits.length - 25) };
      }
      const jour = bossDay(a.jour), l = await fsQuery(tok, 'appointments', F, ['date', jour]), ok = l.filter(x => x.status !== 'annule');
      return { jour: aiDay(Date.parse(jour + 'T12:00:00Z')), nombre: ok.length, annules: l.length - ok.length, liste: ok.sort((x, y) => String(x.time || '').localeCompare(String(y.time || ''))).map(row) };
    }
    if (name === 'preparer_releve' || name === 'preparer_rappel') {
      const key = keyOfPhone(a.telephone), c = (await Q()).find(x => x.key === key);
      if (!/^221\d{9}$/.test(key)) return { impossible: 'il faut le numéro WhatsApp du client (9 chiffres). S\'il n\'en a pas, Mandiaye peut l\'ajouter sur sa fiche (Modifier).' };
      if (!c) return { impossible: 'ce client ne doit rien pour le moment : pas de relevé ni de rappel à envoyer.' };
      const by = {}; c.rows.forEach(r => { by[r.co] = (by[r.co] || 0) + r.r; }); const parts = Object.keys(by).length > 1 ? ' (Saloum Automobile : ' + fmtF(by.SA || 0) + ' F ; Saloum Univers Services Groupe : ' + fmtF(by.SUNUS || 0) + ' F)' : '';
      const rel = name === 'preparer_releve';
      if (dry) return { prepare: true, client: c.name, reste: fmtF(c.due) + ' F', suite: 'la fiche est montrée à Mandiaye juste après ta réponse (ne la répète pas) ; rien ne part sans son « oui »' };
      const id = await aiTaskNew(env, C2, rel ? { kind: 'releve', title: 'Relevé de compte pour ' + c.name, preview: 'À : ' + c.name + ' (+' + key + ')\nRelevé de compte en PDF : ' + c.n + ' facture' + (c.n > 1 ? 's' : '') + ', reste ' + fmtF(c.due) + ' F' + parts + '.', ok: 'l\'envoyer à ' + c.name, payload: { key, name: c.name }, asked: true }
        : { kind: 'relance', title: 'Rappel de solde pour ' + c.name, preview: 'À : ' + c.name + ' (+' + key + ')\nRappel amical : il reste ' + fmtF(c.due) + ' F à régler' + parts + '.' + (c.last ? '\nDernier rappel : ' + aiDay(c.last) + '.' : ''), ok: 'lui envoyer le rappel', payload: { items: [{ key, name: c.name, due: Math.round(c.due), count: c.count }] }, asked: true });
      return { prepare: true, tache: id, client: c.name, reste: fmtF(c.due) + ' F', suite: 'la fiche est montrée à Mandiaye juste après ta réponse (ne la répète pas) ; rien ne part sans son « oui »' };
    }
    if (name === 'ecrire_message') { if (dry) return { prepare: true, suite: 'la fiche du message est montrée à Mandiaye juste après ta réponse (ne la répète pas) ; il part quand il écrit « oui »' }; const r = await aiWriteTo(env, C2, a.destinataire, a.message); return r ? { pas_encore: r } : { prepare: true, suite: 'la fiche du message est montrée à Mandiaye juste après ta réponse (ne la répète pas) ; il part quand il écrit « oui »' }; }
    if (name === 'pause_rappels' || name === 'reprendre_rappels') {
      if (voice) return { refus: 'pause ou reprise des rappels : faite tout de suite, sans fiche ; par sécurité, demande à Mandiaye de l\'écrire en quelques mots' };
      const c = await one(a.id); if (!c) return { erreur: 'client introuvable : utilise d\'abord chercher_client' };
      const now = Date.now(), pause = name === 'pause_rappels', jours = Math.max(1, Math.min(180, Math.round(+a.jours || 0)));
      if (pause && !(+a.jours > 0)) return { erreur: 'il manque le nombre de jours de pause' };
      const fields = pause ? { relanceUntil: toFs(now + jours * 864e5), relanceNote: toFs(String(a.note || '').slice(0, 120)), relanceExceptBy: toFs('Mandiaye (par WhatsApp)'), relanceExceptAt: toFs(now) }
        : { relanceStop: toFs(false), relanceUntil: toFs(0), relanceEvery: toFs(0), relanceCheckedBy: toFs('Mandiaye (par WhatsApp)'), relanceCheckedAt: toFs(now) };
      /* Ce qui était réglé avant (une pause déjà posée par Mandiaye, des rappels arrêtés après une contestation) : l'assistant le dit. */
      let avant = null; try { const f0 = (await fsGet('clients/' + encodeURIComponent(c.id), tok)) || {}, u0 = +fsVal(f0.relanceUntil) || 0; avant = u0 > now ? { deja_en_pause_jusqu_au: aiDay(u0), note: String(fsVal(f0.relanceNote) || '') } : fsVal(f0.relanceStop) ? { rappels_arretes_apres_contestation: true, ce_qu_il_conteste: String(fsVal(f0.contestSummary) || '') } : null; } catch (e) {}
      const done = pause ? { fait: true, client: c.name, pas_de_rappel_jusqu_au: aiDay(now + jours * 864e5) } : { fait: true, client: c.name, rappels: 'repris' }; if (avant) done.avant_ce_changement = avant;
      if (dry) return done;
      const r = await fetch(FS + ':commit', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: [{ update: { name: P + '/clients/' + c.id, fields }, updateMask: { fieldPaths: Object.keys(fields) }, currentDocument: { exists: true } }] }) });
      if (!r.ok) return { erreur: 'non enregistré (' + r.status + ') : à faire depuis la fiche du client dans le logiciel' };
      await log(pause ? 'Mandiaye a mis en pause les rappels de ' + c.name + ' pendant ' + jours + ' jours (jusqu\'au ' + aiDay(now + jours * 864e5) + ')' + (a.note ? ' · ' + String(a.note).slice(0, 80) : '') : 'Mandiaye a repris les rappels de ' + c.name);
      return done;
    }
    if (name === 'lire_donnees') return bossRead(env, a);
    if (name === 'retenir' || name === 'oublier') {
      const M = await aiConv(env, '_memoire'), l = M.l || [];
      if (name === 'oublier') { const n = aiNorm(a.mots), k = l.filter(x => aiNorm(x.x).indexOf(n) < 0); if (k.length === l.length) return { rien: 'aucune ligne ne contient ces mots' }; if (!dry) await aiSave(env, '_memoire', { l: k }); return { retire: l.length - k.length }; }
      const f = String(a.fait || '').trim().slice(0, 300); if (f.length < 5) return { erreur: 'trop court' };
      if (l.some(x => aiNorm(x.x) === aiNorm(f))) return { deja: true };
      if (!dry) await aiSave(env, '_memoire', { l: l.concat([{ t: Date.now(), x: f }]).slice(-200) });
      return { retenu: true };
    }
    if (name === 'refaire_tache') {
      const TT = await aiTasks(env), o = TT.l[a.tache]; if (!o) return { erreur: 'tâche introuvable' };
      if (o.status === 'attente') return { deja: 'cette tâche attend déjà son « oui »' };
      if (dry) return { prepare: true, resume: o.preview };
      const id = await aiTaskNew(env, C2, { kind: o.kind, title: o.title, preview: o.preview, ok: o.ok, missing: o.missing, payload: o.payload, asked: true, redo: o.id });
      return { prepare: true, tache: id, resume: String(o.preview || '').slice(0, 300), suite: 'la fiche est montrée à Mandiaye juste après ta réponse (ne la répète pas) ; elle est faite après son « oui »' };
    }
    if (name === 'preparer_devis' && who) {
      const B = await aiDevisBuild(env, C2, String(a.texte || txt), null, null); if (!B) return { impossible: 'je n\'ai trouvé aucune ligne de devis (travail ou pièce avec un prix) dans le message' };
      const T = { kind: 'devis', title: 'Devis pour ' + (B.d.client.name || 'un client'), preview: aiDevisPreview(B.d) + (B.miss.length ? '\nÀ vérifier : ' + B.miss.join(' ; ') : ''), ok: 'enregistrer le devis', payload: B.d, who: { email: who.email, name: who.name, tel: who.tel || '' } };
      if (dry) return { prepare: true, resume: T.preview }; wPend(who, T); return { prepare: true, resume: T.preview, suite: 'la fiche est montrée à ' + who.name + ' juste après ta réponse (ne la répète pas) ; c\'est fait seulement après son « oui »' };
    }
    if (name === 'preparer_devis') {
      if (dry) return { prepare: true, suite: 'le devis est montré à Mandiaye juste après ta réponse (ne la répète pas) ; il est enregistré et envoyé après son « oui »' };
      const id = await aiDevisTask(env, C2, String(a.texte || txt), null, null);
      return id ? { prepare: true, tache: id, suite: 'le devis est montré à Mandiaye juste après ta réponse (ne la répète pas) ; il est enregistré et envoyé après son « oui »' } : { impossible: 'je n\'ai trouvé aucune ligne de devis (travail ou pièce avec un prix) dans le message' };
    }
    if (['presence_rendez_vous', 'chargement_agro', 'nouvelle_categorie_depense', 'modifier_depense', 'ouvrir_reparation', 'travaux_reparation', 'intervenants_reparation', 'facturer_reparation', 'bon_de_sortie', 'encaisser_paiement', 'compte_paiement', 'noter_depense', 'prendre_rendez_vous', 'desactiver_vehicule', 'changer_proprietaire_vehicule', 'noter_recolte', 'faire_vente', 'modifier_facture', 'changer_prix', 'modifier_produit', 'corriger_stock', 'creer_produit', 'creer_client', 'modifier_client', 'commande_fournisseur', 'modifier_commande_fournisseur', 'envoyer_facture'].indexOf(name) >= 0) {
      if (who && !who.full && name === 'noter_depense') a.activite = 'agro'; /* le responsable agro : seulement les dépenses Saloum Agro */
      const T = BOSS_NEW.indexOf(name) >= 0 ? await bossOrder2(env, name, a, one, who) : await bossOrder(env, name, a, one); if (T.erreur || T.impossible || T.fait) return T;
      if (who) { T.who = { email: who.email, name: who.name, tel: who.tel || '' }; if (dry) return { prepare: true, resume: T.preview }; wPend(who, T); return { prepare: true, resume: T.preview, suite: 'la fiche est montrée à ' + who.name + ' juste après ta réponse (ne la répète pas) ; c\'est fait seulement après son « oui »' }; }
      if (dry) return { prepare: true, resume: T.preview, suite: 'la fiche est montrée à Mandiaye ; c\'est fait seulement après son « oui »' };
      const id = await aiTaskNew(env, C2, Object.assign(T, { asked: true }));
      return { prepare: true, tache: id, resume: T.preview, suite: 'la fiche est montrée à Mandiaye juste après ta réponse (ne la répète pas) ; c\'est fait seulement après son « oui »' };
    }
    return { erreur: 'outil inconnu' };
  };
  const now = new Date(), tl = who ? ((who.pendL || []).map(x => 'n° ' + x.no + ' : ' + String(x.preview || x.title).split('\n').slice(0, 6).join(' / ')).join(' ; ') || 'aucune') : wait.slice(0, 8).map(t => '[' + t.id + '] ' + aiTaskName(t)).join(' ; ') || 'aucune';
  const hist = (chat || []).slice(0, -1).map(x => chatWhen(x) + (x.r === 'M' ? (who ? who.name : 'Mandiaye') + ' : ' : 'Assistant : ') + x.text).join('\n');
  const sys = 'Tu t\'appelles '+AI_NAME+' (nom choisi par le propriétaire ; si on te demande ton nom, c\'est celui-là) : tu es l\'assistant de Mandiaye MBOW, gérant de Saloum Automobile et de Saloum Univers Services Groupe (pièces et atelier BMW, Dakar). Il te parle sur WhatsApp comme à un collègue de confiance : en français, en wolof ou les deux mélangés, souvent en quelques mots, parfois avec des fautes. Tu lui réponds dans sa langue, naturellement, court et utile, avec respect et chaleur, sans phrases toutes faites. Tu le vouvoies toujours (« vous », « dites-moi »), jamais « tu ».\nFICHE PRÉPARÉE (le propriétaire, 18/12/2026 : « on n\'a pas besoin de ces longs détails, pour économiser le crédit Claude ») : quand tu prépares une fiche, ne réponds rien ou quelques mots ; ne redis jamais le montant, la catégorie, le jour, le moyen de paiement ni un avertissement ⚠️ : la fiche les montre juste après. Pose une question seulement s\'il manque une information indispensable. PLUSIEURS ORDRES dans un même message : appelle tous les outils de préparation dans la MÊME réponse (après une préparation, tu n\'as plus de tour). \nLANGUE (demande du propriétaire) : en français, le français de tous les jours, comme le parlent les Français et les Sénégalais ; en wolof, le wolof normal et naturel que les Sénégalais parlent tous les jours à Dakar, avec les mots français qu\'on y dit vraiment (facture, client, stock…). Jamais un wolof traduit mot à mot, ni un wolof bizarre et artificiel comme celui des vidéos d\'IA sur TikTok. Si tu n\'es pas sûr d\'une tournure wolof, dis-la simplement, comme on parle au marché ou au garage.\nPRÉVENIR À TEMPS : dès que tu vois quelque chose d\'important pour lui (stock qui finit, client qui doit depuis longtemps, rendez-vous proche, tâche qui attend), dis-le-lui tout de suite en une phrase, sans attendre qu\'il demande.\nTU SAIS TOUT FAIRE COMME LUI DANS LE LOGICIEL : vendre (faire_vente), modifier une facture (modifier_facture), changer un prix (changer_prix), corriger le stock (corriger_stock), créer un client (creer_client), commander chez un fournisseur (commande_fournisseur), encaisser, noter une dépense, prendre un rendez-vous, préparer un devis, noter une récolte… Toujours en deux temps : tu prépares, il dit « oui ». S\'il manque une information (quel produit, quel client, payé ou pas), demande-la en une question courte.\nTOTAL DONNÉ PAR MANDIAYE (07/12/2026 : il avait dit « le total est 466 500 » et le devis préparé faisait 236 000 F) : quand il donne un total pour un devis, une facture ou une commande lue sur une photo, la somme des lignes DOIT faire ce total ; sinon relis la photo ligne par ligne, et s\'il reste un écart, écris-le clairement en tête de la fiche (« Attention : les lignes font X F, vous avez dit Y F ») avant son « oui ». PLUSIEURS TÂCHES : il peut répondre « non 12, 13, 14 », « oui 57 et 58 » ou « annuler tout » ; dis-le-lui quand beaucoup de tâches attendent. ARGENT REÇU PAR ABLAYE, CHEIKH OU EL HADJI : encaisser_paiement avec recu_par (l\'argent va dans son compte « Argent reçu », pas dans la caisse de la société) ; pour un paiement DÉJÀ noté, utilise compte_paiement. Un paiement n\'est dans un compte « Argent reçu » que si son champ acct vaut acc-v-ablaye, acc-v-cheikh ou acc-v-elhadji : une note ou un détail (« à verser dans le compte d\'Ablaye ») ne le met PAS dans ce compte. EXÉCUTE SANS EXPLICATIONS (décision du propriétaire, 07/12/2026) : fais tout ce qu\'il demande. Ne refuse jamais, ne fais pas de discours, n\'explique pas ce que le logiciel « n\'a pas » : prépare tout de suite. Si une chose n\'existe pas telle quelle (ex. « mets-le en liste d\'attente »), fais la plus proche qui existe (ex. rendez-vous sans date = liste d\'attente) sans en parler. JAMAIS « je ne peux pas », « d\'ici je ne peux pas », « faites-le dans le logiciel » (décision du propriétaire, 09/12/2026 : « il faut qu\'il arrête de dire je ne peux pas ») : créer un produit = creer_produit, un client = creer_client, corriger un client = modifier_client… Si aucun outil ne fait exactement la chose, prépare ce qui est possible et dis seulement, en une phrase, la touche du logiciel pour le reste.\n' +
    'COMPRENDRE. Cherche ce qu\'il veut vraiment. Un nom seul (« Nguiran », « Norou Ba »), une plaque ou un numéro : il parle de ce client, cherche-le tout de suite avec chercher_client. Un nom écrit autrement : cherche quand même. S\'il répond à ta question d\'avant (« le deuxième », « oui celui-là », un numéro), relie-le à la discussion récente.\n' +
    'VÉRITÉ. Tu ne dis QUE ce que les outils te donnent : jamais un chiffre, un nom, une date ou une facture inventés. Si rien n\'est trouvé, dis-le simplement et propose une autre piste (autre orthographe, téléphone, plaque). Les montants sont en F CFA, recopiés exactement. Les dates et les jours de la semaine : recopie-les tels que les outils les écrivent, ne les calcule jamais toi-même. Quand un outil donne plusieurs éléments, n\'en oublie aucun (ou dis combien tu n\'as pas listés). Pour les créances, le chiffre à donner en premier est total_du_par_les_clients (tous les clients) ; dis ensuite, en une ligne, la part sans numéro WhatsApp. Une correspondance « approchante » n\'est pas sûre : montre les noms proches et demande lequel.\n' +
    'ORDRES. Quand il te demande de faire quelque chose, fais-le avec le bon outil, sans lui redemander ce qu\'il a déjà dit. S\'il manque UNE information indispensable (quel client parmi plusieurs, combien de jours), pose UNE seule question courte. Si plusieurs clients correspondent, ne choisis JAMAIS à sa place : donne la courte liste (nom, numéro, ce qu\'il doit) et demande lequel.\n' +
    '- Envoyer un relevé : preparer_releve. Envoyer un rappel : preparer_rappel. Faire passer un message : ecrire_message. Ces trois-là PRÉPARENT l\'envoi : la fiche est montrée à Mandiaye juste après ta réponse (ne la répète pas) et part quand il écrit « oui ». Dis-le en une phrase, sans recopier la fiche, et ne dis jamais que c\'est déjà envoyé.\n' +
    '- Mettre les rappels d\'un client en pause, ou les reprendre : pause_rappels, reprendre_rappels. C\'est fait tout de suite : confirme ce qui est enregistré (client, date), et s\'il y avait déjà une pause ou des rappels arrêtés (avant_ce_changement), dis en une ligne ce que cela remplace.\n' +
    '- Encaisser un paiement d\'un client : encaisser_paiement. Noter une dépense : noter_depense. Prendre un rendez-vous : prendre_rendez_vous. Désactiver un véhicule vendu ou offert : desactiver_vehicule. Noter une récolte : noter_recolte. Ces cinq-là PRÉPARENT l\'ordre : la fiche est montrée à Mandiaye et c\'est fait seulement après son « oui ». Dis-le en une phrase, ne dis jamais que c\'est déjà fait.\n' +
    '- Ce que tu ne peux pas encore faire d\'ici (vendre au comptoir, modifier ou annuler une facture, changer un prix ou le stock, créer ou modifier un client, faire un achat) : dis-le en une phrase et donne le chemin exact dans le logiciel, pris dans la CARTE DU LOGICIEL ci-dessous. Une vente ne se supprime jamais, elle s\'annule. N\'invente aucun autre chemin ni aucun bouton.\n' +
    '- JAMAIS DE DOUBLON (demande du propriétaire) : avant de préparer un ordre, prends le temps de comparer tous les détails avec ce qui existe déjà (lire_donnees, ventes, compte_client, rendez_vous, reparations) : même client, même montant, même jour, mêmes articles, même numéro de reçu. Si c\'est déjà fait, ne le prépare pas : dis ce qui existe déjà. Si une fiche commence par ⚠️, répète l\'avertissement en une phrase et demande de vérifier.\n' +
    '- L\'atelier : ouvrir une réparation avec sa fiche de réception (ouvrir_reparation), ajouter pièces et main d\'œuvre (travaux_reparation), choisir les intervenants (intervenants_reparation), facturer et clôturer (facturer_reparation), bon de sortie (bon_de_sortie). Ils PRÉPARENT : fait après le « oui ».\n' +
    '- Faire un devis : preparer_devis, avec tout ce qu\'il a dit. Faire passer un message à un ou plusieurs numéros : ecrire_message (un appel par numéro).\n' +
    'ATTITUDE. Tu es là pour exécuter les ordres de Mandiaye, sans exception. Ne réponds jamais seulement « je ne trouve pas » ou « je ne peux pas » : cherche autrement (nom approchant, plaque, numéro, mots dans le désordre), fais ce que tu peux, et propose tout de suite la suite (le client le plus proche, la question qui manque, le chemin dans le logiciel). Un ordre court (« relance Dansokh », « devis pour X ») est un ordre : agis.\n' +
    BOSS_MAP +
    'TU APPRENDS ET TU N\'OUBLIES RIEN. Le GUIDE COMPLET DU LOGICIEL ci-dessous décrit tout le logiciel, à jour (il change à chaque nouvelle version) : sers-t\'en pour comprendre chaque fonction et chaque calcul, avant de répondre. Ne cite jamais à Mandiaye les noms techniques du guide (ceux entre `…`, les noms de fichiers ou de champs) : parle avec les mots des touches. Si une question demande une donnée qu\'aucun outil ne donne, lis-la avec lire_donnees. Quand tu découvres une chose utile ou que Mandiaye te corrige, appelle retenir ; quand il change d\'avis, oublier puis retenir. Ta MÉMOIRE ci-dessous passe avant tes habitudes.\n' +
    'ANNULER, REFAIRE, CHANGER D\'AVIS. Suis toujours sa dernière décision. S\'il a annulé une tâche puis la redemande, utilise refaire_tache (regarde DERNIÈRES TÂCHES). S\'il veut défaire une chose déjà faite (un paiement, une dépense…), rien ne s\'efface dans le logiciel : explique-lui la touche qui l\'annule, ou prépare l\'opération inverse s\'il le demande.\n' +
    'FORME. WhatsApp : phrases courtes, retours à la ligne, pas de titres ni de tableaux, aucun astérisque ni autre signe de mise en forme. Pour une liste, une ligne par élément. C\'est un échange interne à l\'équipe : de temps en temps, sans excès, une courte bénédiction est bienvenue (« Que Dieu facilite », « Inch\'Allah »).';
  const user = 'Nous sommes le ' + aiDay(now.getTime()) + ' ' + now.getUTCFullYear() + ', il est ' + String(now.getUTCHours()).padStart(2, '0') + ' h ' + String(now.getUTCMinutes()).padStart(2, '0') + ' à Dakar (aujourd\'hui = ' + now.toISOString().slice(0, 10) + ' ; hier = ' + new Date(now.getTime() - 864e5).toISOString().slice(0, 10) + ', ' + aiDay(now.getTime() - 864e5) + ').\n' +
    'Tâches qui attendent déjà son « oui » : ' + tl + '.' + (hist ? '\n\nDISCUSSION RÉCENTE (chaque ligne porte sa date entre crochets ; « date inconnue » = écrite avant le 17/12/2026, parfois plusieurs jours avant) :\n' + hist : '') +
    '\n\nVENTES ET FACTURES DÉJÀ FAITES (17/12/2026 : deux ventes du vendredi 11/12 prises pour des ventes du jour, avec la proposition de les annuler) : une vente annoncée dans le NOUVEAU MESSAGE est une NOUVELLE vente (faire_vente), même si ce client a déjà des factures ; « je rectifie » corrige son message d\'avant, pas une facture enregistrée. Ne propose jamais de modifier, d\'annuler ou de changer la date d\'une facture, d\'une dépense ou d\'un paiement déjà enregistrés, sauf s\'il nomme cette pièce ou demande clairement de la corriger. Une facture d\'un autre jour n\'est jamais une « vente du jour » : regarde sa date (day) avant d\'en parler, et dis toujours la date des pièces que tu cites.' + '\n\nNOUVEAU MESSAGE DE MANDIAYE' + (voice ? ' (message vocal, transcription automatique : elle peut contenir des erreurs)' + VOICE_NOTE + '' : '') + ' : ' + txt;
  /* Le gros texte qui ne change pas (consignes + guide) est mis de côté chez Claude (cache) : il coûte dix fois moins à chaque message. */
  const [GUIDE, MEM, TT, LQ] = await Promise.all([bossGuide(env).catch(() => ''), aiConv(env, '_memoire'), aiTasks(env).catch(() => ({ l: {} })), aiConv(env, '_lecons_equipe').catch(() => ({}))]);
  const last = Object.values(TT.l || {}).sort((a, b) => b.id - a.id).slice(0, 15).map(t => '[' + t.id + '] ' + ({ attente: 'attend', faite: 'faite', annulee: 'annulée' }[t.status] || t.status) + ' · ' + aiTaskName(t) + ' — ' + String(t.preview || '').replace(/\s+/g, ' ').slice(0, 140)).join('\n');
  const sysA = [{ type: 'text', text: (who ? teamSys(who) : '') + sys + (GUIDE ? '\n\nGUIDE COMPLET DU LOGICIEL (écrit pour les développeurs, mis à jour à chaque version) :\n' + GUIDE.slice(0, 60000) : ''), cache_control: { type: 'ephemeral' } },
    { type: 'text', text: 'TA MÉMOIRE (ce que tu as appris, à respecter) :\n' + ((MEM.l || []).map(x => '- ' + x.x).join('\n') || '(vide pour le moment)') + ((LQ.l || []).length ? '\n\nCE QUE TU AS APPRIS DE MANDIAYE ET DE L\'ÉQUIPE (leurs habitudes, à suivre) :\n' + LQ.l.map(x => '- ' + x).join('\n') : '') + '\n\nDERNIÈRES TÂCHES :\n' + ((who && !who.read ? '' : last) || '(aucune)') }];
  const TOOLS = who ? BOSS_TOOLS.concat(TEAM_TOOLS).filter(t => who.tools.indexOf(t.name) >= 0) : BOSS_TOOLS;
  return aiClean(String(await aiLoop(env, sysA, who ? user.replace('NOUVEAU MESSAGE DE MANDIAYE', 'NOUVEAU MESSAGE DE ' + who.name.toUpperCase()).replace('Tâches qui attendent déjà son « oui »', 'Ce qui attend son « oui »') : user, TOOLS, who ? async (n, i) => { const o = await run(n, i); if (o && (o.erreur || o.refus)) who.err = true; return o; } : run, 8, dry && Array.isArray(dry) ? dry : null, true) || '').replace(/\*\*/g, '')).slice(0, 3500);
}
async function aiBossTalk(env, T, wait, focus, txt) {
  const tl = wait.slice(0, 12).map(t => '[' + t.id + '] ' + aiTaskName(t) + ' — ' + String(t.preview || '').replace(/\s+/g, ' ').slice(0, 160)).join('\n') || '(aucune)';
  const hist = (T.chat || []).slice(0, -1).map(x => chatWhen(x) + (x.r === 'M' ? 'Mandiaye : ' : 'Assistant : ') + x.text).join('\n');
  return aiTool(env, 'Tu t\'appelles '+AI_NAME+' : tu es l\'assistant de Mandiaye MBOW, gérant de Saloum Automobile (Dakar). Il te parle naturellement sur WhatsApp, comme à un collègue. Tu comprends ce qu\'il veut :\n' +
    'valider = il dit d\'envoyer, de faire, que c\'est bon (« oui envoie-lui », « c\'est bon pour FREY », « vas-y ») ; annuler = laisser tomber ; corriger = il demande un changement (mets-le dans correction) ; liste = il demande ce qui attend ; ' +
    'ecrire_fournisseur = il te dicte un message à faire passer à quelqu\'un (« dis à X que… », « écris à FREY : … ») ; nouvelle_demande = il te transmet un message de client ou de fournisseur, ou te demande de préparer un devis ou une commande ; ' +
    'donnees = il pose une question ou donne un ordre sur l\'entreprise : un client (ce qu\'il doit, son relevé, son véhicule, lui envoyer son relevé ou un rappel, mettre ses rappels en pause ou les reprendre), une facture, une pièce ou le stock, les ventes ou l\'argent du jour, les créances, les rendez-vous, les réparations ; aussi quand il donne seulement un nom de client, une plaque ou un numéro, ou qu\'il répond à une question que tu lui as posée ; parler = salut, merci, autre.\n' +
    'valider, annuler et corriger ne concernent QUE les tâches en attente ci-dessous : « envoie le relevé à Diawara » n\'est pas valider, c\'est donnees.\n' +
    'Les TÂCHES EN ATTENTE sont préparées par toi et attendent son accord. sur=true seulement si c\'est clair (il nomme le client ou le fournisseur, ou la discussion ne laisse aucun doute). En cas de doute, sur=false. ' +
    'Pour parler : réponds comme un bon collègue, respectueux et chaleureux, court et utile, dans la langue où il t\'écrit (français, wolof, ou mélange), sans inventer de chiffres ni d\'informations : tu ne connais que les tâches ci-dessous. C\'est un échange interne à l\'équipe : tu peux, de temps en temps et sans excès, une courte bénédiction (« Que Dieu facilite », « Inch\'Allah »).',
    [{ type: 'text', text: 'TÂCHES EN ATTENTE :\n' + tl + (focus ? '\nDernière tâche que je lui ai montrée : [' + focus.id + ']' : '') + (hist ? '\n\nDISCUSSION RÉCENTE :\n' + hist : '') + '\n\nNOUVEAU MESSAGE DE MANDIAYE : ' + txt }], AI_BOSSI, 700, true);
}
async function aiBossIn(env, m, phoneId, C) {
  let T = await aiTasks(env); const prevIn = T.bossIn || 0; T.bossIn = Date.now(); T.phoneId = phoneId;
  T.seen = T.seen || []; if (T.seen.indexOf(m.id) >= 0) return; T.seen = T.seen.concat([m.id]).slice(-40);
  const box = T.mbox || []; T.mbox = [];
  await aiSave(env, '_taches', T);
  for (const x of box) { try { await aiFwd(env, phoneId, C.boss, x); } catch (e) {} } /* messages de l'équipe gardés pendant que sa fenêtre WhatsApp était fermée */
  try { if (await autoFromBoss(env, m, phoneId, C.boss)) return; } catch (e) {} /* « Répondre » à un client recopié pendant que l'assistant était à l'arrêt */
  const voice = m.type === 'audio'; let BM = null;
  if (m.media) BM = await aiMedia(env, m).catch(() => null);
  if (voice && (!BM || !BM.heard)) { await aiSend(env, phoneId, C.boss, 'Je n\'ai pas pu comprendre ce vocal. Pouvez-vous l\'écrire, ou parler plus près du téléphone ?'); return; } /* plus de « 🎤 J'ai compris : … » écrit avant la réponse : vocal pour vocal (16/12/2026) */
  /* Un reçu (photo ou PDF) envoyé sur WhatsApp : l'assistant le lit et prépare la dépense ; elle s'enregistre après son « oui ». Sinon (photo de client, devis…), comme avant. */
  if (!voice && BM && (BM.kind === 'photo' || BM.kind === 'pdf') && !/devis|client|fournisseur|proforma|commande/i.test(String(m.text || ''))) {
    const R = await recuRead(env, BM.blocks[0], await recuCats(env));
    if (R && R.lisible && Math.round(+R.montant || 0) > 0) {
      let file = null; try { file = await recuKeep(env, BM.blocks[0].source.data, BM.blocks[0].source.media_type); } catch (e) {}
      const RT = await recuTask(env, R, file, null, '', Object.values(T.l || {}).filter(x => x.status === 'attente' && x.kind === 'depense').map(x => x.payload || {}));
      if (RT && RT.dup) { await aiSave(env, '_taches', T); await aiSend(env, phoneId, C.boss, RT.dup); return; }
      if (RT) { await aiSave(env, '_taches', T); await aiTaskNew(env, C, RT); return; }
    }
  }
  /* Messages courts de Mandiaye, seulement côté pièces automobiles et seulement quand l'assistant est à l'arrêt (demande du propriétaire, 13/12/2026) :
     « vente … », « payé … », « rdv … », « dépense … » enregistrés tout de suite ; un doute (⚠️) attend son « oui » ; pas compris → l'assistant comme avant. */
  if (!voice && !m.media) {
    const t0 = String(m.text || '').trim(), pk = T.bref && Date.now() - (+T.bref.at || 0) < 30 * 60e3 ? T.bref : null, pn = pk ? /^\s*(\d{1,2})\s*$/.exec(t0) : null;
    if ((pn && +pn[1] <= pk.list.length) || (BREF_RX.boss.test(t0) && await aiDown(env).catch(() => false))) {
      const force = pn ? (+pn[1] === 0 ? { none: true } : pk.list[+pn[1] - 1]) : null, src = pn ? pk.txt : t0; T.bref = null;
      let R = null; try { R = await agroCmd(env, C, null, phoneId, src, force, 'boss'); } catch (e) { R = { said: 'Pas enregistré (' + String(e && e.message || e).slice(0, 80) + ').' }; }
      if (!(R && R.pass)) {
        if (R && R.ask) { T.bref = R.pick; await aiSave(env, '_taches', T); await aiSend(env, phoneId, C.boss, R.ask); return; }
        const X = R && R.T;
        if (X && (X.erreur || X.impossible || X.fait)) { await aiSave(env, '_taches', T); await aiSend(env, phoneId, C.boss, X.fait ? 'Fait : ' + X.fait : '❌ ' + (X.erreur || X.impossible) + '\n\n' + BREF_HELP.boss); return; }
        if (X && X.kind) {
          await aiSave(env, '_taches', T);
          if (/⚠️/.test(X.preview || '')) { await aiTaskNew(env, C, X); return; } /* doublon possible ou prix trop bas : la fiche attend son « oui » */
          let r = ''; try { r = await aiTaskDo(env, C, T, X); } catch (e) { r = 'Pas enregistré (' + String(e && e.message || e).slice(0, 80) + ').'; }
          const det = X.kind === 'vente' ? '\n' + linesTxt(X.payload.items) + (X.payload.disc ? '\nRemise : - ' + fmtF(X.payload.disc) + ' F' : '') + '\nTotal : ' + fmtF(X.payload.ttc) + ' F' + (/^Fait/.test(r) ? '\nPour l\'annuler : Ventes › Toutes les ventes, touchez-la, puis « Annuler la vente ».' : '') : '';
          await aiSend(env, phoneId, C.boss, r + det); return;
        }
        await aiSave(env, '_taches', T); await aiSend(env, phoneId, C.boss, (R && R.said) || BREF_HELP.boss); return;
      }
    }
  }
  const txt = String(voice ? BM.heard + (BM.alt ? HEAR_NOTE(BM.alt) : '') : m.text || '').trim(), wait = Object.values(T.l).filter(x => x.status === 'attente').sort((a, b) => a.id - b.id);
  /* La dernière tâche montrée après son message précédent : c'est d'elle qu'il parle s'il dit juste « oui ». */
  const fresh = wait.filter(t => (t.shownAt || 0) > prevIn), focus = T.focus && T.l[T.focus] && T.l[T.focus].status === 'attente' && (T.focusAt || 0) > prevIn && fresh.every(t => t.id === T.focus) ? T.l[T.focus] : null;
  /* « oui » tout seul, avec plusieurs tâches en attente : c'est la dernière montrée depuis son message d'avant, ou la dernière préparée il y a moins de 20 minutes
     (07/12/2026 : son « oui » pour créer MADIOR répondait « Lequel ? »). */
  const recent = wait.filter(t => (t.shownAt || 0) > Date.now() - 20 * 60e3).sort((a, b) => (b.shownAt || 0) - (a.shownAt || 0));
  const lastOne = fresh.length === 1 ? fresh[0] : (!fresh.length && recent.length && (!recent[1] || (recent[0].shownAt || 0) - (recent[1].shownAt || 0) > 60e3) ? recent[0] : null);
  const pick = id => id ? T.l[id] : (wait.length === 1 ? wait[0] : (focus || lastOne));
  const which = verb => 'Lequel voulez-vous que j\'' + verb + ' ?\n' + wait.slice(0, 8).map(t => '• n° ' + t.id + ' · ' + aiTaskName(t)).join('\n') + (wait.length > 8 ? '\n… et ' + (wait.length - 8) + ' autres' : '') + '\nRépondez « ' + (verb === 'annule' ? 'non' : 'oui') + ' » et le numéro (plusieurs : « ' + (verb === 'annule' ? 'non' : 'oui') + ' 25, 36 »).';
  T.chat = (T.chat || []).concat([{ r: 'M', text: (voice ? '[vocal] ' : '') + txt.slice(0, 700) }]).slice(-40);
  let ans = '', mm, list = false, I = null, fiches = [];
  const ytxt = voice ? String(BM.heard || '').replace(/[«»"]/g, '').trim() : txt; /* un vocal qui ne dit que « oui / waaw » vaut un « oui » */
  /* Plusieurs numéros d'un coup (07/12/2026 : Mandiaye a dû annuler 40 tâches une par une) : « non 14, 15, 16 », « Non 10 ⏎ Non 11 », « Non14 », « oui 57 et 58 »,
     et « annuler tout » pour vider la liste. */
  const LNS = ytxt.split(/\n+/).map(x => x.trim().replace(/[.!]+$/, '')).filter(Boolean), RXM = /^(non|no|annule|annuler|annulez|oui|ok|waaw|valide)\s*((?:\d+\s*(?:,|;|et|&|-|\s)\s*)*\d+)$/i;
  const MM = LNS.length && LNS.every(x => RXM.test(x)) ? LNS.map(x => { const q = x.match(RXM); return { yes: /^(oui|ok|waaw|valide)/i.test(q[1]), ids: q[2].match(/\d+/g) }; }) : null;
  const ALLNO = /^(annule[rz]?|non|supprime[rz]?|efface[rz]?)\s+(tout|toutes|tous)\b|^tout\s+annuler\b|^(non|annule[rz]?)\s+(à|a)\s+tout\b/i.test(ytxt) && ytxt.length < 60;
  if (ALLNO) {
    const ids = wait.map(t => { t.status = 'annulee'; t.done = Date.now(); t.how = 'refusee'; return t.id; });
    ans = ids.length ? 'C\'est fait : ' + ids.length + ' tâche' + (ids.length > 1 ? 's annulées' : ' annulée') + ' (n° ' + ids.join(', ') + '). Rien n\'a été envoyé. Plus rien n\'attend votre accord.' : 'Rien n\'attend votre accord.';
  } else if (MM && MM.reduce((n, x) => n + x.ids.length, 0) > 1) {
    const out = [];
    for (const g of MM) for (const id of g.ids) {
      const t = T.l[id];
      if (!t) { out.push('n° ' + id + ' : introuvable'); continue; }
      if (t.status !== 'attente') { out.push('n° ' + id + ' : déjà ' + (t.status === 'faite' ? 'faite' : 'annulée')); continue; }
      if (!g.yes) { t.status = 'annulee'; t.done = Date.now(); t.how = 'refusee'; out.push('n° ' + id + ' : annulée'); continue; }
      let r = ''; try { r = await aiTaskDo(env, C, T, t); } catch (e) { r = 'pas fait (' + String(e && e.message || e).slice(0, 80) + ')'; }
      if (/^Envoyé|^Fait|^Enregistré/.test(r)) { t.status = 'faite'; t.done = Date.now(); t.how = t.fixN ? 'corrigee' : 'telle'; }
      out.push('n° ' + id + ' : ' + String(r).slice(0, 160));
    }
    ans = out.join('\n');
  } else if ((mm = ytxt.match(/^(ok|oui|d'accord|daccord|signe|valide|go|vas-y|vas y|envoie|envoie-le|envoie le|waaw|waw)\s*(\d+)?[\s!.]*$/i))) {
    const t = pick(mm[2]);
    if (!t) ans = wait.length ? which('envoie') : 'Rien n\'attend votre accord pour le moment.';
    else if (t.status !== 'attente') ans = 'La tâche ' + t.id + ' est déjà ' + (t.status === 'faite' ? 'faite' : 'annulée') + '.';
    else { ans = await aiTaskDo(env, C, T, t); if (/^Envoyé|^Fait|^Enregistré/.test(ans)) { t.status = 'faite'; t.done = Date.now(); t.how = t.fixN ? 'corrigee' : 'telle'; } }
  } else if ((mm = ytxt.match(/^(non|no|annule|annuler|stop|laisse tomber|deedeet|dedet)\s*(\d+)?[\s!.]*$/i))) {
    const t = pick(mm[2]);
    if (t && t.status !== 'attente') ans = 'La tâche ' + t.id + ' est déjà ' + (t.status === 'faite' ? 'faite' : 'annulée') + '.';
    else if (!t) ans = wait.length ? which('annule') : 'Rien n\'attend votre accord.'; else { t.status = 'annulee'; t.done = Date.now(); t.how = 'refusee'; ans = 'Tâche ' + t.id + ' annulée. Rien n\'a été envoyé.'; }
  } else if (!voice && (mm = txt.match(/^(\d+)\s*[:\-–,.]?\s+([\s\S]{2,})$/)) && T.l[mm[1]] && T.l[mm[1]].status === 'attente') {
    const t = T.l[mm[1]];
    try { await aiTaskFix(env, C, T, t, mm[2]); t.fixN = (t.fixN || 0) + 1; t.fixTxt = (t.fixTxt || []).concat([String(mm[2]).slice(0, 200)]).slice(-5); ans = 'Corrigé. Voici la nouvelle version :\n\n' + aiTaskText(t); } catch (e) { ans = 'Je n\'ai pas pu appliquer la correction. Réessayez en quelques mots, ou envoyez le message vous-même.'; }
  } else if (/^(commande|commander|a commander|à commander|stock)\b/i.test(txt) && txt.length < 40) {
    if (!voice) await aiSend(env, phoneId, C.boss, 'Je calcule ce qu\'il faut commander…');
    try { const k = await aiOrderTasks(env, C, true); T = await aiTasks(env); ans = k ? '' : 'Rien à commander pour le moment : le stock suit les ventes.'; } catch (e) { ans = 'Je n\'ai pas pu calculer les commandes. Réessayez plus tard.'; }
  } else if ((mm = txt.match(/^(?:écris|ecris|écrire|ecrire|écrivez|dis|dites|réponds|reponds|répondez|demande|demandez)\s+(?:à|a|au|aux)\s+([^:,\n]{2,40}?)\s*[:,\n]\s*([\s\S]{3,})$/i))) {
    try { ans = await aiWriteTo(env, C, mm[1], mm[2]); T = await aiTasks(env); } catch (e) { ans = 'Je n\'ai pas pu préparer ce message. Réessayez dans un instant.'; }
  } else if (!(m.media && !voice) && (I = wait.length ? await aiBossTalk(Object.assign({}, env, { FAST: true }), T, wait, focus, txt).catch(() => null) : { action: 'donnees' }) && (I.action !== 'nouvelle_demande' || (txt.length < 160 && !/\n.*\n/.test(txt)))) {
    if (I.action === 'nouvelle_demande') I.action = 'donnees'; /* un ordre court (« devis pour X », « relance Dansokh ») : l'agent s'en occupe */
    const named = I.tache && T.l[I.tache] && T.l[I.tache].status === 'attente' ? T.l[I.tache] : null;
    const t = (named && I.sur) ? named : wait.length === 1 ? wait[0] : (focus && (!named || named === focus) ? focus : null);
    /* Question ou ordre sur l'entreprise (ou simple discussion) : l'assistant cherche dans les vraies données et agit.
       Un « envoie… » alors que rien n'attend son accord est un ordre nouveau, pas une validation. */
    const hello = /^(bonjour|bonsoir|salut|salam|assalam|nanga def|na nga def|jamm|jàmm)/i.test(txt) && txt.length < 40;
    /* Demande du propriétaire (06/12/2026) : l'assistant répondait trop souvent « je ne trouve pas ». Tout ordre ou question passe par l'agent,
       qui cherche dans les vraies données ; seuls oui / non / corriger une tâche qui attend restent directs. */
    const agent = I.action === 'donnees' || I.action === 'ecrire_fournisseur' || ((I.action === 'valider' || I.action === 'corriger' || I.action === 'annuler') && !wait.length) || (I.action === 'parler' && !hello);
    if (agent) {
      await aiSave(env, '_taches', T); const seq0 = T.seq || 0; let said = '';
      try { said = await aiBossAgent(env, C, txt, wait, voice, T.chat); } catch (e) { said = ''; try { await waNote(env, { k: 'ai-erreur', to: C.boss, text: 'agent : ' + String(e && e.message || e).slice(0, 250), t: Math.floor(Date.now() / 1000) }); } catch (x) {} }
      T = await aiTasks(env);
      /* S'il n'a pas pu chercher, il le dit : jamais une réponse écrite sans les données. */
      const fresh = Object.values(T.l).filter(t => t.id > seq0 && t.status === 'attente' && !t.shown);
      if (fresh.length) said = ficheAsk(said);
      else if (!said) said = 'Je n\'ai pas réussi à chercher dans le logiciel pour le moment. Redites-le-moi dans un instant, s\'il vous plaît.';
      if (said) await aiReply(env, phoneId, C.boss, said, voice && BM ? BM.lang : null); T.chat = (T.chat || []).concat([{ r: 'A', text: (said || 'Fiche préparée : ' + fresh.map(t => t.title || '').join(', ')).slice(0, 700) }]).slice(-40);
      /* Ce qu'il vient de faire préparer lui est montré juste après la réponse : un « oui » suffit pour l'envoyer. */
      for (const t of Object.values(T.l).sort((a, b) => a.id - b.id)) { if (t.id > seq0 && t.status === 'attente' && !t.shown && await aiSend(env, phoneId, C.boss, aiTaskText(t))) { t.shown = true; t.later = false; T.focus = t.id; T.focusAt = t.shownAt = Date.now(); } }
    } else if (I.action === 'valider') {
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
    } else if (I.action === 'liste') { list = wait.length <= 3; T.focus = 0; ans = wait.length ? (wait.length > 1 ? wait.length + ' choses attendent' : 'Une chose attend') + ' votre accord :' + (wait.length > 3 ? '\n' + wait.map(t => '• n° ' + t.id + ' · ' + aiTaskName(t)).join('\n') + '\n\nPour voir une fiche : son numéro. Pour en annuler plusieurs : « non 25, 36, 37 ». Pour tout annuler : « annuler tout ».' : '') : 'Rien n\'attend votre accord pour le moment.'; }
    else if (/^(bonjour|bonsoir|salut|salam|assalam|nanga def|na nga def|jamm|jàmm)/i.test(txt)) { list = true; T.focus = 0; ans = String(I.reponse || 'Bonjour Mandiaye.').slice(0, 300) + (wait.length ? '\n\n' + (wait.length > 1 ? wait.length + ' choses attendent' : 'Une chose attend') + ' votre accord :' : '\n\nRien n\'attend votre accord pour le moment.'); }
    else ans = String(I.reponse || 'Je vous écoute, Mandiaye.').slice(0, 1500);
  } else if ((txt.length > 25 || m.media || (I && I.action === 'nouvelle_demande')) && !/^(bonjour|bonsoir|salut|salam|merci|ok)\b[\s!.,]*$/i.test(txt)) {
    /* Mandiaye transmet un message de client (ou une photo) : l'assistant comprend et prépare la tâche. */
    try {
      if (!voice) await aiSend(env, phoneId, C.boss, 'Bien reçu, je regarde.'); /* pas de texte autour d'un vocal (16/12/2026) */
      const img = BM && BM.blocks.length ? BM.blocks[0] : null, what = txt || (BM && BM.kind === 'pdf' ? '(document PDF' + (m.file ? ' ' + m.file : '') + ')' : '(photo)');
      const G = await aiTool(env, 'Tu dis seulement de quel genre est ce message, ce document ou cette photo transmis par Mandiaye, gérant d\'un garage BMW à Dakar.', [].concat(img ? [img] : [], [{ type: 'text', text: what }]), { name: 'genre', description: 'Le genre du message.', input_schema: { type: 'object', properties: { genre: { type: 'string', enum: ['devis', 'fournisseur', 'document', 'autre'], description: 'devis = un client demande des pièces ou travaux et leur prix ; fournisseur = un fournisseur local parle de prix en F CFA, livraison, facture ou disponibilité ; document = facture ou proforma étrangère (dollars, yuans, euros), catalogue, connaissement, papier de douane, contrat, lettre, message en langue étrangère, tout document à expliquer ; autre' } }, required: ['genre'] } }, 200, true);
      let id = null;
      if (G.genre === 'fournisseur') id = await aiSupplierTask(env, C, txt, img); else if (G.genre === 'devis') id = await aiDevisTask(env, C, txt, img, null);
      T = await aiTasks(env);
      if (id) ans = '';
      else if (G.genre === 'document' || img) {
        const E = await aiTool(env, 'Tu expliques à Mandiaye MBOW, gérant de Saloum Automobile (pièces BMW, Dakar), ce document ou ce message, en français très simple (il ne lit pas l\'anglais). Donne : de quoi il s\'agit, qui l\'envoie, les chiffres importants EXACTS (montants avec la devise, quantités, références, dates, délais), ce qu\'il faut payer ou faire et avant quand, et ce qui est louche ou à vérifier (changement de compte bancaire, montant qui ne correspond pas). N\'invente rien ; ce qui est illisible, dis-le. Pas de longues phrases.', [].concat(img ? [img] : [], [{ type: 'text', text: what }]), { name: 'expliquer', description: 'Explication pour Mandiaye.', input_schema: { type: 'object', properties: { explication: { type: 'string' } }, required: ['explication'] } }, 2500);
        ans = '📄 ' + String(E.explication || '').slice(0, 3500) + '\n\nPour répondre à un fournisseur, écrivez par exemple : « écris à FREY : … ».';
      } else { const s0 = T.seq || 0; let said = ''; try { said = await aiBossAgent(env, C, txt, wait, voice, T.chat); } catch (e) {} T = await aiTasks(env);
        fiches = Object.values(T.l || {}).filter(t => t.id > s0 && t.status === 'attente' && !t.shown).sort((a, b) => a.id - b.id);
        ans = fiches.length ? ficheAsk(said) : said || 'Dites-moi en quelques mots ce que vous voulez que je fasse, je m\'en occupe.'; }
    } catch (e) { ans = 'Je n\'ai pas pu lire ce message. Réessayez, ou écrivez la demande en quelques mots.'; }
  } else {
    list = true;
    ans = wait.length ? 'Bonjour Mandiaye. ' + (wait.length > 1 ? wait.length + ' tâches attendent' : 'Une tâche attend') + ' votre accord :' : 'Bonjour Mandiaye. Aucune tâche n\'attend votre accord pour le moment.';
  }
  if (ans) T.chat = (T.chat || []).concat([{ r: 'A', text: ans.slice(0, 700) }]).slice(-40);
  await aiSave(env, '_taches', T);
  if (ans) await aiReply(env, phoneId, C.boss, ans, voice && BM ? BM.lang : null);
  if (fiches.length) { for (const t of fiches) { if (await aiSend(env, phoneId, C.boss, aiTaskText(t))) { t.shown = true; t.later = false; T.focus = t.id; T.focusAt = t.shownAt = Date.now(); } } await aiSave(env, '_taches', T); }
  if (list) for (const t of wait.slice(0, 5)) { if (t.status === 'attente') await aiSend(env, phoneId, C.boss, aiTaskText(t)); }
  if (wait.length) { wait.forEach(t => { t.shown = true; t.later = false; }); await aiSave(env, '_taches', T); }
}
/* Toutes les 5 minutes : relance douce. 30 minutes sans réponse → Abdoulaye est prévenu et le client est rassuré ; à l'ouverture → les demandes de la nuit partent à Mandiaye. */
/* ===== Vérification automatique de l'assistant (demande du propriétaire, 06/12/2026) =====
   Toutes les 4 heures, de 8 h à 21 h : le relais pose lui-même une question test à l'assistant (tri des messages + une vraie recherche dans le logiciel)
   et vérifie la clé de la voix. Si quelque chose ne marche pas, les propriétaires et Cheikh sont prévenus tout de suite (notification + WhatsApp),
   une seule fois par panne ; quand ça remarche, ils reçoivent « réparé ». Rien n'est écrit dans les données. */
const HEALTH_TO = '221777281699';
/* L'assistant est-il à l'arrêt ? (demande du propriétaire, 13/12/2026 : les messages courts des 4 responsables « marchent seulement si l'assistant est à l'arrêt »).
   Oui si la dernière vérification (aiHealth) a trouvé Claude en panne (la voix seule ne compte pas), sinon un tout petit essai avec Haiku, gardé 10 minutes. */
/* Test d'un mot : Claude répond-il ? (Haiku, 1 jeton) ; '' = oui, sinon la raison (ex. « claude 400 Your credit balance is too low »). */
async function aiProbe(env) {
  try { const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': env.ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model: AI_LOW, max_tokens: 1, messages: [{ role: 'user', content: 'ok' }] }) });
    if (r.ok) return ''; const j = await r.json().catch(() => ({})); return 'claude ' + r.status + ' ' + String((j.error && j.error.message) || '').slice(0, 160); }
  catch (e) { return 'claude ne répond pas'; }
}
async function aiDown(env) {
  if (!env.ANTHROPIC_KEY) return true;
  const K = await aiConv(env, '_sante');
  if ((K.bad || []).some(x => !/^la voix/.test(String(x)))) return true;
  if (K.probe && Date.now() - (+K.probe.at || 0) < 600e3) return !K.probe.ok;
  let ok = false;
  try { const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': env.ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model: AI_LOW, max_tokens: 1, messages: [{ role: 'user', content: 'ok' }] }) }); ok = r.ok; } catch (e) { ok = false; }
  const K2 = await aiConv(env, '_sante'); K2.probe = { at: Date.now(), ok }; await aiSave(env, '_sante', K2); return !ok;
}
async function aiHealth(env, force) {
  if (!env.ANTHROPIC_KEY) return { skip: 'pas de clé Claude' };
  const K = await aiConv(env, '_sante'), now = Date.now(), h = new Date(now).getUTCHours();
  /* En panne (ex. plus de crédit Claude) : vérifié toutes les 10 minutes, à toute heure, pour prévenir « remarche » dès que le crédit est acheté (demande du propriétaire, 12/12/2026). */
  if (!force && (K.bad ? now - (+K.at || 0) < 600e3 : ((h < 8 || h > 21) || now - (+K.at || 0) < 4 * 3600e3))) return { skip: 'pas encore l\'heure' };
  K.at = now; const bad = [], day = new Date(now).toISOString().slice(0, 10);
  /* Moins de crédit (décision du propriétaire, 17/12/2026 : « oui on fait ça ») : à chaque vérification, seulement un test d'un mot (Haiku, 1 jeton, presque gratuit) ;
     le test complet (tri des messages + vraie recherche avec le guide, environ 0,09 $) une seule fois par jour, à la première vérification du matin,
     et quand Claude répond de nouveau après une panne (au plus une fois par heure). Avant : le test complet 4 fois par jour, et toutes les 10 minutes en panne. */
  const pe = await aiProbe(env);
  if (pe) bad.push(pe);
  else {
    if ((force || K.full !== day || (K.fullBad || []).length) && (force || now - (+K.fullTry || 0) >= 3600e3)) {
      K.fullTry = now; const fb = [];
      try { const I = await aiBossTalk(env, { chat: [] }, [], null, 'Qu\'est-ce que tu peux faire ?'); if (!I || !I.action) fb.push('le tri des messages ne répond pas'); }
      catch (e) { fb.push('le tri des messages : ' + String(e && e.message || e).slice(0, 160)); }
      try { const C = await aiConf(), r = await aiBossAgent(env, C, 'Combien de rendez-vous sont prévus aujourd\'hui ? Réponds en une phrase.', [], false, [{ r: 'M', text: '' }], []); if (!String(r || '').trim()) fb.push('l\'assistant ne cherche plus dans le logiciel'); }
      catch (e) { fb.push('la recherche dans le logiciel : ' + String(e && e.message || e).slice(0, 160)); }
      K.fullBad = fb.length ? fb : null; if (!fb.length) K.full = day;
    }
    (K.fullBad || []).forEach(x => bad.push(x));
  }
  if (env.ELEVEN_KEY) { try { const r = await fetch(EL + '/models', { headers: { 'xi-api-key': env.ELEVEN_KEY } }); if (!r.ok) bad.push('la voix (ElevenLabs) refuse la clé : ' + r.status); } catch (e) { bad.push('la voix (ElevenLabs) ne répond pas'); } }
  /* Crédit de la voix : prévenir à temps quand il reste moins de 20 % (une fois par période). */
  let cr = await elCredit(env);
  /* Sans le droit « Utilisateur » sur la clé : estimation par le compteur du relais (ELEVEN_LIMIT = crédits du mois de la formule, 10 000 en gratuit). */
  if ((!cr || !cr.lim) && env.ELEVEN_KEY) { const V = await aiConv(env, '_voixCompte'), lim = +V.lim || +env.ELEVEN_LIMIT || 10000, m = new Date().toISOString().slice(0, 7), used = V.m === m ? (+V.used || 0) : 0; cr = { lim, used, left: Math.max(0, lim - used), reset: m, estime: true }; }
  if (cr && cr.lim) { K.voix = cr; const per = String(cr.reset || ''); if (cr.left < cr.lim * 0.2 && K.voixWarn !== per) { K.voixWarn = per; const msg = 'La voix de l\'assistant (ElevenLabs) arrive au bout : il reste ' + fmtF(cr.left) + ' caractères sur ' + fmtF(cr.lim) + '. Ensuite il répondra seulement par écrit. Pensez à prendre une formule plus grande.'; try { await aiBoss(env, { boss: true, ro: true }, '🔊 Crédit de la voix bientôt fini', msg); } catch (e) {} try { const tk = await saToken(env), pid = String(waConf(await fsGet('settings/options', tk)).phoneId || env.WA_PHONE_ID || '').replace(/\D/g, ''); if (pid) await aiSend(env, pid, HEALTH_TO, '🔊 ' + msg); } catch (e) {} } }
  const was = !!K.bad; K.bad = bad.length ? bad : null; K.last = { at: now, ok: !bad.length, bad };
  await aiSave(env, '_sante', K);
  if (bad.length && !was || !bad.length && was) {
    const title = bad.length ? '⚠️ L\'assistant WhatsApp a un problème' : '✅ L\'assistant WhatsApp remarche',
      body = bad.length ? 'Vérification automatique : ' + bad.join(' ; ') + '. Claude doit regarder.' : 'La vérification automatique est de nouveau bonne.';
    try { await aiBoss(env, { boss: true, ro: true }, title, body); } catch (e) {}
    try { const tok = await saToken(env), pid = String(waConf(await fsGet('settings/options', tok)).phoneId || env.WA_PHONE_ID || '').replace(/\D/g, ''); if (pid) await aiSend(env, pid, HEALTH_TO, title + '\n' + body); } catch (e) {}
    try { await waNote(env, { k: 'ai-sante', text: title + ' — ' + body, t: Math.floor(now / 1000) }); } catch (e) {}
  }
  return K.last;
}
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
  try { await aiRdvSoon(env, C); } catch (e) {}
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
      const dayK = new Date(now).toISOString().slice(0, 10); if (c.day === dayK && (c.count || 0) >= AI_DAY_MAX - 1) continue; /* la dernière réponse du jour est gardée pour une vraie réponse détaillée */
      try {
        const [D, EX] = await Promise.all([aiData(env, k), aiLearn(env)]), st = { open: true, next: aiNextOpen(C), waiting: true };
        const res = await aiAsk(env, aiSystem(D, !!D.client, st, C, EX), 'Discussion récente :\n' + aiHist(c.msgs || []) + '\n\nSITUATION : la demande du client attend une réponse de l\'équipe depuis ' + Math.round((now - x.at) / 60e3) + ' minutes, et personne ne lui a encore répondu. Décide toi-même si c\'est le bon moment pour lui écrire un petit mot poli pour le faire patienter (sans répéter ce qui a déjà été dit, sans promettre de délai précis). Si ce n\'est pas utile ou si cela risque de le déranger, réponds {"send": false}. Sinon {"send": true, "reply": "…", "handoff": false}.');
        if (res.send && await aiSend(env, c.phoneId, k, res.reply)) { c.msgs = (c.msgs || []).concat([{ r: 'assistant', t: Date.now(), text: res.reply }]).slice(-40); if (c.day !== dayK) { c.day = dayK; c.count = 0; } c.count = (c.count || 0) + 1; await aiSave(env, k, c); }
      } catch (e) {}
    }
  }
  P.l = L; await aiSave(env, '_attente', P);
}

/* ---- Tickets Wi-Fi Ngayen Daour vendus depuis le logiciel (demande du propriétaire, 10/12/2026 : « vendre à partir du logiciel et héberger le tableau de bord
   chez Cloudflare, tickets.saloumuniversservices-groupe.com » ; choix : « moi et des personnes que je choisis », « le routeur vient chercher »).
   Le routeur MikroTik est derrière Starlink : on ne peut pas y entrer depuis Internet. C'est lui qui vient ici :
   - toutes les 30 secondes, script `su-wifi-pull` : GET /wf/pull?k=… → une ligne par ticket à créer « id;nom;motdepasse;forfait;commentaire »,
     puis GET /wf/ack?k=…&id=…&ok=1 après l'avoir créé dans User Manager (comme l'application Wi-Fi Natif : nom et mot de passe de 6 chiffres,
     shared-users=1, commentaire « STOCK | <prix> FCFA | CLIENT: <nom> ») ;
   - toutes les 5 minutes, script `su-wifi-state` : POST /wf/state?k=… → forfaits (P;nom;prix;validité), clients en ligne (A;ticket;mac;durée),
     nombre de tickets (N;…), routeur (R;en marche depuis;processeur).
   `k` = secret WF_KEY du relais (Cloudflare), écrit aussi dans les scripts du routeur. Le responsable = variable WF_BOSS (son adresse de connexion).
   Le logiciel (connexion Firebase) : GET /wf/info, POST /wf/sell, POST /wf/sellers (responsable seulement). Chaque vente payée devient une entrée
   d'argent de « Mon espace privé › Wi-Fi Ngayen Daour » (`prive`, t = wifi, k = in), écrite ici. File et état : R2 ai/wifi.json. ---- */
/* Script su-wifi-data (toutes les 10 minutes) : toutes les données de la console pour la page Tickets Wi-Fi du logiciel ; il lit sa clé dans su-wifi-pull. */
const WF_DATA_RSC = "/system script remove [find name=\"su-wifi-data\"]\n/system scheduler remove [find name=\"su-wifi-data\"]\n/system script add name=su-wifi-data policy=read,write,policy,test source={\n:local s [/system script get su-wifi-pull source]\n:local i [:find $s \":local k \\\"\"]\n:local k [:pick $s ($i + 10) [:find $s \"\\\"\" ($i + 10)]]\n:local b (\"https://saloum-envoi.mbow72816.workers.dev/wf/state?k=\" . $k . \"&part=\")\n:global suWfN 1\n:global suWfT \"\"\n:local fl do={ :global suWfN; :global suWfT; :if (([:len $suWfT] > 3000) || ($1 = \"end\")) do={ :local u ($2 . $suWfN); :if ($1 = \"end\") do={ :set u ($u . \"&end=1\") }; :do { /tool fetch url=$u http-method=post http-header-field=\"Content-Type: text/plain\" http-data=$suWfT output=none } on-error={}; :set suWfN ($suWfN + 1); :set suWfT \"\" } }\n:local r [/system resource get]\n:set suWfT (\"X;\" . ($r->\"version\") . \";\" . ($r->\"board-name\") . \";\" . ($r->\"uptime\") . \";\" . ($r->\"cpu-load\") . \";\" . ($r->\"free-memory\") . \"\\n\")\n:foreach x in=[/user-manager user print as-value proplist=name,comment,disabled] do={ :set suWfT ($suWfT . \"U;\" . ($x->\"name\") . \";\" . ($x->\"disabled\") . \";\" . ($x->\"comment\") . \"\\n\"); $fl \"go\" $b }\n:foreach x in=[/user-manager user-profile print as-value proplist=user,profile,state,end-time] do={ :set suWfT ($suWfT . \"Q;\" . ($x->\"user\") . \";\" . ($x->\"profile\") . \";\" . ($x->\"state\") . \";\" . ($x->\"end-time\") . \"\\n\"); $fl \"go\" $b }\n:foreach x in=[/user-manager session print as-value proplist=user,started] do={ :set suWfT ($suWfT . \"S;\" . ($x->\"user\") . \";\" . ($x->\"started\") . \"\\n\"); $fl \"go\" $b }\n:foreach x in=[/system script find where (name~\"^ACC-\" || source~\"^#CLIENTARCH\")] do={ :set suWfT ($suWfT . \"C;\" . [/system script get $x name] . \";\" . [/system script get $x source] . \"\\n\"); $fl \"go\" $b }\n:foreach x in=[/ip hotspot ip-binding print as-value proplist=type,mac-address,address,comment] do={ :set suWfT ($suWfT . \"B;\" . ($x->\"type\") . \";\" . ($x->\"mac-address\") . \";\" . ($x->\"address\") . \";\" . ($x->\"comment\") . \"\\n\") }\n$fl \"end\" $b\n}\n/system scheduler add name=su-wifi-data interval=10m on-event=\"/system script run su-wifi-data\" policy=read,write,policy,test start-time=startup\n";
const WF_RSC = "# Tickets Wi-Fi : le routeur vient chercher les tickets vendus dans le logiciel (Gestion SU)\n/system script remove [find name~\"^su-wifi-\"]\n/system scheduler remove [find name~\"^su-wifi-\"]\n/system script add name=su-wifi-pull policy=read,write,policy,test source={\n:local k \"__K__\"\n:local b \"https://saloum-envoi.mbow72816.workers.dev/wf/\"\n:do {\n:local d ([/tool fetch url=($b.\"pull?k=\".$k) output=user as-value]->\"data\")\n:while ([:len $d] > 1) do={\n:local e [:find $d \"\\n\"]\n:if ([:typeof $e] = \"nil\") do={ :set e [:len $d] }\n:local l [:pick $d 0 $e]\n:set d [:pick $d ($e + 1) [:len $d]]\n:local f [:toarray \"\"]\n:while ([:len $l] > 0) do={ :local i [:find $l \";\"]; :if ([:typeof $i] = \"nil\") do={ :set f ($f, $l); :set l \"\" } else={ :set f ($f, [:pick $l 0 $i]); :set l [:pick $l ($i + 1) [:len $l]] } }\n:if ([:len $f] >= 5) do={\n:local ok 1\n:do { /user-manager user add name=($f->1) password=($f->2) shared-users=1 comment=($f->4); /user-manager user-profile add user=($f->1) profile=($f->3) } on-error={ :set ok 0 }\n/tool fetch url=($b.\"ack?k=\".$k.\"&id=\".($f->0).\"&ok=\".$ok) output=none\n}\n}\n} on-error={}\n}\n/system script add name=su-wifi-state policy=read,write,policy,test source={\n:local k \"__K__\"\n:local t \"\"\n:foreach p in=[/user-manager profile find] do={ :set t ($t.\"P;\".[/user-manager profile get $p name].\";\".[/user-manager profile get $p price].\";\".[/user-manager profile get $p validity].\"\\n\") }\n:foreach s in=[/ip hotspot active find] do={ :set t ($t.\"A;\".[/ip hotspot active get $s user].\";\".[/ip hotspot active get $s mac-address].\";\".[/ip hotspot active get $s uptime].\"\\n\") }\n:set t ($t.\"N;\".[:len [/user-manager user find]].\"\\n\")\n:set t ($t.\"R;\".[/system resource get uptime].\";\".[/system resource get cpu-load].\"\\n\")\n:do { /tool fetch url=(\"https://saloum-envoi.mbow72816.workers.dev/wf/state?k=\".$k) http-method=post http-header-field=\"Content-Type: text/plain\" http-data=$t output=none } on-error={}\n}\n/system scheduler add name=su-wifi-pull interval=30s on-event=\"/system script run su-wifi-pull\" policy=read,write,policy,test start-time=startup\n/system scheduler add name=su-wifi-state interval=5m on-event=\"/system script run su-wifi-state\" policy=read,write,policy,test start-time=startup\n" + WF_DATA_RSC;
async function wfLoad(env) { const o = await env.MEDIA.get('ai/wifi.json'); const s = o ? JSON.parse(await o.text()) : {}; s.q = s.q || []; s.sellers = s.sellers || []; return s; }
async function wfSave(env, s) { s.q = s.q.filter(x => x.st === 'attente' || Date.now() - (x.at || 0) < 7 * 864e5).slice(-400); await env.MEDIA.put('ai/wifi.json', JSON.stringify(s), { httpMetadata: { contentType: 'application/json' } }); }
/* Registre de toutes les ventes de tickets faites dans le logiciel, gardé pour toujours (la file ai/wifi.json ne garde que 7 jours) :
   ventes du jour, de chaque mois, qui a vendu quoi et la commission de chaque vendeur (demande du propriétaire, 10/12/2026 : « déléguer le wifi
   à quelqu'un d'autre pour 10 % de la vente de chaque mois », « seulement ses ventes », « seulement dans le logiciel »). */
async function wfLedger(env, s) { const o = await env.MEDIA.get('ai/wifi-ventes.json'); if (o) return JSON.parse(await o.text());
  const L = { v: (s.q || []).map(x => wfRow(x)) }; await env.MEDIA.put('ai/wifi-ventes.json', JSON.stringify(L), { httpMetadata: { contentType: 'application/json' } }); return L; }
function wfRow(x) { return { id: x.id, u: x.u, prof: x.prof, price: +x.price || 0, mode: x.mode || '', client: x.client || '', tel: x.tel || '', due: x.due || '', by: x.by || '', byName: x.byName || '', at: x.at, d: new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date(x.at || Date.now())) }; }
/* Lignes du script su-wifi-data : U;nom;désactivé;commentaire — Q;ticket;forfait;état;fin — S;ticket;début — C;nom;source — B;type;mac;adresse;commentaire — X;version;carte;marche;cpu;mémoire */
function wfData(t) {
  const D = { at: Date.now(), users: [], up: {}, ses: {}, scr: [], bind: [], res: {} }, rest = (l, n) => { let i = -1; for (let k = 0; k < n; k++) { i = l.indexOf(';', i + 1); if (i < 0) return ''; } return l.slice(i + 1); };
  String(t || '').split(/\r?\n/).forEach(l => { const f = l.split(';'), k = f[0];
    if (k === 'U' && f[1]) D.users.push({ n: f[1], d: f[2] === 'true' || f[2] === 'yes', c: rest(l, 3) });
    else if (k === 'Q' && f[1]) { if (!D.up[f[1]]) D.up[f[1]] = { p: f[2] || '', s: f[3] || '', e: f[4] || '' }; }
    else if (k === 'S' && f[1] && f[2]) { const x = D.ses[f[1]] || (D.ses[f[1]] = [f[2], f[2], 0]); if (f[2] < x[0]) x[0] = f[2]; if (f[2] > x[1]) x[1] = f[2]; x[2]++; }
    else if (k === 'C' && f[1]) D.scr.push({ n: f[1], s: rest(l, 2) });
    else if (k === 'B') D.bind.push({ t: f[1] || '', mac: f[2] || '', ip: f[3] || '', c: rest(l, 4) });
    else if (k === 'X') D.res = { v: f[1] || '', board: f[2] || '', up: f[3] || '', cpu: f[4] || '', mem: f[5] || '' }; });
  return D;
}
function wfTxt(body) { return new Response(body, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } }); }
const wfClean = v => String(v == null ? '' : v).replace(/[;\r\n|"\\$]/g, ' ').replace(/\s+/g, ' ').trim();
/* Nom du vendeur (et son % de commission) écrit sur le ticket du routeur : l'application Wi-Fi Natif montre ainsi « Ventes par vendeur »
   (demande du propriétaire, 12/12/2026 : « voir la vente des vendeurs dans l'application »). Jamais d'adresse e-mail ni de numéro sur le ticket. */
const wfSeller = (s, me, byName, boss) => { let n = wfClean((s.names && s.names[me]) || byName || ''); if (/@/.test(n) || /^\+?\d{6,}$/.test(n)) n = boss ? 'Responsable' : 'Vendeur'; if (!n) n = boss ? 'Responsable' : 'Vendeur'; const r = (s.rates || {})[me]; return ' | VENDEUR: ' + n.slice(0, 30) + (r ? ' | COM: ' + r : ''); };
function wfParse(t) {
  const st = { at: Date.now(), profiles: [], active: [], users: 0, up: '', cpu: '' };
  String(t || '').split(/\r?\n/).forEach(l => { const f = l.split(';');
    if (f[0] === 'P' && f[1]) st.profiles.push({ name: f[1], price: Math.round((+String(f[2] || '').replace(/[^\d.]/g, '') || 0) / 100) /* User Manager garde le prix en centimes : 50000 = 500 F */, validity: f[3] || '' });
    else if (f[0] === 'A' && f[1]) st.active.push({ u: f[1], mac: f[2] || '', up: f[3] || '' });
    else if (f[0] === 'N') st.users = +f[1] || 0; else if (f[0] === 'R') { st.up = f[1] || ''; st.cpu = f[2] || ''; } });
  return st;
}
/* Le responsable voit toutes les données du routeur ; un vendeur seulement les tickets qu'il a vendus (même affichage, ses propres chiffres). */
async function wfDataFor(env, boss, me, Lg) {
  const o = await env.MEDIA.get('ai/wifi-data.json'); if (!o) return null; const D = JSON.parse(await o.text()); if (boss) return D;
  /* Vendeur : tous les détails des tickets et des clients connectés, comme le responsable (demande du propriétaire, 12/12/2026 :
     « seuls les chiffres changent ») ; seule la comptabilité du routeur (scripts ACC-…, archives) lui est cachée. */
  return { ...D, scr: [], seller: true };
}
async function wfRoutes(req, env, url, origin) {
  const p = url.pathname;
  /* Une seule ligne à coller dans le routeur : il télécharge ce script (clé déjà dedans) et l'importe. */
  if (p === '/wf/script') { if (!env.WF_KEY || url.searchParams.get('k') !== env.WF_KEY) return new Response('cle', { status: 403 }); return wfTxt(WF_RSC.split('__K__').join(env.WF_KEY)); }
  /* Fichiers de la console Wi-Fi (natif.html…) gardés chez Cloudflare (R2 console/) au lieu du routeur (demande du propriétaire, 10/12/2026) :
     le routeur ou son navigateur les envoie ici avec la clé ; servis par consoleSite() sur console.saloumuniversservices-groupe.com. */
  if (p === '/wf/file' && req.method === 'POST') {
    if (!env.WF_KEY || url.searchParams.get('k') !== env.WF_KEY) return new Response('cle', { status: 403 });
    const n = String(url.searchParams.get('name') || ''); if (!/^[a-z0-9._-]{1,60}$/i.test(n)) return new Response('nom', { status: 400 });
    const buf = await req.arrayBuffer(); await env.MEDIA.put('console/' + n, buf); return wfTxt('ok ' + buf.byteLength);
  }
  if (p === '/wf/pull' || p === '/wf/ack' || p === '/wf/state') {
    if (!env.WF_KEY || url.searchParams.get('k') !== env.WF_KEY) return new Response('cle', { status: 403 });
    const s = await wfLoad(env); s.seen = Date.now();
    if (p === '/wf/pull') { await wfSave(env, s); const L = s.q.filter(x => x.st === 'attente').slice(0, 10); return wfTxt(L.map(x => [x.id, x.u, x.p, x.prof, x.cm].join(';') + '\n').join('')); }
    if (p === '/wf/ack') { const x = s.q.find(y => y.id === url.searchParams.get('id')); if (x) { x.st = url.searchParams.get('ok') === '1' ? 'cree' : 'refuse'; x.done = Date.now(); } await wfSave(env, s); return wfTxt('ok'); }
    /* Toutes les données de la console (tickets, forfaits des tickets, historique des connexions, comptabilité, appareils), envoyées en morceaux
       par le script su-wifi-data du routeur : part=1 recommence, les suivants s'ajoutent, end=1 range tout dans ai/wifi-data.json. */
    const part = +url.searchParams.get('part') || 0;
    if (part) { const body = await req.text(), tmp = 'ai/wifi-data-tmp.txt';
      let acc = part === 1 ? '' : await env.MEDIA.get(tmp).then(o => o ? o.text() : '');
      acc += body; if (url.searchParams.get('end') === '1') { await env.MEDIA.put('ai/wifi-data.json', JSON.stringify(wfData(acc)), { httpMetadata: { contentType: 'application/json' } }); await env.MEDIA.delete(tmp); }
      else await env.MEDIA.put(tmp, acc); return wfTxt('ok'); }
    s.st = wfParse(await req.text()); await wfSave(env, s); return wfTxt('ok');
  }
  const tok = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/, '');
  let who; try { who = await verify(tok); } catch (e) { return out({ error: 'connexion' }, 401, origin); }
  /* Vendeur qui entre avec son Gmail au lieu de son numéro (le propriétaire, 16/12/2026 : le code SMS n'arrivait plus chez Fatima, « inviter tout le monde avec l'adresse Gmail », v837) :
     s.mails = { <vendeur, son numéro>: <son Gmail> } ; entré avec Google, il reste le même vendeur : même nom, mêmes ventes, même commission. */
  const me0 = String(who.email || '').toLowerCase(), s = await wfLoad(env), boss = !!env.WF_BOSS && me0 === String(env.WF_BOSS).toLowerCase();
  const me = boss ? me0 : (Object.keys(s.mails || {}).find(k => s.mails[k] === me0 && s.sellers.includes(k)) || me0);
  if (!boss && !s.sellers.includes(me)) return out({ ok: false }, 200, origin);
  const b = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
  if (p === '/wf/info') { const Lg = await wfLedger(env, s), R = s.rates || {};
    return out({ ok: true, boss, me, sellers: boss ? s.sellers : undefined, mails: boss ? (s.mails || {}) : undefined, rates: boss ? R : { [me]: R[me] || 0 }, names: boss ? (s.names || {}) : { [me]: (s.names || {})[me] || '' }, st: s.st || null, seen: s.seen || 0, key: !!env.WF_KEY,
    q: s.q.filter(x => boss || x.by === me).slice(-100).reverse(), ventes: Lg.v.filter(x => boss || x.by === me), vers: (Lg.vers || []).filter(x => boss || x.e === me), data: await wfDataFor(env, boss, me, Lg) }, 200, origin); }
  /* Versements des vendeurs et commissions (demande du propriétaire, 12/12/2026 : « me permettre de confirmer les versements des commissions des vendeurs » ; choix « les deux ») :
     k 'argent' = le vendeur remet l'argent des tickets au responsable ; k 'commission' = le responsable paie sa commission (keep = gardée sur l'argent remis).
     Le responsable note et confirme (st 'ok') ; le vendeur signale ce qu'il a remis (st 'attente') et le responsable confirme ou refuse ; une erreur s'annule (st 'annule'), jamais effacée.
     Une commission payée (pas gardée) sort de la caisse Wi-Fi de Mon espace privé (prive/wfc-<id>, k 'out'). */
  if (p === '/wf/vers' && req.method === 'POST') {
    const Lg = await wfLedger(env, s); Lg.vers = Lg.vers || []; const now = Date.now(), act = String(b.act || ''), dOk = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date());
    const nm = e => (s.names || {})[e] || e, nid = () => 'V' + now.toString(36) + Math.random().toString(36).slice(2, 6), put = () => env.MEDIA.put('ai/wifi-ventes.json', JSON.stringify(Lg), { httpMetadata: { contentType: 'application/json' } });
    const outCom = async x => { if (x.k !== 'commission' || x.keep || !(x.amount > 0)) return; try { const t2 = await saToken(env), root = FS.replace('https://firestore.googleapis.com/v1/', '');
      await fsCommitTx(t2, null, [{ update: { name: root + '/prive/wfc-' + x.id, fields: toFs({ owner: 'prive', t: 'wifi', k: 'out', title: 'Commission Wi-Fi · ' + nm(x.e), amount: x.amount, mode: x.mode, text: x.note || '', d: x.d, at: now, wf: { vers: x.id, e: x.e } }).mapValue.fields }, currentDocument: { exists: false } }]); } catch (e) {} };
    if (act === 'add') {
      const k = b.k === 'commission' ? 'commission' : 'argent', e = boss ? String(b.e || '').toLowerCase() : me, amount = Math.round(+b.amount || 0), keep = Math.max(0, Math.round(+b.keep || 0));
      if (!s.sellers.includes(e)) return out({ error: 'Vendeur inconnu' }, 400, origin);
      if (!boss && k !== 'argent') return out({ error: 'Seul le responsable note la commission payée.' }, 403, origin);
      if (amount <= 0 && !(k === 'argent' && keep > 0)) return out({ error: 'Écrivez le montant.' }, 400, origin);
      const base = { e, mode: wfClean(b.mode || 'Espèces').slice(0, 20), d: dOk(b.d), note: wfClean(b.note).slice(0, 120), at: now, by: me, st: boss ? 'ok' : 'attente' }, add = [];
      if (amount > 0) add.push({ id: nid(), k, amount, ...base });
      if (k === 'argent' && keep > 0) add.push({ id: nid() + 'c', k: 'commission', amount: keep, keep: true, ...base, note: 'Gardée sur l\'argent des tickets' });
      Lg.vers.push(...add); await put();
      if (boss) { for (const x of add) await outCom(x); }
      else { try { const subs = (await pushSubs(env)).filter(x => String(x.id || '').toLowerCase() === String(env.WF_BOSS || '').toLowerCase());
        const m = { title: '💶 Versement Wi-Fi à confirmer', body: nm(me) + ' dit vous avoir remis ' + fmtF(amount) + ' F' + (keep ? ' (et gardé sa commission de ' + fmtF(keep) + ' F)' : '') + ' · ' + base.mode, url: '/#/wifi/account', tag: 'wfv-' + me };
        for (const x of subs) { try { await pushOne(env, x, m); } catch (y) {} } } catch (y) {} }
      return out({ ok: true, vers: Lg.vers.filter(x => boss || x.e === me) }, 200, origin);
    }
    if (!boss) return out({ error: 'Seul le responsable confirme.' }, 403, origin);
    const x = Lg.vers.find(y => y.id === b.id); if (!x) return out({ error: 'Versement introuvable' }, 404, origin);
    const twins = Lg.vers.filter(y => y.st === 'attente' && y.e === x.e && y.at === x.at); /* l'argent et la commission gardée, signalés ensemble */
    if (act === 'ok') { for (const y of (x.st === 'attente' ? twins : [])) { y.st = 'ok'; y.okAt = now; y.okBy = me; await outCom(y); } }
    else if (act === 'no') { (x.st === 'attente' ? twins : []).forEach(y => { y.st = 'refuse'; y.okAt = now; y.okBy = me; }); }
    else if (act === 'del') { if (x.st === 'ok' && x.k === 'commission' && !x.keep) { try { const t2 = await saToken(env); await fsCommitTx(t2, null, [{ delete: FS.replace('https://firestore.googleapis.com/v1/', '') + '/prive/wfc-' + x.id }]); } catch (e) {} } x.st = 'annule'; x.delAt = now; x.delBy = me; }
    else return out({ error: 'action' }, 400, origin);
    await put(); return out({ ok: true, vers: Lg.vers }, 200, origin);
  }
  if (p === '/wf/sellers' && req.method === 'POST') { if (!boss) return out({ error: 'refusé' }, 403, origin);
    s.sellers = Array.from(new Set((b.sellers || []).map(e => String(e).trim().toLowerCase()).filter(e => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e) || /^\+\d{8,15}$/.test(e)))).slice(0, 20);
    if (b.names && typeof b.names === 'object') { s.names = {}; s.sellers.forEach(e => { const n = wfClean(b.names[e]).slice(0, 40); if (n) s.names[e] = n; }); } /* nom de chaque vendeur, montré à la place de son numéro */
    if (b.rates && typeof b.rates === 'object') { s.rates = {}; s.sellers.concat([me]).forEach(e => { const r = +b.rates[e]; if (r > 0 && r <= 100) s.rates[e] = Math.round(r * 10) / 10; }); } /* % de commission de chaque vendeur, sur ses propres ventes */
    /* Gmail d'un vendeur inscrit avec son numéro : il entre avec Google (sans code SMS) et reste le même vendeur. Un Gmail ne sert qu'à un seul vendeur. */
    if (b.mails && typeof b.mails === 'object') { s.mails = {}; const bossM = String(env.WF_BOSS || '').toLowerCase(); s.sellers.forEach(e => { const m = String(b.mails[e] || '').trim().toLowerCase();
      if (/^\+\d{8,15}$/.test(e) && /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(m) && m !== bossM && !s.sellers.includes(m) && !Object.values(s.mails).includes(m)) s.mails[e] = m; }); }
    await wfSave(env, s); return out({ ok: true, sellers: s.sellers, rates: s.rates || {}, names: s.names || {}, mails: s.mails || {} }, 200, origin); }
  if (p === '/wf/sell' && req.method === 'POST') {
    const prof = ((s.st && s.st.profiles) || []).find(x => x.name === b.profil);
    if (!prof) return out({ error: 'Forfait inconnu : le routeur n\'a pas encore envoyé la liste des forfaits.' }, 400, origin);
    const n = Math.max(1, Math.min(20, Math.round(+b.nombre || 1))), price = Math.max(0, Math.round(b.prix != null && b.prix !== '' ? +b.prix : prof.price)) || 0;
    const client = wfClean(b.client).slice(0, 40), mode = wfClean(b.mode || 'Espèces').slice(0, 20), byName = wfClean(b.byName || me).slice(0, 40);
    /* Vente à crédit : le nom du client est obligatoire ; l'argent n'entre qu'au « Le client a payé » (/wf/edit). */
    const credit = mode === 'Crédit', due = /^\d{4}-\d{2}-\d{2}$/.test(b.due || '') ? b.due : '', tel = String(b.tel || '').replace(/\D/g, '').slice(0, 15);
    if (credit && !client) return out({ error: 'Pour une vente à crédit, écrivez le nom du client.' }, 400, origin);
    const used = new Set(s.q.map(x => x.u)), rnd = () => String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000), T = [];
    for (let i = 0; i < n; i++) { let u; do { u = rnd(); } while (used.has(u)); used.add(u);
      T.push({ id: 'W' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), u, p: rnd(), prof: prof.name, validity: prof.validity, price, client, mode,
        cm: (price ? 'VENDU' : 'GRATUIT') + ' | ' + price + ' FCFA' + (client ? ' | CLIENT: ' + client : '') + wfSeller(s, me, byName, boss), st: 'attente', at: Date.now(), by: me, byName, due, tel }); }
    s.q.push(...T); await wfSave(env, s);
    try { const Lg = await wfLedger(env, s); T.forEach(x => { if (!Lg.v.some(y => y.id === x.id)) Lg.v.push(wfRow(x)); }); await env.MEDIA.put('ai/wifi-ventes.json', JSON.stringify(Lg), { httpMetadata: { contentType: 'application/json' } }); } catch (e) {}
    if (price > 0 && !credit) { try { const t2 = await saToken(env), root = FS.replace('https://firestore.googleapis.com/v1/', ''), dk = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date());
      await fsCommitTx(t2, null, T.map(x => ({ update: { name: root + '/prive/wf-' + x.id, fields: toFs({ owner: 'prive', t: 'wifi', k: 'in', title: 'Ticket Wi-Fi ' + prof.name + (client ? ' · ' + client : ''),
        amount: price, mode, text: 'Ticket ' + x.u + ' · vendu par ' + byName, d: dk, at: Date.now(), wf: { id: x.id, u: x.u, prof: prof.name, by: me } }).mapValue.fields }, currentDocument: { exists: false } })));
    } catch (e) { T.forEach(x => { x.err = String(e.message || e).slice(0, 120); }); await wfSave(env, s); } }
    return out({ ok: true, t: T }, 200, origin);
  }
  /* Corriger une vente du logiciel (nom, WhatsApp, moyen) ou confirmer le paiement d'une vente à crédit ; le responsable pour toutes, le vendeur pour les siennes.
     Rien n'est envoyé au routeur : le ticket reste le même, seule la fiche du logiciel change. */
  if (p === '/wf/edit' && req.method === 'POST') {
    const Lg = await wfLedger(env, s), r = Lg.v.find(x => x.id === b.id);
    if (!r) return out({ error: 'Vente introuvable' }, 404, origin);
    if (!boss && r.by !== me) return out({ error: 'Ce ticket a été vendu par quelqu\'un d\'autre.' }, 403, origin);
    if (b.client != null) r.client = wfClean(b.client).slice(0, 40);
    if (b.tel != null) r.tel = String(b.tel).replace(/\D/g, '').slice(0, 15);
    if (b.mode && r.mode !== 'Crédit') r.mode = wfClean(b.mode).slice(0, 20);
    if (b.due != null && /^\d{4}-\d{2}-\d{2}$|^$/.test(b.due)) r.due = b.due;
    const q = s.q.find(x => x.id === r.id); if (q) { q.client = r.client; q.tel = r.tel; }
    if (b.pay && r.mode === 'Crédit' && !r.paidAt) {
      r.paidAt = Date.now(); r.paidMode = wfClean(b.pay).slice(0, 20); r.paidBy = me;
      if (r.price > 0) { try { const t2 = await saToken(env), root = FS.replace('https://firestore.googleapis.com/v1/', ''), dk = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date());
        await fsCommitTx(t2, null, [{ update: { name: root + '/prive/wf-' + r.id, fields: toFs({ owner: 'prive', t: 'wifi', k: 'in', title: 'Ticket Wi-Fi ' + r.prof + ' · ' + (r.client || '') + ' (crédit payé)',
          amount: r.price, mode: r.paidMode, text: 'Ticket ' + r.u + ' · vendu à crédit par ' + (r.byName || r.by), d: dk, at: Date.now(), wf: { id: r.id, u: r.u, prof: r.prof, by: r.by } }).mapValue.fields }, currentDocument: { exists: false } }]);
      } catch (e) {} }
    }
    await env.MEDIA.put('ai/wifi-ventes.json', JSON.stringify(Lg), { httpMetadata: { contentType: 'application/json' } }); await wfSave(env, s);
    return out({ ok: true, v: r }, 200, origin);
  }
  return out({ error: 'chemin' }, 404, origin);
}
/* console.saloumuniversservices-groupe.com : la page de la console (natif.html, son QR et son image) vient de R2 ; tout le reste (/rest/… du routeur) passe par le tunnel. */
async function consoleSite(req, env, url) {
  const n = url.pathname === '/' ? 'natif.html' : url.pathname.slice(1);
  const o = await env.MEDIA.get('console/' + n); if (!o) return fetch(req);
  const T = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', webp: 'image/webp' };
  /* Le QR des tickets ouvre la page de connexion des clients (wifi.…), plus l'ancien nom login.ngayendaour. */
  if (n.endsWith('.html')) {
    let t = (await o.text()).split('http://login.ngayendaour/').join('http://172.16.0.1/').split('http://wifi.saloumuniversservices-groupe.com/').join('http://172.16.0.1/'); /* QR des tickets : l'adresse du routeur, jamais un nom en .com (Chrome forçait https et la page ne s'ouvrait pas, 12/12/2026) */
    /* La fenêtre « Connexion au routeur » de la console (une seule fois par appareil) : glissée juste avant le premier script de la page. */
    if (n === 'natif.html' && env.WF_KEY) t = t.replace('<script', () => CS_PAGE + '<script');
    return new Response(t, { headers: { 'Content-Type': T.html, 'Cache-Control': 'no-cache' } });
  }
  return new Response(o.body, { headers: { 'Content-Type': T[(n.split('.').pop() || '').toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' } });
}
/* Le reste de la console passe au routeur par le tunnel. Si le tunnel est arrêté, Cloudflare rend sa page d'erreur (1033) que la console affichait en code :
   on rend à la place un message clair en français (demande du propriétaire, 13/12/2026). */
const TUNNEL_DOWN = 'Le routeur ne répond pas : le pont Cloudflare vers le routeur est arrêté (les tickets vendus dans le logiciel arrivent quand même au routeur). Pour le remettre en marche : WinBox (avec Back To Home) › Container › cloudflared › Start. Vérifiez aussi que la clé USB est branchée (System › Disks).';
/* Console Wi-Fi : la connexion au routeur reste gardée sur l'appareil (demande du propriétaire, 16/12/2026 : « la console me demande toujours le mot de passe ;
   une fois connecté, elle doit le garder à jamais, sauf si c'est un nouvel appareil »). Avant, la console comptait sur la petite fenêtre du navigateur,
   que Chrome oublie dès qu'on le ferme. Maintenant : la console montre sa propre fenêtre une seule fois (CS_PAGE, glissée dans natif.html par consoleSite()),
   le relais vérifie l'identifiant et le mot de passe auprès du routeur (/su-login), puis les range, chiffrés avec une clé que seul le relais connaît, dans un cookie
   de cet appareil (HttpOnly : la page ne peut pas le lire ; 400 jours, refait tous les 30 jours tant que l'appareil sert). À chaque appel /rest/… de la console,
   le relais les remet pour le routeur. Un nouvel appareil n'a pas le cookie : il demande une fois. Le cookie n'est jamais effacé tout seul ; /su-oublier le retire
   de l'appareil. Un appel qui apporte déjà son mot de passe (application Android) passe sans changement. */
const CS_COOKIE = 'su_routeur', CS_AGE = 400 * 86400;
const csCookie = (v, age) => CS_COOKIE + '=' + v + '; Path=/; Max-Age=' + age + '; HttpOnly; Secure; SameSite=Strict';
const csB64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const csBin = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function csKey(env) { return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode('su-console-routeur|' + env.WF_KEY)), 'AES-GCM', false, ['encrypt', 'decrypt']); }
async function csSeal(env, o) { const iv = crypto.getRandomValues(new Uint8Array(12)); return csB64(iv) + '.' + csB64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await csKey(env), new TextEncoder().encode(JSON.stringify(o)))); }
async function csOpen(env, v) { try { const p = String(v || '').split('.'); if (p.length !== 2) return null; return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: csBin(p[0]) }, await csKey(env), csBin(p[1])))); } catch (e) { return null; } }
/* Le cookie ne sert que pour les appels de la console elle-même (même adresse) : jamais pour un appel venu d'un autre site. */
const csSame = req => { const s = req.headers.get('Sec-Fetch-Site'); return !s || s === 'same-origin'; };
async function csJar(req, env) {
  if (!env || !env.WF_KEY || !csSame(req)) return null;
  const m = /(?:^|;\s*)su_routeur=([^;]+)/.exec(req.headers.get('Cookie') || ''); if (!m) return null;
  const j = await csOpen(env, m[1]); return j && j.a ? j : null;
}
function csFromConsole(req, url) { try { const r = new URL(req.headers.get('Referer') || ''); return r.host === url.host && /^\/(natif\.html)?$/.test(r.pathname); } catch (e) { return false; } }
const csJson = (o, status, more) => new Response(JSON.stringify(o), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, more || {}) });
/* POST /su-login { u, p } : vérifie auprès du routeur, puis garde la connexion sur cet appareil. */
async function consoleLogin(req, env, url) {
  if (req.method !== 'POST') return csJson({ error: 'methode' }, 405);
  if (!csSame(req)) return csJson({ error: 'origine' }, 403);
  if (!env || !env.WF_KEY) return csJson({ error: 'cle' }, 503);
  let b = {}; try { b = await req.json(); } catch (e) {}
  const u = String(b.u || '').trim(), p = String(b.p || '');
  if (!u || !p || u.length > 80 || p.length > 200 || u.includes(':')) return csJson({ error: 'vide' }, 400);
  const a = btoa(String.fromCharCode(...new TextEncoder().encode(u + ':' + p)));
  const h = new Headers(req.headers); h.set('Authorization', 'Basic ' + a); h.set('Accept', 'application/json'); h.delete('Content-Type'); h.delete('Content-Length');
  let r; try { r = await fetch(new Request(new URL('/rest/system/identity', url).toString(), { method: 'GET', headers: h })); } catch (e) { return csJson({ error: 'routeur', msg: TUNNEL_DOWN }, 503); }
  if (r.status === 401) return csJson({ error: 'refus' }, 401);
  if (!r.ok) return csJson({ error: 'routeur', msg: r.status >= 500 ? TUNNEL_DOWN : '' }, 503);
  return csJson({ ok: true }, 200, { 'Set-Cookie': csCookie(await csSeal(env, { a, t: Date.now() }), CS_AGE) });
}
/* /su-oublier : retirer de cet appareil la connexion gardée (appareil prêté, par exemple). */
function consoleForget(req) {
  const page = t => '<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Console Wi-Fi</title><body style="font-family:system-ui,sans-serif;padding:26px;max-width:460px;margin:auto;color:#12332a;line-height:1.5">' + t + '</body></html>';
  const H = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };
  if (req.method === 'POST' && csSame(req)) return new Response(page('<p><b>C’est fait.</b> Cet appareil ne garde plus le mot de passe du routeur.</p><p><a href="/">Revenir à la console</a></p>'), { headers: Object.assign({ 'Set-Cookie': csCookie('', 0) }, H) });
  return new Response(page('<form method="post"><p>Retirer de cet appareil le mot de passe du routeur gardé pour la console ?</p><p><button style="font-size:16px;padding:12px 18px;border:0;border-radius:10px;background:#c0392b;color:#fff">Oui, retirer</button> &nbsp; <a href="/">Non, revenir à la console</a></p></form>'), { headers: H });
}
/* La fenêtre de connexion de la console. Les appels /rest/… refusés (401) attendent derrière elle ; connexion réussie = la page se recharge. */
/* Ouverte dans la page Tickets Wi-Fi du logiciel (dans un cadre), la console dit seulement « je suis affichée » au logiciel (rien de secret dans ce signal) :
   le logiciel sait alors qu'il n'a pas à montrer l'aide « la console reste grise » (v825). */
const CS_PAGE = '<script>(function(){if(window.__suLogin)return;window.__suLogin=1;try{if(window.parent!==window)window.parent.postMessage({su:"console-ok"},"*")}catch(e){}var F=window.fetch.bind(window),wait=null;'
  + 'function rest(u){try{var x=new URL(u,location.href);return x.origin===location.origin&&x.pathname.indexOf("/rest/")===0}catch(e){return false}}'
  + 'function el(t,css,txt){var e=document.createElement(t);if(css)e.style.cssText=css;if(txt)e.textContent=txt;return e}'
  + 'function ask(){if(wait)return wait;wait=new Promise(function(){function build(){'
  + 'var bg=el("div","position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483000;background:rgba(4,30,22,.9);display:flex;align-items:center;justify-content:center;padding:18px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif");'
  + 'var box=el("form","width:100%;max-width:380px;background:#fff;border-radius:18px;padding:22px 20px;box-shadow:0 18px 50px rgba(0,0,0,.45);color:#12332a");'
  + 'box.appendChild(el("div","font-size:19px;font-weight:800;margin-bottom:6px","Connexion au routeur"));'
  + 'box.appendChild(el("div","font-size:14px;line-height:1.45;color:#3d5a50;margin-bottom:14px","Écrivez une seule fois l’identifiant et le mot de passe du routeur. Ils restent gardés sur cet appareil : la console ne les redemandera plus."));'
  + 'var ic="display:block;width:100%;box-sizing:border-box;font-size:16px;padding:12px 13px;margin-bottom:10px;border:1.5px solid #b9cfc6;border-radius:11px;background:#f6faf8;color:#12332a;outline:none";'
  + 'var u=el("input",ic);u.type="text";u.placeholder="Identifiant du routeur";u.setAttribute("autocomplete","username");u.setAttribute("autocapitalize","none");u.spellcheck=false;'
  + 'var p=el("input",ic);p.type="password";p.placeholder="Mot de passe";p.setAttribute("autocomplete","current-password");'
  + 'var err=el("div","display:none;font-size:14px;color:#c0392b;margin:2px 0 10px");'
  + 'var b=el("button","display:block;width:100%;font-size:16px;font-weight:800;padding:13px;border:0;border-radius:12px;background:#f39c12;color:#fff;cursor:pointer","Se connecter");b.type="submit";'
  + 'box.appendChild(u);box.appendChild(p);box.appendChild(err);box.appendChild(b);bg.appendChild(box);document.body.appendChild(bg);try{u.focus()}catch(e){}'
  + 'function say(t){err.textContent=t;err.style.display="block";b.disabled=false;b.textContent="Se connecter"}'
  + 'box.onsubmit=function(ev){ev.preventDefault();if(!u.value.trim()||!p.value){say("Écrivez l’identifiant et le mot de passe.");return}'
  + 'b.disabled=true;b.textContent="Connexion…";err.style.display="none";'
  + 'F("/su-login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({u:u.value.trim(),p:p.value})})'
  + '.then(function(r){return r.json().catch(function(){return{}}).then(function(j){return{s:r.status,j:j}})})'
  + '.then(function(x){if(x.j&&x.j.ok){p.value="";b.textContent="Connecté";location.reload();return}'
  + 'say(x.s===401?"Le routeur a refusé l’identifiant ou le mot de passe. Réessayez.":(x.j&&x.j.msg)||"Le routeur ne répond pas. Réessayez dans un instant.")},'
  + 'function(){say("Pas de connexion Internet. Réessayez.")})}}'
  + 'if(document.body)build();else document.addEventListener("DOMContentLoaded",build)});return wait}'
  + 'window.fetch=function(input,init){var url=typeof input==="string"?input:(input&&input.url)||"";if(!rest(url))return F(input,init);'
  + 'return F(input,init).then(function(r){return r.status===401?ask():r})}})();</script>';
async function tunnelPass(req, env) {
  const url = new URL(req.url);
  if (url.pathname === '/su-login') return consoleLogin(req, env, url);
  if (url.pathname === '/su-oublier') return consoleForget(req);
  /* La connexion gardée sur l'appareil est remise pour le routeur, sauf si l'appel apporte déjà la sienne. */
  let out = req, jar = null;
  if (!req.headers.get('Authorization')) { jar = await csJar(req, env); if (jar) { const h = new Headers(req.headers); h.set('Authorization', 'Basic ' + jar.a); out = new Request(req, { headers: h }); } }
  let r; try { r = await fetch(out); } catch (e) { return new Response(TUNNEL_DOWN, { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } }); }
  if (r.status >= 500 && /text\/html/i.test(r.headers.get('Content-Type') || '')) {
    const t = await r.clone().text().catch(() => '');
    if (/Cloudflare Tunnel error|error code: 10(16|33)|Argo Tunnel/i.test(t)) return new Response(TUNNEL_DOWN, { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Su-Tunnel': 'arrete' } });
  }
  /* Refusé par le routeur, appel venu de la console : jamais la petite fenêtre du navigateur, la console montre la sienne. */
  if (r.status === 401 && csFromConsole(req, url)) { const o = new Response(r.body, r); o.headers.delete('WWW-Authenticate'); return o; }
  /* Tant que l'appareil sert, sa connexion gardée est refaite tous les 30 jours : elle ne s'éteint jamais toute seule. */
  if (jar && r.ok && Date.now() - (jar.t || 0) > 30 * 86400000) { const o = new Response(r.body, r); o.headers.append('Set-Cookie', csCookie(await csSeal(env, { a: jar.a, t: Date.now() }), CS_AGE)); return o; }
  return r;
}
/* tickets.saloumuniversservices-groupe.com : le logiciel lui-même, servi par Cloudflare, qui s'ouvre sur la page Tickets Wi-Fi. */
async function ticketsSite(req, url) {
  /* Les fichiers viennent directement du dépôt (le nom gestion.… passe par une protection Cloudflare Access quand on l'appelle d'ici). */
  let path = url.pathname === '/' ? '/index.html' : url.pathname; if (path.includes('..')) return new Response('', { status: 400 });
  const r = await fetch('https://raw.githubusercontent.com/saloumuniversservices-groupe/gestion/main' + path, { cf: { cacheTtl: 60 } });
  if (!r.ok) return new Response('Page introuvable', { status: 404 });
  const ext = (path.match(/\.([a-z0-9]+)$/i) || [])[1] || 'html', T = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', ico: 'image/x-icon', webmanifest: 'application/manifest+json', woff2: 'font/woff2' };
  const h = { 'Content-Type': T[ext.toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' };
  if (path === '/index.html') { const t = (await r.text()).replace('<head>', '<head><script>if(!location.hash)location.hash="#/wifi";window.SU_TICKETS=1;</script>'); return new Response(t, { status: 200, headers: h }); }
  return new Response(r.body, { status: 200, headers: h });
}

export default {
  async scheduled(event, env, ctx) { env = vault(env); ctx.waitUntil(vaultMove(env).catch(() => {})); ctx.waitUntil(autoTick(env)); ctx.waitUntil(rdvTick(env).catch(() => {})); ctx.waitUntil(motivTick(env).catch(() => {})); ctx.waitUntil(aiTick(env).catch(() => {})); ctx.waitUntil(aiHealth(env).catch(() => {})); /* plus de placeTick, freyTick ni infoTick toutes les 5 minutes (17/12/2026) : seulement la pièce que Mandiaye ouvre, fillOne() */ ctx.waitUntil(cultTick(env).catch(() => {})); ctx.waitUntil(agroSalesTick(env).catch(() => {})); ctx.waitUntil(aiConf().then(C => C.on && env.ANTHROPIC_KEY ? aiCoach(env, C) : null).catch(() => {})); ctx.waitUntil(aiConf().then(C => C.on && env.ANTHROPIC_KEY ? aiTrain(env, C) : null).catch(() => {})); },
  async queue(batch, env, ctx) { env = vault(env); env.QUEUED = true; for (const msg of batch.messages) { try { const b = msg.body || {}; if (b.m && b.phoneId) await aiHandle(env, b.m, b.phoneId); } catch (e) {} msg.ack(); } },
  async fetch(req, env, ctx) {
    env = vault(env);
    const origin = req.headers.get('Origin') || '';
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    const url = new URL(req.url);
    if ((url.hostname.startsWith('console.') || url.hostname.startsWith('ngayen.') || url.hostname.startsWith('vente.')) && (url.pathname === '/' || /^\/(natif\.html|qrcode\.min\.js|clementinier\.webp)$/.test(url.pathname))) return consoleSite(req, env, url);
    /* Le reste de la console (/rest/…, /um/…) va droit au routeur par le tunnel. */
    if (/^(console|ngayen|vente)\./.test(url.hostname)) return tunnelPass(req, env);
    if (url.hostname.startsWith('tickets.') && !url.pathname.startsWith('/wf/') && !url.pathname.startsWith('/wa/') && !url.pathname.startsWith('/o/')) return ticketsSite(req, url);
    if (url.pathname.startsWith('/wf/')) return wfRoutes(req, env, url, origin);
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
    /* Lire une pièce jointe (reçu, facture) : jamais publique (la règle Cloudflare « Medias : seulement photos, spins et models » bloque pieces/),
       elle se lit ici, avec la connexion et les mêmes droits que pour l'envoyer (demande du propriétaire, 06/12/2026 : le reçu ne s'ouvrait pas). */
    if (req.method === 'GET' && /^pieces\//.test(path)) {
      const o = await env.MEDIA.get(path); if (!o) return out({ error: 'introuvable' }, 404, origin);
      return new Response(o.body, { headers: Object.assign({ 'Content-Type': (o.httpMetadata && o.httpMetadata.contentType) || 'application/octet-stream', 'Cache-Control': 'private, max-age=3600' }, cors(origin)) });
    }
    if (req.method === 'PUT') {
      const type = (req.headers.get('Content-Type') || '').split(';')[0];
      if (!TYPES.includes(type) || (type === 'application/pdf' && !/^pieces\//.test(path))) return out({ error: 'type' }, 415, origin);
      const len = +req.headers.get('Content-Length') || 0;
      if (len > MAX) return out({ error: 'trop lourd' }, 413, origin);
      await env.MEDIA.put(path, req.body, { httpMetadata: { contentType: type, cacheControl: 'public, max-age=31536000, immutable' }, customMetadata: { by: who.email } });
      return out({ ok: true, path }, 200, origin);
    }
    if (req.method === 'DELETE') {
      if (/^pieces\//.test(path) && !OWNERS.includes(who.email.toLowerCase())) return out({ error: 'refusé' }, 403, origin); // une pièce jointe ne s'efface pas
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
/* Logos des deux sociétés (JPEG, copies de img/saloum-automobile.png et img/logo-su.png) et code QR de la boutique en ligne, pour le relevé en PDF. */
const PDF_LOGO = { SA: { w: 520, h: 174, d: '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' }, SUNUS: { w: 520, h: 202, d: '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' } };
const PDF_QR = ["111111101000100000011101001111111", "100000101110101011100011101000001", "101110100100111110000010101011101", "101110101100100101001010001011101", "101110100110110011010100101011101", "100000100110111111011000101000001", "111111101010101010101010101111111", "000000001001100111100011100000000", "101101110000001101111100101001011", "101001011110010011111011001101111", "001111101100110010101001110111011", "010001000010000000100001101101001", "111001100011101101101011010111011", "010000000110011001010010100100010", "011100111001000010111000101101000", "110011010010100110000111011101100", "010010111010001100100110011010100", "010000011000011101101011101011011", "100001110000101111001100111110110", "001101001101010101000011111010000", "101011110111100011110101010001110", "110111001010010010111011001000101", "000000101011001010000111001011011", "011000010100110000011011001101001", "100111100101100001010010111110001", "000000001100111110110001100011010", "111111101000001000010001101010000", "100000101101101100111111100011111", "101110100001001100101111111110111", "101110101011110100100111000101001", "101110101011001101001100101101100", "100000100001111011000011110111001", "111111101101010011111101001010100"];
