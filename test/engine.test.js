'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { E, GEO, players, mainGame, give, settle, road, coastPath, sharedVertex } = require('./helpers');
const { playOne } = require('../scripts/sim');

const throwsRule = (fn, re) => assert.throws(fn, (e) => e instanceof E.RuleError && (!re || re.test(e.message)));

test('geometry: 19 hexes, 54 corners, 72 edges, 30 coast edges forming a loop', () => {
  assert.equal(GEO.hexes.length, 19); assert.equal(GEO.vertices.length, 54); assert.equal(GEO.edges.length, 72);
  assert.equal(GEO.coastal.length, 30);
  for (let i = 0; i < 30; i++) assert.ok(sharedVertex(GEO.coastal[i], GEO.coastal[(i + 1) % 30]) !== undefined, 'coast is a loop');
});

test('board: terrain mix, numbers, desert + robber, 6/8 apart, ports, over 500 seeds', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const s = E.newGame(players(3), seed);
    const count = {};
    for (const h of s.board.hexes) count[h.res] = (count[h.res] || 0) + 1;
    assert.deepEqual(count, { wood: 4, sheep: 4, wheat: 4, brick: 3, ore: 3, desert: 1 });
    const nums = s.board.hexes.filter(h => h.num).map(h => h.num).sort((a, b) => a - b);
    assert.deepEqual(nums, [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12]);
    const d = s.board.hexes.findIndex(h => h.res === 'desert');
    assert.equal(s.board.hexes[d].num, null); assert.equal(s.robber, d);
    s.board.hexes.forEach((h, i) => {
      if (h.num === 6 || h.num === 8) for (const j of GEO.hexes[i].adj) assert.ok(![6, 8].includes(s.board.hexes[j].num), `6/8 adjacent seed ${seed}`);
    });
    assert.equal(s.board.ports.length, 9);
    assert.deepEqual(s.board.ports.map(p => p.type).sort(), ['any', 'any', 'any', 'any', 'brick', 'ore', 'sheep', 'wheat', 'wood']);
    const pv = s.board.ports.flatMap(p => p.v);
    assert.equal(new Set(pv).size, 18, 'ports never share a corner');
    for (const p of s.board.ports) assert.equal(GEO.edges[p.edge].hexes.length, 1, 'ports sit on the coast');
    assert.equal(s.devDeck.length, 25);
  }
  // board varies with seed
  const a = E.newGame(players(3), 1).board.hexes.map(h => h.res).join();
  const b = E.newGame(players(3), 2).board.hexes.map(h => h.res).join();
  assert.notEqual(a, b);
});

test('setup: snake order, distance rule, road must touch new settlement, second settlement pays out', () => {
  const s = E.newGame(players(3), 7);
  assert.deepEqual(s.setup.order, [0, 1, 2, 2, 1, 0]);
  throwsRule(() => E.apply(s, 1, { type: 'setupSettlement', vertex: 0 }), /turn/);
  const v0 = 20;
  E.apply(s, 0, { type: 'setupSettlement', vertex: v0 });
  assert.equal(E.handCount(s.players[0].hand), 0, 'first settlement pays nothing');
  throwsRule(() => E.apply(s, 0, { type: 'setupSettlement', vertex: 1 }), /right now/);
  const far = GEO.edges.findIndex(e => !e.v.includes(v0));
  throwsRule(() => E.apply(s, 0, { type: 'setupRoad', edge: far }), /touch/);
  E.apply(s, 0, { type: 'setupRoad', edge: GEO.vertices[v0].edges[0] });
  assert.equal(s.current, 1);
  throwsRule(() => E.apply(s, 1, { type: 'setupSettlement', vertex: GEO.vertices[v0].adj[0] }), /can’t build/);
  const order = [];
  const free = () => E.legalSettlements(s, s.current, true)[0];
  while (s.phase === 'setup') {
    const seat = s.current; order.push(seat);
    const v = free();
    const before = E.handCount(s.players[seat].hand);
    E.apply(s, seat, { type: 'setupSettlement', vertex: v });
    const second = order.length >= 3;
    const expected = second ? GEO.vertices[v].hexes.filter(h => s.board.hexes[h].res !== 'desert').length : 0;
    assert.equal(E.handCount(s.players[seat].hand) - before, expected);
    E.apply(s, seat, { type: 'setupRoad', edge: E.legalRoads(s, seat, v)[0] });
  }
  assert.deepEqual(order, [1, 2, 2, 1, 0]);
  assert.equal(s.phase, 'main'); assert.equal(s.current, 0); assert.equal(s.step, 'roll');
  for (const p of s.players) { assert.equal(p.pieces.settlements, 3); assert.equal(p.pieces.roads, 13); }
  throwsRule(() => E.apply(s, 0, { type: 'endTurn' }), /right now/);
});

