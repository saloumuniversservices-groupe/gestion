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
async function waHook(req, env, url) {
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
    (v.messages || []).forEach(m => ev.push({ k: 'msg', id: m.id, from: m.from, t: +m.timestamp || 0, type: m.type, text: m.text && String(m.text.body || '').slice(0, 1000), name: (((v.contacts || [])[0] || {}).profile || {}).name || '' }));
    if (!v.statuses && !v.messages) ev.push({ k: String(c.field || 'autre'), v: JSON.stringify(v).slice(0, 600) });
  }));
  if (ev.length) await env.MEDIA.put('wa-log/' + key + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.json', JSON.stringify({ at: Date.now(), ev }), { httpMetadata: { contentType: 'application/json' } });
  return new Response('ok');
}
const RDV_TEXT = 'Bonjour {{1}},\nC\'est noté, nous vous attendons avec plaisir {{2}} à l\'atelier, pour {{3}}.\nNotre équipe sera prête à vous accueillir et à bien s\'occuper de votre voiture.\nAdresse : {{4}}.\nUn empêchement ? Dites-le-nous simplement, nous trouverons un autre moment ensemble.\nÀ très bientôt, et merci pour votre confiance.';
// Toute personne de l'équipe encore active peut envoyer le message d'accueil d'un rendez-vous qu'elle vient d'enregistrer.
async function waStaff(email, tok) {
  email = email.toLowerCase();
  if (OWNERS.includes(email)) return true;
  const f = await fsGet('staff/' + encodeURIComponent(email), tok);
  return !!f && !(f.active && f.active.booleanValue === false);
}
// Qui peut lire les messages : le gérant, le comptable, et ceux que le gérant a choisis (Équipe). Qui peut répondre : le gérant et ceux qu'il a choisis.
async function waRole(email, tok) {
  email = email.toLowerCase();
  if (OWNERS.includes(email)) return { read: true, reply: true };
  const f = await fsGet('staff/' + encodeURIComponent(email), tok);
  if (!f || (f.active && f.active.booleanValue === false)) return { read: false, reply: false };
  const chosen = !!(f.waReply && f.waReply.booleanValue === true);
  return { read: chosen || txt(f.role) === 'comptable', reply: chosen };
}
// Les 400 derniers rapports de 30 jours ; les plus vieux sont effacés.
async function waLog(env) {
  const prefix = 'wa-log/' + (await hookKey(env)) + '/', l = await env.MEDIA.list({ prefix, limit: 1000 });
  const objs = l.objects.sort((x, y) => (x.key < y.key ? 1 : -1)), old = objs.filter(o => Date.now() - new Date(o.uploaded).getTime() > 30 * 864e5).map(o => o.key);
  if (old.length) await env.MEDIA.delete(old.slice(0, 500));
  const items = [], pick = objs.filter(o => Date.now() - new Date(o.uploaded).getTime() <= 30 * 864e5).slice(0, 400);
  for (let i = 0; i < pick.length; i += 25) {
    const part = await Promise.all(pick.slice(i, i + 25).map(o => env.MEDIA.get(o.key).then(x => x ? x.text() : '').catch(() => '')));
    part.forEach(t => { if (t) { try { items.push(JSON.parse(t)); } catch (e) {} } });
  }
  return { n: objs.length, items };
}
const clean = (v, n) => String(v || '').replace(/[\n\r\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, n);
function fmtF(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
async function waRoutes(req, env, url, origin) {
  const tok = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/, '');
  let who; try { who = await verify(tok); } catch (e) { return out({ error: 'connexion' }, 401, origin); }
  if (req.method === 'GET' && url.pathname === '/wa/log') {
    const ro = await waRole(who.email, tok); if (!ro.read) return out({ error: 'refusé' }, 403, origin);
    return out(Object.assign(await waLog(env), { reply: ro.reply }), 200, origin);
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
  if (req.method === 'POST' && url.pathname === '/wa/rdv') {
    if (!(await waStaff(who.email, tok))) return out({ error: 'refusé' }, 403, origin);
    if (!env.WA_TOKEN) return out({ error: 'non configuré' }, 503, origin);
    const b = await req.json().catch(() => ({}));
    const phoneId = String(b.phoneId || env.WA_PHONE_ID || '').replace(/\D/g, ''), to = String(b.to || '').replace(/\D/g, '');
    const name = clean(b.name, 60) || 'cher client', when = clean(b.when, 60), what = clean(b.what, 120) || 'votre véhicule', addr = clean(b.address, 120) || 'Cité Keur Gorgui, Dakar';
    if (!/^\d{6,20}$/.test(phoneId)) return out({ error: 'numéro d\'envoi' }, 400, origin);
    if (!/^221\d{9}$/.test(to)) return out({ error: 'numéro client' }, 400, origin);
    if (when.length < 5) return out({ error: 'date' }, 400, origin);
    const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', {
      method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: 'rdv_accueil', language: { code: 'fr' },
        components: [{ type: 'body', parameters: [name, when, what, addr].map(t => ({ type: 'text', text: t })) }] } })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return out({ error: (d.error && (d.error.error_user_msg || d.error.message)) || 'whatsapp ' + r.status, code: d.error && d.error.code }, 502, origin);
    return out({ ok: true, id: d.messages && d.messages[0] && d.messages[0].id }, 200, origin);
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
      if (b.which === 'rdv') {
        const r2 = await g(f.waba.id + '/message_templates', 'POST', { name: 'rdv_accueil', language: 'fr', category: 'UTILITY', components: [
          { type: 'BODY', text: RDV_TEXT, example: { body_text: [['Moussa Diop', 'le 02/12/2026 à 10:00', 'votre véhicule DK-1234-A (vidange)', 'Cité Keur Gorgui, Dakar']] } },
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
    const amount = Math.round(+b.amount || 0), reply = String(b.reply || '77 948 36 90').replace(/[^\d ]/g, '').trim().slice(0, 20);
    if (!/^\d{6,20}$/.test(phoneId)) return out({ error: 'numéro d\'envoi' }, 400, origin);
    if (!/^221\d{9}$/.test(to)) return out({ error: 'numéro client' }, 400, origin);
    if (!(amount > 0) || amount > 1e9) return out({ error: 'montant' }, 400, origin);
    const r = await fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', {
      method: 'POST', headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: env.WA_TEMPLATE || 'rappel_solde', language: { code: 'fr' },
        components: [{ type: 'body', parameters: [{ type: 'text', text: name }, { type: 'text', text: fmtF(amount) }, { type: 'text', text: reply }] }] } })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return out({ error: (d.error && (d.error.error_user_msg || d.error.message)) || 'whatsapp ' + r.status, code: d.error && d.error.code }, 502, origin);
    return out({ ok: true, id: d.messages && d.messages[0] && d.messages[0].id }, 200, origin);
  }
  return out({ error: 'chemin' }, 404, origin);
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    const url = new URL(req.url);
    if (url.pathname.startsWith('/pay/')) return payRoutes(req, env, url, origin);
    if (url.pathname.startsWith('/wa/hook/')) return waHook(req, env, url);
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
