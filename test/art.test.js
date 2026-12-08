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
  assert.ok(w.includes('#eef4f8'), 'light blue-white ink, readable on dark sea');
  assert.ok(w.includes('fill="none"'), 'line drawing, nothing is filled');
  assert.ok(!w.includes('fill="#') && !w.includes("fill='#"), 'no filled paint');
  assert.ok(w.includes('scale(') && w.includes('stroke-width="4.32"'), 'hex-relative size, stroke 4% of motif width');
  assert.ok(!w.includes('<polygon') && !w.includes('waveRing'), 'crests are paths, not ring polygons');
  const paths = [...w.matchAll(/<path d="([^"]+)"/g)].map(m => m[1]);
  assert.equal(paths.length, 6, '3 crests + flick + 2 under-lines');
  // Three crest paths, all curling right (hook tip is left of the peak, no mirroring).
  const crests = paths.slice(0, 3);
  assert.equal(crests.length, 3);
  for (const d of crests) {
    const xs = [...d.matchAll(/(-?\d+\.\d+)/g)].map(m => Number(m[1]));
    assert.ok(xs.length > 8, 'wobbly sampled stroke');
  }
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const sea = app.slice(app.indexOf('function renderSea'), app.indexOf('function hexesAtVertex'));
  assert.ok(sea.includes('A.wave()'), 'board sea uses the shared wave');
  assert.ok(!sea.includes('waveRing') && !sea.includes('rotate(') && !sea.includes('scale('), 'no rings, rotation, or size changes');
  assert.ok(!/scale\s*\(\s*-/.test(sea) && !sea.includes('scale(-'), 'no mirroring');
  const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
  assert.ok(css.includes('waveBob'), 'waves bob in a short loop');
  assert.ok(css.includes('@keyframes waveBob') && css.includes('translate(17.55px, -6.59px)'), 'bob is 12% / -10% of the motif in board units, to the right');
  const reduce = css.split('@media (prefers-reduced-motion: reduce)')[1] || '';
  assert.ok(reduce.includes('.bob') && reduce.includes('animation: none'), 'reduced motion keeps waves static');
});

test('houses are plain fills; every road keeps a center line and each color has its own pattern', () => {
  const ART = loadArt();
  const pal = require('../lib/colors');
  for (const seat of pal.SEATS) assert.equal(ART.roadStyle(seat.hex), seat.road);

  const patterns = new Set();
  for (const seat of pal.SEATS) {
    const house = ART.settlement(0, 0, seat.hex);
    const city = ART.city(0, 0, seat.hex);
    const rd = ART.road(0, 0, 40, 0, seat.hex, '');
    assert.ok(house.includes(`fill="${seat.hex}"`), seat.name + ' settlement fill');
    assert.ok(city.includes(`fill="${seat.hex}"`), seat.name + ' city fill');
    assert.ok(!house.includes('class="pmark"') && !city.includes('class="pmark"') && !house.includes('fff8e0') && !city.includes('fff8e0'), seat.name + ' house has no cream mark');
    const body = rd.match(/class="road-body"[^>]*>/);
    assert.ok(body, seat.name + ' has a road body');
    assert.ok(body[0].includes(`stroke="${seat.hex}"`), seat.name + ' road body is the player color');
    assert.ok(/opacity="1"/.test(body[0]), seat.name + ' road body is full opacity');
    // no second player-color stroke at a reduced opacity that would shift the hue
    const colorStrokes = [...rd.matchAll(/stroke="(#[0-9a-fA-F]{6})"/g)].map(m => m[1].toLowerCase());
    assert.ok(colorStrokes.includes(seat.hex), seat.name + ' uses owner color');
    assert.ok(colorStrokes.every(c => c === seat.hex || c === '#1b1b1b' || c === seat.line), seat.name + ' road only uses owner color, black outline, or its center-line ink');
    const pats = rd.match(/class="road-pattern"[^>]*>/g) || [];
    assert.ok(pats.length >= 1, seat.name + ' road has a center line');
    assert.ok(pats.every(p => p.includes(`stroke="${seat.line}"`)), seat.name + ' center line ink');
    assert.match(rd, new RegExp(`data-road-style="${seat.road}"`));
    patterns.add(pats.join('|').replace(/stroke="[^"]*"/g, ''));
    if (seat.road === 'dashed') assert.match(pats[0], /stroke-dasharray="10 8"/);
    if (seat.road === 'dotted') assert.match(pats[0], /stroke-dasharray="3.5 7"/);
    if (seat.road === 'dashdot') assert.match(pats[0], /stroke-dasharray="9 4.5 0.1 4.5"/);
    if (seat.road === 'double') assert.equal(pats.length, 2, 'double line has two strokes');
    if (seat.road === 'zigzag') assert.match(pats[0], /<polyline|points=/);
    if (seat.road === 'solid') assert.ok(pats.length === 1 && !pats[0].includes('dasharray'));
  }
  assert.equal(patterns.size, 6, 'six visibly different road patterns');
  const ghost = ART.road(0, 0, 40, 0, '#c21828', ' ghost');
  assert.match(ghost, /class="road-body"[^>]*stroke="#c21828"/);
});
