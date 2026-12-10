'use strict';
// Harbor Boss house rule: whoever holds Harbor Boss gets an ⚓ badge on their player chip, in the same
// spot and style as the Longest Road / Largest Army badges. The count is in the badge tooltip and in
// the player's sheet. No badge when the house rule is off. Phone (390x844) and desktop.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const puppeteer = require('puppeteer-core');
const { createGameServer } = require('../server');
const E = require('../lib/engine');

const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const OUT = process.env.SHOTS || '/workspace/hb-badge';
const wait = (ms) => new Promise(r => setTimeout(r, ms));

async function openRoom(browser, url, w, h, bots, hb) {
  const page = await browser.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2, isMobile: w < 700, hasTouch: w < 700 });
  await page.goto(url);
  await page.type('#name', 'Mike'); await page.$eval('#btn-create', b => b.click());
  await page.waitForSelector('#lobby:not(.hidden)');
  for (let i = 0; i < bots; i++) { await page.$eval('#btn-bot', b => b.click()); await wait(80); }
  if (hb) { await page.$eval('#hr-row [data-rule="harborBoss"]', b => b.click()); await wait(150); }
  await page.$eval('#btn-start', b => b.click()); await page.waitForSelector('#game:not(.hidden)'); await wait(600);
  return { page, errs };
}

test('Harbor Boss badge on the player list (phone 390x844 and desktop 1366x768, 3 and 6 players)', { timeout: 240000 }, async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = createGameServer({ botDelay: 600000 });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  try {
    for (const [w, h, bots] of [[390, 844, 2], [1366, 768, 2], [390, 844, 5]]) {
      const tag = `${bots + 1}p-${w}x${h}`;
      const { page: pg, errs } = await openRoom(browser, url, w, h, bots, true);
      const room = [...srv.rooms.values()].find(r => r.game);
      const g = room.game;
      assert.equal(g.rules.harborBoss, true, tag + ' rule on');
      // seat 1: city + settlement on harbors = 3 harbor points; seat 0 also holds Longest Road and Largest Army
      const pv = g.board.ports.map(p => p.v[0]);
      g.buildings[pv[0]] = { owner: 1, type: 'city' };
      g.buildings[pv[3]] = { owner: 1, type: 'settlement' };
      E.updateHarborBoss(g);
      g.longestRoad = { owner: 0, len: 6 }; g.largestArmy = { owner: 0, size: 3 };
      srv.refresh(room.code); await wait(600);
      assert.equal(g.harborBoss.owner, 1);

      const chips = await pg.$$eval('#players .pchip', els => els.map(c => {
        const b = c.querySelector('.badges');
        const hb = b.querySelector('.hb-badge');
        const r = hb && hb.getBoundingClientRect(), br = b.getBoundingClientRect(), cr = c.getBoundingClientRect();
        return {
          seat: Number(c.dataset.seat), html: b.innerHTML, title: hb && hb.getAttribute('title'),
          inside: hb ? (r.left >= cr.left - 1 && r.right <= cr.right + 1 && r.top >= cr.top - 1 && r.bottom <= cr.bottom + 1) : null,
          badgesRight: Math.round(cr.right - br.right), badgesTop: Math.round(br.top - cr.top),
          img: hb ? !!hb.querySelector('img.emo, svg') : null,
        };
      }));
      const s1 = chips.find(c => c.seat === 1), s0 = chips.find(c => c.seat === 0);
      assert.match(s1.html, /hb-badge/, tag + ' holder has the anchor badge');
      assert.equal(s1.title, 'Harbor Boss (3 harbor points)', tag + ' tooltip shows the count');
      assert.equal(s1.inside, true, tag + ' badge is inside the chip');
      assert.equal(s1.img, true, tag + ' anchor drawn as the bundled emoji image');
      assert.doesNotMatch(s0.html, /hb-badge/, tag + ' non-holder has no anchor');
      assert.match(s0.html, /Longest Road/, tag); assert.match(s0.html, /Largest Army/, tag);
      // same placement as the other badges: the badges box is anchored top-right of the chip
      if (bots === 2) assert.ok(Math.abs(s0.badgesRight - s1.badgesRight) <= 1 && Math.abs(s0.badgesTop - s1.badgesTop) <= 1, tag + ' same badge spot');
      await pg.screenshot({ path: `${OUT}/players-${tag}.png` });

      // player sheet shows harbor points
      await pg.$eval('#players .pchip[data-seat="1"]', b => b.click()); await wait(400);
      const sheet = await pg.$eval('#sheet', e => e.innerText);
      assert.match(sheet, /3 harbor points \(Harbor Boss\)/, tag + ' player sheet');
      await pg.screenshot({ path: `${OUT}/sheet-${tag}.png` });
      assert.deepEqual(errs, [], tag + ' page errors');
      await pg.close();
      for (const r of srv.rooms.values()) r.game = null;
      srv.rooms.clear();
    }
  } finally { await browser.close(); srv.close(); }
});

test('no Harbor Boss badge when the house rule is off', { timeout: 120000 }, async () => {
  const srv = createGameServer({ botDelay: 600000 });
  await new Promise(r => srv.listen(0, r));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  try {
    const { page: pg } = await openRoom(browser, `http://localhost:${srv.server.address().port}`, 390, 844, 2, false);
    const room = [...srv.rooms.values()].find(r => r.game);
    const g = room.game;
    const pv = g.board.ports.map(p => p.v[0]);
    g.buildings[pv[0]] = { owner: 1, type: 'city' }; g.buildings[pv[3]] = { owner: 1, type: 'settlement' };
    // even if a stale owner were set, the badge follows the house rule
    g.harborBoss = { owner: 1, pts: 3 };
    srv.refresh(room.code); await wait(500);
    assert.equal(await pg.$$eval('#players .hb-badge', e => e.length), 0);
    await pg.$eval('#players .pchip[data-seat="1"]', b => b.click()); await wait(400);
    assert.doesNotMatch(await pg.$eval('#sheet', e => e.innerText), /harbor point/);
  } finally { await browser.close(); srv.close(); }
});