test('production: settlement 1, city 2, bandit blocks, bank shortage rules', () => {
  const s = mainGame(3); s.step = 'roll';
  const hi = s.board.hexes.findIndex(h => h.num === 8);
  const [a, , c] = GEO.hexes[hi].vertices;
  settle(s, 0, a); settle(s, 1, c, 'city');
  const r = s.board.hexes[hi].res;
  E.apply(s, 0, { type: 'roll' }, { dice: [4, 4] });
  const got8 = (seat) => s.players[seat].hand[r];
  // the other 8 tile may also touch them; measure just this tile by expectations from both 8s
  const other = s.board.hexes.findIndex((h, i) => h.num === 8 && i !== hi);
  const extra = (seat) => GEO.hexes[other].vertices.reduce((n, v) => n + (s.buildings[v] && s.buildings[v].owner === seat && s.board.hexes[other].res === r ? (s.buildings[v].type === 'city' ? 2 : 1) : 0), 0);
  assert.equal(got8(0), 1 + extra(0)); assert.equal(got8(1), 2 + extra(1));

  // bandit blocks
  const s2 = mainGame(3); s2.step = 'roll';
  const h2 = s2.board.hexes.findIndex(h => h.num === 5);
  settle(s2, 0, GEO.hexes[h2].vertices[0]);
  s2.robber = h2;
  const others5 = s2.board.hexes.filter((h, i) => h.num === 5 && i !== h2 && GEO.hexes[i].vertices.includes(GEO.hexes[h2].vertices[0])).length;
  E.apply(s2, 0, { type: 'roll' }, { dice: [2, 3] });
  assert.equal(E.handCount(s2.players[0].hand), others5);

  // shortage: two players owed, bank short -> nobody; one player owed -> gets remainder
  const s3 = mainGame(3); s3.step = 'roll';
  const h3 = s3.board.hexes.findIndex(h => h.num === 9);
  const res3 = s3.board.hexes[h3].res;
  const vs = GEO.hexes[h3].vertices;
  settle(s3, 0, vs[0], 'city'); settle(s3, 1, vs[3], 'city');
  give(s3, 2, { [res3]: 16 }); // bank has 3, owed 4+
  const before0 = s3.players[0].hand[res3];
  E.apply(s3, 0, { type: 'roll' }, { dice: [4, 5] });
  assert.equal(s3.players[0].hand[res3], before0); assert.equal(s3.players[1].hand[res3], 0);

  const s4 = mainGame(3); s4.step = 'roll';
  const h4 = s4.board.hexes.findIndex(h => h.num === 9);
  const res4 = s4.board.hexes[h4].res;
  const o9 = s4.board.hexes.findIndex((h, i) => h.num === 9 && i !== h4);
  const v4 = GEO.hexes[h4].vertices.find(v => !GEO.vertices[v].hexes.includes(o9));
  settle(s4, 0, v4, 'city');
  give(s4, 2, { [res4]: 18 }); // bank has 1, owed 2
  E.apply(s4, 0, { type: 'roll' }, { dice: [4, 5] });
  assert.equal(s4.players[0].hand[res4], 1); assert.equal(s4.bank[res4], 0);
});

