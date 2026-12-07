'use strict';
// Speed Mode: a host-picked time limit per turn (Off = unlimited). The server owns the clock.
const test = require('node:test');
const assert = require('node:assert/strict');
const SM = require('../lib/speedmode');
const { createGameServer } = require('../server');
const { phone, until, wait } = require('../scripts/playtest');
const { E, GEO, mainGame, give, settle } = require('./helpers');
const { decide } = require('../lib/bot');
const { invariants } = require('../scripts/sim');

const ps = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i, color: i }));
const room = (mode, g) => ({ speedMode: mode, game: g, clock: null });
function toMain(g) {
  let guard = 0;
  while (g.phase === 'setup' && guard++ < 200) {
    for (const s of E.waitingOn(g)) { const a = decide(g, s); if (a) { E.apply(g, s, a); break; } }
  }
}
function seven(g, seat = 0) { E.apply(g, seat, { type: 'roll' }, { dice: [3, 4] }); }

test('Speed Mode options: Off (default, unlimited), 60 sec, 2 min, 5 min; bad values mean Off', () => {
  assert.equal(SM.normMode(undefined), 'off');
  assert.equal(SM.normMode('nope'), 'off');
  assert.equal(SM.normMode(60), '60');
  assert.equal(SM.normMode('120'), '120');
  assert.equal(SM.normMode('300'), '300');
  assert.equal(SM.isOn('off'), false);
  assert.equal(SM.MODES['60'].turn, 60);
  assert.equal(SM.MODES['120'].turn, 120);
  assert.equal(SM.MODES['300'].turn, 300);
  assert.equal(SM.MODES.off, null);
  // partner turns get half; a 7's discards and the bandit get a shorter clock
  for (const m of ['60', '120', '300']) {
    assert.equal(SM.MODES[m].partner, SM.MODES[m].turn / 2, m + ' partner');
    assert.equal(SM.MODES[m].setup, SM.MODES[m].turn, m + ' setup');
    assert.ok(SM.MODES[m].discard < SM.MODES[m].turn && SM.MODES[m].robber < SM.MODES[m].turn, m + ' sub clocks shorter');
  }
});

test('clock: one clock per setup placement (settlement + road), one per main turn (roll + build)', () => {
  const g = E.newGame(ps(3), 3);
  const r = room('120', g);
  const a = SM.sync(r, 1000);
  assert.equal(a.kind, 'setup');
  assert.equal(a.endsAt, 1000 + 120000);
  E.apply(g, g.current, { type: 'setupSettlement', vertex: decide(g, g.current).vertex });
  const b = SM.sync(r, 5000);
  assert.equal(b, a, 'placing the settlement keeps the same setup clock');
  E.apply(g, g.current, decide(g, g.current));
  const c = SM.sync(r, 6000);
  assert.notEqual(c.key, a.key, 'next placement gets a fresh clock');
  assert.equal(c.endsAt, 6000 + 120000);

  const m = mainGame(3);
  m.step = 'roll';
  const r2 = room('60', m);
  const t1 = SM.sync(r2, 0);
  assert.equal(t1.kind, 'turn');
  E.apply(m, 0, { type: 'roll' }, { dice: [4, 5] });
  assert.equal(m.step, 'main');
  assert.equal(SM.sync(r2, 20000), t1, 'rolling does not restart the turn clock');
  E.apply(m, 0, { type: 'endTurn' });
  const t2 = SM.sync(r2, 30000);
  assert.notEqual(t2.key, t1.key);
  assert.equal(t2.endsAt, 30000 + 60000);
});

