'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { GEO } = require('../lib/board');
const WAVE = require('../public/waves');

function appSource() {
  return fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
}

function spotsUsedByApp() {
  const src = appSource();
  const sea = src.slice(src.indexOf('function renderSea'), src.indexOf('function hexesAtVertex'));
  assert.ok(sea.includes('function renderSea'), 'renderSea not found');
  if (/WAVE\.placeWaves\s*\(/.test(sea)) {
    return WAVE.placeWaves(GEO);
  }
  // Fallback: parse a hardcoded [x, y, class] list, used to prove 00e45f5 fails.
  const block = sea.match(/const spots\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(block, 'renderSea has neither WAVE.placeWaves() nor a spots list');
  const spots = [];
  const re = /\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*'([^']*)'\s*\]/g;
  let m;
  while ((m = re.exec(block[1]))) {
    spots.push({ x: Number(m[1]), y: Number(m[2]), cls: m[3] });
  }
  assert.ok(spots.length >= 2, 'could not parse wave spots from app.js');
  return spots;
}

test('wave metrics include stroke, scale, and the full bob sweep', () => {
  const m = WAVE.waveMetrics();
  assert.ok(m.width > 140 && m.width < 155, 'motif width');
  assert.ok(m.height > 60 && m.height < 72, 'motif height');
  assert.equal(m.bobX, m.width * 0.12);
  assert.equal(m.bobY, m.height * -0.10);
  assert.ok(Math.abs(m.margin - 0.15 * m.height) < 1e-9);
  assert.ok(m.swept.maxX - m.swept.minX > m.width, 'swept box includes the 12% right bob');
  assert.ok(m.swept.minY < m.minY, 'swept box includes the 10% up bob');
});

test('the 00e45f5 twelve-anchor layout fails the overlap check', () => {
  const report = WAVE.checkLayout(WAVE.LEGACY_SPOTS_00E45F5, GEO);
  assert.equal(report.ok, false, '00e45f5 must be rejected');
  assert.ok(report.overlaps.length >= 8, 'expected many whole-wave overlaps, got ' + report.overlaps.length);
  const touching = report.overlaps.filter(o => o.intersects);
  assert.ok(touching.length >= 6, 'expected boxes that actually intersect, got ' + touching.length);
});

test('wave placement used by the board is collision-free by construction', () => {
  const src = appSource();
  const sea = src.slice(src.indexOf('function renderSea'), src.indexOf('function hexesAtVertex'));
  assert.ok(/WAVE\.placeWaves\s*\(/.test(sea), 'renderSea must call WAVE.placeWaves so placement stays collision-free');
  assert.ok(fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8').includes('/waves.js'), 'index.html must load waves.js');
  const spots = spotsUsedByApp();
  assert.ok(spots.length >= 4, 'need enough waves to dress the water, got ' + spots.length);
  assert.ok(spots.length <= 12);
  const report = WAVE.checkLayout(spots, GEO);
  assert.deepEqual(report.overlaps, [], 'wave swept boxes overlap or sit closer than 15% of motif height');
  assert.deepEqual(report.forbidden, [], 'a wave hits the board edge, sand, a port, a pier, a token, or the robber');
  const classes = new Set(spots.map(s => s.cls || ''));
  assert.ok(classes.has('') && classes.has('w2') && classes.has('w3'), 'keep the staggered bob classes');
});

test('ART.wave look is unchanged: 3 separate curls, two lines, #eef4f8', () => {
  const art = fs.readFileSync(path.join(__dirname, '..', 'public', 'art.js'), 'utf8');
  const fn = art.slice(art.indexOf('function wave()'), art.indexOf('window.ART'));
  assert.ok(fn.includes('#eef4f8'));
  assert.ok(fn.includes('4.32') && fn.includes('stroke-width'), 'stroke 4.32');
  assert.ok(fn.includes('scale(') && fn.includes('(S / 100) * 1.05'));
  const paths = [...fn.matchAll(/`([^`]+)`/g)].map(m => m[1]).filter(s => s.startsWith('M'));
  assert.equal(paths.length, 6, '3 crests + flick + 2 under-lines');
});
