'use strict';
// Extreme bot: keeps the standard (Hard) bot's proven build order and adds short lookahead.
//
// Research: JSettlers' "smart" agent scores a candidate move by the estimated number of turns until
// 10 points after making it (WinGameETA), plans a best build plan a few builds ahead including the
// roads needed, and compares its race with the leader's. The catanatron bots simulate each legal
// action and score the result with a value function in victory-point units (production per resource,
// diversity, expansion, ports, hand readiness, dev cards, army and road races), with short lookahead
// for trades, knights and roads.
//
// Here: clone the state (it is plain JSON), play each candidate action, then play the rest of the
// turn with the Hard bot, and score the resulting position: points (plus likely hidden VP cards),
// production and resource diversity, reachable expansion spots, ports, hand readiness, army and road
// progress, minus a share of the strongest rival's score (so beating the leader matters).
const E = require('./engine');
const hard = require('./bot');
const { RES, PIPS } = E;
const G = (state) => E.geoOf(state.layout);

const W = {
  vp: 1.0,
  prod: 0.11,
  diversity: 0.12,
  spots: 0.05,
  port: 0.08,
  hand: 0.03,
  dev: 0.18,
  army: 0.06,
  road: 0.05,
  rival: 0.35,
  isle: 0.9, // Island Hopper: how close the nearest unsettled outer island is (1 = a house spot is ready)
};