test('clock: a 7 pauses the turn clock; discard and bandit get their own short clocks; the turn clock resumes', () => {
  const m = mainGame(3);
  m.step = 'roll';
  give(m, 1, { wood: 8 });
  const r = room('60', m);
  const t = SM.sync(r, 0);
  seven(m);
  assert.equal(m.step, 'discard');
  const d = SM.sync(r, 10000);
  assert.equal(d.kind, 'discard');
  assert.equal(d.endsAt, 10000 + 20000);
  assert.equal(t.remaining, 50000, 'turn clock paused with 50s left');
  E.apply(m, 1, { type: 'discard', cards: decide(m, 1).cards });
  assert.equal(m.step, 'robber');
  const rb = SM.sync(r, 12000);
  assert.equal(rb.kind, 'robber');
  assert.equal(rb.endsAt, 12000 + 20000, 'the bandit gets its own clock');
  E.apply(m, 0, decide(m, 0));
  assert.equal(m.step, 'main');
  const back = SM.sync(r, 15000);
  assert.equal(back, t, 'same turn clock');
  assert.equal(back.endsAt, 15000 + 50000, 'resumes with the time it had left');
});

test('clock: a Knight before the roll sends you back to rolling on the same turn clock', () => {
  const m = mainGame(3);
  m.players[0].dev.push({ type: 'knight', turn: 0 });
  m.step = 'roll';
  const r = room('120', m);
  const t = SM.sync(r, 0);
  E.apply(m, 0, { type: 'playKnight' });
  assert.equal(m.step, 'robber');
  const rb = SM.sync(r, 30000);
  assert.equal(rb.kind, 'robber');
  E.apply(m, 0, decide(m, 0));
  assert.equal(m.step, 'roll');
  const back = SM.sync(r, 40000);
  assert.equal(back.key, t.key);
  assert.equal(back.endsAt, 40000 + 90000);
});

test('clock: partner turns (5-6 players) get half the turn time', () => {
  const g = E.newGame(ps(6), 11);
  toMain(g);
  const r = room('300', g);
  const t = SM.sync(r, 0);
  assert.equal(t.kind, 'turn');
  g.step = 'main';
  E.apply(g, g.current, { type: 'endTurn' });
  assert.ok(g.pair, 'partner turn started');
  const p = SM.sync(r, 1000);
  assert.equal(p.kind, 'partner');
  assert.equal(p.endsAt - 1000, 150000);
  E.apply(g, g.current, { type: 'endTurn' });
  const n = SM.sync(r, 2000);
  assert.equal(n.kind, 'turn');
  assert.equal(n.endsAt - 2000, 300000);
});

test('timeout in setup: the bot places the settlement and road; a placed settlement stays', () => {
  const g = E.newGame(ps(4), 2);
  const r = room('60', g);
  const a = SM.sync(r, 0);
  const res = SM.resolveTimeout(g, a, r);
  assert.ok(res.did.includes('placed'));
  assert.equal(g.setup.idx, 1);
  assert.equal(Object.keys(g.buildings).length, 1);

  // settlement already placed: keep it, only add the road
  const v = decide(g, g.current).vertex;
  E.apply(g, g.current, { type: 'setupSettlement', vertex: v });
  const b = SM.sync(r, 1000);
  SM.resolveTimeout(g, b, r);
  assert.ok(g.buildings[v], 'the settlement the player placed stays');
  assert.equal(g.buildings[v].owner, 1);
  assert.equal(g.setup.idx, 2);
});

test('timeout before the roll: rolls the dice, then ends the turn without building', () => {
  const m = mainGame(3);
  give(m, 0, { wood: 2, brick: 2, sheep: 1, wheat: 1 });
  const r = room('60', m);
  m.step = 'roll';
  const a = SM.sync(r, 0);
  const before = JSON.stringify(m.buildings) + JSON.stringify(m.roads);
  const res = SM.resolveTimeout(m, a, r);
  assert.ok(res.did.includes('rolled'));
  if (m.step !== 'discard' && m.step !== 'robber') {
    assert.ok(res.did.includes('ended'));
    assert.equal(m.current, 1);
  }
  assert.equal(JSON.stringify(m.buildings) + JSON.stringify(m.roads), before, 'nothing built with the player’s cards');
});

test('timeout after the roll: ends the turn; cancels a pending trade offer nobody accepted', () => {
  const m = mainGame(3);
  give(m, 0, { wood: 2 });
  give(m, 1, { ore: 1 }); give(m, 2, { ore: 1 }); // they could trade but did not answer
  E.apply(m, 0, { type: 'offerTrade', give: { wood: 1 }, want: { ore: 1 } });
  assert.ok(m.trade);
  const r = room('60', m);
  const a = SM.sync(r, 0);
  const res = SM.resolveTimeout(m, a, r);
  assert.ok(res.did.includes('tradeCancelled'));
  assert.equal(m.trade, null);
  assert.equal(m.current, 1);
});

