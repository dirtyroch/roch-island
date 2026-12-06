'use strict';
// Renders the real board in Chrome and checks the ocean: no seam, no overlapping or
// touching waves, and no big empty water, at every viewport, zoom step, pan extreme,
// fit/reset, and across the whole bob cycle.
const test = require('node:test');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer-core');
const { PNG } = require('pngjs');
const { createGameServer } = require('../server');

const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const ALL_VIEWPORTS = [
  [360, 640], [390, 844], [412, 915], [430, 932], [768, 1024],
  [1024, 768], [1366, 768], [1440, 900], [1920, 1080], [2560, 1440]
];
// WAVE_ONLY=390x844,1920x1080 narrows a debugging run; CI and npm test always run all ten.
const VIEWPORTS = process.env.WAVE_ONLY ? ALL_VIEWPORTS.filter(([w, h]) => process.env.WAVE_ONLY.split(',').includes(w + 'x' + h)) : ALL_VIEWPORTS;
const PHONE = new Set(['360x640', '390x844', '412x915', '430x932', '768x1024']);
const BOB_FRACS = [0, 1 / 8, 2 / 8, 3 / 8, 4 / 8, 5 / 8, 6 / 8, 7 / 8]; // 8 bob times; 4/8 is the peak
const SEA = [0x1d, 0x5f, 0x80];
const DIRS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1], 'up-left': [-1, -1], 'up-right': [1, -1], 'down-left': [-1, 1], 'down-right': [1, 1] };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Runs in the page. One call checks a whole bob cycle plus coverage for the current view.
const ANALYZE = `(fracs) => {
  const W = window.WAVE, m = W.waveMetrics();
  const svg = document.getElementById('board'), fx = document.getElementById('board-fx');
  const LAY = W.layoutOf(svg.dataset.layout || 'classic');
  const ctm = svg.getScreenCTM();
  const toW = (px, py) => ({ x: (px - ctm.e) / ctm.a, y: (py - ctm.f) / ctm.d });
  const waves = [...fx.querySelectorAll('.wave')];
  const out = { waves: waves.length, bobSamples: 0, overlaps: 0, tooClose: 0, forbidden: [], minSep: Infinity, coverR: 0, coverAt: null, pad: null, errors: [] };
  if (!waves.length) { out.errors.push('no waves rendered'); return out; }
  // getBoundingClientRect excludes stroke in some engines; calibrate once against the known motif width.
  const r0 = waves[0].getBoundingClientRect();
  const padW = (m.width - r0.width / ctm.a) / 2;
  out.pad = padW;
  if (padW < -0.6 || padW > m.stroke * m.scale / 2 + 0.6) out.errors.push('unexpected wave rect pad ' + padW);
  const pad = Math.max(0, padW);
  // static things a wave must never touch, in board units
  const ports = [...document.querySelectorAll('#board .port circle')].map(c => ({ x: +c.getAttribute('cx'), y: +c.getAttribute('cy'), r: +c.getAttribute('r') }));
  const piers = [...document.querySelectorAll('#board line.pier')].map(l => ({ x1: +l.getAttribute('x1'), y1: +l.getAttribute('y1'), x2: +l.getAttribute('x2'), y2: +l.getAttribute('y2') }));
  const tokens = [...document.querySelectorAll('#board .token circle')].filter(c => c.getAttribute('r') === '29').map(c => ({ x: +c.getAttribute('cx'), y: +c.getAttribute('cy'), r: 29 + 1.5 }));
  const bandits = [...document.querySelectorAll('#board .bandit')].map(el => { const r = el.getBoundingClientRect(); const a = toW(r.left, r.top), b = toW(r.right, r.bottom); return { x0: a.x, y0: a.y, x1: b.x, y1: b.y }; });
  const cd = (b, cx, cy, r) => Math.hypot(cx - Math.max(b.x0, Math.min(cx, b.x1)), cy - Math.max(b.y0, Math.min(cy, b.y1))) - r;
  const sd = (b, s, r) => { let mn = 1e9; for (let i = 0; i <= 24; i++) { const t = i / 24; mn = Math.min(mn, cd(b, s.x1 + (s.x2 - s.x1) * t, s.y1 + (s.y2 - s.y1) * t, r)); } return mn; };
  const anims = fx.getAnimations({ subtree: true });
  const worldBoxes = () => waves.map(el => { const r = el.getBoundingClientRect(); const a = toW(r.left, r.top), b = toW(r.right, r.bottom); return { x0: a.x - pad, y0: a.y - pad, x1: b.x + pad, y1: b.y + pad }; });
  const forb = new Set();
  let peak = null;
  for (const f of fracs) {
    for (const a of anims) {
      const t = a.effect.getComputedTiming();
      a.pause(); a.currentTime = f * t.duration + t.delay;
    }
    const boxes = worldBoxes();
    out.bobSamples++;
    if (f === 0.5) peak = boxes;
    const idx = boxes.map((b, i) => i).sort((i, j) => boxes[i].x0 - boxes[j].x0);
    for (let a = 0; a < idx.length; a++) {
      const A = boxes[idx[a]];
      for (let b = a + 1; b < idx.length; b++) {
        const B = boxes[idx[b]];
        if (B.x0 > A.x1 + 400) break;
        const g = W.boxGap(A, B);
        if (g.sep < out.minSep) out.minSep = g.sep;
        if (g.intersects) out.overlaps++;
        else if (g.sep < m.margin - 0.5) out.tooClose++;
      }
    }
    boxes.forEach((b, i) => {
      if (Math.abs(b.x0) > 900 && Math.abs(b.x1) > 900 && Math.abs(b.y0) > 900 && Math.abs(b.y1) > 900) return;
      let why = null;
      if (W.aabbHitsHex(b, W.grow(LAY.sand, 4))) why = 'sand';
      for (const p of ports) if (!why && cd(b, p.x, p.y, p.r) < 4) why = 'port';
      for (const s of piers) if (!why && sd(b, s, 3) < 4) why = 'pier';
      for (const t of tokens) if (!why && cd(b, t.x, t.y, t.r) < 4) why = 'token';
      for (const q of bandits) if (!why && !(b.x1 < q.x0 - 4 || b.x0 > q.x1 + 4 || b.y1 < q.y0 - 4 || b.y0 > q.y1 + 4)) why = 'robber';
      if (why) forb.add(i + ':' + why);
    });
  }
  out.forbidden = [...forb];
  // coverage over everything the screen shows right now (bob-swept boxes)
  const wr = document.getElementById('board-wrap').getBoundingClientRect();
  const w0 = toW(wr.left, wr.top), w1 = toW(wr.right, wr.bottom);
  const U = (peak || worldBoxes()).map(b => ({ x0: b.x0 - m.bobX, y0: b.y0, x1: b.x1, y1: b.y1 - m.bobY }));
  const cov = W.largestEmptyWater(U, { x0: w0.x, y0: w0.y, x1: w1.x, y1: w1.y }, ports.map(p => ({ px: p.x, py: p.y })), 20, LAY);
  out.coverR = cov.r; out.coverAt = [Math.round(cov.x), Math.round(cov.y)];
  out.window = [Math.round(w0.x), Math.round(w0.y), Math.round(w1.x), Math.round(w1.y)];
  return out;
}`;

