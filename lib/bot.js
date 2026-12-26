'use strict';
// Simple bot players so a family can fill empty seats. Bots only ever return legal actions
// through the same engine.apply path humans use.
const E = require('./engine');
const { RES, COST, PIPS } = E;
const G = (state) => E.geoOf(state.layout);
// Blind Mode: bots only know what players can see. Hidden tiles are shuffled among themselves
// (players can track which tiles are left, but not where each one is), and the bandit, which starts
// on the hidden desert, moves with it, so a bot never learns a face-down tile.
const fogged = (h) => !!h && h.revealed === false;
function fogView(state) {
  if (!state || !state.rules || !state.rules.blind || !state.board.hexes.some(fogged)) return state;
  const s = JSON.parse(JSON.stringify(state));
  const idx = [];
  s.board.hexes.forEach((h, i) => { if (fogged(h)) idx.push(i); });
  const bag = idx.map(i => [s.board.hexes[i].res, s.board.hexes[i].num]);
  for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
  idx.forEach((hi, k) => { s.board.hexes[hi].res = bag[k][0]; s.board.hexes[hi].num = bag[k][1]; });
  if (!s.robberMoved && fogged(s.board.hexes[s.robber])) {
    const d = s.board.hexes.findIndex(h => fogged(h) && (h.res === 'desert' || h.res === 'lake'));
    if (d >= 0) s.robber = d;
  }
  return s;
}

function vertexScore(state, seat, v) {
  let pips = 0; const kinds = new Set();
  const mine = new Set();
  for (const b of Object.entries(state.buildings)) if (b[1].owner === seat) for (const hi of G(state).vertices[b[0]].hexes) mine.add(state.board.hexes[hi].res);
  for (const hi of G(state).vertices[v].hexes) {
    const h = state.board.hexes[hi];
    if (h.res === 'desert' || h.res === 'sea' || h.res === 'lake') continue;
    if (fogged(h)) { pips += 2.8; continue; } // Blind Mode: face-down tile, unknown terrain and number
    let p = PIPS[h.num] || 0;
    if (hi === state.robber) p *= 0.5;
    if (!mine.has(h.res)) p *= 1.25;
    if (h.res === 'brick' || h.res === 'wood') p *= 1.05;
    pips += p; kinds.add(h.res);
  }
  if (state.mode === 'isles' && G(state).vertices[v].hexes.some(hi => G(state).island[hi] < 0)) {
    // a coastal house is where boats start; worth more while there are islands to reach
    pips += state.phase === 'setup' ? 2.2 : 1;
    if (state.phase === 'setup') {
      // a start that faces an outer island (few boats away) is worth even more
      const geo = G(state);
      const near = require('./bot-isles').seaReach(state, seat, v, 4).some(t => geo.vertices[t.v].hexes.some(hi => geo.island[hi] > 0));
      if (near) pips += 1.8;
    }
  }
  if (state.board.river && state.board.river.some(e => G(state).edges[e].v.includes(v))) pips += 1.3; // riverbank coins
  if (state.board.fishing) {
    // Fishing Village: fishing spots and the lake pay fish
    for (const f of state.board.fishing) if (f.v.includes(v)) pips += 0.5 * (PIPS[f.num] || 0);
    if (G(state).vertices[v].hexes.some(hi => state.board.hexes[hi].res === 'lake' && !fogged(state.board.hexes[hi]))) pips += 1.2;
  }
  let port = 0;
  for (const pt of state.board.ports) if (pt.v.includes(v)) port = (pt.type === 'any' ? 0.8 : 0.6) + (state.rules && state.rules.harborBoss ? 1.2 : 0); // Harbor Boss: harbors score
  return pips + kinds.size * 0.9 + port;
}

function needsFor(hand, cost) { const n = {}; for (const [r, c] of Object.entries(cost)) if (hand[r] < c) n[r] = c - hand[r]; return n; }

function goals(state, seat) {
  const p = state.players[seat];
  const g = [];
  if (p.pieces.cities > 0 && E.legalCities(state, seat).length) g.push('city');
  if (p.pieces.settlements > 0 && E.legalSettlements(state, seat, false).length) g.push('settlement');
  if (state.devDeck.length) g.push('dev');
  if (p.pieces.roads > 0) g.push('road');
  return g;
}

