'use strict';
// Drives the real UI on a phone-sized headless Chrome: host + bots, setup by tapping, roll, build/trade/cards sheets.
// Usage: CHROME=/usr/bin/google-chrome node scripts/screens.js [outDir]
const path = require('path');
const fs = require('fs');
const puppeteer = require('puppeteer-core');
const { createGameServer } = require('../server');

setTimeout(() => { console.error('screens: global timeout'); process.exit(2); }, Number(process.env.SCREENS_TIMEOUT || 150000)).unref();
(async () => {
  const out = process.argv[2] || path.join(__dirname, '..', 'screens');
  fs.mkdirSync(out, { recursive: true });
  const srv = createGameServer({ botDelay: 40 });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const errors = [];
  const mk = async () => {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    page.audioHits = [];
    page.on('response', r => { if (r.url().includes('/audio/')) page.audioHits.push({ url: r.url(), status: r.status() }); });
    page.on('requestfailed', r => { if (r.url().includes('/audio/')) errors.push('audio request failed: ' + r.url()); });
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    return page;
  };
  const shot = (page, name) => page.screenshot({ path: path.join(out, name + '.png') });
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  // wait for a visible target, then tap it; retry once if a re-render swapped the node mid-tap
  async function tp(page, sel, done) {
    if (process.env.DEBUG) console.log('tap', sel);
    for (let i = 0; i < 3; i++) {
      try { await page.waitForSelector(sel, { visible: true, timeout: 5000 }); await page.tap(sel); return; } catch (e) { if (done && done()) return; if (i === 2) throw new Error(sel + ': ' + e.message); await sleep(120); }
    }
  }
  const steps = [];
  try {
    const host = await mk(); globalThis.__host = host;
    await host.goto(url);
    await shot(host, '01-home');
    // ---- beginner How to play: step through every card with real taps, check progress + art ----
    await tp(host, '#btn-rules');
    await host.waitForSelector('#howto:not(.hidden)');
    const total = await host.evaluate(() => window.HOWTO.count);
    if (total < 12) throw new Error('how-to has too few cards: ' + total);
    for (let i = 0; i < total; i++) {
      await host.waitForFunction((i) => document.getElementById('hw-count').textContent.startsWith((i + 1) + ' / '), { timeout: 4000 }, i);
      const info = await host.evaluate((i) => {
        const card = document.querySelectorAll('.hw-card')[i];
        const svg = card.querySelector('svg.hw-svg');
        const r = svg && svg.getBoundingClientRect();
        return { text: card.innerText.length, svg: !!svg, w: r ? Math.round(r.width) : 0, h: r ? Math.round(r.height) : 0, dots: document.querySelectorAll('#hw-dots i.cur').length, banned: /catan/i.test(card.innerText + card.innerHTML) };
      }, i);
      if (info.banned) throw new Error('how-to card mentions a banned name: ' + i);
      if (info.text < 40 || (i !== 13 && info.svg && (info.w < 200 || info.h < 80))) throw new Error('how-to card ' + i + ' looks empty: ' + JSON.stringify(info));
      if (i === 0 || i === 6 || i === 8 || i === 11) await shot(host, `20-howto-${String(i + 1).padStart(2, '0')}`);
      if (i < total - 1) { await tp(host, '#hw-next'); await sleep(450); }
    }
    if (!(await host.$eval('#hw-next', e => e.textContent.includes('Got it')))) throw new Error('last card should say Got it');
    await tp(host, '#hw-back'); await host.waitForFunction((n) => document.getElementById('hw-count').textContent.startsWith((n - 1) + ' / '), { timeout: 4000 }, total);
    await host.evaluate(() => { const sc = document.getElementById('hw-scroll'); sc.scrollTo({ left: sc.clientWidth * 3, behavior: 'instant' }); });
    await host.waitForFunction(() => document.getElementById('hw-count').textContent.startsWith('4 / '), { timeout: 4000 }); // swipe/scroll updates progress too
    await host.evaluate(() => { const sc = document.getElementById('hw-scroll'); sc.scrollTo({ left: sc.clientWidth * 14, behavior: 'instant' }); });
    await host.waitForFunction(() => document.getElementById('hw-next').textContent.includes('Got it'), { timeout: 4000 });
    await tp(host, '#hw-next');
    await host.waitForSelector('#howto', { hidden: true });
    steps.push(`how to play: ${total} cards stepped through, progress + close OK`);
    await host.type('#name', 'Mike');
    await tp(host, '#btn-create');
    await host.waitForSelector('#lobby:not(.hidden)');
    const code = await host.$eval('#room-code', e => e.textContent);
    const sis = await mk(); globalThis.__sis = sis;
    await sis.goto(`${url}/r/${code}`);
    await sis.waitForSelector('#btn-join'); await sleep(300); await shot(sis, '01b-sis-link');
    await sis.type('#name', 'Sis');
    await tp(sis, '#btn-join');
    await host.waitForFunction(() => document.querySelectorAll('#seat-list li:not(.empty)').length === 2);
    await tp(host, '#btn-bot');
    await host.waitForFunction(() => document.querySelectorAll('#seat-list li:not(.empty)').length === 3);
    await tp(host, '#btn-bot');
    await host.waitForFunction(() => document.querySelectorAll('#seat-list li:not(.empty)').length === 4);
    await shot(host, '02-lobby');
    await tp(host, '#btn-start');
    await host.waitForSelector('#game:not(.hidden)');
    await host.waitForSelector('.hit-v');
    await sleep(200);
    await shot(host, '03-setup-settlement');
    steps.push('lobby + start OK');
    // ---- audio: assets load (HTTP 200), nothing missing, context unlocked by the taps above ----
    const nAudio = await host.evaluate(() => window.AudioMap.FILES.length + (window.AudioMap.MUSIC_FILES || []).length);
    await host.waitForFunction((n) => window.__audio && window.__audio.loaded() >= n, { timeout: 10000 }, nAudio);
    const bad = host.audioHits.filter(h => h.status !== 200 && h.status !== 304);
    const got = new Set(host.audioHits.filter(h => h.status === 200).map(h => h.url.split('/').pop()));
    if (bad.length || got.size < nAudio) throw new Error('audio assets: ' + JSON.stringify({ bad, got: got.size, expected: nAudio }));
    if ((await host.evaluate(() => window.__audio.missing())).length) throw new Error('audio missing files in browser');
    steps.push(`audio: ${got.size} mp3 assets loaded with HTTP 200 and decoded`);
    // ---- hint line ----
    const hint0 = await host.$eval('#hint', e => e.textContent);
    if (!/settlement/i.test(hint0)) throw new Error('setup hint missing: ' + hint0);
    const room = srv.rooms.get(code);
    const g = () => room.game;
    // Each phone plays its setup by tapping highlighted spots + confirm.
    async function tapFirst(page, sel) {
      await page.waitForSelector(sel);
      await tapIn(page, sel, 'mid');
      await page.waitForSelector('#confirm:not(.hidden)'); await sleep(400);
      await tp(page, '#confirm-yes');
    }
    // tap the centre of the n-th matching SVG node, measured in-page right before tapping
    async function tapIn(page, sel, which, fy = 0.5) {
      const pt = await page.evaluate((sel, which, fy) => {
        const all = [...document.querySelectorAll(sel)];
        if (!all.length) return null;
        const el = which === 'mid' ? all[Math.floor(all.length / 2)] : all[Math.min(which, all.length - 1)];
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height * fy };
      }, sel, which, fy);
      if (!pt) throw new Error('nothing to tap for ' + sel);
      await page.touchscreen.tap(pt.x, pt.y);
    }
    const pages = [host, sis];
    let guard = 0;
    while (g().phase === 'setup' && guard++ < 40) {
      const seat = g().current;
      if (seat > 1) { await sleep(60); continue; }
      const page = pages[seat];
      const step = g().step;
      await page.waitForFunction((s) => document.querySelector(s === 'setupSettlement' ? '.hit-v' : '.hit-e'), {}, step);
      const before = g().logN;
      await tapFirst(page, step === 'setupSettlement' ? '.hit-v' : '.hit-e');
      if (seat === 1 && step === 'setupRoad' && !fs.existsSync(path.join(out, '04-sis-after-road.png'))) { await sleep(150); await shot(sis, '04-sis-after-road'); }
      const t0 = Date.now(); while (g().logN === before && Date.now() - t0 < 3000) await sleep(20);
    }
    if (g().phase !== 'main') throw new Error('setup did not finish via taps');
    steps.push('setup by tapping OK');
    // play turns via UI until the host has had a few turns
    let hostTurns = 0;
    const flags = {};
    guard = 0;
    while (hostTurns < 4 && g().phase !== 'over' && guard++ < 400) {
      const s = g();
      if (process.env.DEBUG) console.log('loop', s.current, s.step, s.turnNo, hostTurns);
      // sister: just roll / end turn / discard / robber via UI
      for (const [i, page] of pages.entries()) {
        if (s.step === 'discard' && s.pending.discard[i]) {
          await page.waitForSelector('#dc-go');
          let need = s.pending.discard[i];
          for (const r of ['wood', 'brick', 'sheep', 'wheat', 'ore']) {
            for (let k = 0; k < s.players[i].hand[r] && need > 0; k++, need--) { await tp(page, `[data-s="cards"][data-r="${r}"][data-d="1"]`); await sleep(60); }
          }
          await shot(page, '09-discard');
          await tp(page, '#dc-go');
          await sleep(100);
        }
      }
      if (s.current > 1 || s.step === 'discard') { await sleep(50); continue; }
      const page = pages[s.current];
      const before = s.logN + s.step + s.turnNo;
      if (s.step === 'roll' && s.current === 0 && hostTurns === 2 && !flags.knight) {
        flags.knight = true;
        // harness: give the host an old Knight and play it from the Cards sheet before rolling
        s.players[0].dev.push({ type: 'knight', turn: 0 }); srv.refresh(code);
        await sleep(150); await tp(page, '#a-dev'); await tp(page, '[data-play="knight"]:not([disabled])');
        const t0 = Date.now(); while (g().step !== 'robber' && Date.now() - t0 < 3000) await sleep(20);
        if (g().players[0].knights !== 1) throw new Error('knight via UI failed');
        steps.push('played a Knight before rolling via UI');
        continue;
      }
      if (s.step === 'main' && s.current === 0 && hostTurns === 3 && !flags.yop) {
        flags.yop = true;
        s.players[0].dev.push({ type: 'yearOfPlenty', turn: 0 }); srv.refresh(code);
        const ore0 = s.players[0].hand.ore;
        await sleep(150); await tp(page, '#a-dev'); await tp(page, '[data-play="yearOfPlenty"]:not([disabled])');
        await tp(page, '[data-yp="ore"]'); await sleep(80); await tp(page, '[data-yp="ore"]'); await sleep(80);
        await shot(page, '18-year-of-plenty'); await tp(page, '#yp-go');
        const t0 = Date.now(); while (g().players[0].hand.ore < ore0 + 2 && Date.now() - t0 < 3000) await sleep(20);
        if (g().players[0].hand.ore < ore0 + 2) throw new Error('year of plenty via UI failed');
        steps.push('played Year of Plenty via UI');
      }
      if (s.step === 'roll') {
        if (page === host && !flags.hRoll) { flags.hRoll = true; await host.waitForSelector('#a-roll', { visible: true }); await host.waitForFunction(() => /Roll the dice/.test(document.getElementById('hint').textContent), { timeout: 4000 }).catch(() => {}); const h = await host.$eval('#hint', e => e.textContent); if (!/Roll the dice/.test(h)) throw new Error('roll hint: ' + h); await shot(host, '21-hint-roll'); steps.push('hint says "' + h.replace('💡 ', '') + '"'); }
        if (page === sis && !flags.sRoll) { flags.sRoll = true; await sleep(100); }
        await tp(page, '#a-roll');
      }
      else if (s.step === 'robber') {
        await page.waitForSelector('.tile.pick');
        await tapIn(page, '.tile.pick', 3, 0.8);
        await sleep(120);
        if (await page.$('#sheet:not(.hidden) [data-vic]')) { await shot(page, '08-steal-pick'); await tp(page, '[data-vic]'); }
        else { await page.waitForSelector('#confirm:not(.hidden)'); await sleep(400); await shot(page, '08-bandit'); await tp(page, '#confirm-yes'); }
      } else if (s.step === 'main') {
        if (s.current === 0) {
          hostTurns++;
          if (hostTurns === 1) {
            await sleep(300); await shot(host, '05-main-turn');
            await host.waitForFunction(() => /build|trade/i.test(document.getElementById('hint').textContent), { timeout: 4000 }).catch(() => {});
            const h = await host.$eval('#hint', e => e.textContent);
            if (!/build|trade/i.test(h)) throw new Error('main hint: ' + h);
            steps.push('hint says "' + h.replace('💡 ', '') + '"');
            await tp(host, '#a-build'); await sleep(150); await shot(host, '06-build-sheet'); await tp(host, '#sx');
            await tp(host, '#a-trade'); await sleep(150);
            await tp(host, '#t-ply'); await sleep(100);
            await shot(host, '07-trade-sheet'); await tp(host, '#sx');
            await tp(host, '#a-dev'); await sleep(100); await shot(host, '07b-cards'); await tp(host, '#sx');
            await tp(host, '#z-in'); await tp(host, '#z-in'); await sleep(100); await shot(host, '07c-zoomed'); await tp(host, '#z-fit');
            await tp(host, '#btn-log'); await sleep(100); await shot(host, '07d-log'); await tp(host, '#sx');
          }
          if (hostTurns === 2) {
            // test harness: hand the host a pile of cards so every UI path gets exercised once
            const hp = g().players[0];
            for (const r of ['wood', 'brick', 'sheep', 'wheat', 'ore']) { const n = 6 - hp.hand[r]; if (n > 0 && g().bank[r] >= n) { hp.hand[r] += n; g().bank[r] -= n; } }
            g().log.push({ t: g().logN++, seat: null, text: '(test) host got cards' });
            srv.refresh(code);
            await host.waitForSelector('#a-build'); await sleep(150);
            const n0 = Object.keys(g().roads).length;
            await tp(host, '#a-build'); await sleep(150);
            await host.waitForSelector('#b-road:not([disabled])');
            await tp(host, '#b-road'); await sleep(150);
            await shot(host, '10-road-mode');
            await tapFirst(host, '.hit-e');
            let t0 = Date.now(); while (Object.keys(g().roads).length === n0 && Date.now() - t0 < 3000) await sleep(20);
            if (Object.keys(g().roads).length === n0) throw new Error('road via UI failed');
            steps.push('built a road via UI');
            // bank trade
            const ore0 = g().players[0].hand.ore;
            await tp(host, '#a-trade'); await sleep(150);
            await tp(host, '[data-bg="wood"]'); await tp(host, '[data-bt="ore"]'); await sleep(50);
            await shot(host, '13-bank-trade');
            await tp(host, '#t-bdo');
            t0 = Date.now(); while (g().players[0].hand.ore === ore0 && Date.now() - t0 < 3000) await sleep(20);
            if (g().players[0].hand.ore !== ore0 + 1) throw new Error('bank trade via UI failed');
            steps.push('bank trade via UI');
            // sound panel: toggles + volume persist in localStorage, mute button state follows
            if (await host.$('#sheet:not(.hidden) #sx')) { await tp(host, '#sx'); await sleep(150); }
            await tp(host, '#btn-snd'); await host.waitForSelector('#sw-sfx'); await sleep(120); await shot(host, '22-sound-panel');
            await tp(host, '#sw-sfx'); await sleep(120);
            await tp(host, '#sw-music'); await sleep(120);
            await tp(host, '#sw-bgm'); await sleep(120);
            await host.$eval('#vol', (e) => { e.value = 35; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
            await host.$eval('#bgm-vol', (e) => { e.value = 40; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
            await sleep(120);
            const ls = await host.evaluate(() => ({ sfx: localStorage.getItem('ri.sfx'), music: localStorage.getItem('ri.music'), vol: localStorage.getItem('ri.vol'), bgm: localStorage.getItem('ri.bgm'), bgmVol: localStorage.getItem('ri.bgmVol'), icon: document.getElementById('btn-snd').textContent }));
            if (ls.sfx !== '0' || ls.music !== '1' || Number(ls.vol) !== 0.35 || ls.bgm !== '0' || Number(ls.bgmVol) !== 0.4 || ls.icon !== '🔇') throw new Error('sound settings not persisted: ' + JSON.stringify(ls));
            await tp(host, '#sw-sfx'); await tp(host, '#sw-music'); await tp(host, '#sw-bgm');
            await host.evaluate(() => { document.getElementById('vol').value = 70; document.getElementById('vol').dispatchEvent(new Event('input', { bubbles: true })); });
            await tp(host, '#sx'); await sleep(100);
            steps.push('sound panel: sfx/music/waves/volume persisted and restored');
            // player offer: sister answers from her phone (make sure she has a sheep to give)
            if (!g().players[1].hand.sheep) { g().players[1].hand.sheep++; g().bank.sheep--; srv.refresh(code); }
            await sleep(250); if (!(await host.$('#t-ply'))) { await tp(host, '#a-trade'); await sleep(150); } await tp(host, '#t-ply'); await sleep(80);
            await tp(host, '[data-s="give"][data-r="ore"][data-d="1"]');
            await tp(host, '[data-s="want"][data-r="sheep"][data-d="1"]');
            await tp(host, '#t-offer');
            await sis.waitForSelector('#tb-yes, #tb-no');
            await sleep(150); await shot(sis, '14-sis-sees-offer');
            const sh = await sis.$eval('#hint', e => e.textContent);
            if (!/offered you a trade/.test(sh)) throw new Error('trade hint on other phone: ' + sh);
            steps.push('other phone hint: "' + sh.replace('💡 ', '') + '"');
            // server events drove sound on the phone that did not act
            const heard = await sis.evaluate(() => window.__audio.stats.by);
            const nonTap = Object.entries(heard).filter(([k]) => k !== 'tap').reduce((a, [, v]) => a + v, 0);
            if (nonTap < 3 || !(heard.dice1 || heard.dice2 || heard.dice3) || !heard.build_settlement) throw new Error('other phone sounds from server events: ' + JSON.stringify(heard));
            steps.push(`other phone played ${nonTap} game sounds (dice, builds...) from server events: ${JSON.stringify(heard)}`);
            if (await sis.$('#tb-yes:not([disabled])')) {
              await tp(sis, '#tb-yes');
              await host.waitForSelector('[data-with="1"]');
              await sleep(100); await shot(host, '15-host-confirm');
              await tp(host, '[data-with="1"]');
              t0 = Date.now(); while (g().trade && Date.now() - t0 < 3000) await sleep(20);
              if (g().trade) throw new Error('player trade via UI failed');
              steps.push('player trade offer/accept/confirm via UI');
            } else { await tp(sis, '#tb-no'); await sleep(200); await tp(host, '#tb-cancel'); steps.push('player trade offered (sister had no sheep)'); }
            // buy a development card
            const d0 = g().players[0].dev.length;
            await tp(host, '#a-build'); await sleep(120); await tp(host, '#b-dev');
            t0 = Date.now(); while (g().players[0].dev.length === d0 && Date.now() - t0 < 3000) await sleep(20);
            if (g().players[0].dev.length !== d0 + 1) throw new Error('dev buy via UI failed');
            steps.push('bought a dev card via UI');
            await tp(host, '#a-dev'); await sleep(120); await shot(host, '16-cards'); await tp(host, '#sx');
            // settlement if a spot is open
            await tp(host, '#a-build'); await sleep(120);
            if (await host.$('#b-set:not([disabled])')) {
              const b0 = Object.keys(g().buildings).length;
              await tp(host, '#b-set'); await sleep(120); await tapFirst(host, '.hit-v');
              t0 = Date.now(); while (Object.keys(g().buildings).length === b0 && Date.now() - t0 < 3000) await sleep(20);
              steps.push('built a settlement via UI: ' + (Object.keys(g().buildings).length > b0));
            } else await tp(host, '#sx');
            await tp(host, '#a-build'); await sleep(120);
            if (await host.$('#b-city:not([disabled])')) {
              await tp(host, '#b-city'); await sleep(120); await tapFirst(host, '.hit-v');
              t0 = Date.now(); while (!Object.values(g().buildings).some(b => b.type === 'city') && Date.now() - t0 < 3000) await sleep(20);
              steps.push('built a city via UI: ' + Object.values(g().buildings).some(b => b.type === 'city'));
            } else await tp(host, '#sx');
            await sleep(150); await shot(host, '17-after-building');
            // empty-deck state and the thief steal animation
            g().devDeck = [];
            srv.refresh(code);
            await host.waitForSelector('#a-build'); await sleep(200);
            await tp(host, '#a-build'); await sleep(250);
            if (!(await host.$('#b-dev.deck-empty'))) throw new Error('Buy Card did not show the Deck empty state');
            const badge = await host.$eval('#dev-deck', e => e.textContent + (e.className || ''));
            if (!/empty/i.test(badge)) throw new Error('board deck badge not empty: ' + badge);
            await shot(host, '23-deck-empty');
            await tp(host, '#sx'); await sleep(150);
            await host.evaluate(() => { if (window.__playSteal) window.__playSteal(1, 0); });
            await sleep(700);
            const flying = await host.evaluate(() => {
              const el = document.getElementById('steal-fly');
              const g = document.querySelector('.bandit-grab');
              return { fly: !!(el && !el.classList.contains('hidden')), grab: !!g };
            });
            if (!flying.fly && !flying.grab) throw new Error('steal animation did not start: ' + JSON.stringify(flying));
            await shot(host, '24-steal');
            await sleep(400);
            const fps = await host.evaluate(async () => {
              const times = [];
              let last = performance.now();
              const start = last;
              await new Promise(r => {
                let n = 0;
                function tick(t) {
                  times.push(t - last); last = t;
                  if (++n >= 90 || t - start > 2500) r();
                  else requestAnimationFrame(tick);
                }
                requestAnimationFrame(tick);
                setTimeout(r, 2600);
              });
              if (!times.length) return { fps: 0, avgMs: 0, maxMs: 0, villagers: document.querySelectorAll('#board-life .villager').length, waves: document.querySelectorAll('#board-fx .wave').length, note: 'no-frames' };
              const avg = times.reduce((a, b) => a + b, 0) / times.length;
              return { fps: Math.round(10000 / avg) / 10, avgMs: Math.round(avg * 100) / 100, maxMs: Math.round(Math.max(...times) * 100) / 100, villagers: document.querySelectorAll('#board-life .villager').length, waves: document.querySelectorAll('#board-fx .wave').length };
            });
            steps.push('phone viewport 390x844 frame cost: ' + fps.fps + ' fps, avg ' + fps.avgMs + 'ms, max ' + fps.maxMs + 'ms, villagers ' + fps.villagers + ', waves ' + fps.waves);
            console.log('phone fps', JSON.stringify(fps));
            if (await host.$('#sheet:not(.hidden) #sx')) { await tp(host, '#sx'); await sleep(100); }
            hostTurns = 4; // we have the empty-deck, steal, and fps shots; skip more host turns
          }
        }
        if (hostTurns >= 4) continue;
        await page.waitForSelector('#a-end'); { const turn0 = g().turnNo; await tp(page, '#a-end', () => g().turnNo !== turn0); }
      } else { await sleep(50); continue; }
      const t0 = Date.now();
      while ((g().logN + g().step + g().turnNo) === before && Date.now() - t0 < 3000) await sleep(20);
    }
    steps.push(`played ${hostTurns} host turns via UI`);
    // refresh the sister's phone mid-game
    await sis.reload();
    await sis.waitForSelector('#game:not(.hidden)');
    await sis.waitForSelector('.pchip');
    steps.push('sister refresh restored the game');
    await shot(sis, '11-sis-after-refresh');
    // landscape-ish small phone check
    await host.setViewport({ width: 360, height: 640, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await sleep(200); await shot(host, '12-small-phone');
    // game-over screen (forced by the harness)
    await host.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    g().phase = 'over'; g().step = 'over'; g().winner = 0; if (room.timer) { clearTimeout(room.timer); room.timer = null; }
    srv.refresh(code);
    await host.waitForSelector('#ov-again'); await sleep(200); await shot(host, '19-game-over');
    await sis.waitForSelector('#ov-home');
    await tp(host, '#ov-again');
    await host.waitForFunction(() => document.querySelector('#status') && /placing|tap a glowing/.test(document.querySelector('#status').textContent));
    steps.push('game over screen + rematch OK');
    console.log(steps.join('\n'));
    console.log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'no browser errors');
    console.log('screens in', out);
  } catch (e) {
    console.log(steps.join('\n')); console.error(e); console.log(errors.join('\n'));
    try {
      const r = [...srv.rooms.values()][0];
      console.log('recent log:', (r.game ? r.game.log.slice(-6).map(l => l.text) : []).join(' || ')); console.log('server step', r.game && r.game.step, 'current', r.game && r.game.current, 'trade', JSON.stringify(r.game && r.game.trade));
      for (const pg of (await browser.browserContexts()).flatMap(() => [])) void pg;
    } catch { /* ignore */ }
    try { console.log('host ui:', await (globalThis.__host).evaluate(() => document.getElementById('status').textContent + ' | ' + document.getElementById('actions').innerText.replace(/\n/g, ' / ') + ' | sheet:' + !document.getElementById('sheet').classList.contains('hidden'))); } catch (x) { console.log('no host ui', x.message); }
    try { await (globalThis.__host).screenshot({ path: path.join(out, 'zz-fail-host.png') }); await (globalThis.__sis).screenshot({ path: path.join(out, 'zz-fail-sis.png') }); } catch { /* ignore */ }
    process.exitCode = 1;
  } finally { await browser.close(); srv.close(); }
})();
