'use strict';
// Buddies (avatars) and the structured game log: server rules, engine log data, and the real UI.
const test = require('node:test');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer-core');
const { createGameServer } = require('../server');
const { phone, until } = require('../scripts/playtest');
const AV = require('../lib/avatars');
const { E, GEO, mainGame, settle, give } = require('./helpers');

const COLORS = ['#c21828', '#2f6fde', '#fff000', '#8a4fd8'];
async function boot(opts = {}) {
  const srv = createGameServer({ botDelay: 1, ...opts });
  await new Promise(r => srv.listen(0, r));
  return { srv, url: `http://localhost:${srv.server.address().port}` };
}

test('avatar list matches Rochasaurus Rex (minus 🦖 and 🐲, 16 emoji) and bots have defaults', () => {
  assert.equal(AV.AVATARS.length, 16);
  assert.equal(new Set(AV.AVATARS).size, 16);
  assert.ok(AV.BOT_AVATARS.every(e => AV.AVATARS.includes(e)));
  assert.equal(AV.isAvatar('🦕'), true); assert.equal(AV.isAvatar('🦖'), false);
  assert.equal(AV.isAvatar('💩'), false);
  assert.equal(AV.isAvatar('<script>'), false);
  assert.equal(AV.isAvatar(5), false);
});

test('lobby: buddy and color are honored, validated, synced, locked after start, bots get defaults', async () => {
  const { srv, url } = await boot();
  try {
    const a = phone(url, 'buddy-aaa-111', 'Mike'), b = phone(url, 'buddy-bbb-222', 'Karinna');
    await until(() => a.s.connected && b.s.connected);
    // saved choice rides along with create; a color that is free is honored
    a.s.emit('create', { playerId: a.pid, name: 'Mike', avatar: '🦕', color: COLORS[2] });
    await until(() => a.last);
    const code = a.last.room.code;
    assert.equal(a.last.room.seats[0].avatar, '🦕');
    assert.equal(a.last.room.seats[0].color, COLORS[2]);
    // bad data from a client is ignored: random valid buddy, next free color
    b.s.emit('join', { code, playerId: b.pid, name: 'Karinna', avatar: 'not-an-emoji', color: COLORS[2] });
    await until(() => b.last);
    const seatB = b.last.room.seats[1];
    assert.ok(AV.AVATARS.includes(seatB.avatar));
    assert.notEqual(seatB.color, COLORS[2], 'a taken color is not handed out twice');
    assert.ok(COLORS.includes(seatB.color));
    // change buddy: syncs to everyone
    b.s.emit('setAvatar', { avatar: '🐙' });
    await until(() => a.last.room.seats[1].avatar === '🐙');
    // taking someone else's color is refused, a free one is honored
    const freeColor = COLORS.find(c => !a.last.room.seats.some(s => s.color === c));
    b.s.emit('setAvatar', { color: COLORS[2] });
    b.s.emit('setAvatar', { color: freeColor });
    await until(() => a.last.room.seats[1].color === freeColor);
    assert.equal(a.last.room.seats[0].color, COLORS[2]);
    // junk is ignored
    b.s.emit('setAvatar', { avatar: '💩', color: '#000000' });
    await new Promise(r => setTimeout(r, 60));
    assert.equal(a.last.room.seats[1].avatar, '🐙');
    assert.equal(a.last.room.seats[1].color, freeColor);
    // bots: default buddy, not a duplicate of anyone
    a.s.emit('addBot');
    await until(() => a.last.room.seats.length === 3);
    const bot = a.last.room.seats[2];
    assert.ok(AV.BOT_AVATARS.includes(bot.avatar));
    assert.ok(bot.avatar !== '🦕' && bot.avatar !== '🐙');
    // buddies reach the game state and cannot change after start
    a.s.emit('start');
    await until(() => a.last.game);
    assert.deepEqual(a.last.game.players.map(p => p.avatar), ['🦕', '🐙', bot.avatar]);
    b.s.emit('setAvatar', { avatar: '🐧' });
    await new Promise(r => setTimeout(r, 60));
    assert.equal(a.last.room.seats[1].avatar, '🐙');
    for (const p of [a, b]) p.s.close();
  } finally { srv.close(); }
});

