// Saloum Univers Services Groupe : relais d'envoi des images vers R2 (bucket saloum-medias).
// Seuls le gérant, l'entreprise, le magasinier et le responsable agro, connectés au logiciel, peuvent envoyer ou effacer.
// Lecture publique des images : https://medias.saloumuniversservices-groupe.com/<chemin>
const PROJECT = 'suns-boutique';
const OWNERS = ['mandiayembow4@gmail.com', 'sunsgroupesarl@gmail.com'];
const ROLES = ['magasinier', 'agro'];
const ORIGINS = ['https://gestion.saloumuniversservices-groupe.com'];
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
async function allowed(email, tok) {
  email = email.toLowerCase();
  if (OWNERS.includes(email)) return true;
  const r = await fetch('https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents/staff/' + encodeURIComponent(email), { headers: { Authorization: 'Bearer ' + tok } });
  if (!r.ok) return false;
  const f = (await r.json()).fields || {};
  return !(f.active && f.active.booleanValue === false) && ROLES.includes(f.role && f.role.stringValue);
}
function cors(origin) {
  const o = ORIGINS.includes(origin) ? origin : ORIGINS[0];
  return { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Methods': 'PUT, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
}
function out(body, status, origin) { return new Response(JSON.stringify(body), { status, headers: Object.assign({ 'Content-Type': 'application/json' }, cors(origin)) }); }

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    const url = new URL(req.url), path = decodeURIComponent(url.pathname.replace(/^\/o\//, ''));
    if (!url.pathname.startsWith('/o/') || !PREFIX.test(path) || path.includes('..')) return out({ error: 'chemin' }, 400, origin);
    const tok = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/, '');
    let who;
    try { who = await verify(tok); } catch (e) { return out({ error: 'connexion' }, 401, origin); }
    if (!(await allowed(who.email, tok))) return out({ error: 'refusé' }, 403, origin);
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
