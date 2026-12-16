/* Essai du relais : connexion de la console Wi-Fi gardée sur l'appareil (v823). Rien n'est envoyé nulle part : le routeur est imité.
   Lancer : node outils/essai-console.js outils/saloum-envoi.js */
var fs = require('fs');
var src = fs.readFileSync(process.argv[2], 'utf8');
var a = src.indexOf('async function consoleSite('), b = src.indexOf('async function ticketsSite(');
if (a < 0 || b < 0) { console.log('bloc introuvable'); process.exit(1); }
var bloc = src.slice(a, b);
var BON = 'Basic ' + Buffer.from('gerant:secret-é').toString('base64');
var appels = [];
function routeur(req) {
  var au = req.headers.get('Authorization') || '';
  appels.push({ url: new URL(req.url).pathname, auth: au ? (au === BON ? 'bon' : 'mauvais') : 'aucun' });
  if (au !== BON) return Promise.resolve(new Response('{"error":401}', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="x"', 'Content-Type': 'application/json' } }));
  return Promise.resolve(new Response('{"name":"routeur"}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
}
var make = new Function('fetch', bloc + '\nreturn { consoleSite: consoleSite, tunnelPass: tunnelPass, csSeal: csSeal, csOpen: csOpen, CS_PAGE: CS_PAGE };');
var R = make(routeur);
var env = { WF_KEY: 'cle-essai-123', MEDIA: { get: function (k) { return Promise.resolve(k === 'console/natif.html' ? { text: function () { return Promise.resolve('<html><head></head><body><div>x</div><script src="qrcode.min.js?v=1"></script><script>var a=1</script></body></html>'); } } : null); } } };
var H = 'https://vente.exemple.test';
function rq(path, o) { o = o || {}; var h = Object.assign({}, o.h || {}); return new Request(H + path, { method: o.m || 'GET', headers: h, body: o.b }); }
var ok = 0, ko = 0;
function vu(nom, cond, detail) { if (cond) ok++; else ko++; console.log((cond ? 'OK   ' : 'FAUX ') + nom + (detail ? ' → ' + detail : '')); }
(async function () {
  /* 1. La page reçoit la fenêtre de connexion, une seule fois, avant son premier script. */
  var p = await (await R.consoleSite(rq('/natif.html'), env, new URL(H + '/natif.html'))).text();
  vu('fenêtre glissée avant le premier script', p.indexOf('__suLogin') > 0 && p.indexOf('__suLogin') < p.indexOf('qrcode.min.js') && p.split('__suLogin').length === 3);
  /* Le script glissé est du JavaScript correct. */
  var js = R.CS_PAGE.replace(/^<script>/, '').replace(/<\/script>$/, ''); var synt = true; try { new Function(js); } catch (e) { synt = e.message; }
  vu('script de la fenêtre sans faute', synt === true, synt === true ? '' : synt);
  /* Dans le cadre du logiciel (Tickets Wi-Fi), la console dit « je suis affichée » ; ouverte seule, elle ne dit rien (v825). */
  var recu = [], fw = { fetch: function () {} }; fw.parent = { postMessage: function (m) { recu.push(m); } };
  try { new Function('window', 'document', 'location', js)(fw, {}, { href: H + '/natif.html', origin: H }); } catch (e) { recu.push('erreur ' + e.message); }
  vu('dans le cadre du logiciel : signal « console affichée »', recu.length === 1 && recu[0] && recu[0].su === 'console-ok', recu.length === 1 ? '' : JSON.stringify(recu));
  var seul = [], sw = { fetch: function () {} }; sw.parent = sw; sw.postMessage = function (m) { seul.push(m); };
  try { new Function('window', 'document', 'location', js)(sw, {}, { href: H + '/natif.html', origin: H }); } catch (e) { seul.push('erreur ' + e.message); }
  vu('ouverte seule : aucun signal', seul.length === 0, seul.length ? JSON.stringify(seul) : '');
  /* 2. Sans connexion gardée, appel de la console : 401 sans la petite fenêtre du navigateur. */
  var r = await R.tunnelPass(rq('/rest/system/resource', { h: { Referer: H + '/natif.html', 'Sec-Fetch-Site': 'same-origin' } }), env);
  vu('console sans connexion : 401, pas de fenêtre du navigateur', r.status === 401 && !r.headers.get('WWW-Authenticate'));
  /* 3. Autre page du routeur : rien ne change (la fenêtre du navigateur reste). */
  r = await R.tunnelPass(rq('/rest/system/resource', { h: { Referer: H + '/um/PUBLIC/dashboard.html' } }), env);
  vu('autre page : comme avant', r.status === 401 && !!r.headers.get('WWW-Authenticate'));
  /* 4. Mauvais mot de passe : refusé, rien n'est gardé. */
  r = await R.tunnelPass(rq('/su-login', { m: 'POST', h: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' }, b: JSON.stringify({ u: 'gerant', p: 'faux' }) }), env);
  vu('mauvais mot de passe refusé', r.status === 401 && !r.headers.get('Set-Cookie') && !r.headers.get('WWW-Authenticate'));
  /* 5. Bon mot de passe : gardé dans un cookie que la page ne peut pas lire, 400 jours. */
  r = await R.tunnelPass(rq('/su-login', { m: 'POST', h: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' }, b: JSON.stringify({ u: 'gerant', p: 'secret-é' }) }), env);
  var sc = r.headers.get('Set-Cookie') || '', j = await r.json();
  vu('bon mot de passe gardé', r.status === 200 && j.ok === true && /^su_routeur=[\w-]+\.[\w-]+; Path=\/; Max-Age=34560000; HttpOnly; Secure; SameSite=Strict$/.test(sc));
  vu('le mot de passe n\'est pas lisible dans le cookie', sc.indexOf('secret') < 0 && sc.indexOf(Buffer.from('gerant:secret-é').toString('base64')) < 0);
  var ck = sc.split(';')[0];
  /* 6. Avec le cookie : l'appel de la console passe, sans rien retaper. */
  appels.length = 0;
  r = await R.tunnelPass(rq('/rest/system/resource', { h: { Cookie: 'CF_Authorization=abc; ' + ck, Referer: H + '/', 'Sec-Fetch-Site': 'same-origin' } }), env);
  vu('avec la connexion gardée : le routeur accepte', r.status === 200 && appels[0].auth === 'bon' && !r.headers.get('Set-Cookie'));
  /* 7. Un POST avec son contenu passe aussi. */
  var corps = null; var R2 = make(function (req) { return req.text().then(function (t) { corps = t; return routeur(req); }); });
  r = await R2.tunnelPass(rq('/rest/user-manager/user', { m: 'POST', h: { Cookie: ck, 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' }, b: '{"name":"t1"}' }), env);
  vu('envoi (POST) avec la connexion gardée', r.status === 200 && corps === '{"name":"t1"}');
  /* 8. Appel venu d'un autre site : le cookie ne sert pas. */
  appels.length = 0;
  r = await R.tunnelPass(rq('/rest/system/resource', { h: { Cookie: ck, 'Sec-Fetch-Site': 'cross-site' } }), env);
  vu('autre site : connexion gardée jamais utilisée', r.status === 401 && appels[0].auth === 'aucun');
  /* 9. L'application Android apporte son mot de passe : rien n'est touché. */
  appels.length = 0;
  r = await R.tunnelPass(rq('/rest/system/resource', { h: { Authorization: 'Basic ' + Buffer.from('gerant:autre').toString('base64'), Cookie: ck } }), env);
  vu('application Android : son propre mot de passe, inchangé', r.status === 401 && appels[0].auth === 'mauvais' && !!r.headers.get('WWW-Authenticate'));
  /* 10. Cookie abîmé ou d'une autre clé : ignoré. */
  appels.length = 0;
  r = await R.tunnelPass(rq('/rest/system/resource', { h: { Cookie: 'su_routeur=abc.def', 'Sec-Fetch-Site': 'same-origin' } }), env);
  var autre = await R.csSeal({ WF_KEY: 'autre-cle' }, { a: 'x', t: 1 });
  vu('cookie abîmé ignoré', r.status === 401 && appels[0].auth === 'aucun' && (await R.csOpen(env, autre)) === null);
  /* 11. Connexion gardée depuis plus de 30 jours : refaite pour 400 jours. */
  var vieux = await R.csSeal(env, { a: Buffer.from('gerant:secret-é').toString('base64'), t: Date.now() - 31 * 86400000 });
  r = await R.tunnelPass(rq('/rest/system/resource', { h: { Cookie: 'su_routeur=' + vieux, 'Sec-Fetch-Site': 'same-origin' } }), env);
  vu('connexion refaite après 30 jours', r.status === 200 && /Max-Age=34560000/.test(r.headers.get('Set-Cookie') || ''));
  /* 12. Mot de passe changé sur le routeur : 401, mais le cookie n'est pas effacé tout seul. */
  var perime = await R.csSeal(env, { a: Buffer.from('gerant:ancien').toString('base64'), t: Date.now() });
  r = await R.tunnelPass(rq('/rest/system/resource', { h: { Cookie: 'su_routeur=' + perime, Referer: H + '/natif.html', 'Sec-Fetch-Site': 'same-origin' } }), env);
  vu('mot de passe changé : la console redemande, rien effacé tout seul', r.status === 401 && !r.headers.get('WWW-Authenticate') && !r.headers.get('Set-Cookie'));
  /* 13. /su-oublier : demande d'abord, puis retire. */
  r = await R.tunnelPass(rq('/su-oublier'), env); var t1 = await r.text();
  var r2 = await R.tunnelPass(rq('/su-oublier', { m: 'POST', h: { 'Sec-Fetch-Site': 'same-origin' } }), env);
  vu('retirer la connexion de l\'appareil', /Oui, retirer/.test(t1) && !r.headers.get('Set-Cookie') && /Max-Age=0/.test(r2.headers.get('Set-Cookie') || ''));
  /* 14. Sans la clé du relais : comme avant (rien glissé, rien gardé). */
  var p0 = await (await R.consoleSite(rq('/natif.html'), { MEDIA: env.MEDIA }, new URL(H + '/natif.html'))).text();
  r = await R.tunnelPass(rq('/su-login', { m: 'POST', h: { 'Content-Type': 'application/json' }, b: '{"u":"a","p":"b"}' }), {});
  vu('sans clé du relais : comme avant', p0.indexOf('__suLogin') < 0 && r.status === 503);
  /* 15. Routeur injoignable : message clair. */
  var R3 = make(function () { return Promise.reject(new Error('coupure')); });
  r = await R3.tunnelPass(rq('/su-login', { m: 'POST', h: { 'Content-Type': 'application/json' }, b: '{"u":"gerant","p":"x"}' }), env); j = await r.json();
  vu('routeur injoignable : message clair', r.status === 503 && /pont Cloudflare/.test(j.msg || ''));
  console.log('\n' + ok + ' bons, ' + ko + ' faux');
  process.exit(ko ? 1 : 0);
})().catch(function (e) { console.log('ERREUR', e && e.stack || e); process.exit(1); });
