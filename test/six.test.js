'use strict';
// 5-6 players: the big island (official 5-6 extension counts) and the paired "partner turn" rule.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/engine');
const { GEO6 } = require('../lib/board');
const { playOne, invariants } = require('../scripts/sim');

const players = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i, color: i }));
const throwsRule = (fn, re) => assert.throws(fn, (e) => e instanceof E.RuleError && (!re || re.test(e.message)));
const sharedVertex = (e1, e2) => GEO6.edges[e1].v.find(v => GEO6.edges[e2].v.includes(v));
function mainGame(n, seed = 1) {
  const s = E.newGame(players(n), seed);
  s.phase = 'main'; s.setup = null; s.step = 'main'; s.current = 0; s.turnNo = 1; s.dice = [3, 4];
  return s;
}
function give(s, seat, bundle) { for (const [r, n] of Object.entries(bundle)) { s.players[seat].hand[r] += n; s.bank[r] -= n; } }

test('big island geometry: 30 tiles in rows 3-4-5-6-5-4-3, 80 corners, 109 edges, 38 coast edges in a loop', () => {
  assert.equal(GEO6.hexes.length, 30); assert.equal(GEO6.vertices.length, 80); assert.equal(GEO6.edges.length, 109);
  const rows = {}; for (const h of GEO6.hexes) rows[h.y] = (rows[h.y] || 0) + 1;
  assert.deepEqual(Object.keys(rows).map(Number).sort((a, b) => a - b).map(y => rows[y]), [3, 4, 5, 6, 5, 4, 3]);
  assert.equal(GEO6.coastal.length, 38);
  for (let i = 0; i < 38; i++) assert.ok(sharedVertex(GEO6.coastal[i], GEO6.coastal[(i + 1) % 38]) !== undefined, 'coast is a loop');
  for (const e of GEO6.coastal) assert.equal(GEO6.edges[e].hexes.length, 1);
});

test('layout: 3-4 players keep the classic island and turns; 5-6 get the big island and partner turns', () => {
  for (const n of [2, 3, 4]) { const s = E.newGame(players(n), 5); assert.equal(s.layout, 'classic'); assert.equal(s.paired, false); assert.equal(s.board.hexes.length, 19); assert.equal(s.devDeck.length, 25); assert.equal(s.bank.wood, 19); }
  for (const n of [5, 6]) { const s = E.newGame(players(n), 5); assert.equal(s.layout, 'big'); assert.equal(s.paired, true); assert.equal(s.board.hexes.length, 30); }
  assert.throws(() => E.newGame(players(7), 1));
});

test('big board over 500 seeds: 5-6 extension mix, 28 tokens, fair numbers, 2 deserts apart, 11 harbors, 24-card bank, 34 dev cards', () => {
  const R = E.RULES.big;
  const wantNums = R.numbers.slice().sort((a, b) => a - b);
  const seen = new Set();
  for (let seed = 1; seed <= 500; seed++) {
    const s = E.newGame(players(seed % 2 ? 5 : 6), seed);
    const H = s.board.hexes;
    const count = {}; for (const h of H) count[h.res] = (count[h.res] || 0) + 1;
    assert.deepEqual(count, { wood: 6, sheep: 6, wheat: 6, brick: 5, ore: 5, desert: 2 });
    assert.deepEqual(H.filter(h => h.num).map(h => h.num).sort((a, b) => a - b), wantNums);
    H.forEach((h, i) => {
      if (h.res === 'desert') assert.equal(h.num, null);
      for (const j of GEO6.hexes[i].adj) {
        const o = H[j];
        if ([6, 8].includes(h.num)) assert.ok(![6, 8].includes(o.num), `6/8 touch, seed ${seed}`);
        if (h.num) assert.notEqual(h.num, o.num, `same number touches, seed ${seed}`);
        assert.ok(!(h.res === 'desert' && o.res === 'desert'), `deserts touch, seed ${seed}`);
        if (h.res === o.res) assert.ok(!GEO6.hexes[i].adj.some(k => k !== j && H[k].res === h.res && GEO6.hexes[j].adj.includes(k)), `three ${h.res} in a clump, seed ${seed}`);
      }
    });
    assert.equal(H[s.robber].res, 'desert', 'bandit starts on a desert');
    assert.equal(s.board.ports.length, 11);
    assert.deepEqual(s.board.ports.map(p => p.type).sort(), ['any', 'any', 'any', 'any', 'any', 'brick', 'ore', 'sheep', 'sheep', 'wheat', 'wood']);
    assert.equal(new Set(s.board.ports.flatMap(p => p.v)).size, 22, 'harbors never share a corner');
    for (const p of s.board.ports) assert.equal(GEO6.edges[p.edge].hexes.length, 1, 'harbors sit on the coast');
    for (const r of E.RES) assert.equal(s.bank[r], 24);
    const dev = {}; for (const d of s.devDeck) dev[d] = (dev[d] || 0) + 1;
    assert.deepEqual(dev, { knight: 20, vp: 5, roadBuilding: 3, yearOfPlenty: 3, monopoly: 3 });
    seen.add(H.map(h => h.res + h.num).join());
  }
  assert.ok(seen.size > 490, 'boards vary with the seed');
  assert.deepEqual(E.newGame(players(6), 42).board, E.newGame(players(6), 42).board, 'same seed, same island');
});

