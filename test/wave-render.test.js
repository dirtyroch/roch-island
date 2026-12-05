'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer-core');
const { createGameServer } = require('../server');

const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const VIEWPORTS = [
  [360, 640], [390, 844], [412, 915], [430, 932], [768, 1024],
  [1024, 768], [1366, 768], [1440, 900], [1920, 1080], [2560, 1440]
];
const PHONE = new Set(['360x640', '390x844', '412x915', '430x932', '768x1024']);
const BOB_MS = [0, 500, 1000, 1550, 2000, 2500, 3100, 3700];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const CHECK_WAVES = `(() => {
  const waves = [...document.querySelectorAll('#board-fx .wave')];
  const svg = document.getElementById('board') || document.getElementById('board-fx');
  if (!svg) return { error: 'no board svg' };
  const ctm = svg.getScreenCTM();
  if (!ctm) return { error: 'no ctm' };
  const inv = ctm.inverse();
  const toSvg = (x, y) => {
    const p = svg.createSVGPoint();
    p.x = x; p.y = y;
    return p.matrixTransform(inv);
  };
  const boxes = waves.map((el, i) => {
    const r = el.getBoundingClientRect();
    const a = toSvg(r.left, r.top), b = toSvg(r.right, r.bottom);
    const c = toSvg(r.left, r.bottom), d = toSvg(r.right, r.top);
    const xs = [a.x, b.x, c.x, d.x], ys = [a.y, b.y, c.y, d.y];
    return {
      i,
      sx: r.left, sy: r.top, sw: r.width, sh: r.height,
      x0: Math.min(...xs), y0: Math.min(...ys),
      x1: Math.max(...xs), y1: Math.max(...ys)
    };
  });
  const overlaps = [];
  const pxTol = 1;
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const A = boxes[i], B = boxes[j];
      const ox = Math.min(A.sx + A.sw, B.sx + B.sw) - Math.max(A.sx, B.sx);
      const oy = Math.min(A.sy + A.sh, B.sy + B.sh) - Math.max(A.sy, B.sy);
      if (ox > pxTol && oy > pxTol) {
        overlaps.push({ a: i, b: j, overlapX: ox, overlapY: oy, screen: true });
      }
    }
  }
  const hits = [];
  const portCircles = [...document.querySelectorAll('#board .port circle')].map(el => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, rad: Math.max(r.width, r.height) / 2 };
  });
  for (const b of boxes) {
    for (const p of portCircles) {
      const qx = Math.max(b.sx, Math.min(p.x, b.sx + b.sw));
      const qy = Math.max(b.sy, Math.min(p.y, b.sy + b.sh));
      const d = Math.hypot(p.x - qx, p.y - qy);
      if (d < p.rad - 1) hits.push({ wave: b.i, kind: 'port', d, r: p.rad });
    }
  }
  // Sand polygon in SVG space (flat-top hex).
  const sand = document.querySelector('#board polygon');
  let sandHits = 0;
  if (sand && window.WAVE) {
    for (const b of boxes) {
      if (window.WAVE.aabbHitsHex({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 }, window.WAVE.SAND_R)) sandHits++;
    }
  }
  const vb = (document.getElementById('board') || {}).getAttribute('viewBox') || '';
  return { count: boxes.length, overlaps, portHits: hits, sandHits, vb, boxes };
})()`;

async function setBob(page, t) {
  await page.evaluate((t) => {
    for (const el of document.querySelectorAll('#board-fx .wave')) {
      const anims = el.getAnimations();
      if (!anims.length) {
        el.style.animation = 'none';
        const w = el.getBBox ? 1 : 1;
        el.style.transform = 'translate(0,0)';
      }
      for (const a of el.getAnimations()) {
        a.pause();
        a.currentTime = t;
      }
    }
  }, t);
  await sleep(20);
}

async function zoomLevels(page) {
  await page.click('#z-fit');
  await sleep(40);
  const levels = [];
  const read = () => page.$eval('#board', el => el.getAttribute('viewBox'));
  const start = await read();
  levels.push({ name: 'fit', vb: start });
  // zoom out to the +/− limit
  let prev = start;
  await page.click('#z-out');
  await sleep(40);
  let vb = await read();
  if (vb !== prev) levels.push({ name: 'z-out', vb });
  await page.click('#z-fit');
  await sleep(40);
  // zoom in until the viewBox stops shrinking
  prev = await read();
  for (let i = 1; i <= 8; i++) {
    await page.click('#z-in');
    await sleep(40);
    vb = await read();
    if (vb === prev) break;
    levels.push({ name: 'z-in-' + i, vb });
    prev = vb;
  }
  await page.click('#z-fit');
  await sleep(40);
  const after = await read();
  levels.push({ name: 'reset', vb: after });
  return levels;
}