test('engine log carries dice for rolls and +N resources for gains', () => {
  const s = mainGame(3);
  s.step = 'roll';
  // park a settlement on a 6-hex so the roll pays
  const hexIdx = s.board.hexes.findIndex(h => h.res !== 'desert' && h.num === 6) >= 0 ? s.board.hexes.findIndex(h => h.res !== 'desert' && h.num === 6) : s.board.hexes.findIndex(h => h.res !== 'desert' && h.num);
  const num = s.board.hexes[hexIdx].num;
  const v = GEO.hexes[hexIdx].vertices[0];
  settle(s, 0, v, 'city');
  const d = [Math.min(6, num - 1), num - Math.min(6, num - 1)];
  E.apply(s, 0, { type: 'roll' }, { dice: d });
  const roll = s.log.find(l => l.k === 'roll');
  assert.ok(roll, 'a roll log entry exists');
  assert.deepEqual(roll.dice, d);
  assert.match(roll.text, /rolled \d+\./);
  const gain = s.log.find(l => l.k === 'gain');
  assert.ok(gain, 'a gain log entry exists');
  assert.equal(gain.seat, 0);
  const res = s.board.hexes[hexIdx].res;
  assert.deepEqual(gain.got, { [res]: 2 }, 'a city on a hex collects 2 of its resource');
  assert.ok(gain.text.includes(`2 ${res}`));
  // every structured entry still has the readable text, so old clients and tests keep working
  for (const l of s.log) assert.equal(typeof l.text, 'string');
});

test('engine: a roll of 7 logs a seven line, and the view exposes each player buddy', () => {
  const s = mainGame(3);
  s.step = 'roll';
  s.players.forEach((p, i) => { p.avatar = ['🦕', '🐙', '🦊'][i]; });
  give(s, 1, { wood: 4, brick: 4 }); // 8 cards: must discard
  E.apply(s, 0, { type: 'roll' }, { dice: [3, 4] });
  assert.ok(s.log.some(l => l.k === 'roll' && l.dice[0] + l.dice[1] === 7));
  assert.ok(s.log.some(l => l.k === 'seven'));
  assert.deepEqual(E.viewFor(s, 0).players.map(p => p.avatar), ['🦕', '🐙', '🦊']);
});

