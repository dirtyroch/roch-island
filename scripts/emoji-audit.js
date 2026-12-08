'use strict';
// Emoji audit: drives the real game in headless Chrome with every system emoji font blocked, visits the lobby,
// character picker, board, chat/tips, pause menu, sheets and the final screen, and checks that no emoji (or icon glyph)
// is left as plain text: everything must be a bundled <img src="/emoji/..."> or an inline SVG icon.
// CLI: node scripts/emoji-audit.js [shots]    shots saves /workspace/roch-island-shots/emoji-*.png
const fs = require('fs');
const os = require('os');
const path = require('path');
const puppeteer = require('puppeteer-core');
const { createGameServer } = require('../server');
const E = require('../lib/engine');
const B = require('../lib/bot');

const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const OUT = '/workspace/roch-island-shots';
const wait = (ms) => new Promise(r => setTimeout(r, ms));

// A fontconfig file that hides every emoji / symbol font, so a leftover emoji character would show as a blank box.
function blockedFontsEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nofonts-'));
  const conf = path.join(dir, 'fonts.conf');
  const names = ['Noto Color Emoji', 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Emoji', 'Symbola', 'Noto Sans Symbols', 'Noto Sans Symbols 2', 'EmojiOne Color', 'Twemoji Mozilla'];
  fs.writeFileSync(conf, `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><include ignore_missing="yes">/etc/fonts/fonts.conf</include><selectfont><rejectfont>${names.map(n => `<pattern><patelt name="family"><string>${n}</string></patelt></pattern>`).join('')}</rejectfont></selectfont></fontconfig>`);
  return { ...process.env, FONTCONFIG_FILE: conf };
}

// Runs in the page: list text nodes that still hold an emoji or icon glyph, and images that failed to load.
function scanPage() {
  const RX = /\p{Extended_Pictographic}|[\u2190\u2192\u2713\u2715\u27A4\u2922\u2630\u2039\u203A\u2680-\u2685\uFE0F]/u;
  const ALLOW = /^[\u00A9\u00AE\u2122]$/u;
  const bad = [];
  const w = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const p = n.parentElement;
    if (!p || /^(SCRIPT|STYLE|TITLE|NOSCRIPT)$/.test(p.nodeName)) continue;
    const t = n.nodeValue.replace(/[\u00A9\u00AE\u2122]/g, '');
    if (RX.test(t)) bad.push({ text: n.nodeValue.slice(0, 40), parent: p.id || p.className || p.nodeName, inSvg: p instanceof SVGElement });
  }
  const imgs = [...document.querySelectorAll('img.emo')];
  const broken = imgs.filter(i => i.complete && i.naturalWidth === 0).map(i => i.alt);
  const external = [...document.querySelectorAll('img,link,script')].map(e => e.src || e.href).filter(u => u && !u.startsWith(location.origin) && !u.startsWith('data:') && !u.startsWith('blob:'));
  const emoji = imgs.filter(i => i.getAttribute('src').startsWith('/emoji/')).length;
  const icons = document.querySelectorAll('svg.emo-ic').length;
  return { bad, broken, external, emoji, icons };
}

