'use strict';
// Mode explanations in the lobby (host and guest) and in the pause menu's Game settings.
// Usage: node scripts/modes-explain-shots.js  -> /workspace/roch-island-shots/modes-explain-*.png
const puppeteer = require('puppeteer-core');
const { createGameServer } = require('../server');
const OUT = '/workspace/roch-island-shots';
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const wait = (ms) => new Promise(r => setTimeout(r, ms));

(async () => {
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
  const showMode = (page) => page.evaluate(() => { let gm = document.getElementById('game-mode'); for (let e = gm.parentElement; e; e = e.parentElement) { if (e.scrollHeight > e.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)) { e.scrollTop += gm.getBoundingClientRect().top - e.getBoundingClientRect().top - 50; return; } } window.scrollTo(0, gm.getBoundingClientRect().top + window.scrollY - 50); });
  try {
    for (const [w, h, vtag] of [[1366, 768, 'pc'], [390, 844, 'phone']]) {
      const { ctx, page } = await mk(w, h);
      await page.goto(url); await page.type('#name', 'Mike'); await page.$eval('#btn-create', b => b.click());
      await page.waitForSelector('#lobby:not(.hidden)');
      for (let i = 0; i < 2; i++) { await page.$eval('#btn-bot', b => b.click()); await wait(100); }
      await page.$eval('#hr-row [data-rule="harborBoss"]', b => b.click()); await wait(150);
      const code = [...srv.rooms.keys()].pop();
      let guest = null;
      if (vtag === 'phone') {
        guest = await mk(w, h);
        await guest.page.goto(`${url}/r/${code}`);
        await guest.page.waitForSelector('#name'); await guest.page.type('#name', 'Guest');
        const join = await guest.page.$('#btn-join'); if (join) await guest.page.$eval('#btn-join', b => b.click());
        await guest.page.waitForSelector('#lobby:not(.hidden)', { timeout: 8000 });
      }
      for (const mode of ['classic', 'isles', 'fishing', 'rivers']) {
        await page.$eval(`#game-mode [data-game-mode="${mode}"]`, b => b.click()); await wait(300);
        await showMode(page); await wait(200);
        await page.screenshot({ path: `${OUT}/modes-explain-lobby-${mode}-${vtag}.png` });
        if (guest) { await showMode(guest.page); await wait(200); await guest.page.screenshot({ path: `${OUT}/modes-explain-lobby-${mode}-guest-phone.png` }); }
        await page.$eval('#gm-explain [data-mode-info]', b => b.click()); await wait(500);
        await page.screenshot({ path: `${OUT}/modes-explain-sheet-${mode}-${vtag}.png` });
        await page.$eval('#mi-howto', b => b.click()); await wait(900);
        await page.screenshot({ path: `${OUT}/modes-explain-howto-${mode}-${vtag}.png` });
        await page.$eval('#hw-close', b => b.click()); await wait(300);
      }
      if (guest) await guest.ctx.close();
      // pause menu Game settings
      await page.$eval('#game-mode [data-game-mode="fishing"]', b => b.click()); await wait(200);
      await page.$eval('#btn-start', b => b.click()); await page.waitForSelector('#game:not(.hidden)'); await wait(800);
      await page.$eval('#btn-menu', b => b.click()); await wait(400);
      await page.$$eval('#sheet button', bs => { const b = bs.find(x => /Game settings/.test(x.textContent)); if (b) b.click(); });
      await wait(600);
      await page.evaluate(() => { const e = document.querySelector('.pause-explain'); if (e) e.scrollIntoView({ block: 'center' }); });
      await page.screenshot({ path: `${OUT}/modes-explain-pause-${vtag}.png` });
      await ctx.close();
    }
  } finally {
    console.log(errs.length ? 'page errors: ' + errs.join(' | ') : 'no page errors');
    await browser.close(); srv.close();
  }
})();