test('timeout after the roll: an accepted trade offer goes through (the bot’s rule) before the turn ends', () => {
  const m = mainGame(3);
  give(m, 0, { wood: 2 });
  give(m, 1, { ore: 2 });
  E.apply(m, 0, { type: 'offerTrade', give: { wood: 1 }, want: { ore: 1 } });
  E.apply(m, 1, { type: 'respondTrade', id: m.trade.id, accept: true });
  const r = room('60', m);
  const res = SM.resolveTimeout(m, SM.sync(r, 0), r);
  assert.ok(res.did.includes('tradeMade'));
  assert.equal(m.players[0].hand.ore, 1);
  assert.equal(m.current, 1);
});

test('timeout on the 7 discard clock: everyone who still owes cards discards the bot’s choice', () => {
  const m = mainGame(4);
  m.step = 'roll';
  give(m, 1, { wood: 10 });
  give(m, 2, { ore: 8 });
  const r = room('60', m);
  const t = SM.sync(r, 0);
  seven(m);
  assert.equal(m.step, 'discard');
  const owed = Object.keys(m.pending.discard).length;
  assert.ok(owed >= 2);
  const d = SM.sync(r, 5000);
  const res = SM.resolveTimeout(m, d, r);
  assert.ok(res.did.includes('discarded'));
  assert.equal(m.step, 'robber', 'moves on to the bandit');
  assert.equal(E.handCount(m.players[1].hand), 5);
  assert.equal(E.handCount(m.players[2].hand), 4);
  const rb = SM.sync(r, 6000);
  assert.equal(rb.kind, 'robber');
  assert.equal(t.remaining, 55000);
  invariants(m);
});

test('timeout on the bandit clock: the bot moves the bandit and the turn carries on', () => {
  const m = mainGame(3);
  m.step = 'roll';
  const r = room('60', m);
  SM.sync(r, 0);
  seven(m);
  assert.equal(m.step, 'robber');
  const was = m.robber;
  const rb = SM.sync(r, 1000);
  const res = SM.resolveTimeout(m, rb, r);
  assert.ok(res.did.includes('bandit'));
  assert.notEqual(m.robber, was);
  assert.equal(m.step, 'main');
  assert.equal(m.current, 0, 'same player keeps their turn');
});

test('timeout: a Knight’s bandit step from a partner turn goes back to the partner turn', () => {
  const g = E.newGame(ps(6), 5);
  toMain(g);
  g.step = 'main';
  E.apply(g, g.current, { type: 'endTurn' });
  assert.ok(g.pair);
  const seat = g.current;
  g.players[seat].dev.push({ type: 'knight', turn: 0 });
  const r = room('120', g);
  const p = SM.sync(r, 0);
  assert.equal(p.kind, 'partner');
  E.apply(g, seat, { type: 'playKnight' });
  const rb = SM.sync(r, 10000);
  assert.equal(rb.kind, 'robber');
  SM.resolveTimeout(g, rb, r);
  assert.equal(g.step, 'main');
  const back = SM.sync(r, 20000);
  assert.equal(back.kind, 'partner');
  assert.equal(back.endsAt, 20000 + 50000);
});

test('timeout on a partner turn: ends the partner turn', () => {
  const g = E.newGame(ps(5), 9);
  toMain(g);
  g.step = 'main';
  E.apply(g, g.current, { type: 'endTurn' });
  assert.ok(g.pair);
  const r = room('60', g);
  const p = SM.sync(r, 0);
  const res = SM.resolveTimeout(g, p, r);
  assert.ok(res.did.includes('ended'));
  assert.equal(g.pair, null);
});

