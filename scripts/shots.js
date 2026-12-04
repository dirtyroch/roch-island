'use strict';
// Headless screenshots of the real UI at desktop, tablet and phone sizes.
// Usage: CHROME=/usr/bin/google-chrome node scripts/shots.js <outDir> [WxH ...]
// Plays the first turns with bots (fast), then stops on the host's turn so the shots show a real mid-game screen.
const path = require('path');
const fs = require('fs');
const puppeteer = require('puppeteer-core');
const { createGameServer } = require('../server');

const out = process.argv[2] || path.join(__dirname, '..', 'screens');
const sizes = (process.argv.slice(3).length ? process.argv.slice(3) : ['1280x800', '1366x768', '1920x1080', '2560x1440', '3440x1440', '1024x768', '390x844'])
  .map(s => s.split('x').map(Number));
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
setTimeout(() => { console.error('shots: global timeout'); process.exit(2); }, 240000).unref();

(async () => {
  const srv = createGameServer({ botDelay: 30 });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const problems = [];
  for (const [w, h] of sizes) {
    const phone = w < 600;
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport({ width: w, height: h, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1 });
    page.on('pageerror', e => problems.push(`${w}x${h} pageerror: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error') problems.push(`${w}x${h} console: ${m.text()}`); });
    const tag = `${w}x${h}`;
    const shot = (name) => page.screenshot({ path: path.join(out, `${tag}-${name}.png`) });
    const tap = async (sel) => { await page.waitForSelector(sel, { visible: true, timeout: 5000 }); if (phone) await page.tap(sel); else await page.click(sel); };
    await page.goto(url);
    await shot('01-home');
    await page.type('#name', 'Mike');
    await tap('#btn-create');
    await page.waitForSelector('#lobby:not(.hidden)');
    const code = await page.$eval('#room-code', e => e.textContent);
    for (let i = 0; i < 3; i++) { await tap('#btn-bot'); await sleep(60); }
    await sleep(200);
    await shot('02-lobby');
    await tap('#btn-rules2'); await page.waitForSelector('#howto:not(.hidden)'); await sleep(500);
    await page.evaluate(() => { const sc = document.getElementById('hw-scroll'); sc.scrollTo({ left: sc.clientWidth * 2, behavior: 'instant' }); }); await sleep(400);
    await shot('03-howto');
    await tap('#hw-close'); await sleep(200);
    const room = srv.rooms.get(code);
    room.seats[0].auto = true;                      // the host is covered by a bot until mid-game
    await tap('#btn-start');
    await page.waitForSelector('#game:not(.hidden)');
    await page.waitForFunction(() => document.querySelectorAll('.pchip').length === 4);
    const t0 = Date.now();
    while (!(room.game.phase === 'main' && room.game.turnNo >= 14)) { if (Date.now() - t0 > 30000) throw new Error('game did not progress'); await sleep(20); }
    room.seats[0].auto = false;
    const t1 = Date.now();
    while (!(room.game.current === 0 && room.game.step === 'roll')) { if (Date.now() - t1 > 30000) throw new Error('host turn never came'); await sleep(20); }
    srv.refresh(code); await sleep(500);
    await shot('04-game-before-roll');
    await tap('#a-roll');
    await sleep(650);
    await shot('05-game-roll');
    await sleep(3200);
    await shot('06-game');
    if (await page.$('#a-trade')) {               // (a rolled 7 starts the robber flow instead, so there is no trade button)
      await tap('#a-trade'); await page.waitForSelector('#sheet:not(.hidden)'); await sleep(300);
      await shot('07-trade');
      await page.keyboard.press('Escape'); await sleep(250);
      if (!(await page.$('#sheet.hidden'))) problems.push(tag + ': Escape did not close the trade sheet');
    } else await shot('07-robber-or-discard');
    await tap('#btn-snd'); await page.waitForSelector('#sw-sfx'); await sleep(300);
    await shot('08-settings');
    await page.keyboard.press('Escape'); await sleep(250);
    // results screen
    room.game.phase = 'over'; room.game.winner = 0; srv.refresh(code);
    await page.waitForSelector('#sheet:not(.hidden) .final', { timeout: 5000 }); await sleep(300);
    await shot('09-results');
    // overflow / stretch checks
    const m = await page.evaluate(() => {
      const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
      return { doc: [document.documentElement.scrollWidth, document.documentElement.scrollHeight], board: r('#board'), wrap: r('.board-wrap'), game: r('#game'), right: r('.col-right'), actions: r('#actions'), hand: r('#hand') };
    });
    console.log(tag, JSON.stringify(m));
    if (m.doc[0] > w + 1) problems.push(`${tag}: horizontal overflow ${m.doc[0]}`);
    await ctx.close();
  }
  await browser.close();
  srv.close();
  if (problems.length) { console.error('PROBLEMS\n' + problems.join('\n')); process.exit(1); }
  console.log('shots in', out);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