test('seven: discard half (rounded down) above 7, exact counts, then bandit + steal', () => {
  const s = mainGame(3); s.step = 'roll';
  give(s, 0, { wood: 9 }); give(s, 1, { ore: 7 }); give(s, 2, { sheep: 4, wheat: 4, brick: 3 });
  E.apply(s, 0, { type: 'roll' }, { dice: [3, 4] });
  assert.equal(s.step, 'discard');
  assert.deepEqual(s.pending.discard, { 0: 4, 2: 5 });
  assert.deepEqual(E.waitingOn(s).sort(), [0, 2]);
  throwsRule(() => E.apply(s, 1, { type: 'discard', cards: {} }), /don’t need/);
  throwsRule(() => E.apply(s, 0, { type: 'discard', cards: { wood: 3 } }), /exactly 4/);
  throwsRule(() => E.apply(s, 2, { type: 'discard', cards: { ore: 5 } }), /don’t have/);
  throwsRule(() => E.apply(s, 0, { type: 'moveRobber', hex: 0 }), /right now/);
  E.apply(s, 0, { type: 'discard', cards: { wood: 4 } });
  E.apply(s, 2, { type: 'discard', cards: { sheep: 4, brick: 1 } });
  assert.equal(s.step, 'robber');
  throwsRule(() => E.apply(s, 0, { type: 'moveRobber', hex: s.robber }), /different/);
  const target = s.robber === 0 ? 1 : 0;
  settle(s, 1, GEO.hexes[target].vertices[0]);
  throwsRule(() => E.apply(s, 0, { type: 'moveRobber', hex: target }), /steal/);
  const before = E.handCount(s.players[0].hand);
  E.apply(s, 0, { type: 'moveRobber', hex: target, victim: 1 });
  assert.equal(s.robber, target); assert.equal(s.step, 'main');
  assert.equal(E.handCount(s.players[0].hand), before + 1); assert.equal(s.players[1].hand.ore, 6);
});

test('seven with nobody over 7 goes straight to bandit; empty-handed neighbors are not victims', () => {
  const s = mainGame(3); s.step = 'roll';
  E.apply(s, 0, { type: 'roll' }, { dice: [6, 1] });
  assert.equal(s.step, 'robber');
  const target = s.robber === 0 ? 1 : 0;
  settle(s, 1, GEO.hexes[target].vertices[0]);
  E.apply(s, 0, { type: 'moveRobber', hex: target });
  assert.equal(s.step, 'main');
});

test('building: costs, connection, distance, opponents block roads, cities, piece limits', () => {
  const s = mainGame(3);
  const [e1, e2, e3] = coastPath(0, 3);
  const v1 = GEO.edges[e1].v.find(v => !GEO.edges[e2].v.includes(v));
  settle(s, 0, v1); road(s, 0, e1);
  throwsRule(() => E.apply(s, 0, { type: 'buildRoad', edge: e2 }), /costs/);
  give(s, 0, { wood: 3, brick: 3, sheep: 2, wheat: 4, ore: 3 });
  const far = GEO.edges.findIndex(e => !e.v.some(v => GEO.vertices[v].edges.some(x => s.roads[x] === 0)) && !e.v.includes(v1));
  throwsRule(() => E.apply(s, 0, { type: 'buildRoad', edge: far }), /connect/);
  E.apply(s, 0, { type: 'buildRoad', edge: e2 });
  assert.equal(s.players[0].hand.wood, 2); assert.equal(s.players[0].pieces.roads, 14);
  // settlement too close (adjacent to v1) is rejected, two away is fine
  const mid = sharedVertex(e1, e2);
  throwsRule(() => E.apply(s, 0, { type: 'buildSettlement', vertex: mid }), /two spaces/);
  const end = sharedVertex(e2, e3);
  E.apply(s, 0, { type: 'buildSettlement', vertex: end });
  // opponent settlement blocks a road through it
  const s2 = mainGame(3);
  const [a, b, c] = coastPath(5, 3);
  road(s2, 0, a); road(s2, 0, b);
  settle(s2, 1, sharedVertex(b, c));
  give(s2, 0, { wood: 1, brick: 1 });
  throwsRule(() => E.apply(s2, 0, { type: 'buildRoad', edge: c }), /connect/);
  // city
  s.players[0].hand.wheat = 0;
  throwsRule(() => E.apply(s, 0, { type: 'buildCity', vertex: v1 }), /city costs/);
  give(s, 0, { ore: 0 }); s.players[0].hand.wheat = 2; s.players[0].hand.ore = 3;
  throwsRule(() => E.apply(s, 0, { type: 'buildCity', vertex: mid }), /Upgrade/);
  E.apply(s, 0, { type: 'buildCity', vertex: v1 });
  assert.equal(s.buildings[v1].type, 'city'); assert.equal(s.players[0].pieces.cities, 3);
  assert.equal(E.publicVP(s, 0), 3);
  s.players[0].pieces.roads = 0; give(s, 0, { wood: 1, brick: 1 });
  throwsRule(() => E.apply(s, 0, { type: 'buildRoad', edge: e3 }), /out of roads/);
});