async function audit({ shots = false } = {}) {
  const srv = createGameServer({ botDelay: 60000 });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'], env: blockedFontsEnv() });
  const report = { findings: [], steps: [], emoji: 0, icons: 0, shots: [] };
  const roomOf = () => [...srv.rooms.values()].filter(r => r.game).pop();
  const playTo = (room, cond) => {
    const g = room.game; let n = 0;
    while (!cond(g) && g.phase !== 'over' && n++ < 3000) {
      const cand = [...new Set([...E.waitingOn(g), ...(g.trade ? g.players.map((_, i) => i) : [])])];
      let did = false;
      for (const i of cand) { const a = B.decide(g, i); if (a) { try { E.apply(g, i, a); did = true; break; } catch (e) { /* skip */ } } }
      if (!did) break;
    }
  };
  try {
    for (const [w, h, phone, tag] of [[1366, 768, false, 'pc'], [390, 844, true, 'phone']]) {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on('pageerror', e => report.findings.push(`[${tag}] page error: ${e.message}`));
      await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone });
      const tap = async (sel) => { await page.waitForSelector(sel, { visible: true, timeout: 5000 }); if (phone) await page.tap(sel); else await page.click(sel); };
      const check = async (step, shot) => {
        await wait(250);
        const r = await page.evaluate(scanPage);
        report.steps.push(`${tag}/${step}: ${r.emoji} emoji img, ${r.icons} icons, ${r.bad.length} leftover`);
        report.emoji += r.emoji; report.icons += r.icons;
        for (const b of r.bad) report.findings.push(`[${tag}/${step}] emoji left as text "${b.text}" in ${b.parent}${b.inSvg ? ' (svg)' : ''}`);
        for (const b of r.broken) report.findings.push(`[${tag}/${step}] emoji image failed: ${b}`);
        for (const b of r.external) report.findings.push(`[${tag}/${step}] external resource: ${b}`);
        if (shots && shot) { const f = `${OUT}/emoji-${tag}-${shot}.png`; await page.screenshot({ path: f }); report.shots.push(f); }
      };
      const close = async () => { await page.evaluate(() => { const c = document.querySelector('#sheet .close, #sheet [data-close], #sheet-bg'); if (c) c.click(); }); await wait(200); };

      await page.goto(url);
      await check('home', 'home');
      await tap('#btn-rules'); await wait(300);
      for (let i = 0; i < 40; i++) { // page through How to Play
        await check('howto' + i, i === 0 ? 'howto' : null);
        const done = await page.evaluate(() => { const b = document.getElementById('hw-next'); if (!b || b.closest('.hidden')) return true; const last = /Got it/.test(b.textContent); b.click(); return last; });
        if (done) break;
      }
      await page.evaluate(() => { const x = document.querySelector('#howto .x, #howto [data-close], #hw-close'); if (x) x.click(); });
      await page.reload();
      await page.type('#name', 'Mike');
      await tap('#btn-create');
      await page.waitForSelector('#lobby:not(.hidden)');
      for (let i = 0; i < 3; i++) { await tap('#btn-bot'); await wait(120); }
      await page.evaluate(() => { document.getElementById('lobby').scrollTop = 0; });
      await check('lobby', 'lobby');
      await tap('#emoji-picker button:nth-child(9)'); await wait(150); // pick a different character
      await check('picker', 'picker');
      const picker = await page.evaluate(() => { const c = document.querySelector('#buddy').getBoundingClientRect(); const bs = [...document.querySelectorAll('#emoji-picker button')]; return { n: bs.length, out: bs.filter(b => { const x = b.getBoundingClientRect(); return x.right > c.right + 0.5 || x.bottom > c.bottom + 0.5 || x.left < c.left - 0.5; }).length, min: Math.round(Math.min(...bs.map(b => b.getBoundingClientRect().width))), rows: new Set(bs.map(b => { const x = b.getBoundingClientRect(); return Math.round((x.top + x.height / 2) / 10); })).size }; });
      report.picker = report.picker || {}; report.picker[tag] = picker;
      if (shots) { const f = `${OUT}/emoji-${tag}-picker-card.png`; await (await page.$('#buddy')).screenshot({ path: f }); report.shots.push(f); }
      await tap('#btn-start'); await page.waitForSelector('#game:not(.hidden)'); await wait(900);
      const room = roomOf();
      playTo(room, g => g.phase === 'main' && g.step === 'roll' && g.turnNo >= 14 && g.current === 0);
      room.game.players[0].hand = { wood: 3, brick: 3, sheep: 3, wheat: 3, ore: 3 };
      srv.refresh(room.code); await wait(700);
      await check('board', 'board');
      // roll the dice (dice overlay + dice faces), then force the main step so the build/trade sheets can open
      if (await page.$('#a-roll')) { await tap('#a-roll'); for (let i = 0; i < 6; i++) { await wait(150); await check('dice' + i, i === 1 ? 'dice' : null); } }
      room.game.step = 'main'; room.game.dice = room.game.dice || [3, 4]; room.game.phase = 'main'; room.game.pendingDiscard = undefined;
      srv.refresh(room.code); await wait(900);
      // chat + tips with emoji
      if (phone) await tap('#btn-side'); await wait(300);
      const mk = (seat, text, react) => require('../lib/chat').makeLine({ seats: room.seats.map(s => ({ name: s.name, color: s.color, bot: false })), chatN: 0 }, seat, react ? { react } : { text });
      await page.type('#sb-input', 'hello 🌾🔥 party 😎'); await tap('#sb-send'); await wait(300);
      for (const [seat, t, r] of [[1, 'who has wheat? 🌾'], [2, null, '🎉'], [1, null, '😂']]) { srv.io.to(room.code).emit('chat', mk(seat, t, r)); await wait(100); }
      await check('chat', 'chat');
      await tap('#sb-tab-tips'); await wait(200);
      for (let i = 0; i < 6; i++) { await check('tip' + i, i === 0 ? 'tips' : null); await page.evaluate(() => document.getElementById('sb-next').click()); }
      if (phone) await page.evaluate(() => document.getElementById('sb-close').click());
      await wait(200);
      // pause menu, every page
      if (phone) await tap('#btn-menu'); else await page.keyboard.press('Escape');
      await wait(400);
      await check('menu', 'pause-menu');
      for (const [btn, name] of [['#mn-audio', 'audio'], ['#mn-game', 'game'], ['#mn-end', 'end']]) {
        await tap(btn); await wait(250); await check('menu-' + name, 'pause-' + name); await tap('#mn-back'); await wait(150);
      }
      await tap('#sw-pause'); await wait(400); await check('paused');
      await tap('#sw-pause'); await wait(300);
      await tap('#mn-resume'); await wait(300);
      // sheets
      for (const [btn, name] of [['#a-build', 'build'], ['#a-trade', 'trade'], ['#a-dev', 'dev'], ['#btn-log', 'log']]) {
        const ok = await page.$(btn);
        if (ok && await page.evaluate((b) => { const e = document.querySelector(b); return !!(e && e.offsetParent); }, btn)) { await tap(btn); await wait(350); await check('sheet-' + name, 'sheet-' + name); await page.evaluate(() => { document.getElementById('sheet-bg').click(); }); await wait(250); }
      }
      await tap('#btn-help').catch(() => {}); await wait(200); await check('help');
      await page.keyboard.press('Escape'); await wait(200);
      // dice + final screen
      room.game.phase = 'main';
      srv.refresh(room.code); await wait(400); await check('late-board');
      for (const p of room.game.players) p.vp = Math.max(p.vp, 3);
      room.game.players[0].vp = 10; room.game.phase = 'over'; room.game.winner = 0;
      srv.refresh(room.code); await wait(900);
      await check('over', 'over');
      await ctx.close();
    }
  } finally { await browser.close(); srv.close(); }
  return report;
}

module.exports = { audit, scanPage };
if (require.main === module) {
  audit({ shots: process.argv[2] === 'shots' }).then(r => {
    console.log(r.steps.join('\n'));
    console.log('picker', JSON.stringify(r.picker));
    console.log(`emoji images: ${r.emoji}, icons: ${r.icons}`);
    if (r.shots.length) console.log('shots:\n' + r.shots.join('\n'));
    console.log(r.findings.length ? 'FINDINGS:\n' + [...new Set(r.findings)].join('\n') : 'No leftover emoji text.');
    process.exit(r.findings.length ? 1 : 0);
  }).catch(e => { console.error(e); process.exit(1); });
}
