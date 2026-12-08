'use strict';
// Vendors the Twemoji SVGs this game uses into public/emoji/ so no emoji ever depends on a device font or a CDN.
// Usage: node tools/vendor-emoji.js /path/to/node_modules/@twemoji/svg   (npm i @twemoji/svg in a scratch folder)
// It copies every emoji found in public/, lib/ and server.js, plus a common chat set (faces, hands, hearts).
const fs = require('fs');
const path = require('path');
const src = process.argv[2];
if (!src || !fs.existsSync(src)) { console.error('give the @twemoji/svg folder'); process.exit(1); }
const root = path.join(__dirname, '..');
const out = path.join(root, 'public', 'emoji');
fs.mkdirSync(out, { recursive: true });

// same file naming as public/emoji.js: code points joined by '-', FE0F dropped unless the sequence has a ZWJ
const fileFor = (s) => {
  let cps = Array.from(s).map(c => c.codePointAt(0));
  if (!cps.includes(0x200d)) cps = cps.filter(c => c !== 0xfe0f);
  return cps.map(c => c.toString(16)).join('-') + '.svg';
};
const RX = /\p{Extended_Pictographic}(?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])?)*/gu;
const files = [];
const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) { if (f !== 'audio' && f !== 'emoji') walk(p); } else if (/\.(js|html|css)$/.test(f)) files.push(p); } };
walk(path.join(root, 'public')); walk(path.join(root, 'lib')); files.push(path.join(root, 'server.js'));
const want = new Set();
for (const f of files) for (const m of fs.readFileSync(f, 'utf8').matchAll(RX)) want.add(fileFor(m[0]));
// extras players are likely to type in chat
const extra = [];
for (let c = 0x1f600; c <= 0x1f64f; c++) extra.push(String.fromCodePoint(c));
for (const c of [0x2764, 0x1f493, 0x1f494, 0x1f495, 0x1f496, 0x1f497, 0x1f499, 0x1f49a, 0x1f49b, 0x1f49c, 0x1f4a9, 0x1f4aa, 0x1f4af, 0x1f44b, 0x1f44c, 0x1f44e, 0x1f450, 0x1f64c, 0x1f64f, 0x270c, 0x270a, 0x2728, 0x1f31f, 0x1f340, 0x1f3b2, 0x1f3c6, 0x1f947, 0x1f929, 0x1f970, 0x1f97a, 0x1f973, 0x1f975, 0x1f976, 0x1f9d0, 0x1f914, 0x1f92f, 0x1f92d, 0x1f91e, 0x1f91f, 0x1f918, 0x1f92b, 0x1f92c, 0x1f974, 0x1f971, 0x1f60e, 0x1f4a5, 0x1f4a4, 0x1f480, 0x1f47b, 0x1f648, 0x1f649, 0x1f64a, 0x1f431, 0x1f436, 0x1f434, 0x1f40d, 0x1f98d, 0x1f9ff]) extra.push(String.fromCodePoint(c));
for (const e of extra) want.add(fileFor(e));
let n = 0; const missing = [];
for (const f of [...want].sort()) {
  const p = path.join(src, f);
  if (fs.existsSync(p)) { fs.copyFileSync(p, path.join(out, f)); n++; } else missing.push(f);
}
console.log(`copied ${n} emoji SVGs to public/emoji/` + (missing.length ? `; not in Twemoji (stay text): ${missing.join(' ')}` : ''));
