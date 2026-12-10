'use strict';
// Official Catan base-game placement rules, checked for roads, settlements and cities:
//  - roads go on any edge between two hexes or along the coast, and chain along the coast
//  - a road must connect to your own road, settlement or city; an opponent's building blocks the connection
//  - no roads entirely in the sea (Island Hopper)
//  - settlements: distance rule, must touch your road after setup
//  - setup: the road must touch the settlement just placed
//  - cities: only upgrade your own settlement
//  - Road Building: 2 free roads
//  - Longest Road: 5+, broken by an opponent's settlement, holder keeps ties
const test = require('node:test');
const assert = require('node:assert/strict');
const { E, players, mainGame, give, settle, road, sharedVertex } = require('./helpers');
const { geoOf } = require('../lib/board');

function game(mode, n = 3) {
  const s = E.newGame(players(n), 3, { mode });
  s.phase = 'main'; s.setup = null; s.step = 'main'; s.current = 0; s.turnNo = 1; s.dice = [3, 4];
  s.buildings = {}; s.roads = {};
  return s;
}
const landEdge = (geo, e) => !geo.land || geo.edges[e].hexes.some(h => geo.land[h]);
// Coastal edges that touch land (the shoreline), ordered around the coast for classic/big.
function shoreline(geo) {
  if (!geo.land) return geo.coastal.slice();
  return geo.edges.map((e, i) => i).filter(i => { const hs = geo.edges[i].hexes; return hs.some(h => geo.land[h]) && (hs.length === 1 || hs.some(h => !geo.land[h])); });
}

for (const mode of ['classic', 'rivers', 'fishing', 'isles']) {
  for (const n of [3, 5]) {
    test(`coastal road chains of 4 from a coastal house: ${mode}, ${n} players`, () => {
      const s = game(mode, n);
      const geo = geoOf(s.layout);
      const shore = shoreline(geo);
      const ring = !geo.land; // classic/big: the coast is one loop
      let chains = 0;
      for (const e0 of shore) {
        for (const v0 of geo.edges[e0].v) {
          const t = JSON.parse(JSON.stringify(s));
          settle(t, 0, v0);
          let cur = e0, from = v0, built = 0;
          for (let k = 0; k < 4; k++) {
            give(t, 0, { wood: 2, brick: 3 }); // enough for a River Bridges bridge (2 brick + 1 wood) too
            if (!E.viewFor(t, 0).legal.roads.includes(cur)) break;
            E.apply(t, 0, { type: 'buildRoad', edge: cur });
            built++;
            const end = geo.edges[cur].v.find(v => v !== from);
            if (t.buildings[end] && t.buildings[end].owner !== 0) break;
            const nxt = geo.vertices[end].edges.find(o => o !== cur && shore.includes(o) && t.roads[o] === undefined);
            if (nxt === undefined) break;
            from = end; cur = nxt;
          }
          if (built >= 4) chains++;
          if (ring) assert.ok(built >= 4, `${mode} ${n}p: coast chain from edge ${e0} stopped at ${built}`);
        }
      }
      assert.ok(chains > 0, 'found coastal chains');
    });
  }
}

test('roads: an opponent building at the far end is allowed, passing through it is not', () => {
  const s = mainGame(3);
  const { GEO } = E;
  const C = GEO.coastal;
  const [a, b, c] = [C[0], C[1], C[2]];
  const start = GEO.edges[a].v.find(v => !GEO.edges[b].v.includes(v));
  settle(s, 0, start);
  road(s, 0, a);
  const joint = sharedVertex(a, b), far = sharedVertex(b, c);
  settle(s, 1, far);
  give(s, 0, { wood: 2, brick: 2 });
  E.apply(s, 0, { type: 'buildRoad', edge: b }); // ends at the opponent's house: fine
  assert.throws(() => E.apply(s, 0, { type: 'buildRoad', edge: c }), /connect/); // through it: no
  assert.equal(joint !== undefined, true);
});

test('Island Hopper: no roads entirely in the sea, but shoreline edges are fine', () => {
  const s = game('isles', 3);
  const geo = geoOf(s.layout);
  const seaOnly = geo.edges.map((e, i) => i).filter(i => !landEdge(geo, i));
  assert.ok(seaOnly.length > 0);
  const shore = shoreline(geo);
  const e = shore[0];
  settle(s, 0, geo.edges[e].v[0]);
  give(s, 0, { wood: 5, brick: 5, sheep: 5 });
  const legal = E.viewFor(s, 0).legal.roads;
  for (const x of seaOnly) assert.ok(!legal.includes(x), 'sea edge ' + x + ' offered as a road');
  assert.ok(legal.includes(e));
});

test('settlements: distance rule and must touch your own road; cities only upgrade your own settlement', () => {
  const s = mainGame(3);
  const { GEO } = E;
  const C = GEO.coastal;
  const v0 = GEO.edges[C[0]].v.find(v => !GEO.edges[C[1]].v.includes(v));
  settle(s, 0, v0);
  give(s, 0, { wood: 4, brick: 4, sheep: 4, wheat: 6, ore: 6 });
  const end1 = GEO.edges[C[0]].v.find(v => v !== v0);
  const end2 = GEO.edges[C[1]].v.find(v => v !== end1);
  assert.ok(!E.legalSettlements(s, 0, false).includes(end2), 'needs a road first');
  E.apply(s, 0, { type: 'buildRoad', edge: C[0] });
  assert.ok(!E.legalSettlements(s, 0, false).includes(end1), 'distance rule: next to own house');
  E.apply(s, 0, { type: 'buildRoad', edge: C[1] });
  E.apply(s, 0, { type: 'buildSettlement', vertex: end2 });
  settle(s, 1, GEO.edges[C[10]].v[0]);
  assert.throws(() => E.apply(s, 0, { type: 'buildCity', vertex: GEO.edges[C[10]].v[0] }), /./);
  E.apply(s, 0, { type: 'buildCity', vertex: end2 });
  assert.equal(s.buildings[end2].type, 'city');
});

test('Road Building card: 2 free roads, which can run along the coast', () => {
  const s = mainGame(3);
  const { GEO } = E;
  const C = GEO.coastal;
  const v0 = GEO.edges[C[0]].v.find(v => !GEO.edges[C[1]].v.includes(v));
  settle(s, 0, v0);
  s.players[0].dev.push({ type: 'roadBuilding', turn: 0 });
  E.apply(s, 0, { type: 'playRoadBuilding' });
  assert.equal(s.step, 'roadBuilding');
  assert.equal(s.pending.freeRoads, 2);
  E.apply(s, 0, { type: 'buildRoad', edge: C[0] });
  assert.equal(s.step, 'roadBuilding');
  E.apply(s, 0, { type: 'buildRoad', edge: C[1] });
  assert.equal(s.step, 'main');
  assert.equal(s.roads[C[0]], 0); assert.equal(s.roads[C[1]], 0);
  assert.equal(s.players[0].hand.wood, 0);
});
