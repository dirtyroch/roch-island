'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { GEO } = require('../lib/board');
const WAVE = require('../public/waves');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
const m = WAVE.waveMetrics();
// What c3cceba drew: eight waves hugging the corners, nothing anywhere else.
const C3CCEBA = [[380, -432], [424, -336], [-444, -440], [-444, -344], [424, 344], [376, 440], [-444, 348], [-440, 444]];
// board-wrap sizes (px) across phones, tablets and desktops
const WRAPS = [[360, 330], [390, 560], [430, 650], [766, 560], [500, 600], [1100, 1250], [1500, 1200]];

test('wave metrics include stroke, scale, and the full bob sweep', () => {
  assert.ok(m.width > 140 && m.width < 155, 'motif width');
  assert.ok(m.height > 60 && m.height < 72, 'motif height');
  assert.equal(m.bobX, m.width * 0.12);
  assert.equal(m.bobY, m.height * -0.10);
  assert.ok(Math.abs(m.margin - 0.15 * m.height) < 1e-9);
  assert.ok(m.swept.maxX - m.swept.minX > m.width, 'swept box includes the 12% right bob');
  assert.ok(m.swept.minY < m.minY, 'swept box includes the 10% up bob');
});

test('the CSS bob travel equals the metrics the placer budgets for', () => {
  const css = read('style.css');
  const kf = css.match(/@keyframes waveBob \{[^}]*\{[^}]*\}[^}]*50%\s*\{\s*transform:\s*translate\(\s*(-?[\d.]+)px,\s*(-?[\d.]+)px\)/);
  assert.ok(kf, 'waveBob keyframes use board-unit translate()');
  assert.ok(Math.abs(Number(kf[1]) - m.bobX) < 0.05, 'bob x ' + kf[1] + ' vs ' + m.bobX);
  assert.ok(Math.abs(Number(kf[2]) - m.bobY) < 0.05, 'bob y ' + kf[2] + ' vs ' + m.bobY);
});

test('the 00e45f5 twelve-anchor layout fails the overlap check', () => {
  const report = WAVE.checkLayout(WAVE.LEGACY_SPOTS_00E45F5, GEO);
  assert.equal(report.ok, false, '00e45f5 must be rejected');
  assert.ok(report.overlaps.length >= 8, 'expected many whole-wave overlaps, got ' + report.overlaps.length);
});

test('the c3cceba layout leaves most of the ocean empty and is rejected', () => {
  const pl = WAVE.portGeometry(GEO);
  const boxes = C3CCEBA.map(([x, y]) => WAVE.sweptBox(x, y, m));
  const e = WAVE.largestEmptyWater(boxes, { x0: -700, x1: 700, y0: -1000, y1: 1000 }, pl, 16);
  assert.ok(e.r > WAVE.MAX_EMPTY_R * 3, 'c3cceba empty water radius ' + e.r.toFixed(0) + ' must exceed the limit by far');
});

