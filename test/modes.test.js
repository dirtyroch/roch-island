'use strict';
const test = require('node:test');
const assert = require('node:assert');
const E = require('../lib/engine');
const B = require('../lib/bot');
const M = require('../lib/modes');

const players = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i, color: '#000', bot: true }));
const G = (s) => E.geoOf(s.layout);

test('classic stays the default and unchanged', () => {
  const a = E.newGame(players(4), 42), b = E.newGame(players(4), 42, { mode: 'classic' });
  assert.equal(a.mode, 'classic'); assert.equal(a.layout, 'classic');
  assert.deepEqual(a.board, b.board);
  assert.equal(a.ships, undefined); assert.equal(M.winVP(a), 10);
  assert.equal(E.newGame(players(4), 1, { mode: 'nope' }).mode, 'classic');
});

test('island hopper boards: sea, home island, separate outer islands, harbors on the home coast', () => {
  for (const n of [3, 4, 5, 6]) for (let seed = 1; seed < 30; seed++) {
    const s = E.newGame(players(n), seed, { mode: 'isles' });
    const geo = G(s);
    assert.equal(s.layout, n >= 5 ? 'isles6' : 'isles');
    s.board.hexes.forEach((h, i) => assert.equal(h.res === 'sea', geo.island[i] < 0));
    assert.ok(s.board.hexes[s.robber].res === 'desert');
    assert.equal(s.board.hexes[s.pirate].res, 'sea');
    for (const pt of s.board.ports) assert.ok(geo.edges[pt.edge].hexes.some(hi => geo.island[hi] === 0));
    s.board.hexes.forEach((h, i) => { for (const j of geo.hexes[i].adj) if ((h.num === 6 || h.num === 8) && (s.board.hexes[j].num === 6 || s.board.hexes[j].num === 8)) assert.fail('reds touch'); });
  }
});

function setupAll(s) {
  while (s.phase === 'setup') { const a = B.decideLevel(s, s.current, 'hard'); E.apply(s, s.current, a); }
}

test('setup only on the home island; boats cost wood + sheep, sit on sea edges and chain', () => {
  const s = E.newGame(players(4), 7, { mode: 'isles' });
  for (const v of E.legalSettlements(s, 0, true)) assert.ok(G(s).vertices[v].hexes.some(hi => G(s).island[hi] === 0));
  setupAll(s);
  const seat = s.current; const p = s.players[seat];
  s.step = 'main';
  const ships = E.legalShips(s, seat);
  if (!ships.length) return; // a seat with no coast house has no boat spot: fine
  p.hand = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
  assert.throws(() => E.apply(s, seat, { type: 'buildShip', edge: ships[0] }), /wood and 1 sheep/);
  p.hand.wood = 2; p.hand.sheep = 2;
  E.apply(s, seat, { type: 'buildShip', edge: ships[0] });
  assert.equal(s.ships[ships[0]], seat);
  assert.equal(p.hand.wood, 1);
  for (const e of E.legalShips(s, seat)) assert.ok(G(s).edges[e].hexes.some(hi => G(s).island[hi] < 0));
  // a boat built this turn can't move; next turn its open end can
  assert.equal(E.movableShips(s, seat).length, 0);
  s.turnNo++;
  const mv = E.movableShips(s, seat);
  assert.ok(mv.includes(ships[0]));
  const to = E.shipTargets(s, seat, ships[0]);
  if (to.length) { E.apply(s, seat, { type: 'moveShip', from: ships[0], to: to[0] }); assert.equal(s.ships[to[0]], seat); assert.throws(() => E.apply(s, seat, { type: 'moveShip', from: to[0], to: ships[0] })); }
});

