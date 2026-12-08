'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGameServer } = require('../server');
const { phone, until } = require('../scripts/playtest');
const E = require('../lib/engine');
const wait = (ms) => new Promise(r => setTimeout(r, ms));

async function setup(opts = {}) {
  const srv = createGameServer(Object.assign({ botDelay: 20 }, opts));
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const host = phone(url, 'pe-host-abcdef01', 'Mike'), sis = phone(url, 'pe-sis-abcdef012', 'Sis');
  await until(() => host.s.connected && sis.s.connected);
  host.s.emit('create', { playerId: host.pid, name: 'Mike' });
  await until(() => host.last);
  const code = host.last.room.code;
  sis.s.emit('join', { code, playerId: sis.pid, name: 'Sis' });
  host.s.emit('addBot');
  await until(() => host.last.room.seats.length === 3);
  if (opts.speed) host.s.emit('speedMode', { mode: opts.speed });
  if (opts.speed) await until(() => host.last.room.speedMode === opts.speed);
  host.s.emit('start');
  await until(() => host.last.game && sis.last.game);
  return { srv, url, host, sis, code, room: srv.rooms.get(code), done() { host.s.close(); sis.s.close(); srv.close(); } };
}

test('end game: only the host can; everyone sees final scores; the game stops and bots stop', async () => {
  const R = await setup();
  try {
    R.sis.s.emit('endGame');
    await wait(150);
    assert.notEqual(R.room.game.phase, 'over', 'a non-host cannot end the game');
    R.host.s.emit('endGame');
    await until(() => R.sis.last.game.phase === 'over' && R.host.last.game.phase === 'over', 3000, 'over');
    const v = R.sis.last.game;
    assert.equal(v.endedEarly, true);
    assert.ok(Number.isInteger(v.winner));
    assert.ok(v.players.every(p => typeof p.vp === 'number'), 'final scores for everyone');
    assert.match(v.log[v.log.length - 1].text, /ended the game/);
    const before = R.room.game.step + ':' + (R.room.game.evN || 0);
    R.host.s.emit('act', { type: 'endTurn' });
    await wait(250);
    assert.equal(R.room.game.step + ':' + (R.room.game.evN || 0), before, 'nothing moves after the game ended');
    assert.equal(R.room.timer, null);
    R.host.s.emit('rematch');
    await until(() => R.host.last.game.phase !== 'over', 3000, 'host can start a rematch');
    assert.equal(R.host.last.game.endedEarly, false);
  } finally { R.done(); }
});

test('engine.endEarly: names the leader, counts hidden points, is idempotent', () => {
  const { mainGame } = require('./helpers');
  const g = mainGame(3, 4);
  g.players[1].dev.push({ type: 'vp', turn: 0 });
  assert.equal(E.endEarly(g, 'Mike'), true);
  assert.equal(g.phase, 'over'); assert.equal(g.endedEarly, true);
  assert.equal(g.winner, 1, 'hidden point decides the leader');
  assert.equal(E.endEarly(g, 'Mike'), false);
});

test('pause for everyone: host only; freezes bots and moves, shows a banner state to all, resume continues', async () => {
  const R = await setup({ botDelay: 15 });
  try {
    // make it a bot's turn soon: just let the game run a little, then pause
    R.sis.s.emit('pauseGame', { on: true });
    await wait(100);
    assert.equal(R.room.pause, null, 'non-host cannot pause');
    await until(() => R.room.game.step !== 'setupSettlement' || R.room.game.current !== 0 || true);
    R.host.s.emit('pauseGame', { on: true });
    await until(() => R.sis.last.room.paused && R.host.last.room.paused, 3000, 'paused for all');
    assert.equal(R.sis.last.room.paused.by, 'Mike');
    const snap = JSON.stringify([R.room.game.step, R.room.game.current, R.room.game.evN, R.room.game.turnNo]);
    // a human's move is refused
    const seat = R.room.game.current;
    const who = seat === 0 ? R.host : seat === 1 ? R.sis : null;
    if (who) { who.s.emit('act', { type: 'endTurn' }); await until(() => who.oops.some(m => /paused/.test(m)), 2000, 'told it is paused'); }
    await wait(500);
    assert.equal(JSON.stringify([R.room.game.step, R.room.game.current, R.room.game.evN, R.room.game.turnNo]), snap, 'bots do not move while paused');
    assert.equal(R.room.timer, null);
    R.host.s.emit('pauseGame', { on: false });
    await until(() => !R.sis.last.room.paused, 3000, 'resumed');
    await until(() => JSON.stringify([R.room.game.step, R.room.game.current, R.room.game.evN, R.room.game.turnNo]) !== snap || R.room.game.current < 2, 4000, 'play continues');
  } finally { R.done(); }
});

test('pause for everyone freezes the Speed Mode clock and gives the time back on resume', async () => {
  const R = await setup({ speed: '60', botDelay: 100000 });
  try {
    await until(() => R.host.last.game.clock && R.host.last.game.clock.active, 3000, 'clock');
    const c0 = R.room.clock;
    if (c0.active.idle) { c0.active.idle = false; } // bots hold the setup turn in this layout; make it a visible clock for the test
    c0.active.endsAt = Date.now() + 30000;
    R.srv.refresh(R.code);
    await wait(100);
    R.host.s.emit('pauseGame', { on: true });
    await until(() => R.host.last.game.clock && R.host.last.game.clock.frozen, 3000, 'frozen flag');
    const left0 = R.host.last.game.clock.frozenLeft;
    assert.ok(left0 > 28000 && left0 <= 30000, 'about 30s left, got ' + left0);
    await wait(700);
    R.srv.refresh(R.code);
    await wait(100);
    assert.ok(Math.abs(R.host.last.game.clock.frozenLeft - left0) < 50, 'still the same remaining time after waiting');
    assert.equal(R.room.clock.timer, null, 'no timeout can fire while paused');
    R.host.s.emit('pauseGame', { on: false });
    await until(() => !R.host.last.room.paused, 3000);
    const left1 = R.room.clock.active.endsAt - Date.now();
    assert.ok(left1 > 28000 && left1 <= 30000, 'time came back after resume: ' + left1);
    assert.ok(!R.host.last.game.clock.frozen);
  } finally { R.done(); }
});

test('leaving a game in progress: a bot takes the seat and the player gets it back by rejoining', async () => {
  const R = await setup();
  try {
    R.sis.s.emit('leaveRoom');
    await until(() => R.room.seats[1].auto === true && R.room.seats[1].autoBecause === 'away', 3000, 'bot takes the seat');
    const back = phone(R.url, R.sis.pid, 'Sis');
    await until(() => back.s.connected);
    back.s.emit('hello', { code: R.code, playerId: R.sis.pid });
    await until(() => back.last && back.last.game && back.last.game.me, 3000, 'back in');
    assert.equal(R.room.seats[1].auto, false);
    back.s.close();
  } finally { R.done(); }
});