test('renderSea fills the whole ocean through WAVE.placeOcean on a flat sea', () => {
  const src = read('app.js');
  const sea = src.slice(src.indexOf('function renderSea'), src.indexOf('function hexesAtVertex'));
  assert.ok(/WAVE\.placeOcean\s*\(/.test(sea) && /WAVE\.reachableBounds\s*\(/.test(sea), 'placement is computed, not hard-coded');
  assert.ok(!/radialGradient/.test(sea), 'no gradient: the sea is one flat color that matches the page');
  assert.ok(!/<rect[^>]*fill="url/.test(sea), 'no bounded sea rectangle');
  assert.ok(read('index.html').includes('/waves.js'), 'index.html loads waves.js');
  const css = read('style.css');
  assert.match(css, /--sea:\s*#1d5f80/);
  assert.ok(/\.col-main \.board-wrap \{[^}]*background: var\(--sea\)/.test(css), 'desktop board panel uses the page sea color');
  assert.ok(/\.bob\b/.test(css) && /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.bob[\s\S]*animation: none/.test(css), 'reduced motion keeps waves still');
});

for (const [rw, rh] of WRAPS) {
  test(`ocean ${rw}x${rh}: no overlaps (15% gap), off sand/ports/tokens, no big empty water`, () => {
    const bounds = WAVE.reachableBounds(rw, rh);
    const spots = WAVE.placeOcean(GEO, null, bounds);
    assert.ok(spots.length >= 150, 'the ocean needs many waves, got ' + spots.length);
    assert.ok(spots.length <= 600, 'but not unbounded: ' + spots.length);
    const boxes = spots.map(s => WAVE.sweptBox(s.x, s.y, m));
    let bad = 0, minSep = Infinity;
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const g = WAVE.boxGap(boxes[i], boxes[j]);
      minSep = Math.min(minSep, g.sep);
      if (g.intersects || g.sep < m.margin) bad++;
    }
    assert.equal(bad, 0, 'overlapping or too-close pairs');
    assert.ok(minSep >= m.margin, 'min gap ' + minSep);
    const report = WAVE.checkLayout(spots.filter(s => Math.abs(s.x) < 800 && Math.abs(s.y) < 800), GEO);
    assert.deepEqual(report.forbidden.filter(f => !(f.reasons.length === 1 && f.reasons[0] === 'board-edge')), [], 'a wave touches sand, a port, a pier, a token, or the robber');
    // every reachable window is covered: the largest empty circle of open water stays small
    const e = WAVE.largestEmptyWater(boxes, { x0: bounds.x0 + 200, x1: bounds.x1 - 200, y0: bounds.y0 + 200, y1: bounds.y1 - 200 }, WAVE.portGeometry(GEO), 16);
    assert.ok(e.r <= WAVE.MAX_EMPTY_R, `largest empty water radius ${e.r.toFixed(0)} at ${e.x},${e.y} exceeds ${WAVE.MAX_EMPTY_R}`);
    const classes = new Set(spots.map(s => s.cls));
    assert.equal(classes.size, 3, 'keep the staggered bob groups');
  });
}

test('placement is deterministic, so every phone draws the same ocean', () => {
  const b = WAVE.reachableBounds(390, 560);
  assert.deepEqual(WAVE.placeOcean(GEO, null, b), WAVE.placeOcean(GEO, null, b));
});

test('ART.wave look is unchanged: 3 separate curls, two lines, #eef4f8', () => {
  const art = read('art.js');
  const fn = art.slice(art.indexOf('function wave()'), art.indexOf('window.ART'));
  assert.ok(fn.includes('#eef4f8'));
  assert.ok(fn.includes('4.32') && fn.includes('stroke-width'), 'stroke 4.32');
  assert.ok(fn.includes('scale(') && fn.includes('(S / 100) * 1.05'));
  const paths = [...fn.matchAll(/`([^`]+)`/g)].map(x => x[1]).filter(s => s.startsWith('M'));
  assert.equal(paths.length, 6, '3 crests + flick + 2 under-lines');
});

// ---- the big 5-6 player island (30 tiles, 11 harbors) ----
const { GEO6 } = require('../lib/board');
const E = require('../lib/engine');
test('big island sand shape: covers every tile corner with the classic margins, and the classic shape is unchanged', () => {
  const big = WAVE.layoutOf(GEO6), classic = WAVE.layoutOf(GEO);
  assert.equal(big.name, 'big'); assert.equal(classic.name, 'classic'); assert.equal(classic.sand, WAVE.SAND_R);
  for (const v of GEO6.vertices) assert.ok(WAVE.inFlatTopHex(v.x * 100, v.y * 100, WAVE.grow(big.sand, -20)), 'corner well inside the sand');
  // the same gap between the outermost tile corner and the sand edge as the classic island
  const gap = (geo, sand) => Math.min(...geo.vertices.map(v => { const x = Math.abs(v.x * 100), y = Math.abs(v.y * 100), z = WAVE.sandOf(sand); return Math.min(z.yt - y, (z.xv - (x + y / Math.sqrt(3))) * Math.sqrt(3) / 2); }));
  assert.ok(Math.abs(gap(GEO6, big.sand) - gap(GEO, classic.sand)) < 0.5, 'same sand margin');
  // fit and pan include every harbor and keep the classic proportions of margin
  for (let seed = 1; seed <= 40; seed++) {
    const g = E.newGame(Array.from({ length: 6 }, (_, i) => ({ id: 'p' + i, name: 'P', color: i })), seed);
    for (const p of WAVE.portGeometry(GEO6, g.board.ports)) {
      assert.ok(p.px - 33 >= big.fit.x && p.px + 33 <= big.fit.x + big.fit.w, 'harbor inside the fit box');
      assert.ok(p.py - 33 >= big.fit.y && p.py + 33 <= big.fit.y + big.fit.h, 'harbor inside the fit box');
    }
  }
});
for (const [rw, rh] of WRAPS) {
  test(`big island ocean ${rw}x${rh}: no overlaps (15% gap), off sand/harbors/tokens, no big empty water`, () => {
    const bounds = WAVE.reachableBounds(rw, rh, GEO6);
    const small = WAVE.reachableBounds(rw, rh);
    assert.ok(bounds.x1 >= small.x1 && bounds.y1 >= small.y1, 'the bigger island reaches more ocean');
    for (const seed of [1, 2, 3]) {
      const g = E.newGame(Array.from({ length: seed % 2 ? 5 : 6 }, (_, i) => ({ id: 'p' + i, name: 'P', color: i })), seed * 977);
      const spots = WAVE.placeOcean(GEO6, g.board.ports, bounds);
      assert.ok(spots.length >= 150, 'the ocean needs many waves, got ' + spots.length);
      const boxes = spots.map(s => WAVE.sweptBox(s.x, s.y, m));
      let bad = 0;
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) { const q = WAVE.boxGap(boxes[i], boxes[j]); if (q.intersects || q.sep < m.margin) bad++; }
      assert.equal(bad, 0, 'overlapping or too-close pairs');
      const report = WAVE.checkLayout(spots.filter(s => Math.abs(s.x) < 950 && Math.abs(s.y) < 950), GEO6, g.board.ports);
      assert.deepEqual(report.forbidden.filter(f => !(f.reasons.length === 1 && f.reasons[0] === 'board-edge')), [], 'a wave touches sand, a harbor, a pier, a token, or the robber');
      const e = WAVE.largestEmptyWater(boxes, { x0: bounds.x0 + 200, x1: bounds.x1 - 200, y0: bounds.y0 + 200, y1: bounds.y1 - 200 }, WAVE.portGeometry(GEO6, g.board.ports), 16, GEO6);
      assert.ok(e.r <= WAVE.MAX_EMPTY_R, `largest empty water radius ${e.r.toFixed(0)} at ${e.x},${e.y} exceeds ${WAVE.MAX_EMPTY_R}`);
      assert.equal(new Set(spots.map(s => s.cls)).size, 3, 'keep the staggered bob groups');
    }
  });
}