function bestRoad(state, seat, edges) {
  let best = null, bestS = -1;
  for (const e of edges) {
    let s = 0;
    for (const v of G(state).edges[e].v) {
      if (!state.buildings[v] && G(state).vertices[v].adj.every(a => !state.buildings[a])) s = Math.max(s, vertexScore(state, seat, v) + 1);
      for (const a of G(state).vertices[v].adj) if (!state.buildings[a] && G(state).vertices[a].adj.every(x => !state.buildings[x])) s = Math.max(s, vertexScore(state, seat, a) * 0.6);
    }
    s += E.nextRand(state) * 0.3;
    if (s > bestS) { bestS = s; best = e; }
  }
  return best;
}

// Bot difficulty for the room: 'easy' (softer), 'hard' (this file, the default), 'extreme' (stronger).
const LEVELS = ['easy', 'hard', 'extreme'];
const normLevel = (l) => (LEVELS.includes(l) ? l : 'hard');
function decideLevel(real, seat, level) {
  const state = fogView(real);
  const l = normLevel(level);
  if (state.mode === 'isles') return require('./bot-isles').decide(state, seat, l, baseLevel);
  if (state.mode === 'fishing') return fishDecide(state, seat, l);
  if (state.mode === 'rivers') return riverDecide(state, seat, l);
  return baseLevel(state, seat, l);
}
// Fishing Village: the level's bot plays as usual; before ending a turn (or trading with the bank) it
// spends fish on whatever helps most. Easy spends less carefully.
// River Bridges: spend 2 coins on the one missing card; keep a coin lead when ahead on coins.
function riverDecide(state, seat, l) {
  const a = baseLevel(state, seat, l);
  if (!a || seat !== state.current || state.step !== 'main' || (state.trade && state.trade.from === seat)) return a;
  if (!['endTurn', 'bankTrade', 'buyDev'].includes(a.type) || state.coins[seat] < 2) return a;
  if (l === 'easy' && E.nextRand(state) < 0.4) return a;
  const p = state.players[seat];
  const spots = E.legalSettlements(state, seat, false).length && p.pieces.settlements > 0;
  for (const goal of [spots ? COST.settlement : null, E.legalCities(state, seat).length ? COST.city : null, COST.dev].filter(Boolean)) {
    const miss = Object.entries(needsFor(p.hand, goal));
    if (miss.length === 1 && miss[0][1] === 1 && state.bank[miss[0][0]] > 0) return { type: 'coinTrade', res: miss[0][0] };
  }
  return a;
}
function fishDecide(state, seat, l) {
  const a = baseLevel(state, seat, l);
  if (!a || seat !== state.current || state.step !== 'main' || (state.trade && state.trade.from === seat)) return a;
  // pass the old boot to the leader as soon as possible
  const bt = E.bootTargets(state, seat);
  if (bt.length && (l !== 'easy' || E.nextRand(state) < 0.6)) {
    const to = bt.sort((x, y) => E.publicVP(state, y) - E.publicVP(state, x))[0];
    return { type: 'passBoot', to };
  }
  if (!['endTurn', 'bankTrade', 'buyDev'].includes(a.type)) return a;
  const opts = E.fishOptions(state, seat);
  if (!opts.length || (l === 'easy' && E.nextRand(state) < 0.4)) return a;
  const p = state.players[seat];
  if (opts.includes('lake') && robberHurtsMe(state, seat)) return { type: 'useFish', use: 'lake' };
  if (opts.includes('dev') && state.fish[seat] >= 7) return { type: 'useFish', use: 'dev' };
  if (opts.includes('resource')) {
    const spots = E.legalSettlements(state, seat, false).length && p.pieces.settlements > 0;
    for (const goal of [spots ? COST.settlement : null, E.legalCities(state, seat).length ? COST.city : null, COST.dev].filter(Boolean)) {
      const miss = Object.entries(needsFor(p.hand, goal));
      if (miss.length === 1 && miss[0][1] === 1 && state.bank[miss[0][0]] > 0) return { type: 'useFish', use: 'resource', res: miss[0][0] };
    }
  }
  if (opts.includes('road') && !E.legalSettlements(state, seat, false).length && p.pieces.settlements > 0) return { type: 'useFish', use: 'road' };
  if (opts.includes('steal') && state.fish[seat] >= 3 && a.type === 'endTurn' && E.nextRand(state) < 0.3) {
    const vps = state.players.map((_, s) => E.publicVP(state, s));
    const v = state.players.map((_, s) => s).filter(s => s !== seat && E.handCount(state.players[s].hand) > 0).sort((x, y) => vps[y] - vps[x])[0];
    if (v !== undefined) return { type: 'useFish', use: 'steal', victim: v };
  }
  return a;
}
function baseLevel(state, seat, l) {
  if (l === 'easy') return require('./bot-easy').decide(state, seat);
  if (l === 'extreme') return require('./bot-extreme').decide(state, seat);
  return decide(state, seat);
}