test('setup on the big island: 6-player snake order, second settlement pays out', () => {
  const s = E.newGame(players(6), 3);
  assert.deepEqual(s.setup.order, [0, 1, 2, 3, 4, 5, 5, 4, 3, 2, 1, 0]);
  while (s.phase === 'setup') {
    const seat = s.current;
    const v = E.legalSettlements(s, seat, true)[0];
    E.apply(s, seat, { type: 'setupSettlement', vertex: v });
    E.apply(s, seat, { type: 'setupRoad', edge: E.legalRoads(s, seat, v)[0] });
  }
  assert.equal(s.phase, 'main'); assert.equal(s.current, 0); assert.equal(s.step, 'roll');
  assert.equal(Object.keys(s.buildings).length, 12);
});

for (const n of [5, 6]) {
  test(`partner turn (${n} players): the player 3 seats along builds and bank-trades, no roll, no player trades`, () => {
    const s = mainGame(n);
    E.apply(s, 0, { type: 'endTurn' });
    assert.deepEqual(s.pair, { seat: 3, of: 0 });
    assert.equal(s.current, 3); assert.equal(s.step, 'main'); assert.equal(s.turnNo, 1, 'still the same turn');
    assert.deepEqual(E.waitingOn(s), [3]);
    assert.ok(s.events.some(e => e.k === 'turn' && e.seat === 3 && e.partner));
    throwsRule(() => E.apply(s, 3, { type: 'roll' }), /right now/);
    give(s, 3, { wood: 4, brick: 1 });
    throwsRule(() => E.apply(s, 3, { type: 'offerTrade', give: { wood: 1 }, want: { ore: 1 } }), /bank/);
    E.apply(s, 3, { type: 'bankTrade', give: 'wood', get: 'ore' });
    assert.equal(s.players[3].hand.ore, 1);
    throwsRule(() => E.apply(s, 0, { type: 'endTurn' }), /turn/);
    const view = E.viewFor(s, 3);
    assert.deepEqual(view.pair, { seat: 3, of: 0 }); assert.equal(view.layout, 'big');
    E.apply(s, 3, { type: 'endTurn' });
    assert.equal(s.pair, null); assert.equal(s.current, 1, 'play passes to the left of the player who rolled');
    assert.equal(s.step, 'roll'); assert.equal(s.turnNo, 2);
    // seat 1's partner is seat 4, and the last seat's partner wraps around
    E.apply(s, 1, { type: 'roll', }, { dice: [2, 3] });
    E.apply(s, 1, { type: 'endTurn' });
    assert.deepEqual(s.pair, { seat: 4 % n, of: 1 });
    const s2 = mainGame(n); s2.current = n - 1;
    E.apply(s2, n - 1, { type: 'endTurn' });
    assert.equal(s2.pair.seat, (n - 1 + 3) % n);
    E.apply(s2, s2.current, { type: 'endTurn' });
    assert.equal(s2.current, 0);
  });
}

