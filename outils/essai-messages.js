/* Essai des fonctions de lecture des messages courts, prises dans le relais lui-même (dossier donné en argument), sans rien écrire nulle part. */
const fs = require('fs'), path = require('path');
const dir = process.argv[2];
const src = fs.readdirSync(dir).filter(f => /\.js$/.test(f) && f !== path.basename(__filename)).map(f => fs.readFileSync(path.join(dir, f), 'utf8')).find(s => s.indexOf('function agroLine(') >= 0);
const a = src.indexOf('const agroNum ='), b = src.indexOf('/* Les clients dont le nom ressemble');
if (a < 0 || b < a) throw new Error('bloc introuvable');
const aiNorm = x => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const isAgroCat = c => c === 'agro' || c === 'legumes' || c === 'cereales' || c === 'tilapia';
const M = new Function('aiNorm', src.slice(a, b) + '\nreturn { agroNum, agroJoin, agroLine, agroKey, prodNear, agroClient, agroLoose };')(aiNorm);
/* la même suite que agroCmd pour une vente (copie du relais, lignes « moyen », « client », « parts ») */
function parseSale(txt, mode, ALLP) {
  const boss = mode === 'boss', { agroJoin, agroLine, agroKey, agroClient, agroLoose } = M;
  txt = String(txt || '').replace(/^\s*(?:j['’ ]?ai|on a|nous avons)\s+(?=vendu|pay|encaiss|r[ée]colt|d[ée]pens)/i, '');
  let t = txt.replace(/^\s*(vente|vendu|vends|vendre|d[ée]penses?)\s*:?\s*/i, '');
  let paiements = null;
  const pm = t.match(/(?:^|\s)(?:pay[ée]s?|paiements?|r[eè]glement)\s*:?([^\n]*)/i);
  if (pm) {
    const MO = '\\b(wave|om|orange money|esp[eè]ces?|cash|ch[eè]que|virement)\\b', seg = agroJoin(pm[1]), P = [];
    const re = new RegExp('\\b(\\d+)\\s*(?:f\\b|fcfa)?\\s*(?:en\\s+|par\\s+)?' + MO + '|' + MO + '\\s*:?\\s*(\\d+)\\b', 'gi'); let mm;
    while ((mm = re.exec(seg))) { const w = String(mm[2] || mm[3]).toLowerCase(); P.push({ moyen: /wave/.test(w) ? 'wave' : /^om|orange/.test(w) ? 'om' : /^ch/.test(w) ? 'cheque' : /virement/.test(w) ? 'virement' : 'especes', montant: +(mm[1] || mm[4]) }); }
    if (P.length) { paiements = P; t = t.replace(pm[0], ' ' + seg.replace(re, ' ').replace(/\s*(\+|et|,)\s*/gi, ' ')); }
  }
  let moyen = 'especes';
  if (/\bwave\b/i.test(t)) moyen = 'wave'; else if (/\bom\b|orange money|\borange\b/i.test(t)) moyen = 'om'; else if (/\bcr[eé]dit|pas (encore )?pay[eé]|il paiera/i.test(t)) moyen = 'credit';
  t = t.replace(/(?:^|\s)(wave|om|orange money|orange|cr[eé]dit|pas (?:encore )?pay[eé]|il paiera|esp[eè]ces?|cash|liquide|virement|(?:pay[eé]e?s?|payment|payement|paiements?|r[eè]glement|r[eé]gl[eé])(?: (?:en|par))?)(?=\s|$|[.,!:)])/gi, ' ');
  const telRe = /(?:\+|00)?(?:221[\s.-]?)?(?:7[05678]|33)[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}/, tm = t.match(telRe), tel = tm ? tm[0].replace(/\D/g, '').replace(/^00/, '').replace(/^(\d{9})$/, '221$1') : '';
  if (tm) t = t.replace(tm[0], ' ');
  const AGP = boss ? [] : (ALLP || []).filter(p => p.active !== false && !p.archived && (isAgroCat(p.cat) || p.own));
  const isProd = boss ? null : w => { const k = aiNorm(w); return k.length >= 4 && AGP.some(p => aiNorm(p.name).split(' ').some(x => x.length >= 4 && agroKey(x) === agroKey(k))); };
  const CM = agroClient(t, isProd); let cname = CM.cname, loose = false; t = CM.rest;
  if (!boss && !cname) { const LO = agroLoose(t, isProd); if (LO.name) { t = LO.rest; cname = LO.name; loose = true; } }
  const lignes = [], bad = [], flous = []; let remise = 0;
  const parts = []; t.split(/\n|\+|;/).map(x => x.trim()).filter(Boolean).forEach(p => { const prev = parts[parts.length - 1];
    if (prev != null && (!/\d/.test(prev) || agroLine(p).produit.length < 2)) parts[parts.length - 1] = prev + ' ' + p; else parts.push(p); });
  for (let raw of parts) {
    let ref = ''; if (boss) { const rm = raw.match(/\b\d{7,11}\b/); if (rm) { ref = rm[0]; raw = raw.replace(rm[0], ' '); } }
    const L = agroLine(raw), codes = boss ? (raw.match(/\b[A-Za-z]\d{2,3}\b/g) || []).join(' ') : '', prod = ref || (L.produit + (codes ? ' ' + codes : '')).trim();
    if (L.flou) { flous.push(L.flou); continue; }
    if (prod.length < 2) { bad.push(raw); continue; }
    if (L.q == null && L.amt == null && !(boss && L.px != null)) { if (boss && ref) L.q = 1; else { bad.push(raw); continue; } }
    const l = { produit: prod };
    if (L.q != null) l.quantite = L.q;
    if (L.px != null) l.prix = L.px;
    else if (L.q != null && L.amt != null) { const p = Math.ceil(L.amt / L.q - 1e-9); l.prix = p; remise += Math.round(L.q * p) - L.amt; }
    else if (L.amt != null) l.montant = L.amt;
    lignes.push(l);
  }
  return { lignes, bad, flous, moyen, cname, tel, paiements, remise, loose };
}
const PRODS = [{ name: 'MANIOC', price: 15000, unit: 'sac', own: true, cat: 'legumes' }, { name: 'papaya', price: 375, unit: 'kg', own: true, cat: 'agro' }, { name: 'PLAQUETTE DE FREIN AV F30 F31', price: 25000, cat: 'bmw' }];
const AG = PRODS.filter(p => isAgroCat(p.cat) || p.own);
let ko = 0;
const t = (txt, want, mode) => {
  const r = parseSale(txt, mode || 'agro', PRODS), l = r.lignes[0] || {}, near = mode === 'boss' ? '' : ((M.prodNear(AG, l.produit || '')[0] || PRODS.find(p => aiNorm(p.name) === aiNorm(l.produit)) || {}).name || '');
  const got = [near || l.produit || '', l.quantite != null ? 'q' + l.quantite : '', l.prix != null ? 'px' + l.prix : '', l.montant != null ? 'm' + l.montant : '', r.cname ? 'c:' + r.cname : '', r.tel ? 'tel' : '', r.moyen, r.paiements ? 'pay' + r.paiements.length : '', r.flous.length ? 'FLOU' : '', r.bad.length ? 'BAD' : '', r.lignes.length > 1 ? 'L' + r.lignes.length : ''].filter(Boolean).join(' ');
  const ok = got === want; if (!ok) ko++; console.log((ok ? 'ok   ' : 'FAUX ') + JSON.stringify(txt) + (ok ? '' : '\n       reçu    : ' + got + '\n       attendu : ' + want));
};
/* ses trois messages du 13/12 */
t('Vente de papaya 15 000f espèces clientes ablaye toure', 'papaya m15000 c:Ablaye Toure especes');
t('Vente de papaya client ablaye toure payment espèces 15000f', 'papaya m15000 c:Ablaye Toure especes');
t('Vente de papaye (15 00f) client ablaye toure', 'c:Ablaye Toure especes FLOU');
t('Vente de papaye (15 000f) client ablaye toure', 'papaya m15000 c:Ablaye Toure especes');
/* les exemples de l'aide (ils doivent rester lus comme avant) */
t('vente papaye 27 kg', 'papaya q27 especes');
t('vente papaye 27 kg 15000', 'papaya q27 px556 especes');
t('vente papaye 15000', 'papaya m15000 especes');
t('vente mangue 10 kg à 600', 'mangue q10 px600 especes');
t('vente papaye 27 kg crédit à Moussa Diop 77 123 45 67', 'papaya q27 c:Moussa Diop tel credit');
t('vente papaye 27 kg 15000 payé 10000 wave 5000 espèces', 'papaya q27 px556 especes pay2');
t('Vente de papaya\n400f', 'papaya m400 especes');
/* autres façons d'écrire */
t('vente papaya 5kg 2000 wave pour awa ndiaye', 'papaya q5 px400 c:Awa Ndiaye wave');
t('vente client ablaye toure papaye 15000 wave', 'papaya m15000 c:Ablaye Toure wave');
t('vente papaye 40 kg client Mame Diarra Ndiaye 15 000 F om', 'papaya q40 px375 c:Mame Diarra Ndiaye om');
t('vente papaye 10 kg\nmanioc 2 sacs 30000\nclient ablaye toure', 'papaya q10 c:Ablaye Toure especes L2');
t('vente manioc 2 sacs à 15000 a moussa diop', 'MANIOC q2 px15000 c:Moussa Diop especes');
t('vente papaye il a pris 5 kg', 'papaya q5 especes');
t('vente papaye 1 500 000 F', 'papaya m1500000 especes');
t('Vente papaya 15.000 fcfa cliente Awa', 'papaya m15000 c:Awa especes');
t('vente 3 kg papaye a ablaye toure 1200', 'papaya q3 px400 c:Ablaye Toure especes');
t('vente papaya 15000 ablaye toure', 'papaya m15000 c:Ablaye Toure especes');
t('Vente papaya 15 000f ablaye toure 77 123 45 67 wave', 'papaya m15000 c:Ablaye Toure tel wave');
t('vente papaye bien mûre 5 kg', 'papaya q5 especes');
t('vente papaye extra 12 kg 6000', 'papaya q12 px500 especes');
t('vente manioc 1 sac', 'MANIOC q1 especes');
t("J'ai vendu papaya 15000f à ablaye toure", 'papaya m15000 c:Ablaye Toure especes');
t('vente papaye 5 kg paiement espèces 2000f client fatou', 'papaya q5 px400 c:Fatou especes');
t('vente papaye', 'BAD especes'.split(' ').reverse().join(' ') === '' ? '' : 'especes BAD');
/* Mandiaye : pièces */
t('vente plaquette F30 25000 wave client Moussa Diop', 'plaquette F F30 m25000 c:Moussa Diop wave', 'boss');
t('vente 34116860242 25000', '34116860242 m25000 especes', 'boss');
t('vente 2 filtre huile 15000 crédit client Moussa Diop', 'filtre huile q2 px7500 c:Moussa Diop credit', 'boss');
t('vente client moussa diop plaquette F30 25 000f', 'plaquette F F30 m25000 c:Moussa Diop especes', 'boss');
console.log(ko ? ko + ' FAUX' : 'TOUT EST BON');
process.exit(ko ? 1 : 0);