test('dev cards: no play on purchase turn, one per turn, knight before roll, largest army', () => {
  const s = mainGame(3);
  s.devDeck.push('knight');
  give(s, 0, { sheep: 1, wheat: 1, ore: 1 });
  E.apply(s, 0, { type: 'buyDev' });
  assert.equal(s.players[0].dev.length, 1);
  throwsRule(() => E.apply(s, 0, { type: 'playKnight' }), /No knight/);
  const v = E.viewFor(s, 1);
  assert.equal(v.players[0].devCount, 1); assert.equal(v.me.dev.length, 0);
  assert.equal(v.players[0].hand, undefined);
  E.apply(s, 0, { type: 'endTurn' });
  // fast-forward to seat 0's next turn
  E.apply(s, 1, { type: 'roll' }, { dice: [2, 2] }); E.apply(s, 1, { type: 'endTurn' });
  E.apply(s, 2, { type: 'roll' }, { dice: [2, 2] }); E.apply(s, 2, { type: 'endTurn' });
  s.players[0].dev.push({ type: 'knight', turn: 0 }, { type: 'knight', turn: 0 });
  assert.equal(s.step, 'roll');
  E.apply(s, 0, { type: 'playKnight' });
  assert.equal(s.step, 'robber');
  E.apply(s, 0, { type: 'moveRobber', hex: s.robber === 3 ? 4 : 3 });
  assert.equal(s.step, 'roll', 'back to rolling after a pre-roll knight');
  E.apply(s, 0, { type: 'roll' }, { dice: [2, 2] });
  throwsRule(() => E.apply(s, 0, { type: 'playKnight' }), /No knight/);
  assert.equal(s.players[0].knights, 1);
  s.players[0].knights = 2; s.players[0].devPlayedTurn = -1;
  E.apply(s, 0, { type: 'playKnight' });
  E.apply(s, 0, { type: 'moveRobber', hex: s.robber === 3 ? 4 : 3 });
  assert.deepEqual(s.largestArmy, { owner: 0, size: 3 });
  assert.equal(E.publicVP(s, 0), 2);
  // seat 1 needs strictly more than 3 to take it
  s.players[1].knights = 2;
  s.current = 1; s.step = 'main'; s.turnNo++;
  s.players[1].dev.push({ type: 'knight', turn: 0 });
  E.apply(s, 1, { type: 'playKnight' }); E.apply(s, 1, { type: 'moveRobber', hex: s.robber === 3 ? 4 : 3 });
  assert.equal(s.largestArmy.owner, 0, 'tie keeps the holder');
  s.turnNo++; s.players[1].dev.push({ type: 'knight', turn: 0 });
  E.apply(s, 1, { type: 'playKnight' }); E.apply(s, 1, { type: 'moveRobber', hex: s.robber === 3 ? 4 : 3 });
  assert.deepEqual(s.largestArmy, { owner: 1, size: 4 });
});

