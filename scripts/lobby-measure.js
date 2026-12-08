const puppeteer = require('/workspace/roch-island/node_modules/puppeteer-core');
const { createGameServer } = require('/workspace/roch-island/server');
(async () => {
  const srv = createGameServer({ botDelay: 60000 });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  try {
    for (const [w, h, bots] of JSON.parse(process.env.CASES || '[[1366,768,3],[1366,768,5],[1920,1080,3],[390,844,3],[360,640,5]]')) {
      const ctx = await browser.createBrowserContext(); const page = await ctx.newPage();
      const phone = w < 700;
      await page.setViewport({ width: w, height: h, isMobile: phone, hasTouch: phone });
      await page.goto(url);
      await page.type('#name', 'Mike');
      if (phone) await page.tap('#btn-create'); else await page.click('#btn-create');
      await page.waitForSelector('#lobby:not(.hidden)');
      for (let i = 0; i < bots; i++) { await page.evaluate(() => document.getElementById('btn-bot').click()); await page.waitForFunction((n) => document.querySelectorAll('#seat-list li').length >= n, {}, i + 2); }
      await new Promise(r => setTimeout(r, 300));
      const info = await page.evaluate(() => {
        const box = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; };
        const l = document.getElementById('lobby');
        return { scrollH: l.scrollHeight, clientH: l.clientHeight, code: box('#room-code'), qr: box('#qr'), share: box('#btn-share'), buddy: box('#buddy'), emoji: box('#emoji-picker'), sm: box('#speed-mode'), bl: box('#bot-level'), seats: box('#seat-list'), tools: box('#host-tools'), note: box('#lobby-note'), howto: box('#btn-rules2'), leave: box('#btn-leave'), card: box('.lobby-card') };
      });
      console.log(w, h, bots + 1, 'seats', JSON.stringify(info));
      await ctx.close();
    }
  } finally { await browser.close(); srv.close(); }
})();