test('pirate: sea tiles only, blocks boats next to it, robs boat owners', () => {
  const s = E.newGame(players(3), 11, { mode: 'isles' });
  setupAll(s);
  const geo = G(s);
  s.step = 'robber'; s.pending = { after: 'main' };
  const seat = s.current, other = (seat + 1) % 3;
  const sea = geo.hexes.map((h, i) => i).find(i => geo.island[i] < 0 && i !== s.pirate);
  const e = geo.hexes[sea].edges[0];
  s.ships[e] = other; s.players[other].hand.ore = 2;
  assert.deepEqual(E.robberVictims(s, seat, sea), [other]);
  E.apply(s, seat, { type: 'moveRobber', hex: sea, victim: other });
  assert.equal(s.pirate, sea);
  assert.ok(!E.canShip(s, other, geo.hexes[sea].edges[1]));
});

test('new island bonus is +2 once per island, and longest route counts roads and boats', () => {
  const s = E.newGame(players(3), 5, { mode: 'isles' });
  setupAll(s);
  const geo = G(s); const seat = s.current;
  const v = geo.vertices.findIndex((x, i) => x.hexes.some(hi => geo.island[hi] === 1) && !s.buildings[i]);
  const before = E.publicVP(s, seat);
  s.step = 'main'; s.players[seat].hand = { wood: 1, brick: 1, sheep: 1, wheat: 1, ore: 0 };
  s.ships[geo.vertices[v].edges.find(e => geo.edges[e].hexes.some(hi => geo.island[hi] < 0))] = seat;
  E.apply(s, seat, { type: 'buildSettlement', vertex: v });
  assert.equal(E.publicVP(s, seat), before + 3);
  assert.deepEqual(s.isleBonus[seat], [1]);
});

test('bots finish island games at 3-6 seats on every level, building boats', () => {
  for (const n of [3, 4, 5, 6]) for (const lv of ['easy', 'hard', 'extreme']) {
    for (let g = 0; g < (lv === 'extreme' ? 1 : 4); g++) {
      const s = E.newGame(players(n), 1000 + g * 31 + n, { mode: 'isles' });
      let steps = 0;
      while (s.phase !== 'over' && steps++ < 30000) {
        const seats = [...new Set([...E.waitingOn(s), ...(s.trade ? s.players.map((_, i) => i) : [])])];
        let did = false;
        for (const seat of seats) { const a = B.decideLevel(s, seat, lv); if (!a) continue; E.apply(s, seat, a); did = true; break; }
        assert.ok(did, 'stuck at ' + s.step);
      }
      assert.equal(s.phase, 'over', `${n} ${lv}`);
    }
  }
});

// ---------- house rules ----------
const play = (s, lv = 'hard') => {
  let steps = 0;
  while (s.phase !== 'over' && steps++ < 30000) {
    const seats = [...new Set([...E.waitingOn(s), ...(s.trade ? s.players.map((_, i) => i) : [])])];
    let did = false;
    for (const seat of seats) { const a = B.decideLevel(s, seat, lv); if (!a) continue; E.apply(s, seat, a); did = true; break; }
    assert.ok(did, 'stuck at ' + s.step);
  }
  return s;
};

test('house rules default off and normalize', () => {
  assert.deepEqual(M.normRules({ harborBoss: true, junk: 1 }), { harborBoss: true, gentleBandit: false, quickStart: false, blind: false });
  assert.deepEqual(E.newGame(players(3), 1).rules, { harborBoss: false, gentleBandit: false, quickStart: false, blind: false });
});

test('Quick Start: the second starting piece is a city', () => {
  const s = E.newGame(players(4), 9, { rules: { quickStart: true } });
  setupAll(s);
  for (let i = 0; i < 4; i++) {
    const mine = Object.values(s.buildings).filter(b => b.owner === i);
    assert.deepEqual(mine.map(b => b.type).sort(), ['city', 'settlement']);
    assert.equal(s.players[i].pieces.cities, 3); assert.equal(s.players[i].pieces.settlements, 4);
    assert.equal(E.publicVP(s, i), 3);
  }
});