function decide(real, seat) {
  const state = fogView(real);
  if (state.phase === 'over') return null;
  const p = state.players[seat];

  if (state.step === 'discard') {
    const need = state.pending.discard[seat];
    if (!need) return null;
    const h = { ...p.hand }; const out = E.emptyHand();
    const keep = { wheat: 2, ore: 3, wood: 1, brick: 1, sheep: 1 };
    for (let i = 0; i < need; i++) {
      const r = RES.slice().sort((a, b) => (h[b] - (keep[b] || 0)) - (h[a] - (keep[a] || 0)))[0];
      h[r]--; out[r]++;
    }
    return { type: 'discard', cards: out };
  }

  // respond to someone else's trade offer
  if (state.trade && state.trade.from !== seat && state.step === 'main' && state.trade.responses[seat] === undefined) {
    const t = state.trade;
    if (t.open) return answerOpenRequest(state, seat, t);
    return { type: 'respondTrade', id: t.id, accept: wantsTrade(state, seat, t) };
  }

  if (seat !== state.current) return null;

  switch (state.step) {
    case 'setupSettlement': {
      const opts = E.legalSettlements(state, seat, true);
      let best = opts[0], bs = -1;
      for (const v of opts) { const s = vertexScore(state, seat, v) + E.nextRand(state) * 0.5; if (s > bs) { bs = s; best = v; } }
      return { type: 'setupSettlement', vertex: best };
    }
    case 'setupRoad':
      return { type: 'setupRoad', edge: bestRoad(state, seat, E.legalRoads(state, seat, state.setup.lastVertex)) };
    case 'roll': {
      if (canPlay(state, seat, 'knight') && robberHurtsMe(state, seat)) return { type: 'playKnight' };
      return { type: 'roll' };
    }
    case 'robber': return robberMove(state, seat);
    case 'roadBuilding': {
      const rs = E.legalRoads(state, seat);
      return rs.length ? { type: 'buildRoad', edge: bestRoad(state, seat, rs) } : { type: 'endRoadBuilding' };
    }
    case 'main': return mainMove(state, seat);
  }
  return null;
}

function canPlay(state, seat, type) {
  const p = state.players[seat];
  return p.devPlayedTurn !== state.turnNo && p.dev.some(d => d.type === type && d.turn < state.turnNo);
}
function robberHurtsMe(state, seat) {
  return !!G(state).hexes[state.robber] && G(state).hexes[state.robber].vertices.some(v => state.buildings[v] && state.buildings[v].owner === seat);
}
function robberMove(state, seat) {
  let best = null, bs = -Infinity;
  const vps = state.players.map((_, s) => E.totalVP(state, s));
  for (let h = 0; h < state.board.hexes.length; h++) {
    if (h === state.robber) continue;
    if (!E.robberOk(state, seat, h)) continue; // Gentle Bandit
    if (!E.robberFogOk(state, seat, h)) continue; // Blind Mode: revealed tiles only
    const hex = state.board.hexes[h];
    let s = 0;
    if (hex.res === 'sea') {
      // Island Hopper: the pirate robs boat owners next to its tile
      if (h === state.pirate) continue;
      for (const e of G(state).hexes[h].edges) {
        const o = state.ships[e];
        if (o === undefined) continue;
        s += o === seat ? -4 : 1.2 * (1 + vps[o] / 5);
      }
      s += E.nextRand(state) * 0.2 - 0.5;
      if (s > bs) { bs = s; best = h; }
      continue;
    }
    for (const v of G(state).hexes[h].vertices) {
      const b = state.buildings[v];
      if (!b) continue;
      const w = (b.type === 'city' ? 2 : 1) * (PIPS[hex.num] || 0);
      s += b.owner === seat ? -3 * w - 5 : w * (1 + vps[b.owner] / 5);
    }
    s += E.nextRand(state) * 0.2;
    if (s > bs) { bs = s; best = h; }
  }
  const victims = E.robberVictims(state, seat, best);
  const victim = victims.sort((a, b) => vps[b] - vps[a] || E.handCount(state.players[b].hand) - E.handCount(state.players[a].hand))[0];
  return { type: 'moveRobber', hex: best, victim };
}

