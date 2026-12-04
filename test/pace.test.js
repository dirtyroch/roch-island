'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const pace = require('../lib/pace');
const { createGameServer } = require('../server');
const { phone, until } = require('../scripts/playtest');
const { E, mainGame, give, settle } = require('./helpers');
const { playOne } = require('../scripts/sim');

test('pace: bigger moves get longer pauses, speed scales them, unknown speeds mean normal', () => {
  const d = (kinds, sp) => pace.delayFor(kinds.map(k => ({ k })), sp);
  assert.ok(d(['turn']) >= 1200 && d(['turn']) <= 2000, 'a plain bot step is 1.2-2s at Normal');
  assert.ok(d(['build']) >= 1200 && d(['build']) <= 2000);
  assert.ok(d(['roll']) > d(['build']), 'a dice roll waits longer than a build');
  for (const k of ['bandit', 'steal', 'tradeOffer', 'tradeDone', 'devPlay', 'knight']) assert.ok(d([k]) >= 2000 && d([k]) > d(['build']), k + ' is a big move');
  assert.equal(d(['build', 'roll']), d(['roll']), 'the biggest recent event decides');
  assert.ok(d(['roll'], 'slow') > d(['roll'], 'normal') && d(['roll'], 'normal') > d(['roll'], 'fast'));
  assert.equal(d(['roll'], 'bogus'), d(['roll'], 'normal'));
  assert.equal(pace.delayFor([], 'normal'), pace.delayFor(undefined, 'normal'));
  assert.ok(d(['turn'], 'fast') >= 300, 'never a flicker');
});

test('engine events say what happened (where, how much, which card) without secrets', () => {
  const s = mainGame(3);
  settle(s, 0, 0);
  const e0 = GEOedge(s);
  give(s, 0, { wood: 1, brick: 1 });
  E.apply(s, 0, { type: 'buildRoad', edge: e0 });
  const b = s.events.filter(e => e.k === 'build').pop();
  assert.equal(b.at, e0);
  assert.ok(!JSON.stringify(s.events).includes('"hand"'));
  function GEOedge(st) { return require('../lib/engine').GEO.edges.findIndex(ed => ed.v.includes(0)); }
});

test('bots are paced by default (not instant), the host can change speed, others cannot', async () => {
  const srv = createGameServer(); // no botDelay: real pacing
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const host = phone(url, 'pace-host-abcdef', 'Mike');
  const sis = phone(url, 'pace-sis-abcdef', 'Sis');
  try {
    await until(() => host.s.connected && sis.s.connected);
    host.s.emit('create', { playerId: host.pid, name: 'Mike' });
    await until(() => host.last);
    const code = host.last.room.code;
    assert.equal(host.last.room.speed, 'normal');
    sis.s.emit('join', { code, playerId: sis.pid, name: 'Sis' });
    await until(() => sis.last);
    sis.s.emit('speed', { speed: 'slow' });
    await new Promise(r => setTimeout(r, 150));
    assert.equal(srv.rooms.get(code).speed, 'normal', 'non-host cannot change speed');
    host.s.emit('speed', { speed: 'nonsense' });
    await until(() => host.last.room.speed === 'normal');
    host.s.emit('addBot');
    await until(() => host.last.room.seats.length === 3);
    const room = srv.rooms.get(code);
    room.seats[0].auto = true; room.seats[1].auto = true; // everyone covered by a bot, so we only watch the pace
    host.s.emit('start');
    await until(() => room.game);
    const stamps = [];
    let last = room.game.evN;
    const watch = setInterval(() => { if (room.game.evN !== last) { last = room.game.evN; stamps.push(Date.now()); } }, 15);
    await new Promise(r => setTimeout(r, 9000));
    clearInterval(watch);
    assert.ok(stamps.length >= 3, 'bots moved: ' + stamps.length);
    const gaps = stamps.slice(1).map((t, i) => t - stamps[i]);
    assert.ok(Math.min(...gaps) >= 1100, 'bots never act faster than ~1.2s at Normal: ' + gaps.join(','));
    assert.ok(stamps.length <= 9, 'bots are not racing: ' + stamps.length + ' moves in 9s');
    // Fast speed from the host speeds them up
    host.s.emit('speed', { speed: 'fast' });
    await until(() => host.last.room.speed === 'fast');
    const n0 = room.game.evN;
    await new Promise(r => setTimeout(r, 4000));
    assert.ok(room.game.evN - n0 >= 6, 'fast speed moves quicker: ' + (room.game.evN - n0));
  } finally { host.s.close(); sis.s.close(); srv.close(); }
});

test('over whole bot games, every event carries what the screen needs to explain it', () => {
  const seen = {};
  for (let seed = 1; seed <= 12; seed++) {
    const { s } = playOne(seed, 4);
    for (const e of s.events) {
      seen[e.k] = (seen[e.k] || 0) + 1;
      if (e.k === 'gain') assert.ok(e.got && Object.values(e.got).every(n => n > 0) && Object.keys(e.got).sort().join() === [...e.res].sort().join(), 'gain.got matches gain.res');
      if (e.k === 'build') assert.ok(typeof e.at === 'number', 'build says where');
      if (e.k === 'bandit') assert.ok(typeof e.hex === 'number', 'bandit says which tile');
      if (e.k === 'tradeOffer' || e.k === 'tradeDone') assert.ok(e.give && e.want, e.k + ' says what for what');
      if (e.k === 'bankTrade' && e.give) assert.ok(e.get && e.n >= 1 && e.ratio >= 2);
      if (e.k === 'devPlay') assert.ok(e.card, 'devPlay names the card');
    }
  }
  for (const k of ['gain', 'build', 'roll', 'bandit']) assert.ok(seen[k], 'saw ' + k + ' events');
});
