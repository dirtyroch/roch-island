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
