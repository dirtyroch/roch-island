'use strict';
// Real-browser playtest: N separate Chrome clients (phones and desktops) join one room through the UI,
// the host starts, and every seat is played by a human-driven page. The pages tap the real Roll and
// End turn buttons on their own turns and partner turns; the bot brain only picks build/trade moves
// (sent from that player's own page socket). Checks: no page errors, every page shows N players, the
// partner-turn UI (banner, Players trade tab off), and that the game finishes.
// Usage: CHROME=/usr/bin/google-chrome node scripts/playtest-browser.js [seats=6] [games=1] [shotDir]
const path = require('path');
const fs = require('fs');
const puppeteer = require('puppeteer-core');
const { createGameServer } = require('../server');
const E = require('../lib/engine');
const { decide } = require('../lib/bot');

const SEATS = Number(process.argv[2] || 6), GAMES = Number(process.argv[3] || 1), SHOTS = process.argv[4] || null;
const VIEWS = [[360, 640, true], [390, 844, true], [412, 915, true], [768, 1024, true], [1366, 768, false], [1920, 1080, false]];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const NAMES = ['Mike', 'Karinna', 'Sis', 'Bro', 'Unc', 'Cuz'];

async function playOne(browser, gi) {
  const srv = createGameServer({ botDelay: 15 });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const problems = [], pages = [];
  const stats = { uiRolls: 0, uiEnds: 0, uiPartnerEnds: 0, partnerBannerSeen: 0, partnerTradeOffSeen: 0, socketMoves: 0, fpsMin: Infinity };
  try {
    for (let i = 0; i < SEATS; i++) {
      const [w, h, phone] = VIEWS[i % VIEWS.length];
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      await page.setViewport({ width: w, height: h, isMobile: phone, hasTouch: phone, deviceScaleFactor: 1 });
      page.on('pageerror', e => problems.push(`seat ${i} pageerror: ${e.message}`));
      page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) problems.push(`seat ${i} console: ${m.text()}`); });
      await page.goto(url);
      await page.type('#name', NAMES[i]);
      pages.push({ page, phone, tag: `${w}x${h}` });
    }
    const tap = async (p, sel) => { await p.page.waitForSelector(sel, { visible: true, timeout: 5000 }); if (p.phone) await p.page.tap(sel); else await p.page.click(sel); };
    await tap(pages[0], '#btn-create');
    await pages[0].page.waitForSelector('#lobby:not(.hidden)');
    const code = await pages[0].page.$eval('#room-code', e => e.textContent);
    for (const p of pages.slice(1)) {
      await p.page.type('#code', code);
      await tap(p, '#btn-join');
      await p.page.waitForSelector('#lobby:not(.hidden)');
    }
    const room = srv.rooms.get(code);
    if (room.seats.length !== SEATS) throw new Error('seats ' + room.seats.length);
    const colors = new Set(room.seats.map(s => s.color));
    if (colors.size !== SEATS) problems.push('colors not distinct');
    if (SHOTS && gi === 0) for (const [i, p] of pages.entries()) if (i === 0 || i === 4) await p.page.screenshot({ path: path.join(SHOTS, `six-playtest-${p.tag}-lobby.png`) });
    await tap(pages[0], '#btn-start');
    for (const p of pages) await p.page.waitForFunction((n) => document.querySelectorAll('.pchip').length === n, { timeout: 10000 }, SEATS);
    const t0 = Date.now();
    let lastSig = '', stuckSince = Date.now(), shotPartner = false;
    while (room.game.phase !== 'over') {
      if (Date.now() - t0 > 600000) throw new Error('game did not finish');
      const g = room.game;
      const sig = [g.logN, g.step, g.current, g.turnNo, JSON.stringify(g.trade)].join('|');
      if (sig !== lastSig) { lastSig = sig; stuckSince = Date.now(); }
      if (Date.now() - stuckSince > 15000) throw new Error('stuck at ' + sig);
      const waiting = new Set(E.waitingOn(g)); if (g.trade) g.players.forEach((_, i) => waiting.add(i));
      let acted = false;
      for (const seat of waiting) {
        const a = decide(g, seat);
        if (!a) continue;
        const p = pages[seat];
        const before = sig;
        // Roll and End turn go through the real buttons on that player's screen.
        if (a.type === 'roll' || (a.type === 'endTurn' && !g.trade)) {
          const sel = a.type === 'roll' ? '#a-roll' : '#a-end';
          const ok = await p.page.waitForSelector(sel, { visible: true, timeout: 4000 }).then(() => true).catch(() => false);
          if (!ok) { problems.push(`seat ${seat} (${p.tag}): ${sel} not shown at step ${g.step}`); await p.page.evaluate((act) => window.__rochAct && window.__rochAct(act), a); }
          else {
            if (a.type === 'endTurn' && g.pair && g.pair.seat === seat) {
              // the partner sees its own banner/status and cannot open player trades
              const ui = await p.page.evaluate(() => ({ status: document.getElementById('status').textContent, hint: (document.getElementById('hint') || {}).textContent || '' }));
              if (/partner/i.test(ui.status + ui.hint)) stats.partnerBannerSeen++; else problems.push(`seat ${seat}: no partner-turn text (${ui.status})`);
              if (stats.partnerTradeOffSeen < 3) {
                await tap(p, '#a-trade'); await p.page.waitForSelector('#t-ply', { visible: true }); await p.page.waitForFunction(() => document.getElementById('sheet').getAnimations().every(a => a.playState !== 'running'), { timeout: 3000 }).catch(() => {}); await sleep(50);
                await tap(p, '#t-ply');
                const off = await p.page.waitForFunction(() => document.getElementById('t-ply').classList.contains('on') && !document.getElementById('t-offer') && /partner turn/i.test(document.getElementById('sheet').textContent), { timeout: 2000 }).then(() => true).catch(() => false);
                if (off) stats.partnerTradeOffSeen++;
                else problems.push(`seat ${seat}: player trades not off on a partner turn: ` + await p.page.evaluate(() => { const b = document.getElementById('t-ply').getBoundingClientRect(); const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return JSON.stringify({ tab: document.getElementById('t-ply').className, b: [b.x, b.y, b.width, b.height], top: top && (top.id || top.className || top.tagName), vh: innerHeight }); }));
                if (SHOTS && !shotPartner && gi === 0) { shotPartner = true; await p.page.screenshot({ path: path.join(SHOTS, `six-playtest-${p.tag}-partner-trade.png`) }); }
                await p.page.keyboard.press('Escape'); await sleep(80);
              }
              stats.uiPartnerEnds++;
            }
            await tap(p, sel);
            if (a.type === 'roll') stats.uiRolls++; else stats.uiEnds++;
          }
        } else {
          await p.page.evaluate((act) => window.__rochAct(act), a);
          stats.socketMoves++;
        }
        const t1 = Date.now();
        while ([room.game.logN, room.game.step, room.game.current, room.game.turnNo, JSON.stringify(room.game.trade)].join('|') === before && room.game.phase !== 'over') {
          if (Date.now() - t1 > 4000) { problems.push(`seat ${seat}: ${a.type} had no effect`); break; }
          await sleep(5);
        }
        acted = true;
        break;
      }
      if (!acted) await sleep(10);
    }
    await sleep(600);
    for (const [i, p] of pages.entries()) {
      const over = await p.page.evaluate(() => !!document.querySelector('#sheet:not(.hidden) .final') || /wins/.test(document.getElementById('status').textContent));
      if (!over) problems.push(`seat ${i}: did not show the result`);
      const chips = await p.page.$$eval('.pchip', b => b.length);
      if (chips !== SEATS) problems.push(`seat ${i}: ${chips} player cards`);
      const overflow = await p.page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      if (overflow) problems.push(`seat ${i}: horizontal overflow`);
    }
    if (SHOTS && gi === 0) for (const [i, p] of pages.entries()) if (i < 2 || i === 4) await p.page.screenshot({ path: path.join(SHOTS, `six-playtest-${p.tag}-results.png`) });
    const g = room.game;
    return { problems, stats, winner: g.winner, turns: g.turnNo, vp: g.players.map((_, i) => E.totalVP(g, i)), ms: Date.now() - t0, errors: room.errors };
  } finally {
    for (const p of pages) await p.page.browserContext().close().catch(() => {});
    srv.close();
  }
}

(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  let clean = 0;
  for (let gi = 0; gi < GAMES; gi++) {
    const r = await playOne(browser, gi);
    console.log(`browser game ${gi + 1}: ${SEATS} clients, winner seat ${r.winner}, ${r.turns} turns, VP ${r.vp.join('/')}, ${r.ms}ms, ` + JSON.stringify(r.stats) + (r.problems.length ? ' PROBLEMS ' + JSON.stringify(r.problems.slice(0, 5)) : ''));
    if (!r.problems.length && !r.errors) clean++;
  }
  await browser.close();
  console.log(`${clean}/${GAMES} browser games clean`);
  process.exit(clean === GAMES ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
