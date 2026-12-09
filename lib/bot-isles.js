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
  if (isle && !state.isleBonus[seat].includes(isle)) s += 9; // a new island is +2 points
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
      for (const t of seaReach(state, seat, v, 9)) s = Math.max(s, spotValue(state, seat, t.v) / (1 + t.d));
    }
    s += (sloppy ? E.nextRand(state) * 3 : E.nextRand(state) * 0.2);
    if (s > bs) { bs = s; best = e; }
  }
  return bs > 1 ? best : null;
}

function newIsleTarget(state, seat, e) {
  const geo = G(state);
  return geo.edges[e].v.some(v => seaReach(state, seat, v, 9).some(t => geo.vertices[t.v].hexes.some(hi => geo.island[hi] > 0 && !state.isleBonus[seat].includes(geo.island[hi]))));
}
function topShips(state, seat, edges, k) {
  const geo = G(state);
  const sc = edges.map(e => { let s = 0; for (const v of geo.edges[e].v) for (const t of seaReach(state, seat, v, 9)) s = Math.max(s, spotValue(state, seat, t.v) / (1 + t.d)); return { e, s }; });
  return sc.sort((a, b) => b.s - a.s).slice(0, k).filter(x => x.s > 1).map(x => x.e);
}
// 1/(1+d): d = boat edges from this seat's coast houses or boat ends to the nearest open spot on an
// outer island it has not settled yet (0 when none is within reach).
function islandReach(state, seat) {
  const geo = G(state);
  const starts = new Set();
  for (const [v, b] of Object.entries(state.buildings)) if (b.owner === seat) starts.add(Number(v));
  for (const [e, o] of Object.entries(state.ships || {})) if (o === seat) for (const v of geo.edges[e].v) starts.add(v);
  let best = Infinity;
  for (const v of starts) for (const t of seaReach(state, seat, v, 6)) {
    if (geo.vertices[t.v].hexes.some(hi => geo.island[hi] > 0 && !state.isleBonus[seat].includes(geo.island[hi]))) best = Math.min(best, t.d);
  }
  return best === Infinity ? 0 : 1 / (1 + best);
}
function tradeToward(state, seat, goal) {
  const h = state.players[seat].hand;
  const miss = Object.keys(goal).filter(r => (h[r] || 0) < goal[r] && state.bank[r] > 0);
  if (!miss.length) return null;
  for (const give of E.RES) {
    const keep = goal[give] || 0, ratio = E.tradeRatio(state, seat, give);
    if ((h[give] || 0) - keep >= ratio && give !== miss[0]) return { type: 'bankTrade', give, get: miss[0] };
  }
  return null;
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
  if (a.type === 'buildSettlement') {
    // settle a new outer island (+2) before another home spot
    const best = E.legalSettlements(state, seat, false).sort((x, y) => spotValue(state, seat, y) - spotValue(state, seat, x))[0];
    return best === undefined || sloppy ? a : { type: 'buildSettlement', vertex: best };
  }
  if (!['endTurn', 'buyDev', 'bankTrade', 'buildRoad'].includes(a.type)) return a;
  if (sloppy && E.nextRand(state) < 0.3) return a;
  const spots = E.legalSettlements(state, seat, false);
  const homeOnly = spots.every(v => G(state).vertices[v].hexes.every(hi => G(state).island[hi] <= 0));
  if (spots.length && !homeOnly) {
    // a new-island spot is in reach: trade toward a house there before anything else
    const newSpot = spots.some(v => G(state).vertices[v].hexes.some(hi => G(state).island[hi] > 0 && !state.isleBonus[seat].includes(G(state).island[hi])));
    if (newSpot && p.pieces.settlements > 0 && !E.hasAll(p.hand, E.COST.settlement) && a.type !== 'bankTrade') {
      const t = tradeToward(state, seat, E.COST.settlement);
      if (t) return t;
    }
    return a;
  }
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
  if ((a.type === 'endTurn' || a.type === 'bankTrade') && (!spots.length || newIsleTarget(state, seat, target))) {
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

module.exports = { decide, bestShip, seaReach, topShips, islandReach };
