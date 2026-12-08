'use strict';
// Screenshots for Speed Mode: lobby picker, in-game countdown normal + warning.
const puppeteer = require('puppeteer-core');
const { createGameServer } = require('../server');
const { phone, until, wait } = require('./playtest');
const OUT = '/workspace/roch-island-shots';
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';

(async () => {
  const srv = createGameServer({ botDelay: 60000, ...JSON.parse(process.env.SRV_OPTS || '{}') });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  try {
    for (const [w, h, phoneView] of [[1366, 768, false], [390, 844, true]]) {
      const ctx = await browser.createBrowserContext(); const page = await ctx.newPage();
      await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: phoneView, hasTouch: phoneView });
      const tap = async (sel) => { await page.waitForSelector(sel, { visible: true, timeout: 5000 }); if (phoneView) await page.tap(sel); else await page.click(sel); };
      await page.goto(url);
      await page.type('#name', 'Mike');
      await tap('#btn-create');
      await page.waitForSelector('#lobby:not(.hidden)');
      for (let i = 0; i < 3; i++) { await tap('#btn-bot'); await wait(150); }
      // host picks 60 sec
      await tap('#speed-mode [data-speed-mode="60"]');
      await wait(250);
      await page.evaluate(() => { document.getElementById('lobby').scrollTop = 0; }); await page.screenshot({ path: `${OUT}/speed-lobby-${w}x${h}.png` });
      if (phoneView) { await page.evaluate(() => document.getElementById('speed-mode').scrollIntoView({ block: 'center' })); await page.screenshot({ path: `${OUT}/speed-lobby-${w}x${h}-scrolled.png` }); }

      await tap('#btn-start');
      await page.waitForSelector('#game:not(.hidden)');
      await wait(800);
      await page.screenshot({ path: `${OUT}/speed-game-normal-${w}x${h}.png` });

      // warning: move the active clock so ~7s remain (server-side, like time passing)
      const code = await page.evaluate(() => document.getElementById('room-code') && document.getElementById('room-code').textContent);
      const room = [...srv.rooms.values()].filter(r => r.game).pop();
      if (room.clock && room.clock.active) { room.clock.active.endsAt = Date.now() + 7000; room.clock.timerFor = 'held'; clearTimeout(room.clock.timer); room.clock.timer = null; }
      srv.refresh(room.code);
      await wait(500);
      await page.screenshot({ path: `${OUT}/speed-game-warning-${w}x${h}.png` });
      const info = await page.evaluate(() => { const e = document.getElementById('turn-clock'); const r = e.getBoundingClientRect(); const s = document.getElementById('status').getBoundingClientRect(); return { clock: e.textContent, cls: e.className, r: [r.left, r.top, r.right, r.bottom], status: [s.left, s.top, s.right, s.bottom] }; });
      console.log(w, h, JSON.stringify(info));
      await page.close(); await ctx.close();
    }
  } finally { await browser.close(); srv.close(); }
})().catch(e => { console.error(e); process.exit(1); });
