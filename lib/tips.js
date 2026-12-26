'use strict';
// Strategy tips for the viewing player: one short line each, built from what THAT player may see
// (the public board, public scores, their own hand and cards). Other players' hands, hidden
// development cards, and the card deck order are stripped out before anything is computed, so a tip
// can never leak them. The advice mirrors what the Extreme bot values: high-pip spots, variety,
// ports, the next build and what is missing for it, saving ore and wheat for cities, knights, blocking
// the leader, Longest Road and Largest Army.
const E = require('./engine');
const { RES, COST, PIPS } = E;

const MAX_TIPS = 12;

// A copy of the game that only holds what `seat` can legitimately know.
function sanitize(state, seat) {
  const keep = ['phase', 'step', 'current', 'turnNo', 'robber', 'mode', 'ships', 'shipBuilt', 'pirate', 'isleBonus', 'layout', 'pair', 'paired', 'board', 'buildings', 'roads', 'bank', 'longestRoad', 'largestArmy', 'roadLens', 'winner', 'setup'];
  const s = {};
  for (const k of keep) s[k] = state[k] === undefined ? undefined : JSON.parse(JSON.stringify(state[k]));
  s.rules = state.rules || {};
  if (s.rules.blind && s.board) {
    // Blind Mode: face-down tiles (and the bandit on the hidden desert) stay secret in tips too.
    const hid = (h) => h && h.revealed === false;
    if (s.phase !== 'over') {
      if (hid(s.board.hexes[s.robber])) s.robber = null;
      s.board.hexes = s.board.hexes.map(h => (hid(h) ? Object.assign({}, h, { res: 'fog', num: null, hidden: true }) : h));
    }
  }
  s.devLeft = state.devDeck.length; // public: the deck size is shown to everyone
  s.devDeck = new Array(0);
  s.players = state.players.map((p, i) => ({
    name: p.name, knights: p.knights, pieces: JSON.parse(JSON.stringify(p.pieces)),
    cards: E.handCount(p.hand), devCount: p.dev.length,
    hand: i === seat ? { ...p.hand } : E.emptyHand(),
    dev: i === seat ? p.dev.map(d => ({ type: d.type, turn: d.turn })) : [],
    devPlayedTurn: i === seat ? p.devPlayedTurn : -1,
  }));
  s.log = []; s.events = []; s.pending = null; s.trade = null;
  return s;
}

const G = (s) => E.geoOf(s.layout);
const pipsOf = (s, v) => {
  let n = 0;
  for (const hi of G(s).vertices[v].hexes) { const h = s.board.hexes[hi]; if (h.hidden) { n += 2.8; continue; } if (h.res !== 'desert' && h.res !== 'sea') n += PIPS[h.num] || 0; }
  return n;
};
const resOf = (s, v) => [...new Set(G(s).vertices[v].hexes.map(hi => s.board.hexes[hi]).filter(h => h.res !== 'desert' && h.res !== 'sea' && !h.hidden).map(h => h.res))];
const nameRes = { wood: 'wood', brick: 'brick', sheep: 'sheep', wheat: 'wheat', ore: 'ore' };
const list = (a) => a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const plural = (n, w) => `${n} ${w}`;
const bundle = (b) => RES.filter(r => b[r]).map(r => `${b[r]} ${nameRes[r]}`).join(' + ');
const missing = (hand, cost) => { const m = {}; for (const [r, c] of Object.entries(cost)) if ((hand[r] || 0) < c) m[r] = c - (hand[r] || 0); return m; };

function ownedResources(s, seat) {
  const set = new Set();
  for (const [v, b] of Object.entries(s.buildings)) if (b.owner === seat) for (const r of resOf(s, Number(v))) set.add(r);
  return set;
}
function spotLine(s, v) {
  const nums = G(s).vertices[v].hexes.map(hi => s.board.hexes[hi]).filter(h => h.res !== 'desert' && h.res !== 'sea' && !h.hidden).sort((a, b) => (PIPS[b.num] || 0) - (PIPS[a.num] || 0));
  const fog = G(s).vertices[v].hexes.filter(hi => s.board.hexes[hi] && s.board.hexes[hi].hidden).length;
  if (!nums.length && fog) return `${fog} tile${fog === 1 ? '' : 's'} still hidden in the fog`;
  return `${list(nums.map(h => `${nameRes[h.res]} ${h.num}`))}${fog ? ` + ${fog} in the fog` : ''} (${Math.round(pipsOf(s, v) * 10) / 10} pips)`;
}

