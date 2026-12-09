'use strict';
// Lobby Game Mode box: everyone (host and guests) sees what the selected mode means; "What's this mode?"
// opens the full explanation and "How to play this mode" opens the game-modes How to Play page.
// The lobby still fits on short laptops (Leave room on screen at 1366x768).
const test = require('node:test');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer-core');
const { createGameServer } = require('../server');

const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const OUT = process.env.SHOTS || null;
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const COMPACT_SKIP = new Set(['Spend', 'old boot', 'most coins']); // details live in "What's this mode?" on short laptops
const WANT = {
  classic: ['10 points', 'usual island'],
  isles: ['12 points', 'Boat', 'New island'],
  fishing: ['10 points', 'fishing spots', 'Spend', 'old boot'],
  rivers: ['10 points', 'Bridge', 'pays', 'most coins'],
};

test('lobby explains the selected mode to host and guests; sheet + How to play link; lobby fits', { timeout: 240000 }, async () => {
  const srv = createGameServer({ botDelay: 60000 });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const errs = [];
  const mk = async (w, h) => {
    const ctx = await browser.createBrowserContext(); const page = await ctx.newPage();
    page.on('pageerror', e => errs.push(e.message));
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: w < 700, hasTouch: w < 700 });
    return { ctx, page };
  };
  const visLines = (page) => page.evaluate(() => [...document.querySelectorAll('#gm-explain .gx-lines li, #gm-explain .gx-rules li')].filter(li => li.offsetParent && getComputedStyle(li).display !== 'none').map(li => li.textContent.trim()));
  try {
    for (const [w, h] of [[390, 844], [1366, 768]]) {
      const host = await mk(w, h);
      await host.page.goto(url); await host.page.type('#name', 'Mike'); await host.page.$eval('#btn-create', b => b.click());
      await host.page.waitForSelector('#lobby:not(.hidden)');
      for (let i = 0; i < 2; i++) { await host.page.$eval('#btn-bot', b => b.click()); await wait(100); }
      const code = [...srv.rooms.keys()].pop();
      const guest = await mk(w, h);
      await guest.page.goto(`${url}/r/${code}`);
      await guest.page.waitForSelector('#name'); await guest.page.type('#name', 'Guest');
      const join = await guest.page.$('#btn-join'); if (join) await guest.page.$eval('#btn-join', b => b.click());
      await guest.page.waitForSelector('#lobby:not(.hidden)', { timeout: 8000 });
      await host.page.$eval('#hr-row [data-rule="quickStart"]', b => b.click()); await wait(200);
      for (const mode of Object.keys(WANT)) {
        await host.page.$eval(`#game-mode [data-game-mode="${mode}"]`, b => b.click()); await wait(350);
        for (const [who, pg] of [['host', host.page], ['guest', guest.page]]) {
          const lines = await visLines(pg);
          const txt = lines.join(' ');
          const tag = `${w}x${h} ${who} ${mode}`;
          for (const need of WANT[mode].filter(n => w < 900 || !COMPACT_SKIP.has(n))) assert.ok(txt.includes(need), `${tag}: explanation shows "${need}" (got: ${txt})`);
          assert.ok(lines.length >= (w < 900 ? 2 : 1), tag + ' shows lines: ' + lines.length);
          const more = await pg.$eval('#gm-explain [data-mode-info]', b => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
          assert.ok(more, tag + ' "What\'s this mode?" visible');
          const chips = await pg.$$eval('#hr-row .hr-chip', bs => bs.map(b => b.title));
          assert.equal(chips.length, 3, tag + ' house-rule chips');
          chips.forEach(t => assert.ok(/:/.test(t) && t.length > 20, tag + ' house-rule tooltip: ' + t));
          if (mode !== 'classic' && w < 900) assert.ok(txt.includes('Quick Start'), tag + ' shows the house rule that is on');
        }
        const guestTxt = await guest.page.$eval('#gm-explain', e => e.textContent);
        assert.ok(guestTxt.includes('The host picks the mode'), 'guest is told the host picks');
        if (w < 900) {
          await guest.page.$eval('#gm-explain [data-mode-info]', b => b.click()); await wait(400);
          const sheet = await guest.page.$eval('#sheet', e => e.classList.contains('hidden') ? '' : e.textContent);
          for (const need of WANT[mode]) assert.ok(sheet.includes(need), `guest sheet ${mode}: "${need}"`);
          if (mode !== 'classic') assert.ok(/Catching fish|Boats|Bridges/.test(sheet), 'guest sheet has the mode how-to');
          await guest.page.$eval('#mi-howto', b => b.click()); await wait(900);
          const hw = await guest.page.evaluate(() => ({ open: !document.getElementById('howto').classList.contains('hidden'), name: document.getElementById('hw-name').textContent }));
          assert.ok(hw.open, 'How to play opens');
          assert.match(hw.name, /Game modes/, 'opens the game-modes page: ' + hw.name);
          await guest.page.$eval('#hw-close', b => b.click()); await wait(300);
        }
      }
      // lobby fit: Leave room on screen on the 1366x768 laptop
      if (w === 1366) {
        const leave = await host.page.evaluate(() => { const b = document.getElementById('btn-leave').getBoundingClientRect(); return { bottom: b.bottom, vh: innerHeight }; });
        assert.ok(leave.bottom <= leave.vh + 1, '1366x768 Leave room on screen: ' + JSON.stringify(leave));
      }
      await host.ctx.close(); await guest.ctx.close();
    }
    assert.deepEqual(errs, [], 'page errors');
  } finally {
    await browser.close(); srv.close();
  }
});