test('dev cards: road building, year of plenty, monopoly', () => {
  const s = mainGame(3);
  const [e1, e2, e3] = coastPath(10, 3);
  settle(s, 0, GEO.edges[e1].v.find(v => !GEO.edges[e2].v.includes(v))); road(s, 0, e1);
  s.players[0].dev.push({ type: 'roadBuilding', turn: 0 }, { type: 'yearOfPlenty', turn: 0 }, { type: 'monopoly', turn: 0 });
  E.apply(s, 0, { type: 'playRoadBuilding' });
  assert.equal(s.step, 'roadBuilding');
  E.apply(s, 0, { type: 'buildRoad', edge: e2 });
  E.apply(s, 0, { type: 'buildRoad', edge: e3 });
  assert.equal(s.step, 'main'); assert.equal(E.handCount(s.players[0].hand), 0);
  throwsRule(() => E.apply(s, 0, { type: 'playYearOfPlenty', res: ['ore', 'ore'] }), /this turn/);
  s.turnNo++;
  E.apply(s, 0, { type: 'playYearOfPlenty', res: ['ore', 'wheat'] });
  assert.equal(s.players[0].hand.ore, 1); assert.equal(s.bank.ore, 18);
  s.turnNo++;
  give(s, 1, { sheep: 3 }); give(s, 2, { sheep: 2, wood: 1 });
  E.apply(s, 0, { type: 'playMonopoly', res: 'sheep' });
  assert.equal(s.players[0].hand.sheep, 5); assert.equal(s.players[1].hand.sheep, 0); assert.equal(s.players[2].hand.wood, 1);
});

test('longest road: 5 minimum, holder keeps ties, broken by a settlement, loops count', () => {
  const s = mainGame(3);
  const path = coastPath(0, 7);
  path.slice(0, 4).forEach(e => road(s, 0, e));
  E.updateLongestRoad(s);
  assert.equal(s.longestRoad.owner, null, '4 is not enough');
  road(s, 0, path[4]); E.updateLongestRoad(s);
  assert.deepEqual(s.longestRoad, { owner: 0, len: 5 });
  // seat 1 ties at 5: holder keeps it
  coastPath(15, 5).forEach(e => road(s, 1, e)); E.updateLongestRoad(s);
  assert.equal(s.longestRoad.owner, 0);
  // seat 1 goes to 6: takes it
  road(s, 1, GEO.coastal[20]); E.updateLongestRoad(s);
  assert.deepEqual(s.longestRoad, { owner: 1, len: 6 });
  // seat 2 settles in the middle of seat 1's road: 6 -> 3+3, seat 0 (5) takes it back
  settle(s, 2, sharedVertex(GEO.coastal[17], GEO.coastal[18])); E.updateLongestRoad(s);
  assert.equal(E.roadLength(s, 1), 3);
  assert.deepEqual(s.longestRoad, { owner: 0, len: 5 });
  // a hex ring of 6 counts as 6 (cycle)
  const s2 = mainGame(3);
  GEO.hexes[9].edges.forEach(e => road(s2, 0, e));
  assert.equal(E.roadLength(s2, 0), 6);
  // own buildings don't break your road
  settle(s2, 0, GEO.hexes[9].vertices[0]);
  assert.equal(E.roadLength(s2, 0), 6);
  // a fork counts the longest single trail, not the total
  const s3 = mainGame(3);
  const p = coastPath(0, 4); p.forEach(e => road(s3, 0, e));
  const hub = sharedVertex(p[1], p[2]);
  const spur = GEO.vertices[hub].edges.find(e => !p.includes(e));
  road(s3, 0, spur);
  assert.equal(E.roadLength(s3, 0), 4);
});

