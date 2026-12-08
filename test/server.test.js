'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGameServer } = require('../server');
const { playGame, phone, until } = require('../scripts/playtest');
const E = require('../lib/engine');

async function boot() {
  const srv = createGameServer({ botDelay: 1 });
  await new Promise(r => srv.listen(0, r));
  return { srv, url: `http://localhost:${srv.server.address().port}` };
}

test('lobby: room codes, 3-6 seats, host-only start, full and started rooms refuse joins', async () => {
  const { srv, url } = await boot();
  try {
    const ps = [0, 1, 2, 3, 4, 5, 6, 7].map(i => phone(url, 'lobbytest-' + i + '-xyz', 'K' + i));
    await until(() => ps.every(p => p.s.connected));
    ps[0].s.emit('create', { playerId: ps[0].pid, name: 'Mike' });
    await until(() => ps[0].last);
    const code = ps[0].last.room.code;
    assert.match(code, /^[A-Z]{4}$/);
    ps[0].s.emit('start');
    await until(() => ps[0].oops.length);
    assert.match(ps[0].oops[0], /3 to 6/);
    ps[1].s.emit('join', { code: code.toLowerCase(), playerId: ps[1].pid, name: 'Sis' });
    await until(() => ps[1].last);
    ps[1].s.emit('start'); // not host: ignored
    ps[0].s.emit('addBot');
    await until(() => ps[0].last.room.seats.length === 3);
    assert.equal(srv.rooms.get(code).game, null);
    ps[2].s.emit('join', { code, playerId: ps[2].pid, name: 'Bro' });
    await until(() => ps[0].last.room.seats.length === 4);
    ps[3].s.emit('join', { code, playerId: ps[3].pid, name: 'Karinna' });
    await until(() => ps[0].last.room.seats.length === 5);
    ps[0].s.emit('addBot');
    await until(() => ps[0].last.room.seats.length === 6);
    ps[0].s.emit('addBot');
    await until(() => ps[0].oops.length >= 2);
    assert.match(ps[0].oops[1], /6 seats/);
    ps[4].s.emit('join', { code, playerId: ps[4].pid, name: 'Extra' });
    await until(() => ps[4].oops.length);
    assert.match(ps[4].oops[0], /full/);
    assert.deepEqual(new Set(ps[0].last.room.seats.map(s => s.color)).size, 6, 'six distinct colors');
    ps[0].s.emit('start');
    await until(() => ps[0].last.game);
    assert.equal(ps[0].last.game.layout, 'big', '6 seats play the big island');
    assert.equal(ps[0].last.game.board.hexes.length, 30);
    ps[5].s.emit('join', { code, playerId: ps[5].pid, name: 'Late' });
    await until(() => ps[5].oops.length);
    assert.match(ps[5].oops[0], /already started/);
    // views hide other hands
    const v = ps[1].last.game;
    assert.equal(v.me.seat, 1);
    assert.ok(v.players.every(p => p.hand === undefined));
    ps.forEach(p => p.s.disconnect());
  } finally { srv.close(); }
});

test('lobby: 4 seats still play the classic island, and geo.json serves both islands', async () => {
  const { srv, url } = await boot();
  try {
    const p = phone(url, 'classic4-abcdefgh', 'Mike');
    await until(() => p.s.connected);
    p.s.emit('create', { playerId: p.pid, name: 'Mike' });
    await until(() => p.last);
    for (let i = 0; i < 3; i++) p.s.emit('addBot');
    await until(() => p.last.room.seats.length === 4);
    p.s.emit('start');
    await until(() => p.last.game);
    assert.equal(p.last.game.layout, 'classic');
    assert.equal(p.last.game.board.hexes.length, 19);
    assert.equal(p.last.game.paired, false);
    assert.deepEqual(p.last.room.seats.map(s => s.colorName), ['Red', 'Blue', 'Yellow', 'Purple'], 'classic seats keep the classic colors');
    const a = await (await fetch(url + '/geo.json')).json();
    const b = await (await fetch(url + '/geo.json?layout=big')).json();
    assert.equal(a.hexes.length, 19); assert.equal(a.vertices.length, 54); assert.equal(a.edges.length, 72);
    assert.equal(b.hexes.length, 30); assert.equal(b.vertices.length, 80); assert.equal(b.edges.length, 109);
    p.s.disconnect();
  } finally { srv.close(); }
});