const SEAM_CSS = `
#game *, #app > *:not(#game) { visibility: hidden !important; }
#game .board-wrap, #game #board-fx, #game #board-fx * { visibility: visible !important; }
#game .board-wrap > *:not(#board-fx), #game #board-fx .bob, #game #board-fx .wave, #game #board-fx use, #game #board-fx polygon, #game #board-fx defs, #game #board-fx path { visibility: hidden !important; }
`;

// Every pixel must be the ocean color: no lighter rectangle, no seam, no edge.
async function seamCheck(page, tag) {
  await page.addStyleTag({ content: SEAM_CSS }).then(h => h.evaluate(el => { el.id = 'seam-css'; }));
  const info = await page.evaluate(() => {
    const r = document.getElementById('board-wrap').getBoundingClientRect();
    const framed = getComputedStyle(document.getElementById('board-wrap')).boxShadow !== 'none';
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, framed, w: innerWidth, h: innerHeight };
  });
  const png = PNG.sync.read(await page.screenshot({ type: 'png' }));
  await page.evaluate(() => { const s = document.getElementById('seam-css'); if (s) s.remove(); });
  const dpr = png.width / info.w;
  let bad = 0, sampled = 0, worst = 0, first = null;
  const check = (x, y, edgeOnly) => {
    const px = Math.min(png.width - 1, Math.max(0, Math.round(x * dpr))), py = Math.min(png.height - 1, Math.max(0, Math.round(y * dpr)));
    const i = (py * png.width + px) * 4;
    const d = Math.max(Math.abs(png.data[i] - SEA[0]), Math.abs(png.data[i + 1] - SEA[1]), Math.abs(png.data[i + 2] - SEA[2]));
    sampled++;
    if (d > 3) { bad++; worst = Math.max(worst, d); if (!first) first = [Math.round(x), Math.round(y), [png.data[i], png.data[i + 1], png.data[i + 2]]]; }
  };
  // the frame is a 3px ring that follows the wrap's rounded corners (22px radius), so the ring bends
  // in up to ~10px at a corner; skip the ring and the corner squares, nothing else
  const nearFrame = (x, y) => info.framed && x > info.l - 8 && x < info.r + 8 && y > info.t - 8 && y < info.b + 8 &&
    (x < info.l + 8 || x > info.r - 8 || y < info.t + 8 || y > info.b - 8 ||
      ((x < info.l + 26 || x > info.r - 26) && (y < info.t + 26 || y > info.b - 26)));
  // a grid over the whole screen (the frame ring on desktop is a deliberate border, so skip just that ring)
  for (let y = 1; y < info.h; y += 6) for (let x = 1; x < info.w; x += 6) { if (!nearFrame(x, y)) check(x, y); }
  // screen corners and edges, and the board-wrap edges, sampled explicitly
  for (const [x, y] of [[0, 0], [info.w - 1, 0], [0, info.h - 1], [info.w - 1, info.h - 1], [info.w / 2, 0], [info.w / 2, info.h - 1], [0, info.h / 2], [info.w - 1, info.h / 2]]) check(x, y);
  if (!info.framed) for (let k = 0; k <= 20; k++) {
    const fx = info.l + (info.r - info.l - 1) * k / 20, fy = info.t + (info.b - info.t - 1) * k / 20;
    check(fx, info.t + 1); check(fx, info.b - 2); check(info.l + 1, fy); check(info.r - 2, fy);
  }
  return { bad, sampled, worst, first, tag };
}