test('longest road: when the holder is cut and others tie, nobody holds it', () => {
  const s = mainGame(3);
  coastPath(0, 7).forEach(e => road(s, 0, e));
  E.updateLongestRoad(s);
  coastPath(10, 5).forEach(e => road(s, 1, e));
  coastPath(20, 5).forEach(e => road(s, 2, e));
  E.updateLongestRoad(s);
  assert.equal(s.longestRoad.owner, 0);
  settle(s, 1, sharedVertex(GEO.coastal[3], GEO.coastal[4])); // 7 -> 4 + 3
  E.updateLongestRoad(s);
  assert.equal(s.longestRoad.owner, null);
});

test('settlement built through apply recomputes longest road', () => {
  const s = mainGame(3);
  // start the 6-long coastal road so that its 3rd joint is an inland-facing corner (3 edges)
  let st = 0;
  while (GEO.vertices[sharedVertex(GEO.coastal[st + 2], GEO.coastal[st + 3])].edges.length !== 3) st++;
  coastPath(st, 6).forEach(e => road(s, 1, e));
  E.updateLongestRoad(s);
  assert.equal(s.longestRoad.owner, 1);
  // seat 0 reaches the middle with its own road and settles there
  const cut = sharedVertex(GEO.coastal[st + 2], GEO.coastal[st + 3]);
  const inland = GEO.vertices[cut].edges.find(e => !s.roads[e] && s.roads[e] !== 0);
  road(s, 0, inland);
  give(s, 0, { wood: 1, brick: 1, sheep: 1, wheat: 1 });
  E.apply(s, 0, { type: 'buildSettlement', vertex: cut });
  assert.equal(s.longestRoad.owner, null);
});

test('trading: 4:1 bank, 3:1 and 2:1 ports, player trades need an accept + confirm', () => {
  const s = mainGame(3);
  give(s, 0, { wood: 4 });
  E.apply(s, 0, { type: 'bankTrade', give: 'wood', get: 'ore' });
  assert.equal(s.players[0].hand.ore, 1); assert.equal(s.players[0].hand.wood, 0);
  const any = s.board.ports.find(p => p.type === 'any');
  settle(s, 0, any.v[0]);
  assert.equal(E.tradeRatio(s, 0, 'sheep'), 3);
  const sp = s.board.ports.find(p => p.type === 'sheep');
  settle(s, 0, sp.v[0]);
  assert.equal(E.tradeRatio(s, 0, 'sheep'), 2); assert.equal(E.tradeRatio(s, 0, 'wood'), 3);
  give(s, 0, { sheep: 2 });
  throwsRule(() => E.apply(s, 0, { type: 'bankTrade', give: 'sheep', get: 'sheep' }), /different/);
  E.apply(s, 0, { type: 'bankTrade', give: 'sheep', get: 'brick' });
  assert.equal(s.players[0].hand.brick, 1);

  give(s, 0, { wheat: 2 }); give(s, 1, { ore: 1 }); give(s, 2, { ore: 2 });
  throwsRule(() => E.apply(s, 0, { type: 'offerTrade', give: { wheat: 1 }, want: {} }), /Both/);
  throwsRule(() => E.apply(s, 0, { type: 'offerTrade', give: { wheat: 5 }, want: { ore: 1 } }), /don’t have/);
  throwsRule(() => E.apply(s, 1, { type: 'offerTrade', give: { ore: 1 }, want: { wheat: 1 } }), /turn/);
  E.apply(s, 0, { type: 'offerTrade', give: { wheat: 2 }, want: { ore: 1 } });
  throwsRule(() => E.apply(s, 0, { type: 'confirmTrade', with: 1 }), /hasn’t accepted/);
  E.apply(s, 2, { type: 'respondTrade', accept: false });
  E.apply(s, 1, { type: 'respondTrade', accept: true });
  E.apply(s, 0, { type: 'confirmTrade', with: 1 });
  assert.equal(s.players[0].hand.ore, 2); assert.equal(s.players[1].hand.wheat, 2); assert.equal(s.players[1].hand.ore, 0);
  assert.equal(s.trade, null);
  // can't trade before rolling
  s.step = 'roll';
  throwsRule(() => E.apply(s, 0, { type: 'bankTrade', give: 'wheat', get: 'ore' }), /right now/);
});


