'use strict';
// Harbor badges must be drawn on top (never covered by a sea tile), fully on screen, and in Island
// Hopper sit in the water right off the coast instead of in the middle of a sea hex.
const test = require('node:test');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer-core');
const { createGameServer } = require('../server');

const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const OUT = process.env.SHOTS || null;
const wait = (ms) => new Promise(r => setTimeout(r, ms));

test('harbor badges: on top of sea tiles, fully visible, at the coast (all modes, 4 and 6 seats, PC and phone)', { timeout: 300000 }, async () => {
  const srv = createGameServer({ botDelay: 60000 });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  try {
    const cases = [['isles', 3, 1366, 768], ['isles', 5, 1366, 768], ['isles', 3, 390, 844], ['isles', 5, 390, 844],
      ['fishing', 3, 390, 844], ['rivers', 3, 1366, 768], ['classic', 3, 1366, 768]];
    for (const [mode, bots, w, h] of cases) {
      const tag = `${mode}-${bots + 1}p-${w}x${h}`;
      const ctx = await browser.createBrowserContext(); const page = await ctx.newPage(); const errs = [];
      page.on('pageerror', e => errs.push(e.message));
      await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: w < 700, hasTouch: w < 700 });
      await page.goto(url); await page.type('#name', 'Mike'); await page.$eval('#btn-create', b => b.click());
      await page.waitForSelector('#lobby:not(.hidden)');
      for (let i = 0; i < bots; i++) { await page.$eval('#btn-bot', b => b.click()); await wait(80); }
      if (mode !== 'classic') await page.$eval(`#game-mode [data-game-mode="${mode}"]`, b => b.click());
      await wait(150);
      await page.$eval('#btn-start', b => b.click()); await page.waitForSelector('#game:not(.hidden)');
      await page.waitForFunction(() => document.querySelectorAll('#board g.port').length >= 4, { timeout: 8000 });
      await wait(800);
      const res = await page.evaluate(() => {
        const board = document.getElementById('board');
        const seas = [...board.querySelectorAll('g.tile.sea polygon')].map(p => { const b = p.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, r: b.width / 2 }; });
        return [...board.querySelectorAll('g.port')].map(p => {
          const c = p.querySelector('circle'), b = c.getBoundingClientRect();
          const x = b.left + b.width / 2, y = b.top + b.height / 2, rr = b.width * 0.42;
          const pts = [[x, y]]; for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]); }
          const bad = [];
          for (const [px, py] of pts) {
            if (px < 0 || py < 0 || px > innerWidth || py > innerHeight) { bad.push('offscreen'); continue; }
            const stack = document.elementsFromPoint(px, py);
            const mine = stack.findIndex(e => e.closest('#board g.port') === p);
            if (mine < 0) { bad.push('missing'); continue; }
            const above = stack.slice(0, mine).filter(e => !(e.closest && e.closest('#board g.port') === p) && !(e.closest && e.closest('.pier')));
            const blocker = above.find(e => !['svg', 'g'].includes(e.tagName.toLowerCase()) || (e.closest('#board') && e !== board));
            if (blocker && !['HTML', 'BODY', 'MAIN', 'SECTION', 'DIV'].includes(blocker.tagName.toUpperCase())) bad.push('covered:' + (blocker.closest('#board g') ? blocker.closest('#board g').getAttribute('class') : blocker.tagName + '#' + blocker.id));
            else if (blocker && /banner|toast|tip/.test(blocker.id + ' ' + blocker.className)) bad.push('covered:' + blocker.id);
          }
          const near = seas.map(s => Math.hypot(s.x - x, s.y - y) / s.r).sort((a, b2) => a - b2)[0];
          return { bad, seaCenterDist: near === undefined ? null : +near.toFixed(2) };
        });
      });
      assert.deepEqual(errs, [], tag + ' page errors');
      assert.ok(res.length >= 4, tag + ' harbor badges drawn: ' + res.length);
      res.forEach((r, i) => {
        assert.deepEqual(r.bad, [], `${tag} harbor #${i} covered or cut off: ${r.bad.join(', ')}`);
        if (mode === 'isles') assert.ok(r.seaCenterDist === null || r.seaCenterDist > 0.35, `${tag} harbor #${i} sits in a sea hex center (${r.seaCenterDist})`);
      });
      if (OUT) await page.screenshot({ path: `${OUT}/isles-harbors-${tag}.png` });
      await ctx.close();
    }
  } finally {
    await browser.close(); srv.close();
  }
});