// Public card counting: rebuilds what each player's hand COULD hold from the public log only (resource
// gains are logged with their cards, bank trades, player trades, builds and dev purchases are public).
// Hidden movements (a stolen card, discarded cards, dev-card types) only add uncertainty: for other
// players the count of each resource becomes a range [lo, hi] that always contains the truth.
// Own hand is exact. If the log was trimmed (games keep the last 200 lines) or something is unclear,
// the estimate degrades to "0 .. hand size" instead of guessing.
function namesOf(state) { return state.players.map(p => p.name); }
function parseBundle(txt) {
  const out = E.emptyHand(); let any = false;
  for (const m of txt.matchAll(/(\d+) (wood|brick|sheep|wheat|ore)/g)) { out[m[2]] += Number(m[1]); any = true; }
  return any ? out : null;
}
// Possible-hand model. For each player we keep the set of hands they could be holding given only the
// public log (what a careful human could work out): gains are logged with their cards, bank trades,
// player trades, builds and dev-card buys are public. Hidden movements (discards, steals) branch the
// set over the cards that could have moved. If the set would grow too large, or the log was trimmed
// (games keep the last 200 lines), we fall back to "0 .. hand size" rather than guess.
const SET_CAP = 1500;
// Incremental memory (per live game object): remembers the possible-hand sets and the last log id
// already folded in, so trimming the public log (last 200 lines) does not lose earlier public facts.
const memory = new WeakMap();
const hkey = (h) => RES.map(r => h[r]).join(',');
function hclone(h) { return { ...h }; }
function hcount(h) { return RES.reduce((a, r) => a + (h[r] || 0), 0); }
function countCards(state, seat) {
  const n = state.players.length;
  const names = namesOf(state);
  const byName = (x) => names.indexOf(x);
  // sets[i] = Map key -> hand
  let mem = memory.get(state);
  if (!mem || mem.n !== n) mem = { n, sets: state.players.map(() => new Map([[hkey(E.emptyHand()), E.emptyHand()]])), lastT: -1, fallback: false, freeRoads: 0 };
  const sets = mem.sets.map(m => new Map(m));
  let fallback = mem.fallback;
  let freeRoads = mem.freeRoads;
  const firstT = state.log.length ? state.log[0].t : 0;
  if (firstT > mem.lastT + 1) fallback = true; // entries were trimmed before we saw them
  const put = (m, h) => { if (RES.every(r => h[r] >= 0)) m.set(hkey(h), h); };
  const mapSet = (i, fn) => { const m = new Map(); for (const h of sets[i].values()) fn(h, m); sets[i] = m; if (m.size > SET_CAP) fallback = true; };
  const addAll = (i, b) => mapSet(i, (h, m) => { const c = hclone(h); for (const r of RES) c[r] += b[r] || 0; put(m, c); });
  const subAll = (i, b) => mapSet(i, (h, m) => { const c = hclone(h); for (const r of RES) c[r] -= b[r] || 0; put(m, c); });
  const loseUnseen = (i, k) => mapSet(i, (h, m) => {
    // remove k cards of unknown types: every combination
    const rec = (idx, left, cur) => {
      if (idx === RES.length) { if (left === 0) put(m, cur); return; }
      const r = RES[idx];
      for (let take = 0; take <= Math.min(left, cur[r]); take++) { const c = hclone(cur); c[r] -= take; rec(idx + 1, left - take, c); }
    };
    rec(0, k, hclone(h));
  });
  const gainUnknown = (i) => mapSet(i, (h, m) => { for (const r of RES) { const c = hclone(h); c[r] += 1; put(m, c); } });
  for (const e of state.log) {
    if (fallback) break;
    if (e.t <= mem.lastT) continue;
    const t = e.text || '';
    if (e.k === 'gain' && e.got && e.seat !== null) { addAll(e.seat, e.got); continue; }
    let m;
    if ((m = t.match(/^(.*) traded (\d+) (wood|brick|sheep|wheat|ore) with the bank for (\d+) (wood|brick|sheep|wheat|ore)\.$/))) {
      const i = byName(m[1]); if (i < 0) { fallback = true; continue; }
      subAll(i, { [m[3]]: Number(m[2]) }); addAll(i, { [m[5]]: Number(m[4]) }); continue;
    }
    if ((m = t.match(/^(.*) traded (.+) to (.*) for (.+)\.$/))) {
      const i = byName(m[1]), j = byName(m[3]), give = parseBundle(m[2]), want = parseBundle(m[4]);
      if (i < 0 || j < 0 || !give || !want) { fallback = true; continue; }
      subAll(i, give); addAll(i, want); subAll(j, want); addAll(j, give);
      continue;
    }
    if (/ played Road Building\.$/.test(t)) { freeRoads = 2; continue; }
    if ((m = t.match(/^(.*) built a (road|settlement|city)\.$/))) {
      const i = byName(m[1]); if (i < 0) { fallback = true; continue; }
      if (m[2] === 'road' && freeRoads > 0) { freeRoads--; continue; } // Road Building roads are free
      subAll(i, E.COST[m[2]]); continue;
    }
    if (/ rolled /.test(t)) freeRoads = 0;
    if ((m = t.match(/^(.*) bought a development card\.$/))) {
      const i = byName(m[1]); if (i < 0) { fallback = true; continue; }
      subAll(i, E.COST.dev); continue;
    }
    if ((m = t.match(/^(.*) discarded (\d+)\.$/))) {
      const i = byName(m[1]); if (i < 0) { fallback = true; continue; }
      loseUnseen(i, Number(m[2])); continue;
    }
    if ((m = t.match(/^(.*) moved the bandit and stole a card from (.*)\.$/))) {
      const i = byName(m[1]), j = byName(m[2]); if (i < 0 || j < 0) { fallback = true; continue; }
      // the stolen card's type is hidden: branch the victim over which card left and the thief over which arrived
      const victimHands = [...sets[j].values()];
      const vm = new Map(); const stolenTypes = new Set();
      for (const h of victimHands) for (const r of RES) if (h[r] > 0) { const c = hclone(h); c[r]--; put(vm, c); stolenTypes.add(r); }
      if (!victimHands.length) { fallback = true; continue; }
      if (vm.size) sets[j] = vm; // (if the victim had nothing, no card moved)
      if (vm.size) {
        const tm = new Map();
        for (const h of sets[i].values()) for (const r of stolenTypes) { const c = hclone(h); c[r]++; put(tm, c); }
        sets[i] = tm;
      }
      continue;
    }
    if ((m = t.match(/^(.*) played Year of Plenty for (wood|brick|sheep|wheat|ore) and (wood|brick|sheep|wheat|ore)\.$/))) {
      const i = byName(m[1]); if (i < 0) { fallback = true; continue; }
      addAll(i, { [m[2]]: 1 }); addAll(i, { [m[3]]: 1 }); continue;
    }
    if ((m = t.match(/^(.*) played Monopoly on (wood|brick|sheep|wheat|ore) and took (\d+)\.$/))) {
      const i = byName(m[1]); if (i < 0) { fallback = true; continue; }
      addAll(i, { [m[2]]: Number(m[3]) });
      for (let j = 0; j < n; j++) if (j !== i) mapSet(j, (h, mm) => { const c = hclone(h); c[m[2]] = 0; put(mm, c); });
      continue;
    }
  }
  const lastT = state.log.length ? state.log[state.log.length - 1].t : mem.lastT;
  memory.set(state, { n, sets: sets.map(m => new Map(m)), lastT: Math.max(mem.lastT, lastT), fallback, freeRoads });
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = state.players[i];
    const total = E.handCount(p.hand);
    if (i === seat) { out.push({ lo: { ...p.hand }, hi: { ...p.hand }, exact: true }); continue; }
    const L = E.emptyHand(), H = E.emptyHand();
    // keep only possible hands with the public card count
    const ok = [...sets[i].values()].filter(h => hcount(h) === total);
    if (fallback || !ok.length) { for (const r of RES) { L[r] = 0; H[r] = total; } out.push({ lo: L, hi: H, exact: false }); continue; }
    for (const r of RES) { L[r] = Math.min(...ok.map(h => h[r])); H[r] = Math.max(...ok.map(h => h[r])); }
    out.push({ lo: L, hi: H, exact: false, hands: ok });
  }
  return out;
}

