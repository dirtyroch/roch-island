'use strict';
// Server-authoritative rules engine. Pure functions over a plain JSON state.
// apply(state, seat, action, opts) validates and mutates state, throwing RuleError on illegal moves.

const { GEO, GEO6, geoOf } = require('./board');
const M = require('./modes');

const RES = ['wood', 'brick', 'sheep', 'wheat', 'ore'];
// Two islands. classic = the base game (3-4 players). big = the official 5-6 Player Extension:
// 30 tiles (2 deserts), 28 number tokens, 11 harbors, 24 of each resource, 34 development cards.
const RULES = {
  classic: {
    terrain: { wood: 4, sheep: 4, wheat: 4, brick: 3, ore: 3, desert: 1 },
    numbers: [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12],
    portTypes: ['any', 'any', 'any', 'any', 'wood', 'brick', 'sheep', 'wheat', 'ore'],
    portSlots: [0, 3, 7, 10, 13, 17, 20, 23, 27], // indexes into the 30 clockwise coastal edges
    dev: { knight: 14, vp: 5, roadBuilding: 2, yearOfPlenty: 2, monopoly: 2 },
    bank: 19,
  },
  big: {
    terrain: { wood: 6, sheep: 6, wheat: 6, brick: 5, ore: 5, desert: 2 },
    numbers: [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12],
    portTypes: ['any', 'any', 'any', 'any', 'any', 'wood', 'brick', 'sheep', 'sheep', 'wheat', 'ore'],
    portSlots: [0, 3, 7, 10, 14, 17, 21, 24, 28, 31, 35], // indexes into the 38 clockwise coastal edges
    dev: { knight: 20, vp: 5, roadBuilding: 3, yearOfPlenty: 3, monopoly: 3 },
    bank: 24,
  },
};
RULES.isles = RULES.classic; RULES.isles6 = RULES.big; // Island Hopper uses the same decks and bank
const layoutFor = (n) => (n >= 5 ? 'big' : 'classic');
const G = (state) => geoOf(state.layout);
const TERRAIN = RULES.classic.terrain;
const NUMBERS = RULES.classic.numbers;
const DEV_DECK = RULES.classic.dev;
const COST = {
  road: { wood: 1, brick: 1 },
  settlement: { wood: 1, brick: 1, sheep: 1, wheat: 1 },
  city: { wheat: 2, ore: 3 },
  dev: { sheep: 1, wheat: 1, ore: 1 },
};
const PIECES = { roads: 15, settlements: 5, cities: 4 };
const WIN_VP = 10;
const PIPS = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };

class RuleError extends Error {}
const fail = (msg) => { throw new RuleError(msg); };

