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
