'use strict';
// Bot difficulty: Easy (softer), Hard (the usual bot, default), Extreme (plans ahead). All go through
// engine.apply, and Extreme never peeks at hidden information.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/engine');
const B = require('../lib/bot');
const X = require('../lib/bot-extreme');
const { createGameServer } = require('../server');
const { phone, until, wait } = require('../scripts/playtest');
const { invariants } = require('../scripts/sim');

const clone = (s) => JSON.parse(JSON.stringify(s));
function playGame(seed, levels) {
  const n = levels.length;
  const s = E.newGame(levels.map((_, i) => ({ id: 'b' + i, name: 'Bot ' + (i + 1), color: i, bot: true })), seed);
  let steps = 0;
  while (s.phase !== 'over' && steps < 30000) {
    const seats = [...new Set([...E.waitingOn(s), ...(s.trade ? s.players.map((_, i) => i) : [])])];
    let acted = false;
    for (const seat of seats) {
      const a = B.decideLevel(s, seat, levels[seat]);
      if (!a) continue;
      E.apply(s, seat, a); // throws on an illegal action
      acted = true; steps++;
      break;
    }
    if (!acted) throw new Error('stuck at ' + s.step);
    invariants(s);
  }
  return { over: s.phase === 'over', winner: s.winner, steps };
}

test('levels: easy / hard / extreme only; anything else means Hard (default)', () => {
  assert.deepEqual(B.LEVELS, ['easy', 'hard', 'extreme']);
  assert.equal(B.normLevel(undefined), 'hard');
  assert.equal(B.normLevel('medium'), 'hard');
  assert.equal(B.normLevel('EASY'), 'hard');
  assert.equal(B.normLevel('easy'), 'easy');
  assert.equal(B.normLevel('extreme'), 'extreme');
});

test('Hard is unchanged: decideLevel(.., "hard") returns exactly what the usual bot returns', () => {
  for (let g = 0; g < 4; g++) {
    const s = E.newGame([0, 1, 2, 3].map(i => ({ id: 'b' + i, name: 'B' + i, bot: true })), 40 + g);
    let k = 0;
    while (s.phase !== 'over' && k < 3000) {
      const seats = [...new Set([...E.waitingOn(s), ...(s.trade ? s.players.map((_, i) => i) : [])])];
      let acted = false;
      for (const seat of seats) {
        const a = B.decide(clone(s), seat);
        assert.deepEqual(B.decideLevel(clone(s), seat, 'hard'), a);
        const b = B.decide(s, seat);
        if (!b) continue;
        E.apply(s, seat, b); acted = true; k++; break;
      }
      if (!acted) break;
    }
  }
});

for (const level of ['easy', 'hard', 'extreme']) {
  test(`${level} bots only make legal moves and finish games at 3, 4 and 6 seats (mixed with the others)`, () => {
    for (const n of [3, 4, 6]) {
      for (let g = 0; g < 2; g++) {
        const levels = Array.from({ length: n }, (_, i) => (i === 0 ? level : ['hard', 'easy', 'extreme'][(i + g) % 3]));
        const r = playGame(1000 + n * 10 + g, levels);
        assert.ok(r.over, `${level} ${n} seats game ${g} finished`);
      }
    }
  });
}

test('Extreme never uses hidden information (opponents’ cards, dev deck, dice seed)', () => {
  let checked = 0;
  for (let g = 0; g < 6; g++) {
    const n = [3, 4, 6][g % 3];
    const s = E.newGame(Array.from({ length: n }, (_, i) => ({ id: 'b' + i, name: 'Player ' + (i + 1), bot: true })), 700 + g);
    let k = 0;
    while (s.phase !== 'over' && k < 4000) {
      const seats = [...new Set([...E.waitingOn(s), ...(s.trade ? s.players.map((_, i) => i) : [])])];
      let acted = false;
      for (const x of seats) {
        const act = B.decideLevel(s, x, ['hard', 'easy', 'extreme'][x % 3]);
        if (!act) continue;
        if (x % 3 === 2 && k % 5 === 0 && s.step !== 'discard') {
          const a1 = B.decideLevel(clone(s), x, 'extreme');
          const alt = clone(s);
          alt.seed = (alt.seed * 2654435761 + 12345) >>> 0;
          alt.devDeck = alt.devDeck.slice().reverse();
          alt.players.forEach((p, i) => {
            if (i === x) return;
            const tot = E.handCount(p.hand); const h = E.emptyHand(); const rs = E.RES.slice().reverse();
            for (let q = 0; q < tot; q++) h[rs[q % 5]]++;
            p.hand = h;
            p.dev = p.dev.map(d => ({ type: d.type === 'vp' ? 'knight' : 'vp', turn: d.turn }));
          });
          delete alt.lastSteal;
          const a2 = B.decideLevel(alt, x, 'extreme');
          assert.deepEqual(a2, a1, 'same public position -> same Extreme choice');
          checked++;
        }
        E.apply(s, x, act); acted = true; k++; break;
      }
      if (!acted) break;
    }
  }
  assert.ok(checked > 30, 'enough positions compared: ' + checked);
});