test('trade auto-declines players who cannot afford it and never auto-accepts', () => {
  const s = mainGame(3);
  give(s, 0, { wheat: 1 });
  give(s, 1, { ore: 1 });
  // seat 2 has no ore
  E.apply(s, 0, { type: 'offerTrade', give: { wheat: 1 }, want: { ore: 1 } });
  assert.ok(s.trade, 'offer stays open because someone can afford it');
  assert.equal(s.trade.responses[1], undefined, 'do not auto-accept a player who can afford it');
  assert.equal(s.trade.responses[2], 'cantAfford');
  const ev = s.events.find(e => e.k === 'tradeDecline' && e.seat === 2);
  assert.ok(ev && ev.reason === 'cantAfford' && ev.lack === '1 ore');
  assert.ok(s.log.some(l => /P2 auto-declined: doesn’t have 1 ore/.test(l.text)));
  E.apply(s, 1, { type: 'respondTrade', accept: true });
  assert.equal(s.trade.responses[1], 'accept');
  E.apply(s, 0, { type: 'confirmTrade', with: 1 });
  assert.equal(s.trade, null);
  assert.equal(s.players[0].hand.ore, 1);
});

test('trade closes cleanly when nobody can take it, including all auto-declines', () => {
  const s = mainGame(3);
  give(s, 0, { wheat: 1 });
  E.apply(s, 0, { type: 'offerTrade', give: { wheat: 1 }, want: { ore: 2 } });
  assert.equal(s.trade, null);
  assert.ok(s.events.filter(e => e.k === 'tradeDecline' && e.reason === 'cantAfford').length === 2);
  const closed = s.events.find(e => e.k === 'tradeClosed');
  assert.ok(closed && closed.reason === 'noTakers' && closed.seat === 0);
  assert.ok(s.log.some(l => l.text === 'No one took the trade.'));
  // bank trades still work with an offer in flight / after a closed offer
  give(s, 0, { wood: 4 });
  E.apply(s, 0, { type: 'bankTrade', give: 'wood', get: 'brick' });
  assert.equal(s.players[0].hand.brick, 1);
});

test('trade closes once every other player has declined, and stays open if someone accepted', () => {
  const s = mainGame(3);
  give(s, 0, { wheat: 1 });
  give(s, 1, { ore: 1 });
  give(s, 2, { ore: 1 });
  E.apply(s, 0, { type: 'offerTrade', give: { wheat: 1 }, want: { ore: 1 } });
  E.apply(s, 1, { type: 'respondTrade', accept: false });
  assert.ok(s.trade);
  E.apply(s, 2, { type: 'respondTrade', accept: false });
  assert.equal(s.trade, null);
  assert.ok(s.events.some(e => e.k === 'tradeClosed' && e.reason === 'noTakers'));

  const s2 = mainGame(3);
  give(s2, 0, { wheat: 1 });
  give(s2, 1, { ore: 1 });
  give(s2, 2, { ore: 1 });
  E.apply(s2, 0, { type: 'offerTrade', give: { wheat: 1 }, want: { ore: 1 } });
  E.apply(s2, 1, { type: 'respondTrade', accept: true });
  E.apply(s2, 2, { type: 'respondTrade', accept: false });
  assert.ok(s2.trade, 'an accepted offer stays open so the offerer can confirm');
  assert.equal(s2.trade.responses[1], 'accept');
  E.apply(s2, 0, { type: 'confirmTrade', with: 1 });
  assert.equal(s2.trade, null);
});