// ---------- the real UI ----------
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
test('UI: picker in the lobby, saved on the device, shown on cards and log with dice and +N icons', async () => {
  const { srv, url } = await boot({ botDelay: 25 });
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const problems = [];
  try {
    for (const [w, h, phoneMode] of [[390, 844, true], [1366, 768, false]]) {
      const tag = `${w}x${h}`;
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on('pageerror', e => problems.push(`${tag}: ${e.message}`));
      await page.evaluateOnNewDocument(() => { window.emTxt = (e) => e.textContent + [...e.querySelectorAll('img.emo')].map(i => i.alt).join(''); }); // emoji are bundled pictures; their alt is the character
      await page.setViewport({ width: w, height: h, isMobile: phoneMode, hasTouch: phoneMode, deviceScaleFactor: 1 });
      const tap = async (sel) => { await page.waitForSelector(sel, { visible: true, timeout: 5000 }); if (phoneMode) await page.tap(sel); else await page.click(sel); };
      await page.goto(url);
      await page.type('#name', 'Mike');
      await tap('#btn-create');
      await page.waitForSelector('#lobby:not(.hidden)');
      await page.waitForSelector('#buddy:not(.hidden)');
      assert.equal(await page.$$eval('#emoji-picker button', b => b.length), 16, tag + ' 16 buddies');
      assert.equal(await page.$$eval('#color-picker button', b => b.length), 6, tag + ' 6 colors (Teal and Pink join for 5-6 players)');
      await tap('#emoji-picker button[data-e="🦕"]');
      await tap('#color-picker button[data-c="#2f6fde"]');
      await page.waitForFunction(() => emTxt(document.getElementById('avatar-preview')) === '🦕' && getComputedStyle(document.getElementById('avatar-preview')).backgroundColor === 'rgb(47, 111, 222)');
      assert.equal(await page.$eval('#emoji-picker button.sel', b => b.dataset.e), '🦕');
      // the big preview shuffles
      const before = await page.$eval('#avatar-preview', e => emTxt(e) + e.style.background);
      let changed = false;
      for (let i = 0; i < 12 && !changed; i++) { await tap('#avatar-preview'); await new Promise(r => setTimeout(r, 120)); changed = (await page.$eval('#avatar-preview', e => emTxt(e) + e.style.background)) !== before; }
      assert.ok(changed, tag + ' shuffle changes the buddy');
      await tap('#emoji-picker button[data-e="🦕"]');
      await tap('#color-picker button[data-c="#2f6fde"]');
      await page.waitForFunction(() => emTxt(document.getElementById('avatar-preview')) === '🦕' && getComputedStyle(document.getElementById('avatar-preview')).backgroundColor === 'rgb(47, 111, 222)');
      for (let i = 0; i < 3; i++) { await tap('#btn-bot'); await new Promise(r => setTimeout(r, 60)); }
      await page.waitForFunction(() => document.querySelectorAll('#seat-list .avatar').length === 4);
      // bots took the other three colors, so those are locked in the picker
      assert.equal(await page.$$eval('#color-picker button:disabled', b => b.length), 3, tag + ' taken colors are locked');
      assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('ri.avatar'))), { avatar: '🦕', color: '#2f6fde' }, tag + ' remembered on the device');
      // a fresh page on the same device is offered the same buddy
      const p2 = await ctx.newPage();
      await p2.goto(url);
      assert.deepEqual(JSON.parse(await p2.evaluate(() => localStorage.getItem('ri.avatar'))), { avatar: '🦕', color: '#2f6fde' });
      await p2.close();
      // play to a mid-game state
      const code = await page.$eval('#room-code', e => e.textContent);
      const room = srv.rooms.get(code);
      room.seats[0].auto = true;
      await tap('#btn-start');
      await page.waitForSelector('#game:not(.hidden)');
      const t0 = Date.now();
      while (!(room.game.phase === 'main' && room.game.turnNo >= 10)) { if (Date.now() - t0 > 40000) throw new Error('game did not progress'); await new Promise(r => setTimeout(r, 25)); }
      room.seats[0].auto = false;
      srv.refresh(code);
      await page.waitForFunction(() => document.querySelectorAll('.pchip .avatar').length === 4);
      const chips = await page.evaluate(() => [...document.querySelectorAll('.pchip')].map(c => { const k = window.getComputedStyle(c); return { av: emTxt(c.querySelector('.avatar')), border: k.getPropertyValue('border-left-width'), borderColor: k.getPropertyValue('border-top-color'), bg: k.getPropertyValue('background-image') }; }));
      assert.equal(chips[0].av, '🦕');
      assert.ok(parseFloat(chips[0].border) >= 8, tag + ' thick colored edge on the player card ' + JSON.stringify(chips[0]));
      assert.equal(chips[0].borderColor, 'rgb(47, 111, 222)');
      assert.ok(chips[0].bg.includes('rgba(47, 111, 222'), tag + ' player card has a color tint');
      // the log: dice on rolls, resource icon + N on gains, colored by player
      await page.waitForFunction(() => window.ART && true);
      const logHTML = async () => {
        if (phoneMode) { await page.evaluate(() => document.getElementById('btn-log').click()); await page.waitForSelector('#sheet .log li'); return page.$eval('#sheet .log', e => e.innerHTML); }
        return page.$eval('#side-log-list', e => e.innerHTML);
      };
      await logHTML();
      const sel = phoneMode ? '#sheet .log' : '#side-log-list';
      const info = await page.$eval(sel, (ul) => {
        const rolls = [...ul.querySelectorAll('li.lg-roll:not(.sys)')];
        const gains = [...ul.querySelectorAll('li.lg-gainline')];
        return {
          rolls: rolls.length, rollDice: rolls.every(li => li.querySelectorAll('.lg-dice svg.die-mark').length === 2),
          gains: gains.length,
          gainPills: gains.every(li => li.querySelectorAll('.lg-gain svg.res-mark').length >= 1 && [...li.querySelectorAll('.lg-gain b')].every(b => /^\+\d+$/.test(b.textContent))),
          coloredLines: [...ul.querySelectorAll('li:not(.sys)')].every(li => li.style.getPropertyValue('--pc').startsWith('#') && li.querySelector('.avatar') && li.querySelector('.lg-name')),
          sample: gains[0] ? gains[0].innerText.replace(/\s+/g, ' ') : '',
        };
      });
      assert.ok(info.rolls > 0 && info.rollDice, tag + ' every roll line shows two dice');
      assert.ok(info.gains > 0 && info.gainPills, tag + ' every gain line shows resource icons with +N: ' + info.sample);
      assert.ok(info.coloredLines, tag + ' every player line has a color, a buddy and a name chip');
      // the log's resource icon is the very same drawing as the hand bar's
      const same = await page.evaluate((s) => {
        const lg = document.querySelector(s + ' .lg-gain svg.res-mark');
        if (!lg) return null;
        const cls = [...lg.classList].find(c => c.startsWith('res-') && c !== 'res-mark');
        const hand = document.querySelector('#hand svg.' + cls);
        return hand ? hand.innerHTML === lg.innerHTML : null;
      }, sel);
      assert.equal(same, true, tag + ' same resource icon as the hand bar');
      await ctx.close();
    }
    assert.deepEqual(problems, []);
  } finally { await browser.close(); srv.close(); }
});
