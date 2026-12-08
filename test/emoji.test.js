'use strict';
// One emoji set everywhere: every emoji in the code has a bundled picture, the server serves them (no CDN),
// and a full walk through the game with all system emoji fonts blocked leaves no emoji as plain text.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { createGameServer } = require('../server');
const { audit } = require('../scripts/emoji-audit');

const root = path.join(__dirname, '..');
const fileFor = (s) => {
  let cps = Array.from(s).map(c => c.codePointAt(0));
  if (!cps.includes(0x200d)) cps = cps.filter(c => c !== 0xfe0f);
  return cps.map(c => c.toString(16)).join('-') + '.svg';
};
const RX = /(?![\u00A9\u00AE\u2122])\p{Extended_Pictographic}(?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])?)*/gu;

function sources() {
  const out = [];
  const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) { if (!['audio', 'emoji', 'fonts'].includes(f)) walk(p); } else if (/\.(js|html|css)$/.test(f)) out.push(p); } };
  walk(path.join(root, 'public')); walk(path.join(root, 'lib')); out.push(path.join(root, 'server.js'));
  return out;
}

test('every emoji used in the code has a bundled Twemoji SVG', () => {
  const missing = new Set(); let used = 0;
  for (const f of sources()) for (const m of fs.readFileSync(f, 'utf8').matchAll(RX)) {
    used++;
    if (!fs.existsSync(path.join(root, 'public', 'emoji', fileFor(m[0])))) missing.add(`${m[0]} (${fileFor(m[0])}) in ${path.relative(root, f)}`);
  }
  assert.ok(used > 50, 'found the emoji in the code');
  assert.deepEqual([...missing], []);
});

test('picker characters are 16 and all bundled', () => {
  const { AVATARS } = require('../lib/avatars');
  assert.equal(AVATARS.length, 16);
  for (const a of AVATARS) assert.ok(fs.existsSync(path.join(root, 'public', 'emoji', fileFor(a))), a);
});

test('credits and licenses ship with the emoji and the font', () => {
  assert.match(fs.readFileSync(path.join(root, 'EMOJI-CREDITS.md'), 'utf8'), /CC-BY 4\.0/);
  assert.match(fs.readFileSync(path.join(root, 'public', 'emoji', 'LICENSE.txt'), 'utf8'), /CC-BY 4\.0/);
  assert.ok(fs.existsSync(path.join(root, 'public', 'fonts', 'Inter-OFL.txt')));
});

test('the server serves the emoji, the font and emoji.js; no CDN anywhere', async () => {
  const srv = createGameServer({ botDelay: 1 });
  await new Promise(r => srv.listen(0, r));
  const port = srv.server.address().port;
  const get = (p) => new Promise((res, rej) => http.get({ port, path: p }, (r) => { let b = Buffer.alloc(0); r.on('data', d => { b = Buffer.concat([b, d]); }); r.on('end', () => res({ status: r.statusCode, type: r.headers['content-type'], body: b })); }).on('error', rej));
  try {
    const svg = await get('/emoji/1f996.svg'); // not in the picker anymore, still bundled for chat
    assert.equal(svg.status, 200); assert.match(svg.type, /svg/);
    assert.equal((await get('/emoji/1f984.svg')).status, 200);
    assert.equal((await get('/fonts/inter-latin-wght-normal.woff2')).status, 200);
    assert.equal((await get('/emoji.js')).status, 200);
    const html = (await get('/')).body.toString();
    assert.match(html, /<script src="\/emoji\.js"><\/script>/);
    const css = (await get('/style.css')).body.toString();
    assert.doesNotMatch(html, /<(?:script|link|img)[^>]*(?:src|href)="(?:https?:)?\/\//);
    assert.doesNotMatch(css, /url\(\s*['"]?(?:https?:)?\/\//);
    assert.match(css, /font-family: "Roch Inter", system-ui/);
  } finally { srv.close(); }
});

test('browser walk with emoji fonts blocked: no emoji left as text, all pictures load, picker fits', { timeout: 280000 }, async () => {
  const r = await audit({ shots: false });
  assert.deepEqual([...new Set(r.findings)], []);
  assert.ok(r.emoji > 500, 'emoji pictures are on screen: ' + r.emoji);
  assert.ok(r.icons > 100, 'icons are on screen: ' + r.icons);
  for (const tag of ['pc', 'phone']) {
    const p = r.picker[tag];
    assert.equal(p.n, 16); assert.equal(p.out, 0, tag + ' picker buttons inside the card'); assert.equal(p.rows, 2, tag + ' two rows');
    assert.ok(p.min >= 36, tag + ' tap target ' + p.min);
  }
});