test('Harbor Boss: 3+ harbor points earns +2 and the goal goes up by 1', () => {
  const s = E.newGame(players(3), 4, { rules: { harborBoss: true } });
  setupAll(s);
  for (const k of Object.keys(s.buildings)) delete s.buildings[k];
  const pv = s.board.ports.map(p => p.v[0]);
  s.buildings[pv[0]] = { owner: 1, type: 'city' };
  E.updateHarborBoss(s);
  assert.equal(s.harborBoss.owner, null);
  s.buildings[pv[3]] = { owner: 1, type: 'settlement' };
  E.updateHarborBoss(s);
  assert.equal(s.harborBoss.owner, 1);
  assert.equal(E.publicVP(s, 1), 3 + 2);
  assert.equal(E.viewFor(s, 0).winVP, 11);
});

test('Gentle Bandit: the bandit stays away from players with 2 points or fewer', () => {
  const s = E.newGame(players(3), 12, { rules: { gentleBandit: true } });
  setupAll(s);
  s.step = 'robber'; s.pending = { after: 'main' };
  const seat = s.current;
  const geo = G(s);
  const bad = s.board.hexes.map((_, h) => h).find(h => h !== s.robber && geo.hexes[h].vertices.some(v => s.buildings[v] && s.buildings[v].owner !== seat));
  assert.ok(!E.robberOk(s, seat, bad));
  assert.throws(() => E.apply(s, seat, { type: 'moveRobber', hex: bad, victim: s.buildings[geo.hexes[bad].vertices.find(v => s.buildings[v] && s.buildings[v].owner !== seat)].owner }), /Gentle Bandit/);
});

test('bots finish games with all house rules on, classic and islands, every level', () => {
  for (const mode of ['classic', 'isles']) for (const lv of ['easy', 'hard', 'extreme']) for (const n of lv === 'extreme' ? [4] : [3, 6]) {
    const s = play(E.newGame(players(n), 77 + n, { mode, rules: { harborBoss: true, gentleBandit: true, quickStart: true } }), lv);
    assert.equal(s.phase, 'over');
  }
});

// ---------- Fishing Village ----------
test('Fishing Village: lake replaces the desert, 6 numbered fishing spots, fish on rolls', () => {
  const s = E.newGame(players(4), 21, { mode: 'fishing' });
  assert.equal(s.layout, 'classic');
  assert.ok(s.board.hexes.some(h => h.res === 'lake') && !s.board.hexes.some(h => h.res === 'desert'));
  assert.equal(s.board.hexes[s.robber].res, 'lake');
  assert.deepEqual(s.board.fishing.map(f => f.num).sort((a, b) => a - b), [4, 5, 6, 8, 9, 10]);
  setupAll(s);
  const f = s.board.fishing[0];
  s.buildings[f.v[0]] = { owner: s.current, type: 'city' };
  for (const k of Object.keys(s.buildings)) if (Number(k) === f.v[1]) delete s.buildings[k];
  const before = s.fish[s.current];
  s.step = 'roll';
  E.apply(s, s.current, { type: 'roll' }, { dice: [Math.min(6, f.num - 1), f.num - Math.min(6, f.num - 1)] });
  assert.ok(s.fish[s.current] >= before + 2);
});

test('Fishing Village: fish buy a resource, a card, a road; too few fish is refused', () => {
  const s = E.newGame(players(3), 8, { mode: 'fishing' });
  setupAll(s);
  const seat = s.current; s.step = 'main';
  s.fish[seat] = 3;
  assert.throws(() => E.apply(s, seat, { type: 'useFish', use: 'resource', res: 'ore' }), /fish/);
  s.fish[seat] = 16;
  const ore = s.players[seat].hand.ore;
  E.apply(s, seat, { type: 'useFish', use: 'resource', res: 'ore' });
  assert.equal(s.players[seat].hand.ore, ore + 1); assert.equal(s.fish[seat], 12);
  E.apply(s, seat, { type: 'useFish', use: 'dev' });
  assert.equal(s.players[seat].dev.length, 1); assert.equal(s.fish[seat], 5);
  E.apply(s, seat, { type: 'useFish', use: 'road' });
  assert.equal(s.step, 'roadBuilding');
});