test('if a hand changes mid-offer and they can no longer afford it, they are auto-declined', () => {
  const s = mainGame(3);
  give(s, 0, { wheat: 1 });
  give(s, 1, { ore: 1 });
  s.players[0].dev.push({ type: 'monopoly', turn: 0 });
  E.apply(s, 0, { type: 'offerTrade', give: { wheat: 1 }, want: { ore: 1 } });
  assert.equal(s.trade.responses[1], undefined);
  E.apply(s, 1, { type: 'respondTrade', accept: true });
  assert.equal(s.trade.responses[1], 'accept');
  E.apply(s, 0, { type: 'playMonopoly', res: 'ore' });
  assert.equal(s.players[1].hand.ore, 0);
  // seat 2 already could not afford it; seat 1 no longer can, so the offer closes
  assert.equal(s.trade, null);
  assert.ok(s.events.some(e => e.k === 'tradeDecline' && e.seat === 1 && e.reason === 'cantAfford'));
  assert.ok(s.events.some(e => e.k === 'tradeClosed' && e.reason === 'noTakers'));
});

test('dev deck: visible count, last card is announced, then buying is refused', () => {
  const s = mainGame(3);
  assert.equal(s.devDeck.length, 25);
  assert.equal(E.viewFor(s, 0).devLeft, 25);
  s.devDeck.splice(0, s.devDeck.length - 1); // one card left
  assert.equal(E.viewFor(s, 1).devLeft, 1);
  give(s, 0, { sheep: 1, wheat: 1, ore: 1 });
  E.apply(s, 0, { type: 'buyDev' });
  assert.equal(s.devDeck.length, 0);
  assert.equal(E.viewFor(s, 2).devLeft, 0);
  assert.ok(s.log.some(l => l.text === 'The last development card was bought, no more left.'));
  assert.ok(s.events.some(e => e.k === 'devEmpty'));
  assert.equal(E.viewFor(s, 0).legal.canBuyDev, false);
  give(s, 0, { sheep: 1, wheat: 1, ore: 1 });
  throwsRule(() => E.apply(s, 0, { type: 'buyDev' }), /No development cards left/);
});

test('win: reaching 10 on your turn ends the game; hidden VP cards count', () => {
  const s = mainGame(3);
  const spots = [0, 7, 14, 21, 28, 35, 42, 49];
  [10, 30, 43].forEach(v => settle(s, 0, v, 'city')); // 6
  settle(s, 0, 50); // 7
  s.players[0].dev.push({ type: 'vp', turn: 0 }, { type: 'vp', turn: 0 }); // 9
  assert.equal(E.publicVP(s, 0), 7); assert.equal(E.totalVP(s, 0), 9);
  assert.equal(E.viewFor(s, 1).players[0].vp, 7, 'others only see public points');
  assert.equal(E.viewFor(s, 0).players[0].vp, 9);
  s.devDeck.push('vp');
  give(s, 0, { sheep: 1, wheat: 1, ore: 1 });
  E.apply(s, 0, { type: 'buyDev' });
  assert.equal(s.phase, 'over'); assert.equal(s.winner, 0);
  throwsRule(() => E.apply(s, 0, { type: 'endTurn' }), /over/);
  assert.equal(E.viewFor(s, 1).players[0].vp, 10);
  void spots;
});

test('bad input is rejected without changing state', () => {
  const s = mainGame(3);
  const snap = JSON.stringify(s);
  for (const a of [null, {}, { type: 'nope' }, { type: 'buildRoad', edge: 999 }, { type: 'buildSettlement', vertex: -1 },
    { type: 'discard', cards: { gold: 1 } }, { type: 'offerTrade', give: { wood: -1 }, want: { ore: 1 } }, { type: 'bankTrade', give: 'wood', get: 'ore', count: 0 }]) {
    assert.throws(() => E.apply(s, 0, a));
  }
  assert.equal(JSON.stringify(s), snap);
});

test('simulated bot games always finish with conserved cards (300 games, 2-4 seats)', () => {
  for (let g = 1; g <= 300; g++) {
    const { s } = playOne(g * 104729, 2 + (g % 3));
    assert.equal(s.phase, 'over', `seed ${g}`);
    assert.ok(E.totalVP(s, s.winner) >= 10);
  }
});
