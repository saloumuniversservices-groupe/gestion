/* Gestion SU — module sommes : les espaces des milliers s'écrivent tout seuls dans les cases de sommes.
   Demande du propriétaire, 18/12/2026 : « quand on écrit les sommes, les espaces doivent être automatiques » (v882).
   Toute case `type="number"` avec `inputmode="numeric"` (les montants en francs, partout dans le logiciel) devient une case texte
   qui montre « 100 000 » pendant qu'on écrit. Le clavier du téléphone reste celui des chiffres.
   Le code des pages lit toujours `.value` sans espaces (« 100000 ») : rien d'autre ne change. Une case à laisser telle quelle : `data-nosp`.
   Toucher une case déjà remplie sélectionne toute la somme : le premier chiffre tapé la remplace (v886). */
(function () {
  'use strict';
  var D = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  if (!D || !D.get || !D.set) return;
  /* « 1234567 » → « 1 234 567 » ; un nombre à virgule est arrondi ; le signe « - » est gardé. */
  function fmt(x) {
    var s = String(x == null ? '' : x).trim();
    if (/^-?\d+[.,]\d+$/.test(s)) s = String(Math.round(+s.replace(',', '.')));
    var neg = /^\s*-/.test(s); s = s.replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '');
    return (neg ? '-' : '') + s.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }
  function raw(el) { var s = D.get.call(el); return (/^\s*-/.test(s) ? '-' : '') + s.replace(/[^\d]/g, ''); }
  function wire(el) {
    if (el.__suSp || el.hasAttribute('data-nosp')) return; el.__suSp = 1;
    var v = D.get.call(el);
    try { el.type = 'text'; } catch (e) { return; }
    el.setAttribute('inputmode', 'numeric'); el.setAttribute('autocomplete', 'off');
    Object.defineProperty(el, 'value', { configurable: true, get: function () { return raw(el); }, set: function (x) { D.set.call(el, fmt(x)); } });
    D.set.call(el, fmt(v));
    /* Une somme déjà écrite (prix proposé, ex. « 15 000 ») est toute sélectionnée quand on touche la case : le premier chiffre tapé la remplace
       (le propriétaire, 18/12/2026 : « l'exemple 15 000 doit être effacé automatiquement lorsqu'on tape un nouveau chiffre », v886). */
    el.addEventListener('focus', function () { if (!D.get.call(el)) return; setTimeout(function () { try { if (document.activeElement === el) el.setSelectionRange(0, D.get.call(el).length); } catch (e) {} }, 60); });
    /* Pendant qu'on écrit : on remet les espaces et le curseur reste après le même chiffre. */
    el.addEventListener('input', function () {
      var s = D.get.call(el), f = fmt(s); if (f === s) return;
      var p = el.selectionStart == null ? s.length : el.selectionStart, n = s.slice(0, p).replace(/[^\d-]/g, '').length, i = 0, c = 0;
      D.set.call(el, f);
      while (i < f.length && c < n) { if (/[\d-]/.test(f.charAt(i))) c++; i++; }
      try { el.setSelectionRange(i, i); } catch (e) {}
    }, true);
  }
  var SEL = 'input[type="number"][inputmode="numeric"]';
  function scan(root) { if (!root || !root.querySelectorAll) return; if (root.matches && root.matches(SEL)) wire(root); [].forEach.call(root.querySelectorAll(SEL), wire); }
  function start() {
    scan(document.body);
    new MutationObserver(function (ms) { ms.forEach(function (m) { [].forEach.call(m.addedNodes, function (n) { if (n.nodeType === 1) scan(n); }); }); })
      .observe(document.body, { childList: true, subtree: true });
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  window.SU_SOMME = { fmt: fmt, wire: wire };
})();
