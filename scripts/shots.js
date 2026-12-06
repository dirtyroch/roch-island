'use strict';
// Headless screenshots of the real UI at desktop, tablet and phone sizes.
// Usage: CHROME=/usr/bin/google-chrome [SEATS=4] [PREFIX=] node scripts/shots.js <outDir> [WxH ...]
// SEATS=5 or 6 plays the big island (files get PREFIX, e.g. PREFIX=six-).
// Plays the first turns with bots (fast), then stops on the host's turn so the shots show a real mid-game screen.
const path = require('path');
const fs = require('fs');
const puppeteer = require('puppeteer-core');
const { createGameServer } = require('../server');
const E = require('../lib/engine');
const { decide } = require('../lib/bot');

const out = process.argv[2] || path.join(__dirname, '..', 'screens');
const sizes = (process.argv.slice(3).length ? process.argv.slice(3) : ['1280x800', '1366x768', '1920x1080', '2560x1440', '3440x1440', '1024x768', '390x844'])
  .map(s => s.split('x').map(Number));
fs.mkdirSync(out, { recursive: true });
const SEATS = Math.max(3, Math.min(6, Number(process.env.SEATS || 4)));
const PREFIX = process.env.PREFIX || '';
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
    const shot = (name) => page.screenshot({ path: path.join(out, `${PREFIX}${tag}-${name}.png`) });
    const tap = async (sel) => { await page.waitForSelector(sel, { visible: true, timeout: 5000 }); if (phone) await page.tap(sel); else await page.click(sel); };
    await page.goto(url);
    await shot('01-home');
    await page.type('#name', 'Mike');
    await tap('#btn-create');
    await page.waitForSelector('#lobby:not(.hidden)');
    const code = await page.$eval('#room-code', e => e.textContent);
    for (let i = 0; i < SEATS - 1; i++) { await tap('#btn-bot'); await sleep(60); }
    await page.evaluate(() => { document.getElementById('lobby').scrollTop = 0; });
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
    // hold the bots until the page has drawn the game, so a fast bot game can't finish first
    const autos = room.seats.map(x => x.auto);
    room.seats.forEach(x => { x.auto = false; });
    const tw = Date.now();
    await page.waitForFunction((n) => document.querySelectorAll('.pchip').length === n, { polling: 50 }, SEATS);
    if (process.env.SHOTS_DEBUG) console.log('game drawn after', Date.now() - tw, 'ms');
    room.seats.forEach((x, i) => { x.auto = autos[i]; });
    srv.refresh(code);
    const t0 = Date.now();
    while (!(room.game.phase === 'main' && room.game.turnNo >= 14)) { if (Date.now() - t0 > 30000) throw new Error('game did not progress'); await sleep(20); }
    room.seats[0].auto = false;
    const t1 = Date.now();
    while (!(room.game.current === 0 && room.game.step === 'roll')) {
      if (Date.now() - t1 > 30000) throw new Error('host turn never came');
      if (room.game.phase === 'over') throw new Error('the bots finished the game before the host turn');
      // anything else the host is asked for (a partner turn, a discard) is played by the bot brain
      if (E.waitingOn(room.game).includes(0) && !(room.game.current === 0 && room.game.step === 'roll')) {
        const a = decide(room.game, 0);
        if (a) { E.apply(room.game, 0, a); srv.refresh(code); }
      }
      await sleep(20);
    }
    srv.refresh(code); await sleep(500);
    await shot('04-game-before-roll');
    await tap('#a-roll');
    await sleep(650);
    await shot('05-game-roll');
    await sleep(3200);
    await shot('06-game');
    if (room.game.trade) { room.game.trade = null; srv.refresh(code); await sleep(150); }
    await page.keyboard.press('Escape'); await sleep(150);
    if (await page.$('#a-trade')) {               // (a rolled 7 starts the robber flow instead, so there is no trade button)
      await tap('#a-trade'); await page.waitForSelector('#sheet:not(.hidden)'); await sleep(300);
      await shot('07-trade');
      await page.keyboard.press('Escape'); await sleep(250);
      if (!(await page.$('#sheet.hidden'))) problems.push(tag + ': Escape did not close the trade sheet');
    } else await shot('07-robber-or-discard');
    if (room.game.trade) { room.game.trade = null; srv.refresh(code); await sleep(150); }
    await page.keyboard.press('Escape'); await sleep(150);
    // Close leftover sheets/modals (a rolled 7 leaves discard/robber UI that blocks settings).
    await page.evaluate(() => {
      for (const id of ['sheet', 'sheet-bg', 'trade-modal', 'trade-modal-bg', 'howto']) {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
      }
    });
    await page.evaluate(() => { const b = document.getElementById('btn-snd') || document.getElementById('snd-fab'); if (b) b.click(); });
    await page.waitForSelector('#sw-sfx', { visible: true, timeout: 8000 }); await sleep(300);
    await shot('08-settings');
    await page.keyboard.press('Escape'); await sleep(250);
    // Incoming trade offer modal (a bot-style offer to the host) and the offerer's waiting card
    const savedTrade = room.game.trade;
    room.game.players[0].hand.ore = Math.max(1, room.game.players[0].hand.ore || 0);
    room.game.players[1].hand.wheat = Math.max(1, room.game.players[1].hand.wheat || 0);
    room.game.trade = { id: 9001, from: 1, give: { wood: 0, brick: 0, sheep: 0, wheat: 1, ore: 0 }, want: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 1 }, responses: {} };
    room.game.step = 'main'; room.game.phase = 'main'; room.game.pending = null;
    srv.refresh(code);
    await page.waitForSelector('#trade-modal:not(.hidden)', { timeout: 5000 });
    await sleep(350);
    await shot('14-trade-offer');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#trade-chip:not(.hidden)', { timeout: 3000 });
    if (room.game.trade && room.game.trade.responses[0]) problems.push(tag + ': Esc declined the offer instead of hiding it');
    if (!(await page.$('#trade-modal.hidden'))) problems.push(tag + ': Esc did not dismiss the trade modal to a chip');
    await tap('#trade-chip');
    await page.waitForSelector('#trade-modal:not(.hidden)');
    await sleep(200);
    room.game.trade = { id: 9002, from: 0, give: { wood: 0, brick: 0, sheep: 0, wheat: 1, ore: 0 }, want: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 1 }, responses: { 1: 'accept', 2: 'cantAfford' } };
    const savedAuto = room.seats.map(s => s.auto);
    room.seats.forEach(s => { if (s.bot) s.auto = false; });
    srv.refresh(code);
    await page.waitForSelector('#trade-modal:not(.hidden)');
    await page.waitForSelector('[data-with="1"]');
    await sleep(350);
    await shot('15-trade-waiting');
    // Receiver toast: a seat-1 offer the host cannot afford (someone else still can, so the offer stays open)
    room.game.current = 1; room.game.step = 'main'; room.game.phase = 'main'; room.game.pending = null;
    room.game.players[1].hand.wheat = Math.max(1, room.game.players[1].hand.wheat || 0);
    room.game.players[0].hand.ore = 0;
    const other = room.game.players[3] || room.game.players[2];
    other.hand.ore = Math.max(2, other.hand.ore || 0);
    E.apply(room.game, 1, { type: 'offerTrade', give: { wheat: 1 }, want: { ore: 2 } });
    srv.refresh(code);
    await page.waitForSelector('.toast.show', { timeout: 4000 });
    await sleep(250);
    await shot('16-trade-autodecline');
    await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.className = 'toast'; });
    // Offerer toast: nobody can take the offer, so it closes
    room.game.trade = null;
    room.game.current = 0; room.game.step = 'main';
    room.game.players[0].hand.wheat = Math.max(1, room.game.players[0].hand.wheat || 0);
    for (const pl of room.game.players) pl.hand.brick = 0;
    E.apply(room.game, 0, { type: 'offerTrade', give: { wheat: 1 }, want: { brick: 5 } });
    srv.refresh(code);
    await page.waitForFunction(() => {
      const t = document.querySelector('.toast.show');
      return t && /No one took the trade/.test(t.textContent);
    }, { timeout: 4000 });
    await sleep(250);
    await shot('17-trade-no-takers');
    room.seats.forEach((s, i) => { s.auto = savedAuto[i]; });
    room.game.trade = savedTrade;
    srv.refresh(code);
    await sleep(200);
    // empty-deck badge + Build sheet "Deck empty" state
    room.game.devDeck = [];
    room.game.current = 0; room.game.step = 'main'; room.game.phase = 'main'; room.game.pending = null; room.game.winner = null;
    srv.refresh(code);
    await page.waitForSelector('#a-build', { timeout: 5000 });
    await sleep(250);
    await tap('#a-build');
    await page.waitForSelector('#b-dev');
    await sleep(300);
    await shot('10-deck-empty');
    await page.keyboard.press('Escape'); await sleep(200);
    // mid-steal: bandit grabs, a face-down card flies between player boxes
    await page.evaluate(() => { if (window.__playSteal) window.__playSteal(1, 0); });
    await sleep(700);
    await shot('11-steal');
    await sleep(400);
    // Ore/resource icon proof: block emoji fonts so 🪨 would tofu, SVG marks still draw.
    if (w >= 1366 || w <= 420) {
      await page.evaluate(() => {
        const style = document.createElement('style');
        style.id = 'no-emoji-fonts';
        style.textContent = '@font-face{font-family:"NoEmoji";src:local("DejaVu Sans"),local("Liberation Sans"),local("Nimbus Sans")}html,body,#app,button,span,b,small,text,#icon-proof{font-family:"NoEmoji","DejaVu Sans",sans-serif !important}';
        document.head.appendChild(style);
        const d = document.createElement('div');
        d.id = 'icon-proof';
        d.setAttribute('style', 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:200;background:#fff8ec;color:#22303a;padding:18px 20px;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.4);width:min(560px,94vw)');
        d.innerHTML = '<div style="font-weight:800;margin-bottom:6px">Before: system emoji (fonts blocked)</div>' +
          '<div id="emoji-row" style="display:flex;justify-content:space-between;font-size:36px;line-height:1.2;margin:6px 0 14px">' +
          '<span>🌲</span><span>🧱</span><span>🐑</span><span>🌾</span><span>🪨</span></div>' +
          '<div style="font-weight:800;margin-bottom:6px">After: inline SVG (no emoji font)</div>' +
          '<div id="svg-row" style="display:flex;justify-content:space-between;align-items:flex-end"></div>' +
          '<div style="display:flex;justify-content:space-between;margin-top:4px;font-size:12px;font-weight:700"><span>wood</span><span>brick</span><span>sheep</span><span>wheat</span><span>ore</span></div>';
        document.body.appendChild(d);
        const row = d.querySelector('#svg-row');
        for (const r of ['wood', 'brick', 'sheep', 'wheat', 'ore']) {
          const wrap = document.createElement('span');
          wrap.innerHTML = window.ART.mark(r, 44);
          row.appendChild(wrap);
        }
      });
      await sleep(250);
      await shot('12-ore-icons');
      await page.evaluate(() => { const d = document.getElementById('icon-proof'); if (d) d.remove(); });
      await shot('13-hand-no-emoji-fonts');
    }
    if (w <= 420) {
      const fps = await page.evaluate(async () => {
        const times = [];
        let last = performance.now();
        const start = last;
        await new Promise(r => {
          let n = 0;
          function tick(t) { times.push(t - last); last = t; if (++n >= 90 || t - start > 2500) r(); else requestAnimationFrame(tick); }
          requestAnimationFrame(tick);
          setTimeout(r, 2600);
        });
        if (!times.length) return { fps: 0, avgMs: 0, maxMs: 0, note: 'no-frames' };
        const avg = times.reduce((a, b) => a + b, 0) / times.length;
        return { fps: Math.round(10000 / avg) / 10, avgMs: Math.round(avg * 100) / 100, maxMs: Math.round(Math.max(...times) * 100) / 100 };
      });
      console.log(tag + ' mid-tier phone fps', JSON.stringify(fps));
    }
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