function general() {
  return [
    ['gen', 'Numbers 6 and 8 roll most often, then 5 and 9. The dots under a number show how often it pays.'],
    ['gen', 'Settle next to three different resources: variety beats one big number.'],
    ['gen', 'Wheat and ore build cities and development cards. Don’t ignore them.'],
    ['gen', 'A harbor is worth it when you make a lot of that resource: 2:1 beats the bank’s 4:1.'],
    ['gen', 'Point your first roads toward the next best open spot before a rival blocks it.'],
    ['gen', 'Only trade when it helps you more than the other player, and never help the leader.'],
    ['gen', 'Holding 8 or more cards is risky: a 7 makes you discard half. Spend them first.'],
    ['gen', 'A city doubles what a number pays you, so upgrade your best number first.'],
    ['gen', 'Put the bandit on the leader’s best number, not on an empty tile.'],
    ['gen', 'Watch trades and builds: they tell you what others are short of.'],
    ['gen', 'Development cards can be hidden points. A late card may be the one that wins.'],
    ['gen', 'Longest Road needs 5 in a row and Largest Army needs 3 knights: each is worth 2 points.'],
  ];
}

function contextTips(s, seat) {
  const out = [];
  const p = s.players[seat];
  const mine = seat === s.current;
  const hand = p.hand;
  const myTurn = mine && s.phase !== 'over';
  const n = s.players.length;

  // ---- setup: best open spots ----
  if (s.phase === 'setup') {
    const spots = E.legalSettlements(s, seat, true).map(v => ({ v, pips: pipsOf(s, v), kinds: resOf(s, v).length }))
      .sort((a, b) => (b.pips + b.kinds * 0.9) - (a.pips + a.kinds * 0.9));
    const have = ownedResources(s, seat);
    if (spots.length && (mine || s.step === 'setupSettlement')) {
      out.push(['spot', `Best open spot: ${spotLine(s, spots[0].v)}. Go for high pips and different resources.`]);
      if (have.size) {
        const need = RES.filter(r => !have.has(r));
        const fill = spots.find(x => resOf(s, x.v).some(r => need.includes(r)));
        if (need.length && fill) out.push(['spot', `You are missing ${list(need)}. Try a spot touching ${list(resOf(s, fill.v).filter(r => need.includes(r)))}.`]);
      } else out.push(['spot', 'Your second settlement gives you starting cards, so pick the one next to the resources you want most.']);
    } else if (spots.length) out.push(['spot', `Open spots are running out. The best left: ${spotLine(s, spots[0].v)}.`]);
    return out;
  }
  if (s.phase === 'over') return out;

  // ---- 7 / hand risk ----
  if (p.cards >= 8 && myTurn) out.push(['risk', `You hold ${p.cards} cards. A 7 would make you discard ${Math.floor(p.cards / 2)}: spend or trade some first.`]);
  else if (p.cards >= 8) out.push(['risk', `You hold ${p.cards} cards. If a 7 is rolled you discard ${Math.floor(p.cards / 2)}, so use them on your turn.`]);

  // ---- what to build next + what's missing ----
  const haveSet = Object.values(s.buildings).filter(b => b.owner === seat && b.type === 'settlement').length;
  const canCity = p.pieces.cities > 0 && haveSet > 0;
  const spotsLeft = p.pieces.settlements > 0 ? E.legalSettlements(s, seat, false) : [];
  const best = spotsLeft.map(v => ({ v, pips: pipsOf(s, v), kinds: resOf(s, v).length })).sort((a, b) => (b.pips + b.kinds) - (a.pips + a.kinds))[0];
  let target = null;
  if (canCity) target = { k: 'city', cost: COST.city, label: 'a city' };
  if ((!target || (best && haveSet >= 2 && false)) && best) target = { k: 'settlement', cost: COST.settlement, label: 'a settlement' };
  if (best && canCity) {
    // two cheap points: a settlement spot that is already open beats waiting for a city when nearly affordable
    const mCity = Object.values(missing(hand, COST.city)).reduce((a, b) => a + b, 0), mSet = Object.values(missing(hand, COST.settlement)).reduce((a, b) => a + b, 0);
    if (mSet < mCity) target = { k: 'settlement', cost: COST.settlement, label: 'a settlement' };
  }
  if (!target && s.devLeft > 0) target = { k: 'dev', cost: COST.dev, label: 'a development card' };
  if (!target && p.pieces.roads > 0) target = { k: 'road', cost: COST.road, label: 'a road' };
  if (target) {
    const m = missing(hand, target.cost);
    const miss = Object.keys(m);
    if (!miss.length) {
      if (myTurn && s.step === 'main') out.push(['build', `You can afford ${target.label} right now. Tap Build!`]);
      else out.push(['build', `You have what ${target.label} needs. Build it as soon as it is your turn.`]);
    } else {
      out.push(['build', `Next goal: ${target.label}. You still need ${bundle(m)}.`]);
    }
    if (target.k === 'settlement' && best) out.push(['spot', `Best spot to settle next: ${spotLine(s, best.v)}.`]);
    // ---- bank / port trade toward the target ----
    if (miss.length && myTurn && s.step === 'main') {
      const surplus = RES.filter(r => !target.cost[r] || (hand[r] || 0) > target.cost[r]).map(r => ({ r, extra: (hand[r] || 0) - (target.cost[r] || 0), ratio: E.tradeRatio(s, seat, r) }))
        .filter(x => x.extra >= x.ratio).sort((a, b) => a.ratio - b.ratio || b.extra - a.extra)[0];
      if (surplus && Object.values(m).reduce((a, b) => a + b, 0) <= 2) {
        const want = miss[0];
        out.push(['trade', `Trade ${surplus.ratio} ${nameRes[surplus.r]} for 1 ${nameRes[want]} ${surplus.ratio < 4 ? 'at your harbor' : 'with the bank'}: it gets you closer to ${target.label}.`]);
      }
    }
  }
  if (E.tradeRatio(s, seat, 'wood') < 4 || RES.some(r => E.tradeRatio(s, seat, r) < 4)) {
    const better = RES.filter(r => E.tradeRatio(s, seat, r) < 4);
    const two = better.filter(r => E.tradeRatio(s, seat, r) === 2);
    if (two.length) out.push(['port', `You have a 2:1 ${list(two.map(r => nameRes[r]))} harbor. Trade extra ${nameRes[two[0]]} 2 for 1.`]);
    else out.push(['port', 'You have a 3:1 harbor: any 3 matching cards trade for 1 of anything.']);
  }
  // ---- save ore + wheat for cities ----
  if (canCity && (hand.ore || 0) >= 1 && (hand.wheat || 0) >= 1 && !((hand.ore || 0) >= 3 && (hand.wheat || 0) >= 2)) {
    out.push(['city', 'Save your ore and wheat for a city: it doubles a number and is worth 2 points.']);
  }

  // ---- knights, bandit ----
  const knight = p.dev.some(d => d.type === 'knight' && d.turn < s.turnNo) && p.devPlayedTurn !== s.turnNo;
  const leaderInfo = leader(s, seat);
  const robberHex = s.board.hexes[s.robber];
  const onMine = G(s).vertices.some((vx, v) => s.buildings[v] && s.buildings[v].owner === seat && vx.hexes.includes(s.robber));
  if (knight) {
    if (onMine && robberHex) out.push(['knight', `The bandit sits on your ${nameRes[robberHex.res] || 'tile'} ${robberHex.num}. Play your Knight to push it onto ${leaderInfo ? leaderInfo.name : 'the leader'}.`]);
    else out.push(['knight', `Play your Knight${leaderInfo ? ` to rob ${leaderInfo.name}` : ''} and move the bandit onto their best number. It also counts toward Largest Army.`]);
  } else if (onMine && robberHex) {
    out.push(['knight', `The bandit blocks your ${nameRes[robberHex.res]} ${robberHex.num}. A 7 or a Knight will move it.`]);
  }
  if (p.dev.some(d => d.type === 'knight') && p.knights < 3 && !knight) out.push(['army', `You have played ${p.knights} Knight${p.knights === 1 ? '' : 's'}. 3 take Largest Army (+2 points).`]);

  // ---- leader and blocking ----
  if (leaderInfo && leaderInfo.vp >= 5) {
    const best = bestTileOf(s, leaderInfo.seat);
    out.push(['leader', `${leaderInfo.name} leads with ${leaderInfo.vp} points. ${best ? `Block their ${nameRes[best.res]} ${best.num} with the bandit and ` : ''}don’t trade with them.`.replace(/^(.)/, (c) => c)]);
  } else if (leaderInfo) out.push(['leader', `${leaderInfo.name} is ahead with ${leaderInfo.vp} points. Keep an eye on them and don’t feed them cards in trades.`]);
  const myVp = E.publicVP(s, seat);
  if (leaderInfo && myVp > leaderInfo.vp) out.push(['leader', `You lead with ${myVp} points, so expect the bandit and no trades. Keep your hand small.`]);

  // ---- road & army races ----
  const lens = s.roadLens || s.players.map(() => 0);
  const lr = s.longestRoad && s.longestRoad.owner;
  const topLen = Math.max(...lens);
  if (lr != null && lr !== seat) {
    const gap = (s.longestRoad.len || topLen) - lens[seat] + 1;
    if (gap > 0 && gap <= 3 && p.pieces.roads >= gap) out.push(['road', `${s.players[lr].name} has Longest Road (${s.longestRoad.len}). You are at ${lens[seat]}: ${gap} more road${gap === 1 ? '' : 's'} takes it.`]);
  } else if (lr === seat) out.push(['road', `You hold Longest Road (${s.longestRoad.len}). Keep extending it, or someone can overtake you.`]);
  else if (lens[seat] >= 3) out.push(['road', `Your road is ${lens[seat]} long. 5 in a row takes Longest Road (+2 points).`]);
  const la = s.largestArmy && s.largestArmy.owner;
  if (la != null && la !== seat) out.push(['army', `${s.players[la].name} has Largest Army (${s.largestArmy.size}). You need ${s.largestArmy.size + 1 - p.knights} more Knight${s.largestArmy.size + 1 - p.knights === 1 ? '' : 's'} to take it.`]);
  else if (la === seat) out.push(['army', 'You hold Largest Army. Play another Knight to stay ahead.']);

  // ---- waiting on someone else ----
  if (!mine && s.phase === 'main') out.push(['wait', `While ${s.players[s.current].name} plays, plan your next build${target ? ` (${target.label})` : ''} and watch who they trade with.`]);
  if (s.devLeft > 0 && s.devLeft <= 5) out.push(['dev', `Only ${s.devLeft} development cards left. Buy one now if you want a Knight or a hidden point.`]);
  return out;
}