// Open "I'm looking for X" request from the active player: counter with a fair 1-for-1 if it helps,
// otherwise decline so the trade never stalls. A bot never gives cards for nothing.
function answerOpenRequest(state, seat, t) {
  const p = state.players[seat];
  const decline = { type: 'respondTrade', id: t.id, accept: false };
  if (!E.hasAll(p.hand, t.want)) return decline;
  if (E.totalVP(state, t.from) >= 8) return decline;
  const offerer = state.players[t.from].hand;
  const asked = RES.filter(r => t.want[r]);
  const surplus = (r) => p.hand[r] - (t.want[r] || 0);
  const giveR = asked.length === 1 ? asked[0] : asked.slice().sort((a, b) => surplus(b) - surplus(a))[0];
  const give = E.emptyHand(); give[giveR] = asked.length === 1 ? t.want[giveR] : 1;
  if (!E.hasAll(p.hand, give)) return decline;
  const wants = RES.filter(r => r !== giveR && !t.want[r] && offerer[r] > 0)
    .map(r => {
      const want = E.emptyHand(); want[r] = 1;
      const after = { ...p.hand };
      for (const x of RES) after[x] += want[x] - give[x];
      return { r, want, ok: wantsTrade(state, seat, { from: t.from, give: want, want: give }), v: tradeValue(state, seat, after) };
    }).filter(x => x.ok).sort((a, b) => b.v - a.v);
  if (!wants.length) return decline;
  return { type: 'counterTrade', id: t.id, give, want: wants[0].want };
}
function tradeValue(state, seat, h) {
  let s = 0;
  for (const g of goals(state, seat)) {
    const n = needsFor(h, COST[g]);
    s -= Object.values(n).reduce((a, b) => a + b, 0) * (g === 'city' ? 1.2 : g === 'settlement' ? 1.1 : g === 'dev' ? 0.6 : 0.4);
  }
  return s + E.handCount(h) * 0.15;
}

function wantsTrade(state, seat, t) {
  const p = state.players[seat];
  if (!E.hasAll(p.hand, t.want)) return false;
  if (E.totalVP(state, t.from) >= 8) return false;
  const after = { ...p.hand };
  for (const r of RES) after[r] += t.give[r] - t.want[r];
  const value = (h) => {
    let s = 0;
    for (const g of goals(state, seat)) {
      const n = needsFor(h, COST[g]);
      s -= Object.values(n).reduce((a, b) => a + b, 0) * (g === 'city' ? 1.2 : g === 'settlement' ? 1.1 : g === 'dev' ? 0.6 : 0.4);
    }
    return s + E.handCount(h) * 0.15;
  };
  const gain = E.handCount(t.give) - E.handCount(t.want);
  return value(after) > value(p.hand) && gain >= -1;
}

