'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..', 'public');

function loadArt() {
  const ctx = { window: {}, Math, Number, String };
  ctx.window = ctx;
  vm.runInNewContext(fs.readFileSync(path.join(root, 'art.js'), 'utf8'), ctx);
  return ctx.window.ART;
}

test('resource icons are self-contained SVG, not emoji fonts', () => {
  const ART = loadArt();
  const res = ['wood', 'brick', 'sheep', 'wheat', 'ore'];
  for (const r of res) {
    const m = ART.mark(r, 24);
    assert.match(m, /^<svg\b/, r + ' mark is an svg');
    assert.match(m, /viewBox="-50 -50 100 100"/, r + ' has a viewBox');
    assert.equal((m.match(/<svg/g) || []).length, 1);
    assert.ok(!/&#|🌲|🧱|🐑|🌾|🪨/.test(m), r + ' svg must not fall back to emoji');
    assert.ok(ART.icon(r, 0, 0, 40).includes('<g'), r + ' icon group');
    assert.ok(ART.markGroup(r, 0, 0, 22).includes('<g'), r + ' markGroup');
  }
  assert.ok(ART.mark('ore', 24).includes('path'), 'ore is the mountain drawing');
  const any = ART.mark('any', 20);
  assert.match(any, /<svg\b/);
  assert.ok(any.includes('?'), 'generic port mark is a drawn question mark, not ❔');
});

test('UI source does not use the Unicode 13 rock emoji for ore', () => {
  const files = ['app.js', 'howto.js', 'index.html', 'style.css'];
  for (const f of files) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(!src.includes('🪨'), f + ' still mentions 🪨');
    if (f === 'app.js') {
      assert.ok(!src.includes('RES_EMOJI'), 'app.js should use ART.mark, not RES_EMOJI');
      assert.ok(src.includes('A.mark('), 'app.js should draw resource marks');
    }
  }
  // art.js may mention 🪨 only in the comment that explains why we do not use it
  const art = fs.readFileSync(path.join(root, 'art.js'), 'utf8');
  const uses = art.split('\n').filter(l => l.includes('🪨') && !l.trim().startsWith('//') && !l.includes('Unicode') && !l.includes('RES_EMOJI'));
  assert.deepEqual(uses, [], 'art.js should not draw ore with 🪨');
});

test('villagers are tiny SVG figures with job classes, cap-friendly', () => {
  const ART = loadArt();
  for (const job of ['farm', 'mine', 'chop', 'herd', 'dig', 'walk']) {
    const v = ART.villager(10, 20, '#e2453c', job, 3);
    assert.match(v, new RegExp('class="villager v-' + job + '"'));
    assert.ok(v.includes('pointer-events="none"'));
    assert.ok(v.includes('#e2453c'));
  }
});

test('cartoon waves are one shared 3-crest symbol, unrotated and unmirrored', () => {
  const ART = loadArt();
  const w = ART.wave();
  assert.equal(ART.wave(0), w);
  assert.equal(ART.wave(1), w);
  assert.equal(ART.wave(2), w);
  assert.match(w, /class="wave-art"/);
  assert.ok(w.includes('pointer-events="none"'));
  assert.ok(w.includes('#fbf8ef') && w.includes('#2f8fb3') && w.includes('#1b1b1b'));
  assert.ok(w.includes('#1f6e90'), 'soft body shading');
  assert.ok(w.includes('scale(') && w.includes('stroke-width="3.5"'), 'scaled to the hex radius with piece-weight outlines');
  assert.ok(!w.includes('<polygon'), 'crests are paths, not ring polygons');
  const foam = w.match(/<path[^>]*fill="#fbf8ef"[^>]*d="([^"]+)"/) || w.match(/<path[^>]*d="([^"]+)"[^>]*fill="#fbf8ef"/);
  assert.ok(foam, 'foam tips');
  assert.equal((foam[1].match(/M/g) || []).length, 3, 'exactly 3 pointy crests');
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const sea = app.slice(app.indexOf('function renderSea'), app.indexOf('function hexesAtVertex'));
  assert.ok(sea.includes('A.wave()'), 'board sea uses the shared wave');
  assert.ok(!sea.includes('waveRing') && !sea.includes('rotate(') && !sea.includes('scale('), 'no rings, rotation, or size changes');
  assert.ok(!/scale\s*\(\s*-/.test(sea) && !sea.includes('scale(-'), 'no mirroring');
  const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
  assert.ok(css.includes('waveBob'), 'waves bob in a short loop');
  assert.ok(css.includes('@keyframes waveBob') && css.includes('translate(12%, -10%)'), 'bob is hex-relative and follows the curl, to the right');
  const reduce = css.split('@media (prefers-reduced-motion: reduce)')[1] || '';
  assert.ok(reduce.includes('.wave') && reduce.includes('animation: none'), 'reduced motion keeps waves static');
});