test('timeout: free Road Building roads are finished by the bot, then the turn ends', () => {
  const m = mainGame(3);
  const e = GEO.edges.findIndex(ed => ed.v.includes(0));
  m.roads[e] = 0;
  m.players[0].dev.push({ type: 'roadBuilding', turn: 0 });
  const r = room('60', m);
  E.apply(m, 0, { type: 'playRoadBuilding' });
  assert.equal(m.step, 'roadBuilding');
  const a = SM.sync(r, 0);
  const res = SM.resolveTimeout(m, a, r);
  assert.ok(res.did.includes('freeRoads'));
  assert.equal(m.current, 1);
});

test('turn timeout that triggers a 7: the roller discards, others keep a discard clock, the turn ends fast after', () => {
  let hit = false;
  for (let seed = 1; seed < 400 && !hit; seed++) {
    const m = mainGame(3, seed);
    m.step = 'roll';
    give(m, 0, { wood: 9 });
    give(m, 1, { ore: 9 });
    const r = room('60', m);
    const a = SM.sync(r, 0);
    const res = SM.resolveTimeout(m, a, r);
    if (!res.did.includes('rolled') || m.step !== 'discard') continue;
    hit = true;
    assert.ok(!m.pending.discard[0], 'the roller’s own discard is made');
    assert.ok(m.pending.discard[1], 'the other player still has their discard clock');
    assert.ok(r.clock.forced, 'the turn is marked to finish after the 7');
    const d = SM.sync(r, 1000);
    assert.equal(d.kind, 'discard');
    E.apply(m, 1, { type: 'discard', cards: decide(m, 1).cards });
    const rb = SM.sync(r, 2000);
    assert.equal(rb.kind, 'robber');
    assert.ok(rb.endsAt - 2000 <= 1500, 'bandit step is quick because the turn already ran out');
    SM.resolveTimeout(m, rb, r);
    const next = SM.sync(r, 3000);
    assert.equal(m.current, 1);
    assert.ok(!r.clock.forced);
    assert.ok(next.endsAt - 3000 > 1500, 'the next player gets a full clock');
  }
  assert.ok(hit, 'found a seed where the auto-roll was a 7');
});

test('clock: game over and Speed Mode Off have no clock', () => {
  const m = mainGame(3);
  m.phase = 'over';
  const r = room('60', m);
  assert.equal(SM.sync(r, 0), null);
  assert.equal(SM.view(r, 0).active, undefined);
  const g2 = mainGame(3);
  const r2 = room('off', g2);
  assert.equal(SM.sync(r2, 0), null);
  assert.equal(SM.view(r2, 0).mode, 'off');
});

test('clock: a bot on the clock sits idle (no countdown shown), and gets a full clock if handed back', () => {
  const m = mainGame(3);
  const r = room('60', m);
  const a = SM.sync(r, 0, () => true);
  assert.equal(a.idle, true);
  assert.equal(SM.view(r, 0).active, undefined);
  const b = SM.sync(r, 30000, () => false);
  assert.equal(b.idle, false);
  assert.equal(b.endsAt, 90000);
});

// ---------- through the server ----------
const srv_refresh = (L) => L.srv.refresh(L.code);
async function lobby(opts = {}) {
  const srv = createGameServer(Object.assign({ botDelay: 5 }, opts));
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const host = phone(url, 'sm-host-abcdef', 'Mike');
  const sis = phone(url, 'sm-sis-abcdef01', 'Sis');
  await until(() => host.s.connected && sis.s.connected);
  host.s.emit('create', { playerId: host.pid, name: 'Mike' });
  await until(() => host.last);
  const code = host.last.room.code;
  sis.s.emit('join', { code, playerId: sis.pid, name: 'Sis' });
  await until(() => sis.last && sis.last.room.code === code);
  return { srv, host, sis, code, room: srv.rooms.get(code), url };
}

