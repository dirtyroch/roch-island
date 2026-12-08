'use strict';
// v3 screenshots: lobby, 6-player board (yellow + road patterns), Chat/Tips on PC + phone, pause menu, countdown.
// Usage: node scripts/v3-shots.js [which,...]   (which: lobby,board,chat,pause,clock; default all)
const puppeteer = require('puppeteer-core');
const { createGameServer } = require('../server');
const { phone, until, wait } = require('./playtest');
const OUT = '/workspace/roch-island-shots';
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const which = new Set((process.argv[2] || 'lobby,board,chat,pause,clock').split(','));

(async () => {
  const srv = createGameServer({ botDelay: 60000 });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const open = async (w, h, isPhone, bots, setup = {}) => {
    const ctx = await browser.createBrowserContext(); const page = await ctx.newPage(); page.on('pageerror', e => console.log('PAGEERR', e.message)); page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text()); });
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: isPhone, hasTouch: isPhone });
    const tap = async (sel) => { await page.waitForSelector(sel, { visible: true, timeout: 5000 }); if (isPhone) await page.tap(sel); else await page.click(sel); };
    await page.goto(url); await page.type('#name', 'Mike'); await tap('#btn-create');
    await page.waitForSelector('#lobby:not(.hidden)');
    for (let i = 0; i < bots; i++) { await tap('#btn-bot'); await wait(120); }
    if (setup.speed) await tap(`#speed-mode [data-speed-mode="${setup.speed}"]`);
    if (setup.level) await tap(`#bot-level [data-bot-level="${setup.level}"]`);
    await wait(250);
    return { ctx, page, tap, isPhone };
  };
  const start = async (o) => { await o.tap('#btn-start'); await o.page.waitForSelector('#game:not(.hidden)'); await wait(900); };
  // fast-forward a room (server side) so there are buildings and a main-phase hand
  const roomOf = () => [...srv.rooms.values()].filter(r => r.game).pop();
  const E = require('../lib/engine'); const B = require('../lib/bot');
  function playTo(room, until_) {
    const g = room.game; let n = 0;
    while (!until_(g) && g.phase !== 'over' && n++ < 3000) {
      const cand = [...new Set([...E.waitingOn(g), ...(g.trade ? g.players.map((_, i) => i) : [])])];
      let did = false;
      for (const i of cand) { const a = B.decide(g, i); if (a) { try { E.apply(g, i, a); did = true; break; } catch (e) { /* ignore */ } } }
      if (!did) break;
    }
  }
  try {
    if (which.has('lobby')) for (const [w, h, ph] of [[1366, 768, false], [390, 844, true]]) {
      const o = await open(w, h, ph, 3, { speed: '60', level: 'extreme' });
      await o.page.evaluate(() => { document.getElementById('lobby').scrollTop = 0; });
      await o.page.screenshot({ path: `${OUT}/v3-lobby-${w}x${h}.png` });
      if (ph) { await o.page.evaluate(() => document.getElementById('bot-level').scrollIntoView({ block: 'center' })); await o.page.screenshot({ path: `${OUT}/v3-lobby-${w}x${h}-b.png` }); }
      await o.ctx.close();
    }
    if (which.has('board')) {
      const o = await open(1366, 768, false, 5);
      await start(o);
      const room = roomOf();
      playTo(room, g => g.phase === 'main' && g.turnNo >= 34);
      srv.refresh(room.code); await wait(1200);
      await o.page.screenshot({ path: `${OUT}/v3-board-6p-1366x768.png` });
      await o.page.setViewport({ width: 1366, height: 768, deviceScaleFactor: 2 }); await wait(1500);
      await o.page.screenshot({ path: `${OUT}/v3-board-6p-2x.png` });
      await o.ctx.close();
    }
    if (which.has('chat')) for (const [w, h, ph] of [[1366, 768, false], [390, 844, true]]) {
      const o = await open(w, h, ph, 3);
      await start(o);
      const room = roomOf();
      playTo(room, g => g.phase === 'main' && g.turnNo >= 14 && g.current === 0);
      room.game.players[0].hand = { wood: 1, brick: 2, sheep: 0, wheat: 2, ore: 1 };
      // chat from the other humans: use the server relay directly
      const mk = (seat, text, react) => { const l = require('../lib/chat').makeLine({ seats: [{ name: 'Mike', color: room.seats[0].color }, { name: 'Sis', color: room.seats[1].color }, { name: 'Bro', color: room.seats[2].color }].map(x => Object.assign({ bot: false }, x)), chatN: 0 }, seat, react ? { react } : { text }); return l; };
      srv.refresh(room.code); await wait(500);
      if (ph) await o.tap('#btn-side'); await wait(300);
      await o.page.evaluate(() => { const i = document.getElementById('sb-input'); });
      await o.page.type('#sb-input', 'good luck everyone!'); await o.tap('#sb-send'); await wait(400);
      for (const [seat, t, r] of [[1, 'who has wheat? 🌾'], [2, 'nice road Mike'], [1, null, '🎉']]) { srv.io.to(room.code).emit('chat', mk(seat, t, r)); await wait(100); }
      await wait(400);
      await o.page.screenshot({ path: `${OUT}/v3-chat-${w}x${h}.png` });
      await o.tap('#sb-tab-tips'); await wait(300);
      await o.page.screenshot({ path: `${OUT}/v3-tips-${w}x${h}.png` });
      await o.ctx.close();
    }
    if (which.has('pause')) for (const [w, h, ph] of [[1366, 768, false], [390, 844, true]]) {
      const o = await open(w, h, ph, 3);
      await start(o);
      const room = roomOf();
      playTo(room, g => g.phase === 'main' && g.turnNo >= 10 && g.current === 0);
      srv.refresh(room.code); await wait(500);
      if (ph) await o.tap('#btn-menu'); else await o.page.keyboard.press('Escape');
      await wait(500);
      await o.page.screenshot({ path: `${OUT}/v3-pause-menu-${w}x${h}.png` });
      await o.tap('#mn-audio'); await wait(300);
      await o.page.screenshot({ path: `${OUT}/v3-pause-audio-${w}x${h}.png` });
      await o.tap('#mn-back'); await wait(200);
      await o.tap('#sw-pause'); await wait(500);
      await o.tap('#mn-resume'); await wait(300);
      await o.page.screenshot({ path: `${OUT}/v3-paused-banner-${w}x${h}.png` });
      await o.ctx.close();
    }
    if (which.has('clock')) for (const [w, h, ph] of [[1366, 768, false], [390, 844, true]]) {
      const o = await open(w, h, ph, 3, { speed: '60' });
      await start(o);
      const room = roomOf();
      playTo(room, g => g.phase === 'main' && g.turnNo >= 10 && g.current === 0);
      srv.refresh(room.code); await wait(600);
      if (room.clock && room.clock.active) { room.clock.active.endsAt = Date.now() + 8000; room.clock.active.idle = false; clearTimeout(room.clock.timer); room.clock.timer = null; room.clock.timerFor = 'held'; }
      srv.refresh(room.code); await wait(500);
      await o.page.screenshot({ path: `${OUT}/v3-countdown-${w}x${h}.png` });
      await o.ctx.close();
    }
  } finally { await browser.close(); srv.close(); }
})().catch(e => { console.error(e); process.exit(1); });