function leader(s, seat) {
  let best = null;
  s.players.forEach((p, i) => {
    if (i === seat) return;
    const vp = E.publicVP(s, i);
    if (!best || vp > best.vp) best = { seat: i, name: p.name, vp };
  });
  return best;
}
function bestTileOf(s, who) {
  const score = {};
  for (const [v, b] of Object.entries(s.buildings)) {
    if (b.owner !== who) continue;
    for (const hi of G(s).vertices[Number(v)].hexes) { const h = s.board.hexes[hi]; if (h.res === 'desert' || hi === s.robber) continue; score[hi] = (score[hi] || 0) + (PIPS[h.num] || 0) * (b.type === 'city' ? 2 : 1); }
  }
  const top = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  return top ? s.board.hexes[Number(top[0])] : null;
}

// Returns up to MAX_TIPS lines [{k, t}], the most useful for right now first, then general advice.
function tipsFor(state, seat) {
  if (!Number.isInteger(seat) || !state.players[seat]) return general().slice(0, 6).map(([k, t]) => ({ k, t }));
  const s = sanitize(state, seat);
  let ctx = [];
  try { ctx = contextTips(s, seat); } catch (e) { if (process.env.TIPS_DEBUG) console.error(e); ctx = []; }
  const seen = new Set();
  const all = [];
  for (const [k, t] of ctx) { if (!seen.has(t)) { seen.add(t); all.push({ k, t }); } }
  // the game mode's own tips come right after the tips about this exact board
  const mt = (require('./modes').MODES[state.mode] || {}).tips || [];
  for (let i = 0; i < mt.length; i++) { const t = mt[(i + (state.turnNo || 0)) % mt.length]; if (!seen.has(t) && all.length < MAX_TIPS - 2) { seen.add(t); all.push({ k: 'mode', t }); } }
  const gen = general();
  // rotate the general tips by turn so they don't always start with the same one
  const off = (state.turnNo || 0) % gen.length;
  for (let i = 0; i < gen.length && all.length < MAX_TIPS; i++) { const [k, t] = gen[(i + off) % gen.length]; if (!seen.has(t)) { seen.add(t); all.push({ k, t }); } }
  return all.slice(0, MAX_TIPS);
}

module.exports = { tipsFor, sanitize, MAX_TIPS, general };
