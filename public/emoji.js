'use strict';
// One emoji set for every device. Instead of trusting each device's emoji font (the Tesla browser, old
// Windows, odd Android builds and Apple all draw them differently, or not at all), every emoji the game
// shows is swapped for a bundled Twemoji SVG served from /emoji/ (CC-BY 4.0, see EMOJI-CREDITS.md).
// A few UI symbols that are not emoji (arrows, check, close, menu, send, dice) are drawn as inline SVG too,
// so no glyph depends on a font. This script loads first and watches the page, so anything the game
// renders later (toasts, logs, chat, tips, sheets) is converted as it appears. The data underneath, such as
// avatar strings on the server, stays plain text; only the drawing changes. Each <img> keeps the original
// emoji as its alt text, and if an image can't load (an emoji we don't bundle) the plain character is shown.
(function () {
  const BASE = '/emoji/';
  // Pictographs (with an optional skin tone / emoji style selector, joined by ZWJ) or one of our icon glyphs.
  // (c) (r) and TM are Extended_Pictographic but are plain text, so they are left alone.
  let RX;
  try {
    RX = new RegExp('(?![\\u00A9\\u00AE\\u2122])\\p{Extended_Pictographic}(?:\\uFE0F|[\\u{1F3FB}-\\u{1F3FF}])?(?:\\u200D\\p{Extended_Pictographic}(?:\\uFE0F|[\\u{1F3FB}-\\u{1F3FF}])?)*|[\\u2190\\u2192\\u2713\\u2715\\u27A4\\u2922\\u2630\\u2039\\u203A\\u2680-\\u2685]', 'gu');
  } catch (e) { return; } // very old browser: leave the text alone

  const svg = (body, extra) => '<svg class="emo emo-ic" viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" focusable="false"' + (extra || '') + '>' + body + '</svg>';
  const stroke = (d) => svg('<path d="' + d + '" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>');
  const PIPS = { 1: [[12, 12]], 2: [[7.5, 7.5], [16.5, 16.5]], 3: [[7.5, 7.5], [12, 12], [16.5, 16.5]], 4: [[7.5, 7.5], [16.5, 7.5], [7.5, 16.5], [16.5, 16.5]], 5: [[7.5, 7.5], [16.5, 7.5], [12, 12], [7.5, 16.5], [16.5, 16.5]], 6: [[8, 6.5], [16, 6.5], [8, 12], [16, 12], [8, 17.5], [16, 17.5]] };
  const die = (n) => svg('<rect x="2.5" y="2.5" width="19" height="19" rx="4.5" fill="none" stroke="currentColor" stroke-width="1.8"/>' + PIPS[n].map(p => '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="1.9" fill="currentColor"/>').join(''));
  const ICONS = {
    '\u2190': stroke('M20 12H5M11 5.5 4.5 12 11 18.5'),
    '\u2192': stroke('M4 12h15M13 5.5 19.5 12 13 18.5'),
    '\u2713': stroke('M4.5 12.5l5 5L19.5 6.5'),
    '\u2715': stroke('M6 6l12 12M18 6 6 18'),
    '\u27A4': svg('<path d="M3.5 3.5 21 12 3.5 20.5 6.5 12z" fill="currentColor"/>'),
    '\u2922': stroke('M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7'),
    '\u2630': stroke('M4 6.5h16M4 12h16M4 17.5h16'),
    '\u2039': stroke('M15 5l-7 7 7 7'),
    '\u203A': stroke('M9 5l7 7-7 7'),
  };
  for (let i = 1; i <= 6; i++) ICONS[String.fromCharCode(0x267F + i)] = die(i);

  // Same naming as tools/vendor-emoji.js: code points joined by "-", FE0F dropped unless there is a ZWJ.
  function fileFor(s) {
    let cps = Array.from(s).map(c => c.codePointAt(0));
    if (cps.indexOf(0x200d) < 0) cps = cps.filter(c => c !== 0xfe0f);
    return cps.map(c => c.toString(16)).join('-');
  }
  const failed = new Set();
  const SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, INPUT: 1, OPTION: 1, TITLE: 1, NOSCRIPT: 1, SELECT: 1 };

  function skip(node) {
    const p = node.parentNode;
    if (!p) return true;
    if (p.nodeType !== 1) return false;
    if (SKIP[p.nodeName]) return true;
    // SVG <text> can't hold images. Text typed into an editable field stays as typed.
    if (p.namespaceURI === 'http://www.w3.org/2000/svg' || (p.closest && p.closest('[data-noemoji],[contenteditable="true"]'))) return true;
    return false;
  }

  function makeNode(ch) {
    if (ICONS[ch]) { const t = document.createElement('template'); t.innerHTML = ICONS[ch]; return t.content.firstChild; }
    const f = fileFor(ch);
    if (failed.has(f)) return null;
    const img = new Image();
    img.className = 'emo'; img.alt = ch; img.draggable = false; img.decoding = 'async';
    img.setAttribute('data-emo', f);
    img.onerror = () => {
      failed.add(f);
      const sp = document.createElement('span'); sp.className = 'emo-t'; sp.setAttribute('data-noemoji', ''); sp.textContent = ch;
      if (img.parentNode) img.parentNode.replaceChild(sp, img);
    };
    img.src = BASE + f + '.svg';
    return img;
  }

  function convert(tn) {
    const text = tn.nodeValue;
    RX.lastIndex = 0;
    if (!RX.test(text) || skip(tn)) return;
    RX.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let last = 0, m, changed = false;
    while ((m = RX.exec(text))) {
      const node = makeNode(m[0]);
      if (!node) continue;
      if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      frag.appendChild(node); last = m.index + m[0].length; changed = true;
    }
    if (!changed) return;
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    tn.parentNode.replaceChild(frag, tn);
  }

  function walk(root) {
    if (root.nodeType === 3) { convert(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1 && (SKIP[root.nodeName] || root.hasAttribute('data-noemoji') || root.namespaceURI === 'http://www.w3.org/2000/svg')) return;
    const w = document.createTreeWalker(root, 1 | 4, {
      acceptNode: (n) => n.nodeType === 1 ? (SKIP[n.nodeName] || n.hasAttribute('data-noemoji') || n.namespaceURI === 'http://www.w3.org/2000/svg' ? 2 : 3) : 1,
    });
    const list = [];
    for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeType === 3) list.push(n);
    list.forEach(convert);
  }

  const mo = new MutationObserver((recs) => {
    for (const r of recs) {
      if (r.type === 'characterData') convert(r.target);
      else r.addedNodes.forEach(walk);
    }
  });
  mo.observe(document, { childList: true, subtree: true, characterData: true });
  document.addEventListener('DOMContentLoaded', () => walk(document.body));

  window.Emoji = { walk, fileFor, ICONS, base: BASE };
})();
