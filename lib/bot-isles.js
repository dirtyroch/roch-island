'use strict';
// Island Hopper bot layer, shared by all three levels. The level's own bot plays the island game as
// usual; this adds boats: when the bot would end its turn (or has free road building left) and no
// house spot is in reach, it builds a boat toward the best open coast spot, preferring outer islands
// (+2 points). Easy builds boats less often and less carefully.
const E = require('./engine');
const hard = require('./bot');
const G = (state) => E.geoOf(state.layout);

function spotValue(state, seat, v) {
  const geo = G(state);
  let s = hard.vertexScore(state, seat, v);
  const isle = geo.vertices[v].hexes.map(hi => geo.island[hi]).find(id => id > 0);
  if (isle && !state.isleBonus[seat].includes(isle)) s += 6; // a new island is +2 points
  return s;
}
function settleable(state, v) {
  const geo = G(state);
  if (state.buildings[v] || geo.vertices[v].adj.some(a => state.buildings[a])) return false;
  return geo.vertices[v].hexes.some(hi => geo.island[hi] >= 0);
}
// Distance (in boat edges) from vertex `from` to each reachable settleable spot over free sea lanes.
function seaReach(state, seat, from, maxD) {
  const geo = G(state), out = [];
  const seen = new Map([[from, 0]]), q = [from];
  while (q.length) {
    const v = q.shift(), d = seen.get(v);
    if (settleable(state, v)) out.push({ v, d });
    if (d >= maxD) continue;
    const b = state.buildings[v];
    if (b && b.owner !== seat) continue;
    for (const e of geo.vertices[v].edges) {
      if (state.roads[e] !== undefined || state.ships[e] !== undefined) continue;
      if (!geo.edges[e].hexes.some(hi => geo.island[hi] < 0)) continue;
      if (geo.edges[e].hexes.includes(state.pirate)) continue;
      const [a, c] = geo.edges[e].v, w = a === v ? c : a;
      if (!seen.has(w)) { seen.set(w, d + 1); q.push(w); }
    }
  }
  return out;
}
function bestShip(state, seat, edges, sloppy) {
  const geo = G(state);
  let best = null, bs = 0;
  for (const e of edges) {
    let s = 0;
    for (const v of geo.edges[e].v) {
      for (const t of seaReach(state, seat, v, 7)) s = Math.max(s, spotValue(state, seat, t.v) / (1 + t.d));
    }
    s += (sloppy ? E.nextRand(state) * 3 : E.nextRand(state) * 0.2);
    if (s > bs) { bs = s; best = e; }
  }
  return bs > 1 ? best : null;
}

function newIsleTarget(state, seat, e) {
  const geo = G(state);
  return geo.edges[e].v.some(v => seaReach(state, seat, v, 7).some(t => geo.vertices[t.v].hexes.some(hi => geo.island[hi] > 0 && !state.isleBonus[seat].includes(geo.island[hi]))));
}
function decide(state, seat, level, baseLevel) {
  const a = baseLevel(state, seat, level);
  if (!a || seat !== state.current || state.phase === 'over') return a;
  const p = state.players[seat];
  const sloppy = level === 'easy';
  if (state.step === 'roadBuilding' && (a.type === 'endRoadBuilding' || p.pieces.roads <= 0)) {
    const e = p.pieces.ships > 0 ? bestShip(state, seat, E.legalShips(state, seat), sloppy) : null;
    if (e !== null) return { type: 'buildShip', edge: e };
    if (p.pieces.ships > 0 && E.legalShips(state, seat).length) return { type: 'buildShip', edge: E.legalShips(state, seat)[0] };
    return { type: 'endRoadBuilding' };
  }
  if (state.step !== 'main' || (state.trade && state.trade.from === seat)) return a;
  if (a.type !== 'endTurn' && a.type !== 'buyDev' && !(a.type === 'bankTrade' && !E.legalSettlements(state, seat, false).length)) return a;
  if (sloppy && E.nextRand(state) < 0.3) return a;
  const spots = E.legalSettlements(state, seat, false);
  const homeOnly = spots.every(v => G(state).vertices[v].hexes.every(hi => G(state).island[hi] <= 0));
  if (spots.length && !homeOnly) return a;
  if (p.pieces.ships <= 0) return a;
  const ships = E.legalShips(state, seat);
  if (!ships.length) return a;
  const target = bestShip(state, seat, ships, sloppy);
  if (target === null) return a;
  if (E.hasAll(p.hand, E.SHIP_COST)) {
    // with a reachable home spot, only sail when there's wood + sheep to spare for the house too
    if (spots.length && !newIsleTarget(state, seat, target) && !(p.hand.wood >= 2 && p.hand.sheep >= 2)) return a;
    return { type: 'buildShip', edge: target };
  }
  // one bank/harbor trade toward a boat when nothing better is planned
  if (a.type === 'endTurn' && (!spots.length || newIsleTarget(state, seat, target))) {
    const need = ['wood', 'sheep'].find(r => !p.hand[r] && state.bank[r] > 0);
    if (need) {
      for (const give of E.RES) {
        if (give === 'wood' || give === 'sheep') continue;
        if (p.hand[give] >= E.tradeRatio(state, seat, give) + (give === 'ore' || give === 'wheat' ? 1 : 0)) return { type: 'bankTrade', give, get: need };
      }
    }
  }
  return a;
}

module.exports = { decide, bestShip, seaReach };