// ---------- RNG (seeded, stored in state so games are reproducible) ----------
function nextRand(state) {
  let t = (state.seed = (state.seed + 0x6D2B79F5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const randInt = (state, n) => Math.floor(nextRand(state) * n);
function shuffle(state, arr) {
  for (let i = arr.length - 1; i > 0; i--) { const j = randInt(state, i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
}

const emptyHand = () => ({ wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 });
const handCount = (h) => RES.reduce((s, r) => s + (h[r] || 0), 0);
const hasAll = (h, cost) => Object.entries(cost).every(([r, n]) => (h[r] || 0) >= n);
function pay(state, p, cost) { for (const [r, n] of Object.entries(cost)) { p.hand[r] -= n; state.bank[r] += n; } }
function isResBundle(b) {
  if (!b || typeof b !== 'object') return false;
  for (const [k, v] of Object.entries(b)) if (!RES.includes(k) || !Number.isInteger(v) || v < 0 || v > 24) return false;
  return true;
}
const cleanBundle = (b) => { const o = emptyHand(); for (const r of RES) o[r] = (b && b[r]) || 0; return o; };

// ---------- board generation ----------
function generateBoard(state) {
  if (M.isIsles(state)) return M.generateIslesBoard(state, { geoOf, shuffle, randInt });
  if (state.layout === 'big') return generateBigBoard(state);
  const R = RULES.classic, geo = GEO;
  for (let attempt = 0; attempt < 1000; attempt++) {
    const terr = [];
    for (const [t, n] of Object.entries(R.terrain)) for (let i = 0; i < n; i++) terr.push(t);
    shuffle(state, terr);
    const nums = shuffle(state, R.numbers.slice());
    let k = 0;
    const hexes = terr.map(t => ({ res: t, num: t === 'desert' ? null : nums[k++] }));
    if (!redsApart(hexes, geo)) continue;
    return { hexes, ports: placePorts(state, R, geo) };
  }
  throw new Error('board generation failed');
}
function placePorts(state, R, geo) {
  const types = shuffle(state, R.portTypes.slice());
  return R.portSlots.map((slot, i) => ({ edge: geo.coastal[slot], type: types[i], v: geo.edges[geo.coastal[slot]].v.slice() }));
}
// The big island has three of most numbers, so it is kept fair on purpose: the two deserts never
// touch, no three touching tiles share a resource, 6s and 8s never touch, and the same number
// never sits on two touching tiles. Terrain is shuffled until it passes; numbers are then dealt
// by a seeded backtracking search, so a valid board always comes out quickly.
function generateBigBoard(state) {
  const R = RULES.big, geo = GEO6, H = geo.hexes;
  for (let attempt = 0; attempt < 2000; attempt++) {
    const terr = [];
    for (const [t, n] of Object.entries(R.terrain)) for (let i = 0; i < n; i++) terr.push(t);
    shuffle(state, terr);
    if (!terrainFair(terr, geo)) continue;
    const nums = dealNumbers(state, terr, geo, R.numbers);
    if (!nums) continue;
    const hexes = terr.map((t, i) => ({ res: t, num: nums[i] }));
    return { hexes, ports: placePorts(state, R, geo) };
  }
  throw new Error('board generation failed');
}
function terrainFair(terr, geo) {
  for (let i = 0; i < terr.length; i++) for (const j of geo.hexes[i].adj) {
    if (terr[i] === 'desert' && terr[j] === 'desert') return false;
    if (j > i && terr[i] === terr[j] && geo.hexes[i].adj.some(k => k !== j && terr[k] === terr[i] && geo.hexes[j].adj.includes(k))) return false;
  }
  return true;
}
function dealNumbers(state, terr, geo, numbers) {
  const slots = shuffle(state, terr.map((t, i) => i).filter(i => terr[i] !== 'desert'));
  const left = {};
  for (const n of numbers) left[n] = (left[n] || 0) + 1;
  const kinds = Object.keys(left).map(Number);
  const out = terr.map(() => null);
  const red = (n) => n === 6 || n === 8;
  let budget = 20000;
  const ok = (i, n) => geo.hexes[i].adj.every(j => out[j] === null || (out[j] !== n && !(red(n) && red(out[j]))));
  function go(k) {
    if (k === slots.length) return true;
    if (--budget < 0) return false;
    const i = slots[k];
    // place the reds first-come but try kinds in a seeded random order
    const order = shuffle(state, kinds.filter(n => left[n] > 0));
    for (const n of order) {
      if (!ok(i, n)) continue;
      out[i] = n; left[n]--;
      if (go(k + 1)) return true;
      out[i] = null; left[n]++;
    }
    return false;
  }
  return go(0) ? out : null;
}
function redsApart(hexes, geo = GEO) {
  for (let i = 0; i < hexes.length; i++) {
    if (hexes[i].num !== 6 && hexes[i].num !== 8) continue;
    for (const j of geo.hexes[i].adj) if (hexes[j].num === 6 || hexes[j].num === 8) return false;
  }
  return true;
}
// ---------- game creation ----------
function newGame(players, seed, opts = {}) {
  if (!Array.isArray(players) || players.length < 2 || players.length > 6) throw new Error('2-6 players');
  const mode = M.normMode(opts.mode);
  const rules = M.normRules(opts.rules);
  const layout = M.layoutFor(mode, players.length);
  const R = RULES[layout === 'isles6' ? 'big' : layout === 'isles' ? 'classic' : layout];
  const state = {
    v: 1, seed: (seed >>> 0) || 1, phase: 'setup', winner: null, mode, rules, harborBoss: { owner: null, pts: 0 }, layout, paired: layout === 'big' || layout === 'isles6', pair: null,
    players: players.map((p, i) => ({
      id: p.id, name: p.name, color: p.color, avatar: typeof p.avatar === 'string' ? p.avatar : null, bot: !!p.bot, seat: i,
      hand: emptyHand(), dev: [], knights: 0, pieces: { ...PIECES }, devPlayedTurn: -1,
    })),
    bank: { wood: R.bank, brick: R.bank, sheep: R.bank, wheat: R.bank, ore: R.bank },
    buildings: {}, roads: {},
    longestRoad: { owner: null, len: 0 }, largestArmy: { owner: null, size: 0 },
    turnNo: 0, current: 0, step: 'setupSettlement', dice: null,
    setup: null, pending: null, trade: null, log: [], rolls: 0, events: [], evN: 0,
    stats: players.map(() => ({ gained: 0, trades: 0, robbed: 0, stole: 0, roads: 0, settlements: 0, cities: 0, devBought: 0, knights: 0, sevens: 0 })),
  };
  state.board = generateBoard(state);
  if (M.isFishing(state)) { M.addFishing(state, { geoOf, shuffle }); state.boot = null; }
  if (M.isRivers(state)) M.addRiver(state, { geoOf, shuffle });
  state.robber = state.board.hexes.findIndex(h => h.res === 'desert' || h.res === 'lake');
  if (rules.blind) {
    // Blind Mode (fog of war): every land tile starts face-down; sea stays visible.
    for (const h of state.board.hexes) h.revealed = h.res === 'sea';
    state.robberMoved = false;
    log(state, null, 'Blind Mode: the land is hidden in fog. Build a settlement, road or boat next to a tile to reveal it.');
  }
  if (M.isIsles(state)) {
    // Island Hopper: boats, the pirate (starts on the open sea, away from every island), island bonuses
    state.ships = {}; state.shipBuilt = {}; state.isleBonus = state.players.map(() => []);
    for (const p of state.players) { p.pieces.ships = 15; p.shipMovedTurn = -1; }
    const geo = G(state), seas = geo.hexes.map((h, i) => i).filter(i => geo.island[i] < 0);
    const open = seas.filter(i => geo.hexes[i].adj.every(j => geo.island[j] < 0));
    state.pirate = (open.length ? open : seas)[Math.floor(((open.length ? open : seas).length - 1) / 2)];
  }
  const deck = [];
  for (const [t, n] of Object.entries(R.dev)) for (let i = 0; i < n; i++) deck.push(t);
  state.devDeck = shuffle(state, deck);
  const n = state.players.length;
  const order = [];
  for (let i = 0; i < n; i++) order.push(i);
  for (let i = n - 1; i >= 0; i--) order.push(i);
  state.setup = { order, idx: 0, lastVertex: null };
  state.current = order[0];
  log(state, null, 'Setup: place a settlement and a road. Order snakes back for the second round.');
  emit(state, 'start');
  return state;
}

// Structured, text-free events for the client to turn into sound. They carry no hidden information
// (no card identities), so every phone gets the same list. The server stays the only source of truth.
function emit(state, k, data) {
  state.evN = (state.evN || 0) + 1;
  state.events = state.events || [];
  state.events.push(Object.assign({ n: state.evN, k }, data || {}));
  if (state.events.length > 40) state.events.splice(0, state.events.length - 40);
  if (state.stats && data) {
    const st = (s) => (Number.isInteger(s) && state.stats[s]) ? state.stats[s] : null;
    if (k === 'gain' && data.got) {
      const a = st(data.seat);
      if (a) for (const n of Object.values(data.got)) a.gained += Number(n) || 0;
    } else if (k === 'build') {
      const a = st(data.seat);
      if (a) {
        if (data.piece === 'road') a.roads++;
        else if (data.piece === 'settlement') a.settlements++;
        else if (data.piece === 'city') a.cities++;
      }
    } else if (k === 'tradeDone') {
      const a = st(data.seat), b = st(data.with);
      if (a) a.trades++;
      if (b) b.trades++;
    } else if (k === 'bankTrade' && !data.card) {
      const a = st(data.seat);
      if (a) a.trades++;
    } else if (k === 'steal' && data.from != null) {
      const f = st(data.from), t = st(data.to);
      if (f) f.robbed++;
      if (t) t.stole++;
    } else if (k === 'devBuy') {
      const a = st(data.seat);
      if (a) a.devBought++;
    } else if (k === 'knight') {
      const a = st(data.seat);
      if (a) a.knights++;
    } else if (k === 'roll' && Array.isArray(data.dice) && (data.dice[0] + data.dice[1]) === 7) {
      const a = st(data.seat);
      if (a) a.sevens++;
    }
  }
}

// End-of-game Island Superlatives / Awards: deterministic, spread across seats when possible.
function computeSuperlatives(state) {
  const stats = state.stats || state.players.map(() => ({ gained: 0, trades: 0, robbed: 0, stole: 0, roads: 0, settlements: 0, cities: 0, devBought: 0, knights: 0, sevens: 0 }));
  const roadLens = state.roadLens || state.players.map(() => 0);
  const topBy = (scoreFn, minVal) => {
    let bestSeat = -1, bestVal = minVal - 1;
    for (let s = 0; s < state.players.length; s++) {
      const val = scoreFn(s);
      if (val > bestVal) { bestVal = val; bestSeat = s; }
    }
    return bestSeat >= 0 && bestVal >= minVal ? { seat: bestSeat, val: bestVal } : null;
  };
  const candidates = [
    {
      id: 'tradeBaron', icon: '🤝', title: 'Trade Baron',
      pick: topBy(s => (stats[s] && stats[s].trades) || 0, 1),
      detail: (v) => `${v} trade${v === 1 ? '' : 's'} completed`,
    },
    {
      id: 'roadKing', icon: '🛣️', title: 'Road King',
      pick: state.longestRoad && state.longestRoad.owner !== null
        ? { seat: state.longestRoad.owner, val: state.longestRoad.len }
        : topBy(s => Math.max(roadLens[s] || 0, (stats[s] && stats[s].roads) || 0), 3),
      detail: (v) => `${v}-road network`,
    },
    {
      id: 'knightCommander', icon: '🛡️', title: 'Knight Commander',
      pick: state.largestArmy && state.largestArmy.owner !== null
        ? { seat: state.largestArmy.owner, val: state.largestArmy.size }
        : topBy(s => Math.max((state.players[s] && state.players[s].knights) || 0, (stats[s] && stats[s].knights) || 0), 1),
      detail: (v) => `${v} knight${v === 1 ? '' : 's'} played`,
    },
    {
      id: 'robberMagnet', icon: '🤠', title: 'Robber Magnet',
      pick: topBy(s => (stats[s] && stats[s].robbed) || 0, 1),
      detail: (v) => `robbed ${v} time${v === 1 ? '' : 's'}`,
    },
    {
      id: 'resourceMogul', icon: '🌾', title: 'Resource Mogul',
      pick: topBy(s => (stats[s] && stats[s].gained) || 0, 1),
      detail: (v) => `${v} resource${v === 1 ? '' : 's'} harvested`,
    },
    {
      id: 'masterSchemer', icon: '🃏', title: 'Master Schemer',
      pick: topBy(s => (stats[s] && stats[s].devBought) || 0, 1),
      detail: (v) => `${v} dev card${v === 1 ? '' : 's'} bought`,
    },
    {
      id: 'banditCaller', icon: '🎲', title: 'Bandit Caller',
      pick: topBy(s => (stats[s] && stats[s].sevens) || 0, 2),
      detail: (v) => `rolled ${v} sevens`,
    },
  ].filter(c => c.pick);

  const chosen = [];
  const usedSeats = new Set();
  // First pass: prefer distinct seats so more players get an award
  for (const c of candidates) {
    if (chosen.length >= 4) break;
    if (!usedSeats.has(c.pick.seat)) {
      usedSeats.add(c.pick.seat);
      const p = state.players[c.pick.seat];
      chosen.push({ id: c.id, icon: c.icon, title: c.title, seat: c.pick.seat, name: p.name, color: p.color, detail: c.detail(c.pick.val) });
    }
  }
  // Second pass: fill up to 4 if fewer distinct seats qualified
  for (const c of candidates) {
    if (chosen.length >= 4) break;
    if (!chosen.some(x => x.id === c.id)) {
      const p = state.players[c.pick.seat];
      chosen.push({ id: c.id, icon: c.icon, title: c.title, seat: c.pick.seat, name: p.name, color: p.color, detail: c.detail(c.pick.val) });
    }
  }
  return chosen;
}

// `extra` carries structured, public facts for the client to draw icons from: a roll's dice
// ({ k: 'roll', dice }), a seven ({ k: 'seven' }), or what a player was handed ({ k: 'gain', got }).
function log(state, seat, text, extra) {
  state.logN = state.logN || 0;
  state.log.push(Object.assign({ t: state.logN++, seat, text }, extra || {}));
  if (state.log.length > 200) state.log.splice(0, state.log.length - 200);
}
const nm = (state, s) => state.players[s].name;

// Speed Mode: a clock ran out and the game moved on for someone. Public, so everyone sees why.
function noteTimeout(state, seat, kind, did, text) {
  log(state, seat, text, { k: 'timeout' });
  emit(state, 'timeout', { seat, kind, did: did.slice() });
}

// ---------- Blind Mode (fog of war) ----------
const blindOn = (state) => !!(state.rules && state.rules.blind);
const isHidden = (state, hi) => blindOn(state) && !!state.board.hexes[hi] && state.board.hexes[hi].revealed === false;
const TILE_WORD = { wood: 'wood', brick: 'brick', sheep: 'sheep', wheat: 'wheat', ore: 'ore', desert: 'the desert', lake: 'the lake' };
const tileWord = (h) => (TILE_WORD[h.res] || h.res) + (h.num ? ' ' + h.num : '');
// Flip hidden land tiles face-up for everyone and announce what was found.
function revealHexes(state, seat, hexes) {
  if (!blindOn(state)) return [];
  const got = [];
  for (const hi of hexes) if (isHidden(state, hi) && state.board.hexes[hi].res !== 'sea') { state.board.hexes[hi].revealed = true; got.push(hi); }
  if (got.length) {
    log(state, seat, 'Fog lifts: ' + nm(state, seat) + ' revealed ' + got.map(hi => tileWord(state.board.hexes[hi])).join(', ') + '.', { k: 'reveal' });
    emit(state, 'reveal', { seat, hexes: got });
  }
  return got;
}
const revealAtVertex = (state, seat, v) => revealHexes(state, seat, G(state).vertices[v].hexes);
const revealAtEdge = (state, seat, e) => revealHexes(state, seat, G(state).edges[e].hexes);
// Blind Mode: the bandit only goes to revealed land tiles (the pirate / sea as usual), unless no
// revealed land tile is allowed, in which case any tile is fine so the game never gets stuck.
function robberFogOk(state, seat, h) {
  if (!blindOn(state) || !isHidden(state, h)) return true;
  return !state.board.hexes.some((x, i) => x.res !== 'sea' && x.revealed !== false && i !== state.robber && robberOk(state, seat, i));
}
function publicBoard(state) {
  if (!blindOn(state) || state.phase === 'over') return state.board;
  if (!state.board.hexes.some((_, i) => isHidden(state, i))) return state.board;
  const b = Object.assign({}, state.board);
  b.hexes = state.board.hexes.map((h, i) => (isHidden(state, i) ? Object.assign({}, h, { res: 'fog', num: null, hidden: true, revealed: false }) : h));
  return b;
}
function publicRobber(state) {
  if (blindOn(state) && state.phase !== 'over' && state.robber !== null && state.robber !== undefined && isHidden(state, state.robber)) return null;
  return state.robber;
}

// ---------- placement legality ----------
function vertexFree(state, v) {
  if (state.buildings[v]) return false;
  return G(state).vertices[v].adj.every(a => !state.buildings[a]); // distance rule
}
function roadTouches(state, seat, v) {
  return G(state).vertices[v].edges.some(e => state.roads[e] === seat || (state.ships && state.ships[e] === seat));
}
// Island Hopper helpers: which hexes are land, and which edges are sea lanes.
const isLand = (state, hi) => !M.isIsles(state) || G(state).island[hi] >= 0;
const vertexOnLand = (state, v) => G(state).vertices[v].hexes.some(hi => isLand(state, hi));
const edgeOnLand = (state, e) => G(state).edges[e].hexes.some(hi => isLand(state, hi));
const edgeOnSea = (state, e) => { const hs = G(state).edges[e].hexes; return hs.some(hi => !isLand(state, hi)); };
const isRiver = (state, e) => !!(state.board && state.board.river && state.board.river.includes(e));
const onRiver = (state, v) => !!(state.board && state.board.river && state.board.river.some(e => G(state).edges[e].v.includes(v)));
function addCoins(state, seat, n, why) {
  state.coins[seat] += n;
  log(state, seat, `${nm(state, seat)} gets ${n} gold coin${n > 1 ? 's' : ''} (${why}).`);
  emit(state, 'coin', { seat, n });
}
const edgeTaken = (state, e) => state.roads[e] !== undefined || !!(state.ships && state.ships[e] !== undefined);
function canSettle(state, seat, v, setup) {
  if (!Number.isInteger(v) || v < 0 || v >= G(state).vertices.length) return false;
  if (!vertexFree(state, v)) return false;
  if (M.isIsles(state)) {
    if (!vertexOnLand(state, v)) return false;
    if (setup) return G(state).vertices[v].hexes.some(hi => G(state).island[hi] === 0);
  }
  if (setup) return true;
  return roadTouches(state, seat, v);
}
function canRoad(state, seat, e, fromVertex) {
  if (!Number.isInteger(e) || e < 0 || e >= G(state).edges.length) return false;
  if (edgeTaken(state, e)) return false;
  if (M.isIsles(state) && !edgeOnLand(state, e)) return false;
  if (isRiver(state, e) && !(state.step === 'main' && hasAll(state.players[seat].hand, M.BRIDGE_COST))) return false;
  const ends = G(state).edges[e].v;
  if (fromVertex !== undefined && fromVertex !== null) return ends.includes(fromVertex);
  return ends.some(v => {
    const b = state.buildings[v];
    if (b && b.owner === seat) return true;
    if (b && b.owner !== seat) return false; // can't build through an opponent's building
    return G(state).vertices[v].edges.some(o => o !== e && state.roads[o] === seat);
  });
}
function legalSettlements(state, seat, setup) {
  const out = [];
  for (let v = 0; v < G(state).vertices.length; v++) if (canSettle(state, seat, v, setup)) out.push(v);
  return out;
}
function legalRoads(state, seat, fromVertex) {
  const out = [];
  for (let e = 0; e < G(state).edges.length; e++) if (canRoad(state, seat, e, fromVertex)) out.push(e);
  return out;
}
// Boats: on an edge next to the sea, not next to the pirate, joined to your own house/city or to
// another of your boats (a boat line only meets a road at one of your buildings).
function canShip(state, seat, e, fromVertex, ignore) {
  if (!M.isIsles(state)) return false;
  if (!Number.isInteger(e) || e < 0 || e >= G(state).edges.length) return false;
  if (edgeTaken(state, e) || !edgeOnSea(state, e)) return false;
  if (G(state).edges[e].hexes.includes(state.pirate)) return false;
  const ends = G(state).edges[e].v;
  if (fromVertex !== undefined && fromVertex !== null) return ends.includes(fromVertex);
  return ends.some(v => {
    const b = state.buildings[v];
    if (b && b.owner === seat) return true;
    if (b) return false;
    return G(state).vertices[v].edges.some(o => o !== e && o !== ignore && state.ships[o] === seat);
  });
}
function legalShips(state, seat, fromVertex) {
  const out = [];
  if (!M.isIsles(state)) return out;
  for (let e = 0; e < G(state).edges.length; e++) if (canShip(state, seat, e, fromVertex)) out.push(e);
  return out;
}
// A boat can move if it was not built this turn, is not next to the pirate, and has an open end
// (an end with none of your buildings and none of your other boats).
function movableShips(state, seat) {
  if (!M.isIsles(state)) return [];
  const p = state.players[seat];
  if (p.shipMovedTurn === state.turnNo) return [];
  const out = [];
  for (const [k, o] of Object.entries(state.ships)) {
    const e = Number(k);
    if (o !== seat || state.shipBuilt[e] === state.turnNo) continue;
    if (G(state).edges[e].hexes.includes(state.pirate)) continue;
    const open = G(state).edges[e].v.some(v => {
      const b = state.buildings[v];
      if (b && b.owner === seat) return false;
      return !G(state).vertices[v].edges.some(o2 => o2 !== e && state.ships[o2] === seat);
    });
    if (open) out.push(e);
  }
  return out;
}
function shipTargets(state, seat, from) {
  const owner = state.ships[from];
  delete state.ships[from];
  const out = [];
  try { for (let e = 0; e < G(state).edges.length; e++) if (e !== from && canShip(state, seat, e, undefined, from)) out.push(e); } finally { state.ships[from] = owner; }
  return out;
}
function legalCities(state, seat) {
  return Object.entries(state.buildings).filter(([, b]) => b.owner === seat && b.type === 'settlement').map(([v]) => Number(v));
}

// ---------- ports ----------
function tradeRatio(state, seat, res) {
  let best = 4;
  for (const p of state.board.ports) {
    const own = p.v.some(v => state.buildings[v] && state.buildings[v].owner === seat);
    if (!own) continue;
    if (p.type === 'any') best = Math.min(best, 3);
    else if (p.type === res) best = 2;
  }
  return best;
}

// ---------- longest road ----------
function roadLength(state, seat) {
  if (M.isIsles(state)) return routeLength(state, seat);
  const mine = Object.keys(state.roads).map(Number).filter(e => state.roads[e] === seat);
  if (!mine.length) return 0;
  const set = new Set(mine);
  let best = 0;
  const blocked = (v) => state.buildings[v] && state.buildings[v].owner !== seat;
  const used = new Set();
  function dfs(v, len) {
    if (len > best) best = len;
    if (len > 0 && blocked(v)) return; // can't continue through an opponent's building
    for (const e of G(state).vertices[v].edges) {
      if (!set.has(e) || used.has(e)) continue;
      used.add(e);
      const [a, b] = G(state).edges[e].v;
      dfs(a === v ? b : a, len + 1);
      used.delete(e);
    }
  }
  const starts = new Set();
  for (const e of mine) for (const v of G(state).edges[e].v) starts.add(v);
  for (const v of starts) dfs(v, 0);
  return best;
}
// Island Hopper: Longest Route counts roads and boats; a road and a boat only join at your own building.
function routeLength(state, seat) {
  const kind = new Map();
  for (const [e, o] of Object.entries(state.roads)) if (o === seat) kind.set(Number(e), 'r');
  for (const [e, o] of Object.entries(state.ships || {})) if (o === seat) kind.set(Number(e), 's');
  if (!kind.size) return 0;
  let best = 0;
  const used = new Set();
  const own = (v) => state.buildings[v] && state.buildings[v].owner === seat;
  const blocked = (v) => state.buildings[v] && state.buildings[v].owner !== seat;
  function dfs(v, len, last) {
    if (len > best) best = len;
    if (len > 0 && blocked(v)) return;
    for (const e of G(state).vertices[v].edges) {
      const k = kind.get(e);
      if (!k || used.has(e)) continue;
      if (last && k !== last && !own(v)) continue;
      used.add(e);
      const [a, b] = G(state).edges[e].v;
      dfs(a === v ? b : a, len + 1, k);
      used.delete(e);
    }
  }
  const starts = new Set();
  for (const e of kind.keys()) for (const v of G(state).edges[e].v) starts.add(v);
  for (const v of starts) dfs(v, 0, null);
  return best;
}
function updateLongestRoad(state) {
  const lens = state.players.map((_, s) => roadLength(state, s));
  const holder = state.longestRoad.owner;
  const max = Math.max(...lens);
  let owner = null;
  if (holder !== null && lens[holder] >= 5 && lens[holder] === max) owner = holder;
  else if (max >= 5) {
    const top = lens.map((l, s) => (l === max ? s : -1)).filter(s => s >= 0);
    owner = top.length === 1 ? top[0] : null;
  }
  if (owner !== holder) {
    if (owner !== null) { log(state, owner, `${nm(state, owner)} takes Longest Road (${lens[owner]}).`); emit(state, 'achieve', { seat: owner, what: 'road' }); }
    else log(state, null, 'Nobody holds Longest Road now.');
  }
  state.longestRoad = { owner, len: owner !== null ? lens[owner] : 0 };
  state.roadLens = lens;
}
function updateLargestArmy(state, seat) {
  const p = state.players[seat];
  const cur = state.largestArmy;
  if (p.knights >= 3 && (cur.owner === null ? true : (cur.owner !== seat && p.knights > cur.size))) {
    state.largestArmy = { owner: seat, size: p.knights };
    log(state, seat, `${p.name} takes Largest Army (${p.knights}).`);
    emit(state, 'achieve', { seat, what: 'army' });
  } else if (cur.owner === seat) cur.size = p.knights;
}

// Points this seat needs to win: the mode's goal, +1 with Harbor Boss, +1 while holding the old boot.
function goalFor(state, s) {
  return M.winVP(state) + (state.rules && state.rules.harborBoss ? 1 : 0) + (state.boot !== undefined && state.boot !== null && state.boot === s ? 1 : 0);
}
// The old boot can be passed to a player with at least as many (public) points as you.
function bootTargets(state, seat) {
  if (state.boot !== seat || state.step !== 'main' || state.current !== seat) return [];
  const mine = publicVP(state, seat);
  return state.players.map((_, s) => s).filter(s => s !== seat && publicVP(state, s) >= mine);
}

// River Bridges: the one player with the most coins (at least 3) is the richest.
function richest(state) {
  if (!state.coins) return null;
  const max = Math.max(...state.coins);
  if (max < 3) return null;
  const top = state.coins.map((c, s) => (c === max ? s : -1)).filter(s => s >= 0);
  return top.length === 1 ? top[0] : null;
}

// ---------- Fishing Village ----------
function catchFish(state, roll) {
  const got = state.players.map(() => 0);
  const pay = (v) => { const b = state.buildings[v]; if (b) got[b.owner] += b.type === 'city' ? 2 : 1; };
  for (const f of state.board.fishing) if (f.num === roll) f.v.forEach(pay);
  const lake = state.board.hexes.findIndex(h => h.res === 'lake');
  if ([2, 3, 11, 12].includes(roll) && lake >= 0 && state.robber !== lake) G(state).hexes[lake].vertices.forEach(pay);
  got.forEach((n, s) => {
    if (!n) return;
    state.fish[s] += n; log(state, s, `${nm(state, s)} caught ${n} fish.`); emit(state, 'fish', { seat: s, n });
    // the old boot: while nobody has it, any catch can drag it up (1 in 12). Its holder needs 1 more point to win.
    if (state.boot === null && randInt(state, 12) === 0) {
      state.boot = s;
      log(state, s, `${nm(state, s)} fished up the old boot! They need 1 more point to win until they pass it on.`);
      emit(state, 'boot', { seat: s });
    }
  });
}
function fishOptions(state, seat) {
  if (!M.isFishing(state) || state.step !== 'main' || seat !== state.current) return [];
  const f = state.fish[seat], C = M.FISH_COST, p = state.players[seat];
  const lake = state.board.hexes.findIndex(h => h.res === 'lake');
  const out = [];
  if (f >= C.lake && state.robber !== lake) out.push('lake');
  if (f >= C.steal && state.players.some((o, s) => s !== seat && handCount(o.hand) > 0)) out.push('steal');
  if (f >= C.resource && RES.some(r => state.bank[r] > 0)) out.push('resource');
  if (f >= C.road && p.pieces.roads > 0 && legalRoads(state, seat).length) out.push('road');
  if (f >= C.dev && state.devDeck.length) out.push('dev');
  return out;
}

// ---------- Harbor Boss house rule ----------
// Harbor points: a settlement on a harbor = 1, a city on a harbor = 2. The most (at least 3) holds
// Harbor Boss for +2 points; a tie leaves it with whoever had it first. The goal goes up by 1.
function harborPoints(state, seat) {
  let n = 0;
  const seen = new Set();
  for (const pt of state.board.ports) for (const v of pt.v) {
    if (seen.has(v)) continue; seen.add(v);
    const b = state.buildings[v];
    if (b && b.owner === seat) n += b.type === 'city' ? 2 : 1;
  }
  return n;
}
function updateHarborBoss(state) {
  if (!state.rules || !state.rules.harborBoss) return;
  const pts = state.players.map((_, s) => harborPoints(state, s));
  const cur = state.harborBoss.owner;
  const max = Math.max(...pts);
  let owner = cur;
  if (cur !== null && pts[cur] < max) owner = null;
  if (owner === null && max >= 3) { const top = pts.map((x, s) => (x === max ? s : -1)).filter(s => s >= 0); owner = top.length === 1 ? top[0] : (cur !== null && top.includes(cur) ? cur : null); }
  if (cur !== null && max < 3) owner = null;
  if (owner !== cur && owner !== null) { log(state, owner, `${nm(state, owner)} is Harbor Boss (${pts[owner]} harbor points).`); emit(state, 'achieve', { seat: owner, what: 'harbor' }); }
  state.harborBoss = { owner, pts: owner !== null ? pts[owner] : 0 };
  state.harborPts = pts;
}
// Gentle Bandit house rule: the bandit (and pirate) can't go next to anyone with 2 points or fewer,
// unless every tile is like that.
function robberOk(state, seat, h) {
  if (!state.rules || !state.rules.gentleBandit) return true;
  const near = (hex) => {
    const out = new Set();
    for (const v of G(state).hexes[hex].vertices) { const b = state.buildings[v]; if (b && b.owner !== seat) out.add(b.owner); }
    if (state.ships) for (const e of G(state).hexes[hex].edges) { const o = state.ships[e]; if (o !== undefined && o !== seat) out.add(o); }
    return [...out];
  };
  const small = (s) => publicVP(state, s) <= 2;
  if (!near(h).some(small)) return true;
  // fallback: if no tile is allowed, any tile is
  return !state.board.hexes.some((_, i) => i !== h && i !== state.robber && i !== state.pirate && !near(i).some(small));
}

// ---------- scoring ----------
function publicVP(state, seat) {
  let vp = 0;
  for (const b of Object.values(state.buildings)) if (b.owner === seat) vp += b.type === 'city' ? 2 : 1;
  if (state.longestRoad.owner === seat) vp += 2;
  if (state.largestArmy.owner === seat) vp += 2;
  if (state.isleBonus) vp += 2 * state.isleBonus[seat].length;
  if (state.harborBoss && state.harborBoss.owner === seat) vp += 2;
  if (state.coins && richest(state) === seat) vp += 1;
  return vp;
}
const totalVP = (state, seat) => publicVP(state, seat) + state.players[seat].dev.filter(d => d.type === 'vp').length;
function checkWin(state) {
  if (state.phase !== 'main') return;
  const s = state.current;
  if (totalVP(state, s) >= goalFor(state, s)) {
    state.phase = 'over';
    state.winner = s;
    state.step = 'over';
    log(state, s, `${nm(state, s)} wins with ${totalVP(state, s)} points!`);
    emit(state, 'win', { seat: s });
  }
}

// ---------- production ----------
function produce(state, roll) {
  const owed = state.players.map(() => emptyHand());
  state.board.hexes.forEach((h, hi) => {
    if (h.num !== roll || hi === state.robber) return;
    for (const v of G(state).hexes[hi].vertices) {
      const b = state.buildings[v];
      if (b) owed[b.owner][h.res] += b.type === 'city' ? 2 : 1;
    }
  });
  const gains = state.players.map(() => emptyHand());
  for (const r of RES) {
    const total = owed.reduce((s, o) => s + o[r], 0);
    if (!total) continue;
    const who = owed.map((o, s) => (o[r] ? s : -1)).filter(s => s >= 0);
    if (total <= state.bank[r]) {
      for (const s of who) gains[s][r] = owed[s][r];
    } else if (who.length === 1) {
      gains[who[0]][r] = state.bank[r]; // single player gets whatever is left
      log(state, null, `The bank is short on ${r}.`);
    } else log(state, null, `The bank is short on ${r}, so nobody gets any.`);
    for (const s of who) { state.players[s].hand[r] += gains[s][r]; state.bank[r] -= gains[s][r]; }
  }
  state.lastGains = gains;
  gains.forEach((g, s) => {
    if (RES.some(r => g[r])) emit(state, 'gain', { seat: s, res: RES.filter(r => g[r]), got: Object.fromEntries(RES.filter(r => g[r]).map(r => [r, g[r]])) });
    const parts = RES.filter(r => g[r]).map(r => `${g[r]} ${r}`);
    if (parts.length) log(state, s, `${nm(state, s)} gets ${parts.join(', ')}.`, { k: 'gain', got: Object.fromEntries(RES.filter(r => g[r]).map(r => [r, g[r]])) });
  });
}

// ---------- robber ----------
function robberVictims(state, seat, hex) {
  const out = new Set();
  if (M.isIsles(state) && !isLand(state, hex)) {
    // the pirate robs boat owners next to its sea tile
    for (const e of G(state).hexes[hex].edges) {
      const o = state.ships[e];
      if (o !== undefined && o !== seat && handCount(state.players[o].hand) > 0) out.add(o);
    }
    return [...out];
  }
  for (const v of G(state).hexes[hex].vertices) {
    const b = state.buildings[v];
    if (b && b.owner !== seat && handCount(state.players[b.owner].hand) > 0) out.add(b.owner);
  }
  return [...out];
}
function stealRandom(state, from, to) {
  const h = state.players[from].hand;
  const pool = [];
  for (const r of RES) for (let i = 0; i < h[r]; i++) pool.push(r);
  if (!pool.length) return null;
  const r = pool[randInt(state, pool.length)];
  h[r]--; state.players[to].hand[r]++;
  return r;
}

const SHIP_COST = { wood: 1, sheep: 1 };
function endFreeIfDone(state, seat) {
  const p = state.players[seat];
  const roadsLeft = p.pieces.roads > 0 && legalRoads(state, seat).length;
  const shipsLeft = (p.pieces.ships || 0) > 0 && legalShips(state, seat).length;
  if (state.pending.freeRoads <= 0 || (!roadsLeft && !shipsLeft)) { state.step = state.pending.after; state.pending = null; }
}

// ---------- turn flow helpers ----------
function requireTurn(state, seat) { if (seat !== state.current) fail('Not your turn.'); }
function requireStep(state, ...steps) { if (!steps.includes(state.step)) fail('You can’t do that right now.'); }
function canPlayDev(state, seat, type) {
  const p = state.players[seat];
  if (p.devPlayedTurn === state.turnNo) return false;
  return p.dev.some(d => d.type === type && d.turn < state.turnNo);
}
function takeDev(p, type, turnNo) {
  const i = p.dev.findIndex(d => d.type === type && d.turn < turnNo);
  p.dev.splice(i, 1);
  p.devPlayedTurn = turnNo;
}

function startTurn(state, seat) {
  state.current = seat;
  state.turnNo++;
  state.step = 'roll';
  state.dice = null;
  state.trade = null;
  state.pending = null;
  state.pair = null;
  emit(state, 'turn', { seat });
}

// ---------- actions ----------
function shortageText(hand, want) {
  return RES.filter(r => (want[r] || 0) > (hand[r] || 0)).map(r => `${want[r]} ${r}`).join(' + ');
}

function declinedTrade(r) { return r === 'decline' || r === 'cantAfford' || r === 'counterDeclined'; }
const sayBundle = (b) => RES.filter(r => b[r]).map(r => `${b[r]} ${r}`).join(' + ');

// Auto-decline anyone who can't afford an open offer, drop counters whose cards are gone,
// and close the offer if nobody accepted and no counter is waiting.
function settleOpenTrade(state) {
  const t = state.trade;
  if (!t || state.step !== 'main' || state.phase === 'over') return;
  if (!t.counters) t.counters = {};
  for (const p of state.players) {
    if (p.seat === t.from) continue;
    const c = t.counters[p.seat];
    if (c && !hasAll(p.hand, c.give)) {
      // the responder lost the cards they offered in their counter
      delete t.counters[p.seat];
      log(state, p.seat, `${p.name}’s counter-offer was dropped: they no longer have ${shortageText(p.hand, c.give) || 'those cards'}.`);
      emit(state, 'tradeCounterGone', { seat: p.seat, to: t.from });
      if (t.open && !hasAll(p.hand, t.want)) {
        t.responses[p.seat] = 'cantAfford';
        continue;
      }
      if (t.open) { delete t.responses[p.seat]; continue; }
      if (t.responses[p.seat] === 'counter') delete t.responses[p.seat];
    }
    const cur = t.responses[p.seat];
    if (declinedTrade(cur)) continue;
    if (hasAll(p.hand, t.want)) continue;
    delete t.counters[p.seat];
    t.responses[p.seat] = 'cantAfford';
    const lack = shortageText(p.hand, t.want) || 'the cards they want';
    log(state, p.seat, `${p.name} auto-declined: doesn’t have ${lack}.`);
    emit(state, 'tradeDecline', { seat: p.seat, to: t.from, reason: 'cantAfford', lack });
  }
  const others = state.players.filter(p => p.seat !== t.from);
  if (others.some(p => t.counters[p.seat])) return;
  if (others.some(p => t.responses[p.seat] === undefined)) return;
  if (others.some(p => t.responses[p.seat] === 'accept')) return;
  log(state, t.from, 'No one took the trade.');
  emit(state, 'tradeClosed', { seat: t.from, reason: 'noTakers' });
  state.trade = null;
}

function apply(state, seat, action, opts = {}) {
  if (!action || typeof action.type !== 'string') fail('Bad action.');
  if (state.phase === 'over') fail('The game is over.');
  const p = state.players[seat];
  if (!p) fail('Unknown player.');
  const A = action;

  try {

  switch (A.type) {
    // ----- setup -----
    case 'setupSettlement': {
      requireTurn(state, seat); requireStep(state, 'setupSettlement');
      const v = A.vertex;
      if (!canSettle(state, seat, v, true)) fail('You can’t build a settlement there.');
      const second = state.setup.idx >= state.players.length;
      // Quick Start house rule: the second starting piece is a city
      const qs = second && state.rules && state.rules.quickStart;
      state.buildings[v] = { owner: seat, type: qs ? 'city' : 'settlement' };
      if (qs) p.pieces.cities--; else p.pieces.settlements--;
      state.setup.lastVertex = v;
      revealAtVertex(state, seat, v); // Blind Mode: reveal first, then the 2nd settlement collects from those tiles
      if (second) {
        const got = [];
        for (const hi of G(state).vertices[v].hexes) {
          const r = state.board.hexes[hi].res;
          if (r !== 'desert' && state.bank[r] > 0) { p.hand[r]++; state.bank[r]--; got.push(r); }
        }
        log(state, seat, `${p.name} placed a settlement.`);
        if (got.length) log(state, seat, `${p.name} gets ${RES.filter(r => got.includes(r)).map(r => `${got.filter(x => x === r).length} ${r}`).join(', ')}.`, { k: 'gain', got: Object.fromEntries(RES.filter(r => got.includes(r)).map(r => [r, got.filter(x => x === r).length])) });
        if (got.length) emit(state, 'gain', { seat, res: RES.filter(r => got.includes(r)), got: Object.fromEntries(RES.filter(r => got.includes(r)).map(r => [r, got.filter(x => x === r).length])) });
      } else log(state, seat, `${p.name} placed a settlement.`);
      emit(state, 'build', { seat, piece: qs ? 'city' : 'settlement', at: v });
      updateHarborBoss(state);
      state.step = 'setupRoad';
      return;
    }
    case 'setupRoad': {
      requireTurn(state, seat); requireStep(state, 'setupRoad');
      if (A.ship && M.isIsles(state)) {
        if (!canShip(state, seat, A.edge, state.setup.lastVertex)) fail('The boat has to touch the settlement you just placed.');
        state.ships[A.edge] = seat; state.shipBuilt[A.edge] = state.turnNo; p.pieces.ships--;
        log(state, seat, `${p.name} placed a boat.`);
        revealAtEdge(state, seat, A.edge);
        emit(state, 'build', { seat, piece: 'ship', at: A.edge });
      } else {
      if (!canRoad(state, seat, A.edge, state.setup.lastVertex)) fail('The road has to touch the settlement you just placed.');
      state.roads[A.edge] = seat;
      p.pieces.roads--;
      log(state, seat, `${p.name} placed a road.`);
      emit(state, 'build', { seat, piece: 'road', at: A.edge });
      }
      revealAtEdge(state, seat, A.edge);
      state.setup.idx++;
      if (state.setup.idx >= state.setup.order.length) {
        state.phase = 'main';
        state.setup = null;
        updateLongestRoad(state);
        startTurn(state, 0);
        log(state, null, 'Setup done. Let’s roll!');
      } else {
        state.current = state.setup.order[state.setup.idx];
        state.step = 'setupSettlement';
        emit(state, 'turn', { seat: state.current });
      }
      return;
    }

    // ----- dice -----
    case 'roll': {
      requireTurn(state, seat); requireStep(state, 'roll');
      const d = opts.dice || [1 + randInt(state, 6), 1 + randInt(state, 6)];
      state.dice = d;
      state.rolls++;
      const sum = d[0] + d[1];
      log(state, seat, `${p.name} rolled ${sum}.`, { k: 'roll', dice: d.slice() });
      emit(state, 'roll', { seat, dice: d.slice() });
      if (sum === 7) {
        const need = {};
        state.players.forEach((pl, s) => { const c = handCount(pl.hand); if (c > 7) need[s] = Math.floor(c / 2); });
        if (Object.keys(need).length) {
          state.step = 'discard';
          state.pending = { discard: need, after: 'robber' };
          log(state, null, 'Seven! Anyone holding more than 7 cards discards half.', { k: 'seven' });
          emit(state, 'seven', {});
        } else { state.step = 'robber'; state.pending = { after: 'main' }; emit(state, 'seven', {}); }
      } else {
        produce(state, sum);
        if (M.isFishing(state)) catchFish(state, sum);
        state.step = 'main';
      }
      return;
    }
    case 'discard': {
      requireStep(state, 'discard');
      const need = state.pending.discard[seat];
      if (!need) fail('You don’t need to discard.');
      if (!isResBundle(A.cards)) fail('Bad cards.');
      const c = cleanBundle(A.cards);
      if (handCount(c) !== need) fail(`Pick exactly ${need} cards.`);
      if (!hasAll(p.hand, c)) fail('You don’t have those cards.');
      pay(state, p, c);
      delete state.pending.discard[seat];
      log(state, seat, `${p.name} discarded ${need}.`);
      emit(state, 'discard', { seat });
      if (!Object.keys(state.pending.discard).length) { state.step = 'robber'; state.pending = { after: 'main' }; }
      return;
    }
    case 'moveRobber': {
      requireTurn(state, seat); requireStep(state, 'robber');
      const h = A.hex;
      if (!Number.isInteger(h) || h < 0 || h >= state.board.hexes.length) fail('Pick a tile.');
      const pirate = M.isIsles(state) && !isLand(state, h);
      if (!pirate && h === state.robber) fail('The bandit has to move to a different tile.');
      if (pirate && h === state.pirate) fail('The pirate has to move to a different sea tile.');
      if (!robberOk(state, seat, h)) fail('Gentle Bandit: not next to a player with 2 points or fewer.');
      if (!pirate && !robberFogOk(state, seat, h)) fail('Blind Mode: the bandit can only go to a revealed tile.');
      const victims = robberVictims(state, seat, h);
      if (victims.length && !victims.includes(A.victim)) fail('Pick who to steal from.');
      if (pirate) state.pirate = h; else { state.robber = h; state.robberMoved = true; }
      let msg = `${p.name} moved the ${pirate ? 'pirate' : 'bandit'}`;
      if (victims.length) {
        const got = stealRandom(state, A.victim, seat);
        state.lastSteal = { from: A.victim, to: seat, res: got, t: state.logN || 0 };
        msg += ` and stole a card from ${nm(state, A.victim)}`;
      }
      log(state, seat, msg + '.');
      emit(state, 'bandit', pirate ? { seat, hex: h, pirate: true } : { seat, hex: h });
      if (victims.length) emit(state, 'steal', { from: A.victim, to: seat });
      state.step = state.pending && state.pending.after === 'roll' ? 'roll' : 'main';
      state.pending = null;
      checkWin(state);
      return;
    }

    // ----- building -----
    case 'buildRoad': {
      requireTurn(state, seat); requireStep(state, 'main', 'roadBuilding');
      const free = state.step === 'roadBuilding';
      const bridge = isRiver(state, A.edge);
      if (bridge && free) fail('Bridges can’t be built for free.');
      if (!free && !bridge && !hasAll(p.hand, COST.road)) fail('A road costs 1 wood and 1 brick.');
      if (bridge && !hasAll(p.hand, M.BRIDGE_COST)) fail('A bridge costs 2 brick and 1 wood.');
      if (p.pieces.roads <= 0) fail('You’re out of roads.');
      if (!canRoad(state, seat, A.edge)) fail('Roads have to connect to your roads or buildings.');
      if (!free) pay(state, p, bridge ? M.BRIDGE_COST : COST.road);
      if (bridge) addCoins(state, seat, 1, 'a new bridge');
      state.roads[A.edge] = seat;
      p.pieces.roads--;
      log(state, seat, `${p.name} built a road.`);
      emit(state, 'build', { seat, piece: 'road', at: A.edge });
      revealAtEdge(state, seat, A.edge);
      if (free) {
        state.pending.freeRoads--;
        endFreeIfDone(state, seat);
      }
      updateLongestRoad(state);
      checkWin(state);
      return;
    }
    case 'buildShip': {
      requireTurn(state, seat); requireStep(state, 'main', 'roadBuilding');
      if (!M.isIsles(state)) fail('No boats in this mode.');
      const free = state.step === 'roadBuilding';
      if (!free && !hasAll(p.hand, SHIP_COST)) fail('A boat costs 1 wood and 1 sheep.');
      if (p.pieces.ships <= 0) fail('You’re out of boats.');
      if (!canShip(state, seat, A.edge)) fail('Boats go on the sea, next to your house or another of your boats, and not next to the pirate.');
      if (!free) pay(state, p, SHIP_COST);
      state.ships[A.edge] = seat; state.shipBuilt[A.edge] = state.turnNo;
      p.pieces.ships--;
      log(state, seat, `${p.name} built a boat.`);
      emit(state, 'build', { seat, piece: 'ship', at: A.edge });
      revealAtEdge(state, seat, A.edge);
      if (free) { state.pending.freeRoads--; endFreeIfDone(state, seat); }
      updateLongestRoad(state);
      checkWin(state);
      return;
    }
    case 'moveShip': {
      requireTurn(state, seat); requireStep(state, 'main');
      if (!M.isIsles(state)) fail('No boats in this mode.');
      if (!movableShips(state, seat).includes(A.from)) fail('That boat can’t move now (one move a turn, from the open end of a boat line).');
      if (!shipTargets(state, seat, A.from).includes(A.to)) fail('The boat can’t go there.');
      delete state.ships[A.from]; delete state.shipBuilt[A.from];
      state.ships[A.to] = seat; p.shipMovedTurn = state.turnNo;
      log(state, seat, `${p.name} moved a boat.`);
      emit(state, 'build', { seat, piece: 'ship', at: A.to, moved: A.from });
      revealAtEdge(state, seat, A.to);
      updateLongestRoad(state);
      checkWin(state);
      return;
    }
    case 'coinTrade': {
      requireTurn(state, seat); requireStep(state, 'main');
      if (!state.coins || state.coins[seat] < 2) fail('2 gold coins buy one resource.');
      if (!RES.includes(A.res) || state.bank[A.res] <= 0) fail('Pick a resource the bank has.');
      state.coins[seat] -= 2; p.hand[A.res]++; state.bank[A.res]--;
      log(state, seat, `${p.name} paid 2 gold coins for 1 ${A.res}.`, { k: 'gain', got: { [A.res]: 1 } });
      emit(state, 'gain', { seat, res: [A.res], got: { [A.res]: 1 } });
      checkWin(state);
      return;
    }
    case 'passBoot': {
      requireTurn(state, seat); requireStep(state, 'main');
      if (!bootTargets(state, seat).includes(A.to)) fail('You can only pass the old boot to someone with at least as many points.');
      state.boot = A.to;
      log(state, seat, `${p.name} passed the old boot to ${nm(state, A.to)}.`);
      emit(state, 'boot', { seat: A.to, from: seat });
      return;
    }
    case 'useFish': {
      requireTurn(state, seat); requireStep(state, 'main');
      if (!fishOptions(state, seat).includes(A.use)) fail('Not enough fish for that right now.');
      const cost = M.FISH_COST[A.use];
      if (A.use === 'lake') {
        state.robber = state.board.hexes.findIndex(h => h.res === 'lake');
        state.robberMoved = true;
        log(state, seat, `${p.name} paid ${cost} fish to send the bandit back to the lake.`);
        emit(state, 'bandit', { seat, hex: state.robber });
      } else if (A.use === 'steal') {
        const o = state.players[A.victim];
        if (!o || A.victim === seat || !handCount(o.hand)) fail('Pick someone with cards.');
        stealRandom(state, A.victim, seat);
        log(state, seat, `${p.name} paid ${cost} fish to take a card from ${o.name}.`);
        emit(state, 'steal', { from: A.victim, to: seat });
      } else if (A.use === 'resource') {
        if (!RES.includes(A.res) || state.bank[A.res] <= 0) fail('Pick a resource the bank has.');
        p.hand[A.res]++; state.bank[A.res]--;
        log(state, seat, `${p.name} paid ${cost} fish for 1 ${A.res}.`, { k: 'gain', got: { [A.res]: 1 } });
        emit(state, 'gain', { seat, res: [A.res], got: { [A.res]: 1 } });
      } else if (A.use === 'road') {
        state.pending = { freeRoads: 1, after: 'main' };
        state.step = 'roadBuilding';
        log(state, seat, `${p.name} paid ${cost} fish for a free road.`);
      } else if (A.use === 'dev') {
        const type = state.devDeck.pop();
        p.dev.push({ type, turn: state.turnNo });
        log(state, seat, `${p.name} paid ${cost} fish for a development card.`);
        emit(state, 'devBuy', { seat });
      }
      state.fish[seat] -= cost;
      state.fishSpent = (state.fishSpent || 0) + cost;
      checkWin(state);
      return;
    }
    case 'buildSettlement': {
      requireTurn(state, seat); requireStep(state, 'main');
      if (!hasAll(p.hand, COST.settlement)) fail('A settlement costs wood, brick, sheep and wheat.');
      if (p.pieces.settlements <= 0) fail('You’re out of settlements.');
      if (!canSettle(state, seat, A.vertex, false)) fail('Settlements need your road and two spaces from any building.');
      pay(state, p, COST.settlement);
      state.buildings[A.vertex] = { owner: seat, type: 'settlement' };
      p.pieces.settlements--;
      log(state, seat, `${p.name} built a settlement.`);
      emit(state, 'build', { seat, piece: 'settlement', at: A.vertex });
      revealAtVertex(state, seat, A.vertex);
      if (state.coins && onRiver(state, A.vertex)) addCoins(state, seat, 1, 'a riverbank house');
      if (state.isleBonus) {
        const isle = G(state).vertices[A.vertex].hexes.map(hi => G(state).island[hi]).find(id => id > 0);
        if (isle && !state.isleBonus[seat].includes(isle)) {
          state.isleBonus[seat].push(isle);
          log(state, seat, `${p.name} settled a new island: +2 points!`);
          emit(state, 'achieve', { seat, what: 'island' });
        }
      }
      updateLongestRoad(state); // may cut someone's road
      updateHarborBoss(state);
      checkWin(state);
      return;
    }
    case 'buildCity': {
      requireTurn(state, seat); requireStep(state, 'main');
      if (!hasAll(p.hand, COST.city)) fail('A city costs 2 wheat and 3 ore.');
      if (p.pieces.cities <= 0) fail('You’re out of cities.');
      const b = state.buildings[A.vertex];
      if (!b || b.owner !== seat || b.type !== 'settlement') fail('Upgrade one of your settlements.');
      pay(state, p, COST.city);
      b.type = 'city';
      p.pieces.cities--; p.pieces.settlements++;
      log(state, seat, `${p.name} built a city.`);
      emit(state, 'build', { seat, piece: 'city', at: A.vertex });
      if (state.coins && onRiver(state, A.vertex)) addCoins(state, seat, 1, 'a riverbank city');
      updateHarborBoss(state);
      checkWin(state);
      return;
    }
    case 'buyDev': {
      requireTurn(state, seat); requireStep(state, 'main');
      if (!state.devDeck.length) fail('No development cards left.');
      if (!hasAll(p.hand, COST.dev)) fail('A development card costs sheep, wheat and ore.');
      pay(state, p, COST.dev);
      const type = state.devDeck.pop();
      p.dev.push({ type, turn: state.turnNo });
      log(state, seat, `${p.name} bought a development card.`);
      emit(state, 'devBuy', { seat });
      if (!state.devDeck.length) {
        log(state, null, 'The last development card was bought, no more left.');
        emit(state, 'devEmpty', {});
      }
      checkWin(state);
      return;
    }

    // ----- development cards -----
    case 'playKnight': {
      requireTurn(state, seat); requireStep(state, 'roll', 'main');
      if (!canPlayDev(state, seat, 'knight')) fail('No knight you can play this turn.');
      takeDev(p, 'knight', state.turnNo);
      state.trade = null;
      p.knights++;
      log(state, seat, `${p.name} played a Knight.`);
      emit(state, 'knight', { seat, card: 'knight' });
      updateLargestArmy(state, seat);
      state.pending = { after: state.step };
      state.step = 'robber';
      checkWin(state);
      return;
    }
    case 'playRoadBuilding': {
      requireTurn(state, seat); requireStep(state, 'roll', 'main');
      if (!canPlayDev(state, seat, 'roadBuilding')) fail('No Road Building card you can play this turn.');
      takeDev(p, 'roadBuilding', state.turnNo);
      state.trade = null;
      log(state, seat, `${p.name} played Road Building.`);
      emit(state, 'devPlay', { seat, card: 'roadBuilding' });
      const n = Math.min(2, p.pieces.roads + (p.pieces.ships || 0));
      if (n > 0 && (legalRoads(state, seat).length || legalShips(state, seat).length)) {
        state.pending = { freeRoads: n, after: state.step };
        state.step = 'roadBuilding';
      }
      return;
    }
    case 'endRoadBuilding': {
      requireTurn(state, seat); requireStep(state, 'roadBuilding');
      state.step = state.pending.after; state.pending = null;
      return;
    }
    case 'playYearOfPlenty': {
      requireTurn(state, seat); requireStep(state, 'roll', 'main');
      if (!canPlayDev(state, seat, 'yearOfPlenty')) fail('No Year of Plenty card you can play this turn.');
      const picks = A.res;
      if (!Array.isArray(picks) || picks.length !== 2 || !picks.every(r => RES.includes(r))) fail('Pick two resources.');
      const want = emptyHand(); for (const r of picks) want[r]++;
      if (!hasAll(state.bank, want)) fail('The bank doesn’t have those.');
      takeDev(p, 'yearOfPlenty', state.turnNo);
      for (const r of picks) { p.hand[r]++; state.bank[r]--; }
      log(state, seat, `${p.name} played Year of Plenty for ${picks.join(' and ')}.`);
      emit(state, 'bankTrade', { seat, card: 'yearOfPlenty' });
      return;
    }
    case 'playMonopoly': {
      requireTurn(state, seat); requireStep(state, 'roll', 'main');
      if (!canPlayDev(state, seat, 'monopoly')) fail('No Monopoly card you can play this turn.');
      if (!RES.includes(A.res)) fail('Pick a resource.');
      takeDev(p, 'monopoly', state.turnNo);
      let n = 0;
      state.players.forEach((o, s) => { if (s !== seat) { n += o.hand[A.res]; p.hand[A.res] += o.hand[A.res]; o.hand[A.res] = 0; } });
      log(state, seat, `${p.name} played Monopoly on ${A.res} and took ${n}.`);
      emit(state, 'steal', { from: null, to: seat, card: 'monopoly', res: A.res, n });
      return;
    }

    // ----- trading -----
    case 'bankTrade': {
      requireTurn(state, seat); requireStep(state, 'main');
      const { give, get } = A;
      const n = A.count === undefined ? 1 : A.count;
      if (!RES.includes(give) || !RES.includes(get) || give === get) fail('Pick two different resources.');
      if (!Number.isInteger(n) || n < 1 || n > 10) fail('Bad amount.');
      const ratio = tradeRatio(state, seat, give);
      if (p.hand[give] < ratio * n) fail(`You need ${ratio * n} ${give}.`);
      if (state.bank[get] < n) fail(`The bank is out of ${get}.`);
      p.hand[give] -= ratio * n; state.bank[give] += ratio * n;
      p.hand[get] += n; state.bank[get] -= n;
      log(state, seat, `${p.name} traded ${ratio * n} ${give} with the bank for ${n} ${get}.`);
      emit(state, 'bankTrade', { seat, give, get, n, ratio });
      return;
    }
    case 'offerTrade': {
      requireTurn(state, seat); requireStep(state, 'main');
      if (state.pair) fail('On a partner turn you can only trade with the bank or a harbor.');
      if (!isResBundle(A.give) || !isResBundle(A.want)) fail('Bad trade.');
      const give = cleanBundle(A.give), want = cleanBundle(A.want);
      const open = !handCount(give);
      if (!handCount(want)) fail(open ? 'Pick at least one card you want.' : 'Both sides need at least one card.');
      if (open && handCount(p.hand) < 1) fail('You need at least one card in hand to ask for a trade.');
      if (RES.some(r => give[r] && want[r])) fail('Don’t trade a resource for itself.');
      if (!open && !hasAll(p.hand, give)) fail('You don’t have those cards.');
      state.trade = { id: (state.trade ? state.trade.id : 0) + 1, from: seat, give, want, open, responses: {}, counters: {} };
      if (open) log(state, seat, `${p.name} is looking for ${sayBundle(want)}. Make an offer!`);
      else log(state, seat, `${p.name} offered ${sayBundle(give)} for ${sayBundle(want)}.`);
      emit(state, 'tradeOffer', { seat, give, want, open });
      return;
    }
    case 'respondTrade': {
      const t = state.trade;
      if (!t || state.step !== 'main') fail('No open trade.');
      if (seat === t.from) fail('That’s your own offer.');
      if (A.id !== undefined && A.id !== t.id) fail('That offer changed.');
      if (A.accept && t.open) fail('This is an open request: send a counter-offer or decline.');
      if (A.accept && !hasAll(p.hand, t.want)) fail('You don’t have the cards they want.');
      if (!t.counters) t.counters = {};
      delete t.counters[seat]; // accepting or declining replaces your earlier counter
      t.responses[seat] = A.accept ? 'accept' : 'decline';
      if (!A.accept) emit(state, 'tradeDecline', { seat, to: t.from });
      return;
    }
    case 'counterTrade': {
      const t = state.trade;
      if (!t || state.step !== 'main') fail('No open trade.');
      if (seat === t.from) fail('That’s your own offer.');
      if (state.current !== t.from) fail('Only trades with the player whose turn it is are allowed.');
      if (A.id !== undefined && A.id !== t.id) fail('That offer changed.');
      if (declinedTrade(t.responses[seat])) fail('You already declined this trade.');
      if (!isResBundle(A.give) || !isResBundle(A.want)) fail('Bad counter-offer.');
      // from the responder's side: give = what they hand over, want = what they ask from the active player
      const give = cleanBundle(A.give), want = cleanBundle(A.want);
      if (!handCount(give) || !handCount(want)) fail('A counter-offer needs at least one card on each side.');
      if (RES.some(r => give[r] && want[r])) fail('Don’t trade a resource for itself.');
      if (!hasAll(p.hand, give)) fail('You don’t have those cards.');
      if (!t.counters) t.counters = {};
      t.counters[seat] = { give, want };
      t.responses[seat] = 'counter';
      log(state, seat, `${p.name} countered: ${sayBundle(give)} for ${sayBundle(want)}.`);
      emit(state, 'tradeCounter', { seat, to: t.from, give, want });
      return;
    }
    case 'acceptCounter': {
      requireTurn(state, seat); requireStep(state, 'main');
      const t = state.trade;
      if (!t) fail('No open trade.');
      if (t.from !== seat) fail('Only the player who offered can accept a counter-offer.');
      const w = A.with;
      const c = t.counters && t.counters[w];
      if (!c || !state.players[w]) fail('That player hasn’t made a counter-offer.');
      const o = state.players[w];
      if (!hasAll(p.hand, c.want)) fail(`You don’t have the ${shortageText(p.hand, c.want) || 'cards'} they want.`);
      if (!hasAll(o.hand, c.give)) { delete t.counters[w]; fail(`${o.name} doesn’t have the cards anymore.`); }
      for (const r of RES) { p.hand[r] += c.give[r] - c.want[r]; o.hand[r] += c.want[r] - c.give[r]; }
      log(state, seat, `${p.name} traded ${sayBundle(c.want)} to ${o.name} for ${sayBundle(c.give)}.`);
      emit(state, 'tradeDone', { seat, with: w, give: c.want, want: c.give, counter: true });
      state.trade = null;
      return;
    }
    case 'declineCounter': {
      requireTurn(state, seat);
      const t = state.trade;
      if (!t) fail('No open trade.');
      if (t.from !== seat) fail('Only the player who offered can decline a counter-offer.');
      const w = A.with;
      if (!t.counters || !t.counters[w]) fail('That player hasn’t made a counter-offer.');
      delete t.counters[w];
      const o = state.players[w];
      // declining a counter turns that player down for this trade
      t.responses[w] = 'counterDeclined';
      log(state, seat, `${p.name} declined ${o.name}’s counter-offer.`);
      emit(state, 'tradeDecline', { seat: w, to: t.from, byOfferer: true });
      return;
    }
    case 'confirmTrade': {
      requireTurn(state, seat); requireStep(state, 'main');
      const t = state.trade;
      if (!t) fail('No open trade.');
      const w = A.with;
      if (t.responses[w] !== 'accept') fail('That player hasn’t accepted.');
      const o = state.players[w];
      if (!hasAll(p.hand, t.give)) fail('You don’t have those cards anymore.');
      if (!hasAll(o.hand, t.want)) { t.responses[w] = 'cantAfford'; fail(`${o.name} doesn’t have the cards anymore.`); }
      for (const r of RES) { p.hand[r] += t.want[r] - t.give[r]; o.hand[r] += t.give[r] - t.want[r]; }
      const sayB = (b) => RES.filter(r => b[r]).map(r => `${b[r]} ${r}`).join(' + ');
      log(state, seat, `${p.name} traded ${sayB(t.give)} to ${o.name} for ${sayB(t.want)}.`);
      emit(state, 'tradeDone', { seat, with: w, give: t.give, want: t.want });
      state.trade = null;
      return;
    }
    case 'cancelTrade': {
      requireTurn(state, seat);
      state.trade = null;
      return;
    }

    case 'endTurn': {
      requireTurn(state, seat); requireStep(state, 'main');
      const n = state.players.length;
      if (state.pair) { const next = (state.pair.of + 1) % n; state.pair = null; startTurn(state, next); return; }
      if (state.paired && n >= 5) {
        // Paired players (official 5-6 rule): the player three seats to the left gets a partner turn
        // right after this one: build, buy, bank or harbor trades, one development card; no roll and
        // no trades with other players.
        const partner = (seat + 3) % n;
        state.pair = { seat: partner, of: seat };
        state.current = partner;
        state.step = 'main';
        state.trade = null;
        state.pending = null;
        log(state, partner, `${nm(state, partner)} gets a partner turn: build or trade with the bank.`);
        emit(state, 'turn', { seat: partner, partner: true, of: seat });
        return;
      }
      startTurn(state, (seat + 1) % n);
      return;
    }
    default: fail('Unknown action.');
  }

  } finally {
    settleOpenTrade(state);
  }
}

// The host ends the game early. Nobody "wins": the final scores (hidden points included) are shown, the
// leader is named as leading, and the game becomes read-only like any finished game.
function endEarly(state, byName) {
  if (state.phase === 'over') return false;
  let top = 0;
  state.players.forEach((_, i) => { if (totalVP(state, i) > totalVP(state, top)) top = i; });
  state.phase = 'over'; state.step = 'over'; state.endedEarly = true; state.trade = null; state.pending = null;
  state.winner = top;
  log(state, top, `${byName || 'The host'} ended the game. ${state.players[top].name} was ahead with ${totalVP(state, top)} points.`);
  emit(state, 'ended', { seat: top });
  return true;
}

// Who the game is waiting on right now (seats).
function waitingOn(state) {
  if (state.phase === 'over') return [];
  if (state.step === 'discard') return Object.keys(state.pending.discard).map(Number);
  return [state.current];
}

// What one seat is allowed to see. Opponents' hands and dev cards collapse to counts.
function viewFor(state, seat) {
  const me = Number.isInteger(seat) ? state.players[seat] : null;
  const v = {
    phase: state.phase, step: state.step, current: state.current, turnNo: state.turnNo, dice: state.dice,
    winner: state.winner, endedEarly: !!state.endedEarly, robber: publicRobber(state), mode: state.mode || 'classic', winVP: M.winVP(state) + (state.rules && state.rules.harborBoss ? 1 : 0), coins: state.coins || null, richest: richest(state), fish: state.fish || null, boot: state.boot === undefined ? null : state.boot, rules: state.rules || {}, harborBoss: state.harborBoss || null, harborPts: state.harborPts || null,
    ships: state.ships || null, pirate: state.pirate === undefined ? null : state.pirate, isleBonus: state.isleBonus || null, layout: state.layout || 'classic', pair: state.pair || null, paired: !!state.paired, board: publicBoard(state), buildings: state.buildings, roads: state.roads,
    bank: state.bank, devLeft: state.devDeck.length, longestRoad: state.longestRoad, largestArmy: state.largestArmy,
    roadLens: state.roadLens || state.players.map(() => 0),
    stats: state.stats || null, superlatives: state.phase === 'over' ? computeSuperlatives(state) : [],
    trade: state.trade, waiting: waitingOn(state), log: state.log.slice(-30),
    events: (state.events || []).slice(-16), evN: state.evN || 0,
    discardNeed: state.step === 'discard' ? state.pending.discard : null,
    freeRoads: state.step === 'roadBuilding' ? state.pending.freeRoads : 0,
    setupVertex: state.setup ? state.setup.lastVertex : null,
    players: state.players.map((p, s) => ({
      seat: s, id: p.id, name: p.name, color: p.color, avatar: p.avatar || null, bot: p.bot,
      cards: handCount(p.hand), devCount: p.dev.length, knights: p.knights, pieces: p.pieces,
      vp: (state.phase === 'over' || s === seat) ? totalVP(state, s) : publicVP(state, s),
      hand: state.phase === 'over' ? p.hand : undefined,
    })),
  };
  if (state.lastSteal && me && (state.lastSteal.from === seat || state.lastSteal.to === seat)) v.lastSteal = state.lastSteal;
  if (me) {
    v.me = {
      seat, hand: me.hand, dev: me.dev.map(d => ({ type: d.type, fresh: d.turn >= state.turnNo })),
      devPlayed: me.devPlayedTurn === state.turnNo, goal: goalFor(state, seat),
      ratios: Object.fromEntries(RES.map(r => [r, tradeRatio(state, seat, r)])),
    };
    if (state.phase !== 'over' && state.current === seat) {
      const setup = state.phase === 'setup';
      v.legal = {
        settlements: state.step === 'setupSettlement' ? legalSettlements(state, seat, true)
          : state.step === 'main' && hasAll(me.hand, COST.settlement) && me.pieces.settlements > 0 ? legalSettlements(state, seat, false) : [],
        roads: state.step === 'setupRoad' ? legalRoads(state, seat, state.setup.lastVertex)
          : (state.step === 'roadBuilding' || (state.step === 'main' && hasAll(me.hand, COST.road))) && me.pieces.roads > 0 ? legalRoads(state, seat) : [],
        cities: state.step === 'main' && hasAll(me.hand, COST.city) && me.pieces.cities > 0 ? legalCities(state, seat) : [],
        settlementSpots: setup ? [] : legalSettlements(state, seat, false),
        roadSpots: setup ? [] : legalRoads(state, seat),
        robberVictims: state.step === 'robber' ? Object.fromEntries(state.board.hexes.map((_, h) => [h, robberVictims(state, seat, h)])) : null,
        robberBlocked: state.step === 'robber' && state.rules && state.rules.gentleBandit ? state.board.hexes.map((_, h) => h).filter(h => !robberOk(state, seat, h)) : [],
        robberFog: state.step === 'robber' && blindOn(state) ? state.board.hexes.map((_, h) => h).filter(h => !robberFogOk(state, seat, h)) : [],
        ships: M.isIsles(state) && (state.step === 'roadBuilding' || (state.step === 'main' && hasAll(me.hand, SHIP_COST))) && me.pieces.ships > 0 ? legalShips(state, seat) : [],
        fish: fishOptions(state, seat),
        bootTo: bootTargets(state, seat),
        setupShips: state.step === 'setupRoad' ? legalShips(state, seat, state.setup.lastVertex) : [],
        shipMoves: state.step === 'main' ? Object.fromEntries(movableShips(state, seat).map(e => [e, shipTargets(state, seat, e)]).filter(([, t]) => t.length)) : {},
        canBuyDev: state.step === 'main' && hasAll(me.hand, COST.dev) && state.devDeck.length > 0,
        playable: ['knight', 'roadBuilding', 'yearOfPlenty', 'monopoly'].filter(t => (state.step === 'roll' || state.step === 'main') && canPlayDev(state, seat, t)),
      };
    }
  }
  return v;
}

module.exports = {
  RES, COST, SHIP_COST, PIPS, WIN_VP, DEV_DECK, RULES, RuleError, GEO, GEO6, geoOf, layoutFor,
  newGame, apply, viewFor, waitingOn, endEarly,
  legalSettlements, legalRoads, legalCities, canSettle, canRoad, roadLength, canShip, legalShips, movableShips, shipTargets, isLand, robberOk, robberFogOk, isHidden, blindOn, richest, isRiver, harborPoints, updateHarborBoss, fishOptions, bootTargets, goalFor, updateLongestRoad,
  tradeRatio, robberVictims, publicVP, totalVP, handCount, hasAll, nextRand, randInt, redsApart, emptyHand,
  shortageText, settleOpenTrade, declinedTrade, noteTimeout, computeSuperlatives,
};