test('lobby: Speed Mode is Off by default, only the host can pick it, everyone sees it, and it locks at start', async () => {
  const L = await lobby();
  try {
    assert.equal(L.host.last.room.speedMode, 'off');
    L.sis.s.emit('speedMode', { mode: '60' });
    await wait(120);
    assert.equal(L.room.speedMode, 'off', 'non-host cannot change it');
    L.host.s.emit('speedMode', { mode: 'nonsense' });
    await wait(120);
    assert.equal(L.room.speedMode, 'off');
    L.host.s.emit('speedMode', { mode: '120' });
    await until(() => L.sis.last.room.speedMode === '120', 3000, 'Sis sees 2 min');
    L.host.s.emit('addBot');
    await until(() => L.room.seats.length === 3);
    L.host.s.emit('start');
    await until(() => L.host.last.game);
    const c = L.host.last.game.clock;
    assert.equal(c.mode, '120');
    assert.ok(c.active && c.active.kind === 'setup');
    assert.ok(Math.abs((c.active.endsAt - c.now) - 120000) < 1500, 'setup clock is 2 min');
    L.host.s.emit('speedMode', { mode: '60' });
    await wait(120);
    assert.equal(L.room.speedMode, '120', 'locked once the game starts');
    assert.equal(L.host.last.room.speed, 'normal', 'bot pacing speed untouched');
  } finally { L.host.s.close(); L.sis.s.close(); L.srv.close(); }
});

test('server: the clock runs out and finishes the turn for the player on the clock; reconnect shows the same clock; game over clears it', async () => {
  const L = await lobby({ clockScale: 0.01 }); // 60 sec -> 600 ms
  try {
    L.host.s.emit('speedMode', { mode: '60' });
    await until(() => L.room.speedMode === '60');
    L.host.s.emit('addBot');
    await until(() => L.room.seats.length === 3);
    L.room.seats[2].auto = false; // a third human who never acts (also covers a dropped phone)
    L.room.seats[1].auto = false;
    // make seats 1,2 humans
    L.room.seats[2].bot = false;
    L.host.s.emit('start');
    await until(() => L.host.last.game);
    const g = L.room.game;
    await until(() => g.setup && g.setup.idx >= 1, 4000, 'setup timeout placed for seat 0');
    const tl = g.log.filter(l => l.k === 'timeout');
    assert.ok(tl.length >= 1);
    assert.match(tl[0].text, /Time’s up/);

    // reconnect: same clock end time
    const before = L.host.last.game.clock.active;
    const again = phone(L.url, L.host.pid, 'Mike');
    again.s.emit('hello', { code: L.code, playerId: L.host.pid });
    await until(() => again.last && again.last.game);
    if (before && again.last.game.clock.active) assert.equal(again.last.game.clock.active.endsAt, L.host.last.game.clock.active.endsAt);
    again.s.close();

    // keep timing out: turns keep moving along and every timeout is logged
    const turn0 = g.turnNo;
    await until(() => g.turnNo >= turn0 + 6, 30000, 'turns keep advancing by timeouts');
    assert.ok(g.log.filter(l => l.k === 'timeout').length >= 6);

    // the game ends: the clock is cleared
    g.phase = 'over';
    srv_refresh(L);
    await wait(50);
    assert.equal(L.room.clock.active, null, 'no clock after game over');
    assert.equal(L.room.clock.timer, null);
    invariants(g);
  } finally { L.host.s.close(); L.sis.s.close(); L.srv.close(); }
});

test('server: Speed Mode Off never times anyone out', async () => {
  const L = await lobby({ clockScale: 0.01 });
  try {
    L.host.s.emit('addBot');
    await until(() => L.room.seats.length === 3);
    L.room.seats[1].auto = false; L.room.seats[2].auto = false; L.room.seats[2].bot = false;
    L.host.s.emit('start');
    await until(() => L.host.last.game);
    await wait(1500);
    assert.equal(L.room.game.setup.idx, 0, 'still waiting for the host to place');
    assert.equal(L.room.clock.active, null);
    assert.ok(!L.host.last.game.clock.active);
  } finally { L.host.s.close(); L.sis.s.close(); L.srv.close(); }
});

