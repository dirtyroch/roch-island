'use strict';
// Game-mode screenshots: lobby Game Mode picker and Island Hopper boards (4 and 6 seats) on PC and phone.
// Usage: node scripts/modes-shots.js   -> /workspace/roch-island-shots/modes-*.png
const puppeteer = require('puppeteer-core');
const { createGameServer } = require('../server');
const { wait } = require('./playtest');
const OUT = '/workspace/roch-island-shots';
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const E = require('../lib/engine'); const B = require('../lib/bot');

(async () => {
  const srv = createGameServer({ botDelay: 60000 });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const errs = [];
  const open = async (w, h, isPhone, bots) => {
    const ctx = await browser.createBrowserContext(); const page = await ctx.newPage();
    page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: isPhone, hasTouch: isPhone });
    const tap = async (sel) => { await page.waitForSelector(sel, { visible: true, timeout: 5000 }); if (isPhone) await page.tap(sel); else await page.click(sel); };
    await page.goto(url); await page.type('#name', 'Mike'); await tap('#btn-create');
    await page.waitForSelector('#lobby:not(.hidden)');
    for (let i = 0; i < bots; i++) { await tap('#btn-bot'); await wait(120); }
    await tap('#game-mode [data-game-mode="isles"]'); await wait(300);
    return { ctx, page, tap };
  };
  const roomOf = () => [...srv.rooms.values()].filter(r => r.game).pop();
  function playTo(room, stop) {
    const g = room.game; let n = 0;
    while (!stop(g) && g.phase !== 'over' && n++ < 4000) {
      const cand = [...new Set([...E.waitingOn(g), ...(g.trade ? g.players.map((_, i) => i) : [])])];
      let did = false;
      for (const i of cand) { if (i === 0 && g.current === 0 && g.step === 'main' && g.turnNo >= 50) break; const a = B.decideLevel(g, i, 'hard'); if (a) { try { E.apply(g, i, a); did = true; break; } catch (e) { /* skip */ } } }
      if (!did) break;
    }
  }
  try {
    for (const [w, h, ph, bots, tag] of [[1366, 768, false, 3, '4p-pc'], [390, 844, true, 3, '4p-phone'], [1366, 768, false, 5, '6p-pc'], [390, 844, true, 5, '6p-phone']]) {
      const o = await open(w, h, ph, bots);
      if (tag === '4p-pc' || tag === '4p-phone') {
        await o.page.evaluate(() => document.getElementById('game-mode').scrollIntoView({ block: 'center' }));
        await o.page.screenshot({ path: `${OUT}/modes-lobby-${w}x${h}.png` });
      }
      await o.tap('#btn-start'); await o.page.waitForSelector('#game:not(.hidden)'); await wait(900);
      await o.page.screenshot({ path: `${OUT}/modes-isles-${tag}-setup.png` });
      const room = roomOf();
      playTo(room, g => g.phase === 'main' && g.current === 0 && g.step === 'main' && g.turnNo >= 50 && Object.keys(g.ships).length >= 3);
      srv.refresh(room.code); await wait(1500);
      await o.page.screenshot({ path: `${OUT}/modes-isles-${tag}.png` });
      await o.ctx.close();
    }
  } finally {
    console.log(errs.length ? 'ERRORS ' + JSON.stringify(errs.slice(0, 5)) : 'no page errors');
    await browser.close(); srv.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
