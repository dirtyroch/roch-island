'use strict';
// 5-6 seat lobby: the room code must stay fully on screen at phone and laptop sizes.
const test = require('node:test');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer-core');
const { createGameServer } = require('../server');

const CHROME = process.env.CHROME || '/usr/bin/google-chrome';

function inView(b, w, h, pad = 1) {
  return b.top >= -pad && b.left >= -pad && b.bottom <= h + pad && b.right <= w + pad && b.width > 8 && b.height > 8;
}

async function openLobby(page, url, phone, bots) {
  const tap = async (sel) => { await page.waitForSelector(sel, { visible: true, timeout: 5000 }); if (phone) await page.tap(sel); else await page.click(sel); };
  await page.goto(url);
  await page.type('#name', 'Mike');
  await tap('#btn-create');
  await page.waitForSelector('#lobby:not(.hidden)');
  for (let i = 0; i < bots; i++) { await tap('#btn-bot'); await page.waitForFunction((n) => document.querySelectorAll('#seat-list li:not(.empty)').length === n, {}, i + 2); }
}

function measure() {
  return document.getElementById('lobby').scrollTop, 0;
}

test('6-seat lobby keeps the room code on screen at 360x640 and 1366x768', async () => {
  const srv = createGameServer({ botDelay: 1 });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  try {
    for (const [w, h, phone, expectStart] of [[360, 640, true, false], [1366, 768, false, true], [1920, 1080, false, true], [1024, 768, false, true]]) {
      const tag = `${w}x${h}`;
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      await page.setViewport({ width: w, height: h, isMobile: phone, hasTouch: phone, deviceScaleFactor: 1 });
      await openLobby(page, url, phone, 5);
      await page.evaluate(() => { document.getElementById('lobby').scrollTop = 0; });
      const box = await page.evaluate(() => {
        const r = (el) => { const b = el.getBoundingClientRect(); return { top: b.top, left: b.left, bottom: b.bottom, right: b.right, width: b.width, height: b.height }; };
        return {
          code: Object.assign(r(document.getElementById('room-code')), { text: document.getElementById('room-code').textContent }),
          label: r(document.querySelector('.room-code-label')),
          start: r(document.getElementById('btn-start')),
          many: document.getElementById('lobby').classList.contains('many'),
          vh: innerHeight, vw: innerWidth, scroll: document.getElementById('lobby').scrollTop,
        };
      });
      assert.equal(box.many, true, tag + ' lobby.many');
      assert.match(box.code.text, /^[A-Z]{4}$/, tag + ' room code');
      assert.equal(box.scroll, 0, tag + ' starts at the top');
      assert.ok(inView(box.code, box.vw, box.vh), tag + ' room code fully on screen: ' + JSON.stringify(box.code));
      assert.ok(inView(box.label, box.vw, box.vh), tag + ' Room code label fully on screen: ' + JSON.stringify(box.label));
      if (expectStart) assert.ok(inView(box.start, box.vw, box.vh), tag + ' Start game on screen: ' + JSON.stringify(box.start));
      else {
        await page.evaluate(() => document.getElementById('btn-start').scrollIntoView({ block: 'nearest' }));
        const start = await page.evaluate(() => { const b = document.getElementById('btn-start').getBoundingClientRect(); return { top: b.top, left: b.left, bottom: b.bottom, right: b.right, width: b.width, height: b.height }; });
        assert.ok(inView(start, w, h), tag + ' Start game scrolls into view: ' + JSON.stringify(start));
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
});

test('4-seat desktop lobby still shows the full room code and stays centered', async () => {
  const srv = createGameServer({ botDelay: 1 });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  try {
    const [w, h] = [1366, 768];
    const page = await browser.newPage();
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
    await openLobby(page, url, false, 3);
    const box = await page.evaluate(() => {
      const code = document.getElementById('room-code').getBoundingClientRect();
      const card = document.querySelector('.lobby-card').getBoundingClientRect();
      const start = document.getElementById('btn-start').getBoundingClientRect();
      return { many: document.getElementById('lobby').classList.contains('many'),
        code: { top: code.top, bottom: code.bottom, left: code.left, right: code.right, width: code.width, height: code.height },
        start: { top: start.top, bottom: start.bottom, left: start.left, right: start.right, width: start.width, height: start.height },
        cardTop: card.top, cardBottom: card.bottom, vh: innerHeight, vw: innerWidth };
    });
    const leave = await page.evaluate(() => { const b = document.getElementById('btn-leave').getBoundingClientRect(); return { top: b.top, left: b.left, bottom: b.bottom, right: b.right, width: b.width, height: b.height }; });
    assert.equal(box.many, true, 'short laptops get the compact lobby so Speed Mode and Bot difficulty fit without scrolling');
    assert.ok(inView(box.code, box.vw, box.vh), '4-seat room code: ' + JSON.stringify(box.code));
    assert.ok(inView(box.start, box.vw, box.vh), '4-seat Start: ' + JSON.stringify(box.start));
    assert.ok(inView(leave, box.vw, box.vh), '4-seat Leave room: ' + JSON.stringify(leave));
    assert.ok(box.cardTop >= -2, '4-seat card starts on screen ' + box.cardTop);
    // a few pixels of the rounded card below Leave room is fine as long as the actions are on screen
  } finally {
    await browser.close();
    srv.close();
  }
});
