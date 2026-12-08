'use strict';
// Screenshot the character picker on PC and phone, and count picker buttons that stick out of the card.
const puppeteer = require('puppeteer-core');
const { createGameServer } = require('../server');
(async () => {
  const srv = createGameServer({ botDelay: 60000 }); await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  for (const [w, h, n, ph] of [[1366, 768, 'pc', false], [1280, 720, 'pc720', false], [390, 844, 'phone', true]]) {
    const ctx = await browser.createBrowserContext(); const p = await ctx.newPage();
    await p.setViewport({ width: w, height: h, isMobile: ph, hasTouch: ph });
    await p.goto(url); await p.type('#name', 'Mike'); await p.click('#btn-create'); await p.waitForSelector('#buddy:not(.hidden)'); await new Promise(r => setTimeout(r, 300));
    await (await p.$('#buddy')).screenshot({ path: `/workspace/roch-island-shots/buddy-${n}.png` });
    const r = await p.evaluate(() => { const c = document.querySelector('#buddy').getBoundingClientRect(); const bs = [...document.querySelectorAll('#emoji-picker button')]; return { n: bs.length, out: bs.filter(b => { const x = b.getBoundingClientRect(); return x.right > c.right || x.bottom > c.bottom; }).length, size: Math.round(bs[0].getBoundingClientRect().width) }; });
    console.log(n, JSON.stringify(r)); await ctx.close();
  }
  await browser.close(); srv.server.close(); process.exit(0);
})();
