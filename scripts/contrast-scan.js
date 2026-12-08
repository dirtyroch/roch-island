'use strict';
// Approximate WCAG contrast scan of visible text in the lobby, board, menu and chat (solid backgrounds only).
// Usage: node scripts/contrast-scan.js
const puppeteer = require('puppeteer-core');
const { createGameServer } = require('../server');
const E = require('../lib/engine'); const B = require('../lib/bot');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
function scan() {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
  const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const bgOf = (el) => { const stack = []; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage !== 'none') return null; const c = parse(cs.backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= 1) break; } } let base = { r: 255, g: 255, b: 255, a: 1 }; for (let i = stack.length - 1; i >= 0; i--) base = over(stack[i], base); return base; };
  const out = [];
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const t = n.nodeValue.trim(); if (!t) continue; const el = n.parentElement; if (!el || el instanceof SVGElement) continue;
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
    let hid = false; for (let e = el; e; e = e.parentElement) { if (getComputedStyle(e).display === 'none' || +getComputedStyle(e).opacity < .05) { hid = true; break; } } if (hid) continue;
    const fg0 = parse(cs.color), bg = bgOf(el); if (!fg0 || !bg) continue;
    let op = 1; for (let e = el; e; e = e.parentElement) op *= +getComputedStyle(e).opacity;
    const fg = over({ ...fg0, a: fg0.a * op }, bg);
    const L1 = lum(fg), L2 = lum(bg); const ratio = (Math.max(L1, L2) + .05) / (Math.min(L1, L2) + .05);
    const size = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700; const large = size >= 24 || (size >= 18.66 && bold);
    if (ratio < (large ? 3 : 4.5)) out.push({ t: t.slice(0, 32), ratio: +ratio.toFixed(2), size: Math.round(size), el: (el.id ? '#' + el.id : '.' + String(el.className).split(' ')[0]) });
  }
  return out;
}
(async () => {
  const srv = createGameServer({ botDelay: 60000 }); await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const all = new Map();
  for (const [w, h, ph] of [[1366, 768, false], [390, 844, true]]) {
    const ctx = await browser.createBrowserContext(); const p = await ctx.newPage();
    await p.setViewport({ width: w, height: h, isMobile: ph, hasTouch: ph });
    const tap = async (s) => { await p.waitForSelector(s, { visible: true }); if (ph) await p.tap(s); else await p.click(s); };
    const rec = async (name) => { await wait(300); for (const f of await p.evaluate(scan)) all.set(`${f.el}|${f.t}`, { ...f, where: name + (ph ? '/phone' : '/pc') }); };
    await p.goto(url); await rec('home');
    await p.type('#name', 'Mike'); await tap('#btn-create'); await p.waitForSelector('#lobby:not(.hidden)');
    for (let i = 0; i < 3; i++) { await tap('#btn-bot'); await wait(100); }
    await rec('lobby'); await tap('#btn-start'); await p.waitForSelector('#game:not(.hidden)'); await wait(800);
    const room = [...srv.rooms.values()].pop(); const g = room.game; let n = 0;
    while (!(g.phase === 'main' && g.step === 'main' && g.current === 0 && g.turnNo > 12) && n++ < 3000) { const cand = [...new Set(E.waitingOn(g))]; let did = false; for (const i of cand) { const a = B.decide(g, i); if (a) { try { E.apply(g, i, a); did = true; break; } catch (e) { /* skip */ } } } if (!did) break; }
    srv.refresh(room.code); await wait(600); await rec('board');
    if (ph) await tap('#btn-side'); await wait(300); await rec('chat'); await tap('#sb-tab-tips'); await rec('tips'); if (ph) await p.evaluate(() => document.getElementById('sb-close').click());
    await wait(200); if (ph) await tap('#btn-menu'); else await p.keyboard.press('Escape'); await wait(300); await rec('menu');
    for (const b of ['#mn-audio', '#mn-game']) { await tap(b); await wait(250); await rec(b); await tap('#mn-back'); await wait(150); }
    await ctx.close();
  }
  console.log(all.size ? [...all.values()].map(f => `${f.ratio}  ${f.size}px  "${f.t}"  ${f.el}  (${f.where})`).join('\n') : 'No contrast problems found.');
  await browser.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
