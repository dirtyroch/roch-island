'use strict';
// Phones: the build-cost chart can be opened at any time, including on someone else's turn, and it
// follows the game mode (boats in Island Hopper, fish in Fishing Village, bridges in River Bridges).
const test = require('node:test');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer-core');
const { createGameServer } = require('../server');
const E = require('../lib/engine');
const B = require('../lib/bot');

const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const OUT = process.env.SHOTS || null; // set SHOTS=/workspace/roch-island-shots to also save screenshots
const wait = (ms) => new Promise(r => setTimeout(r, ms));

test('phone, off-turn: a Costs button is on screen and opens a mode-aware cost sheet', async () => {
  const srv = createGameServer({ botDelay: 60000 });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  try {
    for (const [mode, must] of [['classic', ['Road', 'Settlement', 'City', 'Card', 'Deck']], ['isles', ['Boat']], ['fishing', ['Fish']], ['rivers', ['Bridge', 'Coins']]]) {
      const ctx = await browser.createBrowserContext(); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
      await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
      const tap = async (sel) => { await page.waitForSelector(sel, { visible: true, timeout: 5000 }); await page.tap(sel); };
      await page.goto(url); await page.type('#name', 'Mike'); await tap('#btn-create');
      await page.waitForSelector('#lobby:not(.hidden)');
      for (let i = 0; i < 3; i++) { await tap('#btn-bot'); await wait(100); }
      if (mode !== 'classic') await tap(`#game-mode [data-game-mode="${mode}"]`);
      await wait(200);
      await tap('#btn-start'); await page.waitForSelector('#game:not(.hidden)');
      // play (server side) until it is a bot's main phase, so it is NOT Mike's turn
      const room = [...srv.rooms.values()].filter(r => r.game).pop(), g = room.game;
      let n = 0;
      while (!(g.phase === 'main' && g.current !== 0 && g.step === 'main' && g.turnNo > 4) && n++ < 3000) {
        const seats = [...new Set([...E.waitingOn(g), ...(g.trade ? g.players.map((_, i) => i) : [])])];
        for (const s of seats) { const a = B.decideLevel(g, s, 'hard'); if (a) { E.apply(g, s, a); break; } }
      }
      assert.notEqual(g.current, 0, 'off-turn');
      srv.refresh(room.code); await page.waitForFunction(() => document.querySelectorAll('#board polygon').length > 10, { timeout: 8000 }); await wait(900);
      const btn = await page.evaluate(() => { const b = document.getElementById('btn-costs').getBoundingClientRect(); return { top: b.top, left: b.left, bottom: b.bottom, right: b.right, w: b.width, h: b.height, vw: innerWidth, vh: innerHeight }; });
      assert.ok(btn.w > 30 && btn.h > 30 && btn.top >= 0 && btn.bottom <= btn.vh && btn.right <= btn.vw, mode + ' costs button on screen ' + JSON.stringify(btn));
      if (OUT && mode === 'classic') await page.screenshot({ path: `${OUT}/costs-phone-offturn-button.png` });
      await tap('#btn-costs'); await wait(400);
      const txt = await page.evaluate(() => { const s = document.querySelector('#sheet .costs-sheet'); return s && s.offsetParent ? s.textContent : ''; });
      for (const m of must) assert.ok(txt.includes(m), `${mode} costs sheet shows ${m}: ${txt}`);
      if (OUT) await page.screenshot({ path: `${OUT}/costs-phone-${mode}.png` });
      assert.deepEqual(errs, [], mode + ' page errors');
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
});
