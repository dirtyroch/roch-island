'use strict';
// Game modes. Classic is the default and is exactly the original game. Each other mode is a rules
// module: metadata for the lobby, How to Play and tips, plus hooks the engine calls only when
// state.mode is that mode. Modes never use another game's names; everything here is Roch Island's own.

const MODES = {
  classic: {
    id: 'classic', name: 'Classic', emoji: '🏝️', short: 'The original island',
    blurb: 'Build roads, houses and cities on one island. First to 10 points wins.',
    explain: [
      '🏆 First to <b>10 points</b> wins the usual island game.',
      '🏝️ Build roads, houses and cities. <b>+2</b> for Longest Road and Largest Army.',
    ],
    winVP: 10,
  },
  isles: {
    id: 'isles', name: 'Island Hopper', emoji: '⛵', short: 'Sail boats to new islands',
    blurb: 'Start on the home island, then build boats across the sea. Each new island you settle is +2 points. First to 12 wins.',
    explain: [
      '🏆 First to <b>12 points</b> wins. ⛵ <b>Boat</b> = 1 {wood} + 1 {sheep}. 🏝️ New island: +2.',
      '🏝️ Your first house on each new island is <b>+2 points</b>.',
    ],
    winVP: 12,
    howto: [
      ['⛵', 'Boats', 'A boat costs 1 wood + 1 sheep. Boats go on sea edges and chain like roads.'],
      ['🔗', 'Roads and boats', 'A boat line and a road only join at one of your houses or cities.'],
      ['↪️', 'Move a boat', 'Once a turn you can move the open end of a boat line (not one built this turn).'],
      ['🏴‍☠️', 'The pirate', 'On a 7 or a knight, move the bandit on land or the pirate on the sea. Boats can’t be built or moved next to the pirate, and it steals from boat owners.'],
      ['🏝️', 'New islands', 'Your first house on each outer island is worth +2 points.'],
      ['🛣️', 'Longest Route', 'Longest Road counts roads and boats together.'],
    ],
    tips: [
      'Boats are cheap (wood + sheep). Aim a boat line at the closest outer island early.',
      'Each new island you settle is +2 points. Spreading out beats stacking up.',
      'Put a house on the coast first. Boats can only start from your house or another boat.',
      'Move a stray boat instead of building a new one when you only need to turn a corner.',
      'Park the pirate next to the leader’s boats to stop their sailing.',
    ],
  },
  fishing: {
    id: 'fishing', name: 'Fishing Village', emoji: '🐟', short: 'Catch fish, cash them in',
    blurb: 'Houses on the coast and by the lake catch fish when their number rolls. Spend fish on bandit moves, steals, cards and free roads. First to 10 wins.',
    explain: [
      '🏆 First to <b>10 points</b> wins. 🐟 Houses by fishing spots and the lake catch fish.',
      '🛒 Spend 🐟: 2 = bandit to the lake · 3 = steal · 4 = any card · 5 = free road · 7 = development card.',
      '👢 The old boot: whoever holds it needs 1 more point to win.',
    ],
    winVP: 10,
    howto: [
      ['🐟', 'Catching fish', 'Six fishing spots sit on the coast, each with a number. A house next to one gets 1 fish when its number rolls (a city gets 2). The lake in the middle pays on 2, 3, 11 and 12.'],
      ['👢', 'The old boot', 'Someone may fish up the old boot. Whoever holds it needs 1 more point to win, and can pass it on their turn to a player with at least as many points.'],
      ['🛒', 'Spending fish', '2 fish: send the bandit back to the lake. 3: steal a card. 4: take any resource. 5: build a free road. 7: take a development card.'],
    ],
    tips: [
      'A coast house next to a fishing spot with a 6 or 8 catches lots of fish.',
      'Save 4 fish to grab the exact resource you are missing.',
      'Bandit on your best tile? 2 fish send it back to the lake.',
    ],
  },
  rivers: {
    id: 'rivers', name: 'River Bridges', emoji: '🌉', short: 'Bridges and gold coins',
    blurb: 'A river cuts the island. Bridges and river houses pay gold coins; 2 coins buy any resource, and the richest player gets +1. First to 10 wins.',
    explain: [
      '🏆 First to <b>10 points</b> wins. 🌉 <b>Bridge</b> = 2 {brick} + 1 {wood}, pays 🪙.',
      '🪙 Riverbank houses and cities pay coins too.',
      '🪙 2 coins buy any card. 👑 Whoever alone has the most coins (at least 3) gets <b>+1 point</b>.',
    ],
    winVP: 10,
    howto: [
      ['🌉', 'Bridges', 'A road across the river is a bridge: 2 brick + 1 wood. Each bridge pays 1 gold coin.'],
      ['🪙', 'Gold coins', 'A house on the riverbank pays 1 coin (a city there 1 more). 2 coins buy any resource.'],
      ['👑', 'Richest', 'Whoever alone has the most coins (at least 3) gets +1 point.'],
    ],
    tips: [
      'Riverbank houses earn coins: settle along the river early.',
      'Two coins buy any resource: save them for the one card you are missing.',
      'Keep a coin lead to hold the +1 for the richest player.',
    ],
  },
};
const MODE_IDS = Object.keys(MODES);
// House rules: host toggles that work in every mode.
const RULES = {
  harborBoss: { id: 'harborBoss', name: 'Harbor Boss', emoji: '⚓', blurb: 'Most harbor points (house on a harbor 1, city 2, at least 3) gets +2. Goal +1.' },
  gentleBandit: { id: 'gentleBandit', name: 'Gentle Bandit', emoji: '🕊️', blurb: 'The bandit and pirate can’t go next to anyone with 2 points or fewer.' },
  quickStart: { id: 'quickStart', name: 'Quick Start', emoji: '⚡', blurb: 'Your second starting piece is a city. Shorter games.' },
  blind: { id: 'blind', name: 'Blind Mode', emoji: '❓', blurb: 'Fog of war: every land tile starts hidden. A tile flips face-up for everyone when a settlement, road or boat touches it.' },
};
const RULE_IDS = Object.keys(RULES);
const normRules = (r) => { const o = {}; for (const k of RULE_IDS) o[k] = !!(r && r[k] === true); return o; };
const publicRules = () => RULE_IDS.map(id => ({ ...RULES[id] }));
const normMode = (m) => (MODES[m] ? m : 'classic');
const isIsles = (state) => state && state.mode === 'isles';
const winVP = (state) => (MODES[state && state.mode] || MODES.classic).winVP;
const isFishing = (state) => state && state.mode === 'fishing';
const FISH_COST = { lake: 2, steal: 3, resource: 4, road: 5, dev: 7 };
// Fishing spots: six coastal edges between harbors, numbered 4, 5, 6, 8, 9, 10. The desert becomes the lake.
const FISH_SLOTS = { classic: [2, 5, 9, 15, 22, 25], big: [2, 6, 12, 19, 26, 33] };
function addFishing(state, H) {
  const geo = H.geoOf(state.layout);
  const nums = H.shuffle(state, [4, 5, 6, 8, 9, 10]);
  for (const h of state.board.hexes) if (h.res === 'desert') h.res = 'lake';
  state.board.fishing = FISH_SLOTS[state.layout].map((slot, i) => { const e = geo.coastal[slot]; return { edge: e, v: geo.edges[e].v.slice(), num: nums[i] }; });
  state.fish = state.players.map(() => 0);
}
// River Bridges: a river of edges from the west coast to the east coast, through the middle.
const isRivers = (state) => state && state.mode === 'rivers';
const BRIDGE_COST = { brick: 2, wood: 1 };
function addRiver(state, H) {
  const geo = H.geoOf(state.layout);
  const coast = geo.vertices.map((v, i) => ({ v, i })).filter(o => o.v.hexes.length < 3);
  const west = coast.reduce((a, b) => (b.v.x - Math.abs(b.v.y) * 0.6 < a.v.x - Math.abs(a.v.y) * 0.6 ? b : a));
  const east = coast.reduce((a, b) => (b.v.x + Math.abs(b.v.y) * 0.6 > a.v.x + Math.abs(a.v.y) * 0.6 ? b : a));
  // shortest inland path (never along the coast), with a seeded wiggle between equal choices
  const inland = (e) => geo.edges[e].hexes.length === 2;
  const prev = new Map([[west.i, null]]), q = [west.i];
  while (q.length) {
    const v = q.shift();
    if (v === east.i) break;
    for (const e of H.shuffle(state, geo.vertices[v].edges.slice())) {
      const [a, b] = geo.edges[e].v, w = a === v ? b : a;
      if (prev.has(w) || (!inland(e) && w !== east.i && v !== west.i)) continue;
      prev.set(w, e); q.push(w);
    }
  }
  const river = [];
  for (let v = east.i; prev.get(v) !== null && prev.get(v) !== undefined;) { const e = prev.get(v); river.push(e); const [a, b] = geo.edges[e].v; v = a === v ? b : a; }
  state.board.river = river.reverse();
  state.coins = state.players.map(() => 0);
}
const layoutFor = (mode, n) => (mode === 'isles' ? (n >= 5 ? 'isles6' : 'isles') : (n >= 5 ? 'big' : 'classic'));
const publicInfo = () => MODE_IDS.map(id => { const m = MODES[id]; return { id, name: m.name, emoji: m.emoji, short: m.short, blurb: m.blurb, winVP: m.winVP, howto: m.howto || null, explain: m.explain || null }; });