test('partner turn: one development card (a Knight moves the bandit and steals), cards bought now wait a turn, and a partner can win', () => {
  const s = mainGame(6);
  s.players[3].dev.push({ type: 'knight', turn: 0 }, { type: 'monopoly', turn: 0 });
  E.apply(s, 0, { type: 'endTurn' });
  const target = s.board.hexes.findIndex((h, i) => i !== s.robber && h.res !== 'desert');
  const v = GEO6.hexes[target].vertices[0];
  s.buildings[v] = { owner: 1, type: 'settlement' };
  give(s, 1, { ore: 2 });
  E.apply(s, 3, { type: 'playKnight' });
  assert.equal(s.step, 'robber');
  E.apply(s, 3, { type: 'moveRobber', hex: target, victim: 1 });
  assert.equal(s.robber, target); assert.equal(s.step, 'main'); assert.deepEqual(s.pair, { seat: 3, of: 0 });
  assert.equal(E.handCount(s.players[3].hand), 1, 'stole one card');
  throwsRule(() => E.apply(s, 3, { type: 'playMonopoly', res: 'ore' }), /No Monopoly/);
  give(s, 3, { sheep: 1, wheat: 1, ore: 1 });
  E.apply(s, 3, { type: 'buyDev' });
  assert.ok(!E.viewFor(s, 3).legal.playable.length, 'no more cards this turn');
  // a partner reaching 10 wins on the spot
  const s2 = mainGame(6);
  E.apply(s2, 0, { type: 'endTurn' });
  const spots = []; for (let i = 0; i < GEO6.vertices.length && spots.length < 4; i++) if (E.canSettle(s2, 3, i, true)) { s2.buildings[i] = { owner: 3, type: 'city' }; spots.push(i); }
  s2.players[3].dev.push({ type: 'vp', turn: 0 });
  const free = E.legalSettlements(s2, 3, true)[0];
  const e = GEO6.vertices[free].edges[0]; s2.roads[e] = 3;
  give(s2, 3, { wood: 1, brick: 1, sheep: 1, wheat: 1 });
  E.apply(s2, 3, { type: 'buildSettlement', vertex: free });
  assert.equal(s2.phase, 'over'); assert.equal(s2.winner, 3);
});

test('big island: the bandit can sit on any of the 30 tiles and fully blocks that tile', () => {
  const s = mainGame(5);
  s.step = 'robber'; s.pending = { after: 'main' };
  E.apply(s, 0, { type: 'moveRobber', hex: 29 });
  assert.equal(s.robber, 29);
  throwsRule(() => E.apply(Object.assign(mainGame(5), { step: 'robber', pending: { after: 'main' } }), 0, { type: 'moveRobber', hex: 30 }), /tile/);
  for (const blocked of [false, true]) {
    const g = mainGame(6, 11);
    const hi = g.board.hexes.findIndex(h => h.num === 5);
    const v = GEO6.hexes[hi].vertices[0];
    g.buildings[v] = { owner: 2, type: 'city' };
    g.robber = blocked ? hi : g.board.hexes.findIndex(h => h.res === 'desert');
    g.step = 'roll';
    E.apply(g, 0, { type: 'roll' }, { dice: [2, 3] });
    const want = {};
    GEO6.vertices[v].hexes.forEach(h => { if (g.board.hexes[h].num === 5 && h !== g.robber) want[g.board.hexes[h].res] = (want[g.board.hexes[h].res] || 0) + 2; });
    for (const r of E.RES) assert.equal(g.players[2].hand[r], want[r] || 0, (blocked ? 'blocked ' : 'open ') + r);
  }
});

test('largest army and longest road work on the big island', () => {
  const s = mainGame(6);
  s.players[0].dev.push({ type: 'knight', turn: 0 }, { type: 'knight', turn: 0 }, { type: 'knight', turn: 0 });
  for (let k = 0; k < 3; k++) {
    s.turnNo++; s.current = 0; s.step = 'main'; s.pair = null;
    E.apply(s, 0, { type: 'playKnight' });
    const h = s.board.hexes.findIndex((_, i) => i !== s.robber);
    E.apply(s, 0, { type: 'moveRobber', hex: h, victim: E.robberVictims(s, 0, h)[0] });
  }
  assert.equal(s.largestArmy.owner, 0);
  const path = GEO6.coastal.slice(0, 6);
  for (const e of path) s.roads[e] = 4;
  E.updateLongestRoad(s);
  assert.equal(s.longestRoad.owner, 4); assert.ok(s.longestRoad.len >= 5);
});

test('bots finish 5- and 6-player games with every rule checked after each move', () => {
  let done = 0;
  for (let g = 1; g <= 60; g++) {
    const { s } = playOne(g * 104729, g % 2 ? 5 : 6);
    invariants(s);
    if (s.phase === 'over') done++;
  }
  assert.equal(done, 60);
});