// A private "what if" copy of the game. It never lets the bot peek at hidden information: opponents'
// hands are re-dealt at random inside the ranges a careful player could work out from the public log
// (with the same card counts), their dev cards become generic cards, the dev deck is reshuffled, and
// the RNG is reseeded, so dice, steals and dev-card draws in the lookahead are samples, not the real
// upcoming outcomes. Public facts (board, buildings, roads, counts) are exact.

function mkRand(seed) {
  let x = seed >>> 0 || 0x1234abcd;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
}
function determinize(c, seat, counts, simRand) {
  c.seed = Math.floor(simRand() * 4294967296) >>> 0;
  // the dev deck's contents are hidden: rebuild it from the public count of cards left, using the
  // standard mix of card types, then shuffle (so the real deck order/composition is never used)
  {
    const left = c.devDeck.length;
    const mix = E.RULES[c.layout || 'classic'].dev;
    const types = Object.keys(mix);
    const totalMix = types.reduce((a, t) => a + mix[t], 0);
    const deck = [];
    for (const t of types) for (let q = 0; q < Math.round(mix[t] / totalMix * left); q++) deck.push(t);
    while (deck.length > left) deck.pop();
    while (deck.length < left) deck.push('knight');
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(simRand() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    c.devDeck = deck;
  }
  c.players.forEach((p, i) => {
    if (i === seat) return;
    if (counts && counts[i] && !counts[i].exact) {
      if (counts[i].hands && counts[i].hands.length) {
        // pick one of the hands that are possible given the public log
        p.hand = { ...counts[i].hands[Math.floor(simRand() * counts[i].hands.length)] };
      } else {
        const nn = E.handCount(p.hand);
        p.hand = E.emptyHand();
        for (let k = 0; k < nn; k++) p.hand[RES[Math.floor(simRand() * RES.length)]]++;
      }
    } else if (counts) { /* keep */ } else {
      const nn = E.handCount(p.hand);
      p.hand = E.emptyHand();
      for (let k = 0; k < nn; k++) p.hand[RES[Math.floor(simRand() * RES.length)]]++;
    }
    p.dev = p.dev.map(d => ({ type: 'knight', turn: d.turn }));
  });
  return c;
}
function clone(state, seat, counts, simRand) {
  return determinize(JSON.parse(JSON.stringify(state)), seat, counts, simRand || mkRand(1));
}

function prodOf(state, seat) {
  const out = E.emptyHand();
  for (const [v, b] of Object.entries(state.buildings)) {
    if (b.owner !== seat) continue;
    const k = b.type === 'city' ? 2 : 1;
    for (const hi of G(state).vertices[v].hexes) {
      const h = state.board.hexes[hi];
      if (!h.res || h.res === 'desert') continue;
      let p = PIPS[h.num] || 0;
      if (hi === state.robber) p *= 0.5;
      out[h.res] += p * k;
    }
  }
  return out;
}

function scoreSeat(state, seat, self) {
  const p = state.players[seat];
  const prod = prodOf(state, seat);
  const total = RES.reduce((a, r) => a + prod[r], 0);
  const kinds = RES.filter(r => prod[r] > 0).length;
  let ports = 0;
  for (const pt of state.board.ports) {
    if (pt.v.some(v => state.buildings[v] && state.buildings[v].owner === seat)) {
      ports += pt.type === 'any' ? 0.6 : 0.3 + prod[pt.type] / 10;
    }
  }
  const spots = E.legalSettlements(state, seat, false).length;
  const reach = E.legalRoads(state, seat).length ? 0.5 : 0;
  const vp = seat === self ? E.totalVP(state, seat) : E.publicVP(state, seat); // own hidden VP cards count; rivals' stay hidden
  const dev = seat === self ? p.dev.filter(d => d.type !== 'vp').length : p.dev.length;
  const road = E.roadLength(state, seat);
  const isleReach = state.mode === 'isles' ? require('./bot-isles').islandReach(state, seat) : 0;
  return W.isle * isleReach + W.vp * vp + W.prod * total + W.diversity * kinds + W.spots * Math.min(spots + reach, 4)
    + W.port * ports + W.hand * Math.min(E.handCount(p.hand), 8) + W.dev * dev
    + W.army * Math.min(p.knights, 4) + W.road * Math.min(road, 8);
}

function positionValue(state, seat) {
  const mine = scoreSeat(state, seat, seat);
  let rival = -Infinity;
  state.players.forEach((_, i) => { if (i !== seat) rival = Math.max(rival, scoreSeat(state, i, seat)); });
  return mine - W.rival * rival;
}

// Finish this seat's turn using the Hard bot (bounded).
function finishTurn(state, seat) {
  const turnNo = state.turnNo, pair = state.pair ? state.pair.seat : null;
  for (let i = 0; i < 14; i++) {
    if (state.phase === 'over') return;
    if (state.turnNo !== turnNo || (state.pair ? state.pair.seat : null) !== pair) return;
    let a = null;
    if (state.step === 'discard') {
      const owed = Object.keys(state.pending.discard).map(Number);
      if (!owed.length) return;
      a = hard.decide(state, owed[0]);
      if (!a) return;
      try { E.apply(state, owed[0], a); } catch { return; }
      continue;
    }
    if (state.step === 'roll' && state.current === seat) { try { E.apply(state, seat, { type: 'roll' }, { dice: [3, 5] }); } catch { return; } continue; }
    if (state.current !== seat) return;
    a = hard.decide(state, seat);
    if (!a) return;
    if (a.type === 'offerTrade') a = { type: 'endTurn' };
    try { E.apply(state, seat, a); } catch { return; }
    if (a.type === 'endTurn') return;
  }
}

function candidates(state, seat, base) {
  const out = [];
  const push = (a) => { if (a && !out.some(o => JSON.stringify(o) === JSON.stringify(a))) out.push(a); };
  push(base);
  const p = state.players[seat];
  if (state.step === 'setupSettlement') {
    for (const v of E.legalSettlements(state, seat, true)) push({ type: 'setupSettlement', vertex: v });
    return out;
  }
  if (state.step === 'setupRoad') {
    for (const e of E.legalRoads(state, seat, state.setup.lastVertex)) push({ type: 'setupRoad', edge: e });
    return out;
  }
  if (state.step === 'robber') {
    for (let h = 0; h < state.board.hexes.length; h++) {
      if (h === state.robber) continue;
      const victims = E.robberVictims(state, seat, h);
      if (!victims.length) push({ type: 'moveRobber', hex: h });
      for (const v of victims) push({ type: 'moveRobber', hex: h, victim: v });
    }
    return out;
  }
  if (state.step === 'roadBuilding') {
    for (const e of E.legalRoads(state, seat)) push({ type: 'buildRoad', edge: e });
    push({ type: 'endRoadBuilding' });
    return out;
  }
  if (state.step !== 'main' || state.trade && state.trade.from === seat) return out;
  const h = p.hand;
  if (E.hasAll(h, E.COST.city) && p.pieces.cities > 0) for (const v of E.legalCities(state, seat)) push({ type: 'buildCity', vertex: v });
  if (E.hasAll(h, E.COST.settlement) && p.pieces.settlements > 0) for (const v of E.legalSettlements(state, seat, false)) push({ type: 'buildSettlement', vertex: v });
  if (E.hasAll(h, E.COST.road) && p.pieces.roads > 0) for (const e of E.legalRoads(state, seat)) push({ type: 'buildRoad', edge: e });
  if (E.hasAll(h, E.COST.dev) && state.devDeck.length) push({ type: 'buyDev' });
  if (state.mode === 'isles' && E.hasAll(h, E.SHIP_COST) && p.pieces.ships > 0) {
    // boats: the few best sea edges by reach toward a new island (all of them would be too slow)
    const isl = require('./bot-isles');
    for (const e of isl.topShips(state, seat, E.legalShips(state, seat), 3)) push({ type: 'buildShip', edge: e });
  }
  for (const give of RES) {
    const ratio = E.tradeRatio(state, seat, give);
    if ((h[give] || 0) < ratio) continue;
    for (const get of RES) if (get !== give && state.bank[get] > 0) push({ type: 'bankTrade', give, get });
  }
  const canDev = (t) => p.devPlayedTurn !== state.turnNo && p.dev.some(d => d.type === t && d.turn < state.turnNo);
  if (canDev('knight')) push({ type: 'playKnight' });
  push({ type: 'endTurn' });
  return out;
}

// How many sampled "worlds" (possible hidden hands + dice) each candidate is tried in. All candidates
// are tried in the SAME worlds, so luck cancels out of the comparison.
const WORLDS = 3;
function planAction(state, seat, base) {
  const cands = candidates(state, seat, base);
  if (cands.length <= 1) return base;
  const counts = countCards(state, seat);
  const worlds = [];
  for (let w = 0; w < WORLDS; w++) {
    const rnd = mkRand((0x9e3779b9 ^ (w * 0x85ebca6b) ^ ((state.turnNo || 0) * 2654435761) ^ (seat * 40503)) >>> 0);
    worlds.push(clone(state, seat, counts, rnd));
  }
  let best = base, bs = -Infinity;
  for (const a of cands) {
    let sum = 0, ok = 0;
    for (const w of worlds) {
      const c = JSON.parse(JSON.stringify(w));
      try { E.apply(c, seat, a); } catch { continue; }
      if (a.type !== 'endTurn') finishTurn(c, seat);
      sum += positionValue(c, seat); ok++;
    }
    if (!ok) continue;
    let v = sum / ok;
    if (base && JSON.stringify(a) === JSON.stringify(base)) v += 0.02; // tie -> Hard's choice
    if (v > bs) { bs = v; best = a; }
  }
  return best;
}

function decide(state, seat) {
  const base = hard.decide(state, seat);
  if (!base || state.phase === 'over') return base;
  // only plan the current player's own decisions (not discards or answers to other players' trades)
  if (state.step === 'discard') return base;
  if (seat !== state.current) return base;
  if (state.step === 'roll') return base;
  return planAction(state, seat, base);
}

module.exports = { decide, positionValue, scoreSeat, W, countCards };