async function measureCase(page, tag) {
  const failures = [];
  let checks = 0;
  for (const t of BOB_MS) {
    await setBob(page, t);
    const r = await page.evaluate(CHECK_WAVES);
    checks++;
    if (r.error) failures.push({ tag, t, error: r.error });
    else {
      if (r.overlaps.length) failures.push({ tag, t, kind: 'overlap', n: r.overlaps.length, sample: r.overlaps[0], count: r.count });
      if (r.portHits.length) failures.push({ tag, t, kind: 'port', n: r.portHits.length, sample: r.portHits[0] });
      if (r.sandHits) failures.push({ tag, t, kind: 'sand', n: r.sandHits });
    }
  }
  return { checks, failures };
}

async function runMatrix() {
  const srv = createGameServer({ botDelay: 20 });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--disable-gpu']
  });
  const summary = { checks: 0, failures: [], cases: 0, viewports: 0, zooms: 0 };
  try {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    const [w0, h0] = VIEWPORTS[0];
    await page.setViewport({ width: w0, height: h0, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.type('#name', 'Mike');
    await page.click('#btn-create');
    await page.waitForSelector('#lobby:not(.hidden)');
    for (let i = 0; i < 3; i++) { await page.click('#btn-bot'); await sleep(40); }
    await sleep(150);
    await page.click('#btn-start');
    await page.waitForSelector('#game:not(.hidden)', { timeout: 10000 });
    await page.waitForSelector('#board-fx .wave', { timeout: 10000 });
    await sleep(200);

    for (const [w, h] of VIEWPORTS) {
      const tag = w + 'x' + h;
      const phone = PHONE.has(tag);
      await page.setViewport({ width: w, height: h, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1 });
      await sleep(80);
      await page.click('#z-fit');
      await sleep(80);
      summary.viewports++;

      const levels = phone ? await zoomLevels(page) : [{ name: 'fit', vb: await page.$eval('#board', el => el.getAttribute('viewBox')) }];
      if (phone) {
        // zoomLevels ends on fit/reset already clicked
      }
      for (const level of levels) {
        if (phone && level.name !== 'fit' && level.name !== 'reset') {
          // re-apply this zoom from fit
          await page.click('#z-fit');
          await sleep(30);
          if (level.name === 'z-out') await page.click('#z-out');
          else if (level.name.startsWith('z-in-')) {
            const n = Number(level.name.slice(5));
            for (let i = 0; i < n; i++) await page.click('#z-in');
          }
          await sleep(40);
        } else if (level.name === 'fit' || level.name === 'reset' || !phone) {
          await page.click('#z-fit');
          await sleep(40);
        }
        summary.cases++;
        if (phone) summary.zooms++;
        const r = await measureCase(page, tag + '@' + level.name);
        summary.checks += r.checks;
        summary.failures.push(...r.failures);
      }
    }
  } finally {
    await browser.close();
    await new Promise(r => srv.server.close(r));
  }
  return summary;
}

test('rendered waves do not overlap at any listed viewport, zoom, or bob time', { timeout: 180000 }, async () => {
  const summary = await runMatrix();
  const failN = summary.failures.length;
  // Always print the matrix counts so a failure still records coverage.
  console.log('wave-render matrix: viewports=%d cases=%d bob-checks=%d phone-zoom-cases=%d failures=%d',
    summary.viewports, summary.cases, summary.checks, summary.zooms, failN);
  if (failN) {
    const byKind = {};
    for (const f of summary.failures) {
      const k = (f.kind || f.error || 'other') + ' @ ' + f.tag;
      byKind[k] = (byKind[k] || 0) + 1;
    }
    console.log('failure breakdown', byKind);
    console.log('first failures', JSON.stringify(summary.failures.slice(0, 8), null, 2));
  }
  assert.equal(summary.viewports, VIEWPORTS.length);
  assert.ok(summary.checks >= VIEWPORTS.length * BOB_MS.length, 'expected a bob sample at every viewport');
  assert.ok(summary.zooms >= 5 * 3, 'phone sizes should be checked at several zoom levels plus fit/reset');
  assert.equal(failN, 0, failN + ' rendered overlap/collision checks failed');
});

module.exports = { runMatrix, VIEWPORTS, PHONE, BOB_MS };