test('bots finish Fishing Village games at 3-6 seats on every level and spend fish', () => {
  let spent = 0;
  for (const lv of ['easy', 'hard', 'extreme']) for (const n of lv === 'extreme' ? [4] : [3, 4, 5, 6]) {
    const s = play(E.newGame(players(n), 300 + n, { mode: 'fishing' }), lv);
    assert.equal(s.phase, 'over'); spent += s.fishSpent || 0;
  }
  assert.ok(spent > 0);
});

test('Fishing Village old boot: holder needs 1 more point; passes only to someone with as many points', () => {
  const s = E.newGame(players(3), 31, { mode: 'fishing' });
  setupAll(s);
  const seat = s.current, other = (seat + 1) % 3;
  s.step = 'main'; s.boot = seat;
  assert.equal(E.goalFor(s, seat), 11); assert.equal(E.goalFor(s, other), 10);
  for (const k of Object.keys(s.buildings)) if (s.buildings[k].owner === other) delete s.buildings[k];
  assert.ok(!E.bootTargets(s, seat).includes(other));
  assert.throws(() => E.apply(s, seat, { type: 'passBoot', to: other }), /old boot/);
  const third = (seat + 2) % 3;
  assert.ok(E.bootTargets(s, seat).includes(third));
  E.apply(s, seat, { type: 'passBoot', to: third });
  assert.equal(s.boot, third); assert.equal(E.goalFor(s, seat), 10);
});

// ---------- River Bridges ----------
test('River Bridges: a connected inland river; bridges cost 2 brick + 1 wood and pay a coin; 2 coins buy a resource; richest +1', () => {
  for (const n of [3, 4, 5, 6]) {
    const s = E.newGame(players(n), 40 + n, { mode: 'rivers' });
    const geo = G(s), R = s.board.river;
    assert.ok(R.length >= 5, 'river length');
    for (let k = 1; k < R.length; k++) assert.ok(geo.edges[R[k]].v.some(v => geo.edges[R[k - 1]].v.includes(v)), 'river is connected');
  }
  const s = E.newGame(players(3), 44, { mode: 'rivers' });
  setupAll(s);
  const geo = G(s), seat = s.current; s.step = 'main';
  // make a river edge reachable: give the seat a house on a river vertex
  const e = s.board.river.find(x => !s.roads[x]);
  const v = geo.edges[e].v.find(x => !s.buildings[x] || s.buildings[x].owner === seat);
  s.buildings[v] = { owner: seat, type: 'settlement' };
  s.players[seat].hand = { wood: 1, brick: 1, sheep: 0, wheat: 0, ore: 0 };
  assert.ok(!E.legalRoads(s, seat).includes(e), 'no bridge without 2 brick + 1 wood');
  s.players[seat].hand.brick = 2;
  assert.ok(E.legalRoads(s, seat).includes(e));
  const c0 = s.coins[seat];
  E.apply(s, seat, { type: 'buildRoad', edge: e });
  assert.equal(s.coins[seat], c0 + 1); assert.equal(s.players[seat].hand.brick, 0);
  s.coins[seat] = 4;
  E.apply(s, seat, { type: 'coinTrade', res: 'ore' });
  assert.equal(s.coins[seat], 2); assert.equal(s.players[seat].hand.ore, 1);
  const before = E.publicVP(s, seat);
  s.coins[seat] = 5;
  assert.equal(E.richest(s), seat); assert.equal(E.publicVP(s, seat), before + 1);
});

test('bots finish River Bridges games at 3-6 seats on every level and build bridges', () => {
  let bridges = 0;
  for (const lv of ['easy', 'hard', 'extreme']) for (const n of lv === 'extreme' ? [4] : [3, 4, 5, 6]) {
    const s = play(E.newGame(players(n), 500 + n, { mode: 'rivers' }), lv);
    assert.equal(s.phase, 'over');
    bridges += s.board.river.filter(e => s.roads[e] !== undefined).length;
  }
  assert.ok(bridges > 0);
});