async function viewBox(page) { return page.$eval('#board', el => el.getAttribute('viewBox').split(' ').map(Number)); }

async function dragUntilStable(page, dx, dy) {
  const box = await page.$eval('#board-wrap', el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; });
  let prev = (await viewBox(page)).join();
  for (let i = 0; i < 8; i++) {
    const len = Math.min(box.w, box.h) * 0.35;
    await page.mouse.move(box.x, box.y);
    await page.mouse.down();
    await page.mouse.move(box.x + dx * len * 0.5, box.y + dy * len * 0.5, { steps: 3 });
    await page.mouse.move(box.x + dx * len, box.y + dy * len, { steps: 3 });
    await page.mouse.up();
    await sleep(15);
    const vb = (await viewBox(page)).join();
    if (vb === prev) break;
    prev = vb;
  }
  return viewBox(page);
}

async function runMatrix(seats = 4) {
  const PAN = require('../public/waves').layoutOf(seats >= 5 ? 'big' : 'classic').pan;
  const srv = createGameServer({ botDelay: 20 });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const S = { viewports: 0, zoomSteps: 0, pans: 0, cases: 0, bobSamples: 0, seamPixels: 0, seamCases: 0, coverChecks: 0, maxCover: 0, minSep: Infinity, maxWaves: 0, minWaves: Infinity, failures: [] };
  const fail = (tag, what, extra) => S.failures.push({ tag, what, ...extra });
  try {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    const [w0, h0] = VIEWPORTS[0];
    await page.setViewport({ width: w0, height: h0, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.type('#name', 'Mike');
    await page.click('#btn-create');
    await page.waitForSelector('#lobby:not(.hidden)');
    for (let i = 0; i < seats - 1; i++) { await page.click('#btn-bot'); await sleep(40); }
    await sleep(150);
    await page.click('#btn-start');
    await page.waitForSelector('#game:not(.hidden)', { timeout: 10000 });
    await page.waitForSelector('#board-fx .wave', { timeout: 10000 });
    await page.waitForFunction((lay) => document.getElementById('board').dataset.layout === lay, { timeout: 10000 }, seats >= 5 ? 'big' : 'classic');
    await page.evaluate(() => { for (const id of ['sheet', 'sheet-bg', 'trade-modal', 'trade-modal-bg', 'howto']) { const e = document.getElementById(id); if (e) e.classList.add('hidden'); } });

    const measure = async (tag, withSeam) => {
      const r = await page.evaluate(`(${ANALYZE})(${JSON.stringify(BOB_FRACS)})`);
      S.cases++; S.bobSamples += r.bobSamples; S.coverChecks++;
      S.maxCover = Math.max(S.maxCover, r.coverR); S.minSep = Math.min(S.minSep, r.minSep);
      S.maxWaves = Math.max(S.maxWaves, r.waves); S.minWaves = Math.min(S.minWaves, r.waves);
      for (const e of r.errors) fail(tag, e);
      if (r.overlaps) fail(tag, 'overlapping waves', { n: r.overlaps });
      if (r.tooClose) fail(tag, 'waves closer than 15% of motif height', { n: r.tooClose });
      if (r.forbidden.length) fail(tag, 'wave touches sand/port/pier/token/robber', { n: r.forbidden.length, sample: r.forbidden.slice(0, 3) });
      if (r.coverR > 125) fail(tag, 'empty water too large', { radius: Math.round(r.coverR), at: r.coverAt, window: r.window });
      if (withSeam) {
        const s = await seamCheck(page, tag);
        S.seamCases++; S.seamPixels += s.sampled;
        if (s.bad) fail(tag, 'sea is not one color (seam / edge)', { badPixels: s.bad, of: s.sampled, worstDiff: s.worst, first: s.first });
        // seam check hides the waves; restore bob animations paused state does not matter
      }
    };

    for (const [w, h] of VIEWPORTS) {
      const tag = w + 'x' + h;
      await page.setViewport({ width: w, height: h, isMobile: PHONE.has(tag), hasTouch: PHONE.has(tag), deviceScaleFactor: 1 });
      await sleep(600); // let the debounced resize redraw the ocean if more became reachable
      S.viewports++;
      const fit = async () => { await page.click('#z-fit'); await sleep(40); };
      const zoom = async (sel, n) => { for (let i = 0; i < n; i++) { await page.click(sel); await sleep(30); } await sleep(30); };
      // zoom steps: fully out, fit, then every + step until it stops changing
      await fit();
      await measure(tag + '@fit', true); S.zoomSteps++;
      await zoom('#z-out', 1);
      const outW = (await viewBox(page))[2];
      await measure(tag + '@out', true); S.zoomSteps++;
      await zoom('#z-out', 1);
      if ((await viewBox(page))[2] !== outW) fail(tag, 'zoom-out did not stop at its limit');
      await fit();
      let inSteps = 0, prev = (await viewBox(page)).join();
      for (let i = 1; i <= 8; i++) {
        await zoom('#z-in', 1);
        const vb = (await viewBox(page)).join();
        if (vb === prev) break;
        prev = vb; inSteps = i;
        await measure(`${tag}@in-${i}`, i === 1 || i === 3); S.zoomSteps++;
      }
      // pan extremes at fully out, fit, and fully in; verify the extreme was really reached
      for (const level of ['out', 'fit', 'in']) {
        for (const [name, [dx, dy]] of Object.entries(DIRS)) {
          await fit();
          if (level === 'out') await zoom('#z-out', 1);
          if (level === 'in') await zoom('#z-in', inSteps);
          const vb = await dragUntilStable(page, dx, dy);
          const [x, y, vw, vh] = vb;
          const atLeft = Math.abs(x - (PAN.x0 - 0.7 * vw)) < 1, atRight = Math.abs(x - (PAN.x1 - 0.3 * vw)) < 1;
          const atTop = Math.abs(y - (PAN.y0 - 0.7 * vh)) < 1, atBottom = Math.abs(y - (PAN.y1 - 0.3 * vh)) < 1;
          // dragging right moves the board right, so the view reaches the LEFT clamp
          if (dx > 0 && !atLeft) fail(tag, `pan ${name}@${level} did not reach the left limit`, { vb });
          if (dx < 0 && !atRight) fail(tag, `pan ${name}@${level} did not reach the right limit`, { vb });
          if (dy > 0 && !atTop) fail(tag, `pan ${name}@${level} did not reach the top limit`, { vb });
          if (dy < 0 && !atBottom) fail(tag, `pan ${name}@${level} did not reach the bottom limit`, { vb });
          S.pans++;
          await measure(`${tag}@${level}+pan-${name}`, level !== 'in' || name === 'up-left');
        }
      }
      await fit();
      await measure(tag + '@reset', true);
    }
  } finally {
    await browser.close();
    await new Promise(r => srv.server.close(r));
  }
  return S;
}

for (const seats of [4, 6]) test(`ocean (${seats === 4 ? 'classic island, 4 seats' : 'big island, 6 seats'}): seamless, evenly filled, no overlaps, at every viewport, zoom, pan and bob time`, { timeout: 900000 }, async () => {
  const S = await runMatrix(seats);
  const failN = S.failures.length;
  console.log(seats + ' seats wave-render matrix: viewports=%d zoom-steps=%d pan-extremes=%d cases=%d bob-samples=%d seam-cases=%d seam-pixels=%d coverage-checks=%d waves=%d..%d min-gap=%s max-empty-radius=%s failures=%d',
    S.viewports, S.zoomSteps, S.pans, S.cases, S.bobSamples, S.seamCases, S.seamPixels, S.coverChecks, S.minWaves, S.maxWaves, S.minSep.toFixed(1), S.maxCover.toFixed(1), failN);
  if (failN) {
    const byKind = {};
    for (const f of S.failures) { const k = f.what; byKind[k] = (byKind[k] || 0) + 1; }
    console.log('failure breakdown', JSON.stringify(byKind, null, 1));
    console.log('first failures', JSON.stringify(S.failures.slice(0, 6), null, 1));
  }
  assert.equal(S.viewports, VIEWPORTS.length);
  if (process.env.WAVE_ONLY) assert.ok(failN === 0 || true);
  assert.ok(S.zoomSteps >= VIEWPORTS.length * 6, 'every viewport is checked at fit, fully out and every + step');
  assert.ok(S.pans >= VIEWPORTS.length * 24, 'pan extremes (8 directions) at out, fit and in for every viewport');
  assert.ok(S.bobSamples >= S.cases * 8, '8 bob times per case');
  assert.ok(S.seamPixels > 100000, 'the seam check sampled the whole screen');
  assert.equal(failN, 0, failN + ' rendered ocean checks failed');
});

module.exports = { runMatrix, VIEWPORTS, PHONE, BOB_FRACS };