// ---------- Island Hopper board ----------
// Home island: a balanced spread with deserts; outer islands: richer, no deserts. Numbers are dealt
// so 6s and 8s never touch and no number repeats on touching tiles.
const ISLE_TERRAIN = {
  isles: { home: { wood: 3, brick: 3, sheep: 3, wheat: 3, ore: 3, desert: 1 }, outer: ['ore', 'wheat', 'sheep', 'brick', 'wood', 'ore', 'wheat', 'sheep'] },
  isles6: { home: { wood: 5, brick: 4, sheep: 5, wheat: 4, ore: 4, desert: 2 }, outer: ['ore', 'wheat', 'sheep', 'brick', 'wood', 'ore', 'wheat', 'sheep', 'brick', 'wood', 'ore', 'wheat', 'wood'] },
};
const NUM_CYCLE = [6, 8, 5, 9, 4, 10, 3, 11, 5, 9, 4, 10, 6, 8, 3, 11, 2, 12];

function generateIslesBoard(state, H) {
  const geo = H.geoOf(state.layout), T = ISLE_TERRAIN[state.layout];
  const homeIdx = [], outerIdx = [];
  geo.island.forEach((id, i) => { if (id === 0) homeIdx.push(i); else if (id > 0) outerIdx.push(i); });
  for (let attempt = 0; attempt < 3000; attempt++) {
    const terr = geo.island.map(id => (id < 0 ? 'sea' : null));
    const home = [];
    for (const [t, n] of Object.entries(T.home)) for (let i = 0; i < n; i++) home.push(t);
    H.shuffle(state, home);
    homeIdx.forEach((hi, k) => { terr[hi] = home[k]; });
    const outer = H.shuffle(state, T.outer.slice(0, outerIdx.length));
    outerIdx.forEach((hi, k) => { terr[hi] = outer[k]; });
    // deserts never touch; never three touching tiles of one kind on the home island
    let ok = true;
    for (const i of homeIdx) for (const j of geo.hexes[i].adj) {
      if (terr[i] === 'desert' && terr[j] === 'desert') ok = false;
      if (ok && j > i && terr[i] === terr[j] && geo.hexes[i].adj.some(k => k !== j && terr[k] === terr[i] && geo.hexes[j].adj.includes(k))) ok = false;
    }
    if (!ok) continue;
    const prod = terr.map((t, i) => (t !== 'sea' && t !== 'desert' ? i : -1)).filter(i => i >= 0);
    const pool = []; for (let k = 0; pool.length < prod.length; k++) pool.push(NUM_CYCLE[k % NUM_CYCLE.length]);
    const nums = dealNums(state, H, geo, prod, pool);
    if (!nums) continue;
    const hexes = terr.map((t, i) => ({ res: t, num: nums[i] === undefined ? null : nums[i], isle: geo.island[i] }));
    return { hexes, ports: islesPorts(state, H, geo, terr) };
  }
  throw new Error('island board generation failed');
}
function dealNums(state, H, geo, slots, pool) {
  const left = {}; for (const n of pool) left[n] = (left[n] || 0) + 1;
  const kinds = Object.keys(left).map(Number);
  const out = {};
  const red = (n) => n === 6 || n === 8;
  const order = H.shuffle(state, slots.slice());
  let budget = 20000;
  const ok = (i, n) => geo.hexes[i].adj.every(j => out[j] === undefined || (out[j] !== n && !(red(n) && red(out[j]))));
  function go(k) {
    if (k === order.length) return true;
    if (--budget < 0) return false;
    const i = order[k];
    for (const n of H.shuffle(state, kinds.filter(x => left[x] > 0))) {
      if (!ok(i, n)) continue;
      out[i] = n; left[n]--;
      if (go(k + 1)) return true;
      delete out[i]; left[n]++;
    }
    return false;
  }
  return go(0) ? out : null;
}
// Harbors sit on home-island coast edges, spread evenly around the island.
function islesPorts(state, H, geo, terr) {
  const coast = [];
  let cx = 0, cy = 0, n = 0;
  geo.hexes.forEach((h, i) => { if (geo.island[i] === 0) { cx += h.x; cy += h.y; n++; } });
  cx /= n; cy /= n;
  geo.edges.forEach((e, ei) => {
    const land = e.hexes.filter(h => geo.island[h] === 0), sea = e.hexes.filter(h => geo.island[h] < 0);
    if (land.length !== 1 || sea.length !== 1) return;
    const a = geo.vertices[e.v[0]], b = geo.vertices[e.v[1]];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const s = geo.hexes[sea[0]], l = geo.hexes[land[0]];
    const ox = s.x - l.x, oy = s.y - l.y, len = Math.hypot(ox, oy);
    coast.push({ ei, ang: Math.atan2(my - cy, mx - cx), out: [ox / len, oy / len] });
  });
  coast.sort((p, q) => p.ang - q.ang);
  const count = state.layout === 'isles6' ? 7 : 5;
  const types = H.shuffle(state, (count === 7 ? ['any', 'any', 'any', 'wood', 'brick', 'sheep', 'ore'] : ['any', 'any', 'wheat', 'sheep', 'ore']));
  const off = H.randInt(state, coast.length);
  const out = [];
  for (let k = 0; k < count; k++) {
    const c = coast[(off + Math.round(k * coast.length / count)) % coast.length];
    out.push({ edge: c.ei, type: types[k], v: geo.edges[c.ei].v.slice(), out: c.out.map(x => Math.round(x * 1000) / 1000) });
  }
  return out;
}

module.exports = { isRivers, BRIDGE_COST, addRiver, isFishing, FISH_COST, addFishing, RULES, RULE_IDS, normRules, publicRules, MODES, MODE_IDS, normMode, isIsles, winVP, layoutFor, publicInfo, generateIslesBoard };