function mainMove(state, seat) {
  const p = state.players[seat];
  const h = p.hand;
  if (state.trade && state.trade.from === seat) {
    const t = state.trade;
    const acc = Object.entries(t.responses).find(([, r]) => r === 'accept');
    if (acc) return { type: 'confirmTrade', with: Number(acc[0]) };
    const counters = Object.entries(t.counters || {});
    const good = counters.find(([w, c]) => E.hasAll(h, c.want) && E.hasAll(state.players[w].hand, c.give)
      && wantsTrade(state, seat, { from: Number(w), give: c.give, want: c.want }));
    if (good) return { type: 'acceptCounter', with: Number(good[0]) };
    // turn down counters that aren't worth it (this also turns that player down for this trade)
    const bad = counters.find(([w, c]) => !E.hasAll(h, c.want) || !wantsTrade(state, seat, { from: Number(w), give: c.give, want: c.want }));
    if (bad) return { type: 'declineCounter', with: Number(bad[0]) };
    if (state.players.some(o => o.seat !== seat && t.responses[o.seat] === undefined)) return null; // let everyone answer or counter first
    return { type: 'cancelTrade' };
  }
  if (canPlay(state, seat, 'knight') && robberHurtsMe(state, seat)) return { type: 'playKnight' };

  const cities = E.hasAll(h, COST.city) && p.pieces.cities > 0 ? E.legalCities(state, seat) : [];
  if (cities.length) {
    const v = cities.sort((a, b) => vertexScore(state, seat, b) - vertexScore(state, seat, a))[0];
    return { type: 'buildCity', vertex: v };
  }
  const spots = E.legalSettlements(state, seat, false);
  if (spots.length && E.hasAll(h, COST.settlement) && p.pieces.settlements > 0) {
    const v = spots.sort((a, b) => vertexScore(state, seat, b) - vertexScore(state, seat, a))[0];
    return { type: 'buildSettlement', vertex: v };
  }
  // dev cards
  if (canPlay(state, seat, 'yearOfPlenty')) {
    const goal = spots.length && p.pieces.settlements > 0 ? COST.settlement : COST.city;
    const n = needsFor(h, goal);
    const picks = [];
    for (const [r, c] of Object.entries(n)) for (let i = 0; i < c && picks.length < 2; i++) if (state.bank[r] > picks.filter(x => x === r).length) picks.push(r);
    while (picks.length < 2) { const r = RES.find(x => state.bank[x] > picks.filter(y => y === x).length); if (!r) break; picks.push(r); }
    if (picks.length === 2) return { type: 'playYearOfPlenty', res: picks };
  }
  if (canPlay(state, seat, 'monopoly')) {
    const goal = spots.length ? COST.settlement : COST.city;
    const n = Object.keys(needsFor(h, goal));
    if (n.length) return { type: 'playMonopoly', res: n[0] };
  }
  if (canPlay(state, seat, 'roadBuilding') && !spots.length && p.pieces.roads > 0 && E.legalRoads(state, seat).length) return { type: 'playRoadBuilding' };
  if (canPlay(state, seat, 'knight') && (p.knights >= 2 || E.nextRand(state) < 0.3)) return { type: 'playKnight' };

  const roadOpts = p.pieces.roads > 0 ? E.legalRoads(state, seat) : [];
  const wantRoad = roadOpts.length && (!spots.length || (E.longestRoadChase && false)) && p.pieces.settlements > 0;
  if (wantRoad && E.hasAll(h, COST.road)) return { type: 'buildRoad', edge: bestRoad(state, seat, roadOpts) };
  if (E.hasAll(h, COST.dev) && state.devDeck.length && (!cities.length)) {
    // keep ore/wheat for a city if we are close
    const nc = needsFor(h, COST.city); const close = Object.values(nc).reduce((a, b) => a + b, 0) <= 1;
    if (!close || p.pieces.cities === 0 || !E.legalCities(state, seat).length) return { type: 'buyDev' };
  }
  // late-game road push when everything else is blocked
  if (roadOpts.length && E.hasAll(h, COST.road) && p.pieces.settlements === 0 && p.pieces.roads > 0 && E.handCount(h) > 6) return { type: 'buildRoad', edge: bestRoad(state, seat, roadOpts) };

  // bank trade toward the first reachable goal
  const order = [];
  if (p.pieces.cities > 0 && E.legalCities(state, seat).length) order.push(COST.city);
  if (spots.length && p.pieces.settlements > 0) order.push(COST.settlement);
  if (!spots.length && roadOpts.length && p.pieces.settlements > 0) order.push(COST.road);
  if (state.devDeck.length) order.push(COST.dev);
  for (const goal of order) {
    const need = needsFor(h, goal);
    const missing = Object.keys(need);
    if (!missing.length) continue;
    for (const give of RES) {
      if (goal[give]) { if (h[give] - goal[give] < E.tradeRatio(state, seat, give)) continue; }
      if (h[give] < E.tradeRatio(state, seat, give)) continue;
      const get = missing.find(r => state.bank[r] > 0);
      if (get && get !== give) return { type: 'bankTrade', give, get };
    }
  }
  if (E.handCount(h) > 7 && roadOpts.length && E.hasAll(h, COST.road)) return { type: 'buildRoad', edge: bestRoad(state, seat, roadOpts) };
  return { type: 'endTurn' };
}

module.exports = { decide, vertexScore, decideLevel, normLevel, LEVELS };