test('server: rematch keeps the chosen Speed Mode with fresh clocks', async () => {
  const L = await lobby();
  try {
    L.host.s.emit('speedMode', { mode: '300' });
    await until(() => L.room.speedMode === '300');
    L.host.s.emit('addBot');
    await until(() => L.room.seats.length === 3);
    L.host.s.emit('start');
    await until(() => L.host.last.game);
    const old = L.room.game;
    old.phase = 'over';
    L.host.s.emit('rematch');
    await until(() => L.room.game !== old);
    await wait(50);
    assert.equal(L.host.last.room.speedMode, '300');
    assert.equal(L.host.last.game.clock.mode, '300');
    assert.ok(L.host.last.game.clock.active);
  } finally { L.host.s.close(); L.sis.s.close(); L.srv.close(); }
});

test('simulated timed games: bots are quick, humans dawdle past the limit and the clock finishes for them; 3, 4 and 6 seats, every mode', () => {
  let rs = 11; const rnd = () => { rs = (rs * 1103515245 + 12345) % 2147483648; return rs / 2147483648; };
  const summary = {};
  for (const mode of ['60', '120', '300']) {
    for (const n of [3, 4, 6]) {
      for (let seed = 1; seed <= 3; seed++) {
        const g = E.newGame(ps(n).map((p, i) => Object.assign(p, { bot: i % 2 === 1 })), seed * 101 + n);
        const r = room(mode, g);
        const isBot = (i) => g.players[i].bot;
        const bots = (kind) => {
          const seats = kind === 'discard' ? Object.keys((g.pending && g.pending.discard) || {}).map(Number) : [g.current];
          return seats.length > 0 && seats.every(isBot);
        };
        let now = 0, timeouts = 0, guard = 0;
        while (g.phase !== 'over' && guard++ < 20000) {
          const a = SM.sync(r, now, bots);
          // who acts next
          const cands = [...new Set([...E.waitingOn(g), ...(g.trade ? g.players.map((_, i) => i) : [])])];
          const actor = cands.find(i => decide(g, i));
          if (actor === undefined) throw new Error('no one can act ' + g.step);
          // bots act in 1-4s, humans take 5s to 2x the limit
          const limitMs = a ? a.limit : 60000;
          const think = isBot(actor) ? 1000 + rnd() * 3000 : 5000 + rnd() * limitMs * 2;
          if (a && !a.idle && now + think >= a.endsAt) {
            now = a.endsAt;
            const key = a.key;
            SM.resolveTimeout(g, a, r);
            timeouts++;
            const b = SM.sync(r, now, bots);
            assert.ok(!b || b.key !== key, `timeout must move the clock on (${mode}, ${n}p, ${a.kind}, ${g.step})`);
          } else {
            now += think;
            E.apply(g, actor, decide(g, actor));
          }
          invariants(g);
        }
        assert.equal(g.phase, 'over', `game finished (${mode}, ${n}p, seed ${seed})`);
        SM.sync(r, now, bots);
        assert.equal(r.clock.active, null, 'clock cleared at game over');
        assert.ok(timeouts > 0, 'some timeouts happened');
        summary[`${mode}/${n}p`] = (summary[`${mode}/${n}p`] || 0) + timeouts;
      }
    }
  }
});

test('guest view: sees the Speed Mode the host picked, with no picker to change it', async () => {
  const L = await lobby();
  const browser = await require('puppeteer-core').launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  try {
    L.host.s.emit('speedMode', { mode: '120' });
    await until(() => L.room.speedMode === '120');
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.goto(`${L.url}/r/${L.code}`);
    await page.evaluate((pid) => { localStorage.setItem('ri.pid', pid); localStorage.setItem('ri.name', 'Sis'); }, L.sis.pid);
    await page.reload();
    await page.waitForSelector('#lobby:not(.hidden)', { timeout: 8000 });
    const v = await page.evaluate(() => ({
      on: [...document.querySelectorAll('#speed-mode .seg-b.on')].map(b => b.textContent),
      disabled: [...document.querySelectorAll('#speed-mode .seg-b')].every(b => b.disabled),
      sub: document.getElementById('sm-sub').textContent,
      note: document.getElementById('sm-note').textContent,
    }));
    assert.deepEqual(v.on, ['2 min']);
    assert.equal(v.disabled, true);
    assert.match(v.note, /The host picks/);
  } finally { await browser.close(); L.host.s.close(); L.sis.s.close(); L.srv.close(); }
});