test('player trade over sockets: human offers, bots answer, human confirms; illegal moves get an error not a crash', async () => {
  const { srv, url } = await boot();
  try {
    const p = phone(url, 'tradetest-abcdef', 'Mike');
    await until(() => p.s.connected);
    p.s.emit('create', { playerId: p.pid, name: 'Mike' });
    await until(() => p.last);
    const code = p.last.room.code;
    p.s.emit('addBot'); p.s.emit('addBot');
    await until(() => p.last.room.seats.length === 3);
    p.s.emit('start');
    const room = srv.rooms.get(code);
    await until(() => room.game);
    // jump straight into seat 0's main step with cards to trade
    const g = room.game;
    g.phase = 'main'; g.setup = null; g.step = 'main'; g.current = 0; g.turnNo = 1;
    g.players[0].hand = { wood: 0, brick: 0, sheep: 0, wheat: 3, ore: 0 }; g.bank.wheat -= 3;
    g.players[1].hand = { wood: 2, brick: 0, sheep: 0, wheat: 0, ore: 0 }; g.bank.wood -= 2;
    g.players[2].hand = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
    p.s.emit('act', { type: 'buildCity', vertex: 0 });
    await until(() => p.oops.length);
    assert.match(p.oops[0], /city costs/);
    p.s.emit('act', { type: 'offerTrade', give: { wheat: 1 }, want: { wood: 1 } });
    await until(() => g.trade && Object.keys(g.trade.responses).length === 2, 5000, 'bot responses');
    assert.equal(g.trade.responses[2], 'cantAfford', 'player without wood is auto-declined');
    if (g.trade.responses[1] === 'accept') {
      p.s.emit('act', { type: 'confirmTrade', with: 1 });
      await until(() => !g.trade);
      assert.equal(g.players[0].hand.wood, 1); assert.equal(g.players[1].hand.wheat, 1);
    }
    p.s.emit('act', { type: 'endTurn' });
    await until(() => g.current !== 0 || g.phase === 'over');
    p.s.disconnect();
  } finally { srv.close(); }
});

test('host can let a bot cover a dropped phone, and the phone takes its seat back on return', async () => {
  const { srv, url } = await boot();
  try {
    const a = phone(url, 'covertest-host1', 'Mike'), b = phone(url, 'covertest-kid01', 'Kid');
    await until(() => a.s.connected && b.s.connected);
    a.s.emit('create', { playerId: a.pid, name: 'Mike' });
    await until(() => a.last);
    const code = a.last.room.code;
    b.s.emit('join', { code, playerId: b.pid, name: 'Kid' });
    await until(() => a.last.room.seats.length === 2);
    a.s.emit('addBot');
    await until(() => a.last.room.seats.length === 3);
    a.s.emit('start');
    const room = srv.rooms.get(code);
    await until(() => room.game);
    b.s.disconnect();
    await until(() => !room.seats[1].connected);
    a.s.emit('botCover', { seat: 1 });
    await until(() => room.seats[1].auto);
    // host places their setup pieces; the covering bot then places seat 1's
    const g = room.game;
    a.s.emit('act', { type: 'setupSettlement', vertex: E.legalSettlements(g, 0, true)[0] });
    await until(() => g.step === 'setupRoad');
    a.s.emit('act', { type: 'setupRoad', edge: E.legalRoads(g, 0, g.setup.lastVertex)[0] });
    await until(() => g.current === 2 || (g.setup && g.setup.idx >= 2), 5000, 'bot covered seat 1');
    assert.ok(Object.values(g.buildings).some(x => x.owner === 1));
    const b2 = phone(url, b.pid, 'Kid');
    await until(() => b2.s.connected);
    b2.s.emit('hello', { code, playerId: b.pid });
    await until(() => b2.last && b2.last.game);
    assert.equal(room.seats[1].auto, false); assert.equal(room.seats[1].connected, true);
    a.s.disconnect(); b2.s.disconnect();
  } finally { srv.close(); }
});

test('full games over sockets with a mid-game phone refresh (2 phones + 2 bots, 3 phones + 1 bot)', async () => {
  for (const [humans, bots] of [[2, 2], [3, 1], [2, 1]]) {
    const r = await playGame({ humans, bots });
    assert.ok(r.refreshOk, 'refreshed phone got its seat and hand back');
    assert.equal(r.botErrors, 0);
    assert.ok(Math.max(...r.vp) >= 10);
  }
});