test('card counting: ranges from the public log always contain every opponent’s real hand', () => {
  let checks = 0;
  for (let g = 0; g < 9; g++) {
    const n = [3, 4, 6][g % 3];
    const s = E.newGame(Array.from({ length: n }, (_, i) => ({ id: 'b' + i, name: 'Player ' + (i + 1), bot: true })), 100 + g);
    let k = 0;
    while (s.phase !== 'over' && k < 6000) {
      const seats = [...new Set([...E.waitingOn(s), ...(s.trade ? s.players.map((_, i) => i) : [])])];
      let acted = false;
      for (const x of seats) {
        const act = B.decideLevel(s, x, ['hard', 'easy', 'extreme'][x % 3]);
        if (!act) continue;
        E.apply(s, x, act); acted = true; k++; break;
      }
      if (!acted) break;
      const c = X.countCards(s, 0);
      for (let i = 0; i < n; i++) for (const r of E.RES) {
        checks++;
        assert.ok(c[i].lo[r] <= s.players[i].hand[r] && c[i].hi[r] >= s.players[i].hand[r], `g${g} k${k} p${i} ${r}`);
      }
    }
  }
  assert.ok(checks > 1000);
});

test('Extreme decides quickly enough for phones (well under a second per move)', () => {
  const worst = [];
  for (let g = 0; g < 2; g++) {
    const s = E.newGame([0, 1, 2, 3, 4, 5].map(i => ({ id: 'b' + i, name: 'B' + i, bot: true })), 55 + g);
    let k = 0;
    while (s.phase !== 'over' && k < 3000) {
      const seats = [...new Set([...E.waitingOn(s), ...(s.trade ? s.players.map((_, i) => i) : [])])];
      let acted = false;
      for (const x of seats) {
        const act = B.decideLevel(s, x, 'extreme');
        if (!act) continue;
        const t = process.hrtime.bigint();
        B.decideLevel(clone(s), x, 'extreme');
        worst.push(Number(process.hrtime.bigint() - t) / 1e6);
        E.apply(s, x, act); acted = true; k++; break;
      }
      if (!acted) break;
    }
  }
  worst.sort((a, b) => a - b);
  assert.ok(worst[Math.floor(worst.length * 0.95)] < 250, 'p95 ' + worst[Math.floor(worst.length * 0.95)]);
  assert.ok(worst[worst.length - 1] < 1000, 'max ' + worst[worst.length - 1]);
});

// ---------- through the server ----------
async function lobby(opts = {}) {
  const srv = createGameServer(Object.assign({ botDelay: 5 }, opts));
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const host = phone(url, 'bl-host-abcdef', 'Mike');
  const sis = phone(url, 'bl-sis-abcdef01', 'Sis');
  await until(() => host.s.connected && sis.s.connected);
  host.s.emit('create', { playerId: host.pid, name: 'Mike' });
  await until(() => host.last);
  const code = host.last.room.code;
  sis.s.emit('join', { code, playerId: sis.pid, name: 'Sis' });
  await until(() => sis.last && sis.last.room.code === code);
  return { srv, host, sis, code, room: srv.rooms.get(code), url };
}

test('lobby: bot difficulty is Hard by default, host only, visible to everyone, locked at start', async () => {
  const L = await lobby();
  try {
    assert.equal(L.host.last.room.botLevel, 'hard');
    L.sis.s.emit('botLevel', { level: 'easy' });
    await wait(120);
    assert.equal(L.room.botLevel, 'hard', 'non-host cannot change it');
    L.host.s.emit('botLevel', { level: 'medium' });
    await wait(120);
    assert.equal(L.room.botLevel, 'hard', 'unknown level ignored');
    L.host.s.emit('botLevel', { level: 'extreme' });
    await until(() => L.sis.last.room.botLevel === 'extreme', 3000, 'Sis sees Extreme');
    L.host.s.emit('addBot');
    await until(() => L.room.seats.length === 3);
    L.host.s.emit('start');
    await until(() => L.host.last.game);
    L.host.s.emit('botLevel', { level: 'easy' });
    await wait(120);
    assert.equal(L.room.botLevel, 'extreme', 'locked once the game starts');
    assert.equal(L.host.last.room.speedMode, 'off', 'Speed Mode untouched');
  } finally { L.host.s.close(); L.sis.s.close(); L.srv.close(); }
});
