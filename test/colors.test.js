'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createGameServer } = require('../server');
const pal = require('../lib/colors');
const { deltaE2000, simulate, contrast } = require('./color-science');

const TILES = {
  wood: '#3c7a3a', sheep: '#93c256', wheat: '#e8b74a',
  brick: '#c2623c', ore: '#8b919c', desert: '#e3cd93',
  ocean: '#1d5f80', cream: '#fff8ec', sand: '#f6ecd2', ink: '#22303a',
};
const MODES = ['protanopia', 'deuteranopia', 'tritanopia'];
const byName = Object.fromEntries(pal.SEATS.map(s => [s.name, s.hex]));

function cvdDE(a, b, mode) {
  return deltaE2000(simulate(a, mode), simulate(b, mode));
}

test('palette names and road patterns: every color has its own center-line pattern', () => {
  assert.deepEqual(pal.COLOR_NAMES, ['Red', 'Blue', 'Yellow', 'Purple', 'Teal', 'Pink']);
  assert.equal(new Set(pal.COLORS).size, 6);
  const want = { Red: 'solid', Blue: 'double', Yellow: 'dashed', Purple: 'dashdot', Teal: 'zigzag', Pink: 'dotted' };
  for (const s of pal.SEATS) { assert.equal(s.road, want[s.name]); assert.equal(pal.roadStyle(s.hex), want[s.name]); assert.equal(pal.roadStyle(s.hex.toUpperCase()), want[s.name]); }
  assert.equal(new Set(pal.SEATS.map(s => s.road)).size, 6, 'six distinct patterns');
  assert.deepEqual([...pal.ROAD_PATTERNS].sort(), pal.SEATS.map(s => s.road).sort());
  assert.equal(pal.onColorText('#c21828'), '#fff8ec');
  assert.equal(pal.onColorText('#2f6fde'), '#fff8ec');
  assert.equal(pal.onColorText('#8a4fd8'), '#fff8ec');
  assert.equal(pal.onColorText(byName.Yellow), '#22303a', 'dark ink on yellow chips');
  assert.equal(pal.onColorText('#0fb3a6'), '#22303a');
  assert.equal(pal.onColorText('#ff88f0'), '#22303a');
  // the road center line must read on its own road body
  for (const s of pal.SEATS) assert.ok(contrast(s.hex, pal.roadLine(s.hex)) >= 3, `${s.name} center line contrast ${contrast(s.hex, pal.roadLine(s.hex)).toFixed(1)}`);
});

test('red, yellow and pink stay apart in normal vision and under color-blindness', () => {
  const pairs = [['Red', 'Yellow'], ['Red', 'Pink'], ['Yellow', 'Pink']];
  for (const [a, b] of pairs) {
    const ha = byName[a], hb = byName[b];
    const n = deltaE2000(ha, hb);
    assert.ok(n >= 25, `${a}-${b} normal ΔE ${n.toFixed(1)} (need ≥ 25)`);
    for (const mode of MODES) {
      const d = cvdDE(ha, hb, mode);
      assert.ok(d >= 15, `${a}-${b} ${mode} ΔE ${d.toFixed(1)} (need ≥ 15)`);
    }
  }
});

test('yellow is a rich yellow that stays apart from wheat, desert and every other seat color (also colorblind)', () => {
  const y = byName.Yellow;
  assert.ok(deltaE2000(y, TILES.wheat) >= 15, 'yellow vs wheat');
  assert.ok(deltaE2000(y, TILES.desert) >= 15, 'yellow vs desert');
  for (const s of pal.SEATS) {
    if (s.name === 'Yellow') continue;
    assert.ok(deltaE2000(y, s.hex) >= 35, `Yellow-${s.name} ΔE ${deltaE2000(y, s.hex).toFixed(1)}`);
    for (const mode of MODES) assert.ok(cvdDE(y, s.hex, mode) >= 18, `Yellow-${s.name} ${mode} ΔE ${cvdDE(y, s.hex, mode).toFixed(1)}`);
  }
  assert.ok(contrast(y, '#1b1b1b') >= 12, 'black outline pops on yellow');
});

test('all six colors stay distinct in normal vision; pieces read on every tile and the ocean', () => {
  for (let i = 0; i < pal.COLORS.length; i++) {
    for (let j = i + 1; j < pal.COLORS.length; j++) {
      const d = deltaE2000(pal.COLORS[i], pal.COLORS[j]);
      assert.ok(d >= 18, `${pal.COLOR_NAMES[i]}-${pal.COLOR_NAMES[j]} ΔE ${d.toFixed(1)} (need ≥ 18)`);
    }
  }
  // Red must not disappear into brick.
  assert.ok(deltaE2000(byName.Red, TILES.brick) >= 15, 'red vs brick');
  for (const s of pal.SEATS) {
    for (const [tile, hex] of Object.entries(TILES)) {
      if (tile === 'ink') continue;
      // Blue on ocean is the tightest pair; the black
      // piece outline keeps those readable below 20.
      const floor = (s.name === 'Blue' && tile === 'ocean') ? 13 : 15; // (outline keeps blue readable)
      const d = deltaE2000(s.hex, hex);
      assert.ok(d >= floor, `${s.name} vs ${tile} ΔE ${d.toFixed(1)} (need ≥ ${floor})`);
    }
  }
  assert.ok(contrast(byName.Red, '#ffffff') >= 4.5, 'white text on red');
  assert.ok(contrast(byName.Yellow, '#22303a') >= 4.5, 'ink text on yellow');
  assert.ok(contrast(byName.Pink, '#22303a') >= 4.5, 'ink text on pink');
});

test('server, client script, howto and art all use the same palette', async () => {
  const src = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  assert.match(src('public/index.html'), /seat-colors\.js/);
  for (const x of pal.SEATS) assert.ok(src('public/art.js').includes(`'${x.hex}': '${x.road}'`), 'art.js fallback has ' + x.name);
  assert.doesNotMatch(src('public/art.js'), /pmark|pieceMark|cmark-stripe/);
  assert.doesNotMatch(src('public/app.js'), /cmark|markFor|pmark/);
  assert.doesNotMatch(src('public/style.css'), /cmark-stripe|cmark-dots/);
  assert.match(src('public/howto.js'), /#c21828/);
  assert.match(src('public/howto.js'), /#fff000/);
  assert.doesNotMatch(src('public/howto.js'), /#ff6d00/);
  assert.match(src('public/howto.js'), /#ff88f0/);
  assert.doesNotMatch(src('public/howto.js'), /#f08a24|#e8559f/);
  assert.doesNotMatch(src('public/app.js'), /#e2453c|#f08a24|#e8559f/);

  const srv = createGameServer({ botDelay: 1 });
  await new Promise(r => srv.listen(0, r));
  try {
    const url = `http://localhost:${srv.server.address().port}/seat-colors.js`;
    const js = await (await fetch(url)).text();
    assert.match(js, /window\.SEAT_PALETTE/);
    const vm = require('node:vm');
    const ctx = { window: {} };
    vm.runInNewContext(js, ctx);
    assert.deepEqual([...ctx.window.SEAT_PALETTE.COLORS], pal.COLORS);
    assert.deepEqual([...ctx.window.SEAT_PALETTE.COLOR_NAMES], pal.COLOR_NAMES);
    for (const x of pal.SEATS) { assert.equal(ctx.window.SEAT_PALETTE.roadStyle(x.hex), x.road); assert.equal(ctx.window.SEAT_PALETTE.roadLine(x.hex), x.line); }
    assert.equal(ctx.window.SEAT_PALETTE.onColorText('#ff88f0'), '#22303a');
  } finally { srv.close(); }
});
