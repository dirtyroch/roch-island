'use strict';
// Easy bot: clearly softer than the standard (Hard) bot, beginner-friendly.
//  - weaker spot picks: chooses loosely among the open spots, often a poor one
//  - fewer and worse trades: rarely answers other players' offers with a yes, hardly uses the bank
//  - slower to build: sometimes sits on cards it could spend
//  - never targets the leader: its bandit and steals are random among the legal choices
// Uses its own small RNG stream, so Easy choices never shift the dice or the deck order.
const E = require('./engine');
const hard = require('./bot');
const { RES } = E;
const G = (state) => E.geoOf(state.layout);
// own RNG stream so Easy choices never shift the dice or deck order
const streams = new WeakMap();
function rnd(state) {
  let x = streams.get(state);
  if (x === undefined) x = ((state.seed || 1) ^ 0x9e3779b9) >>> 0 || 12345;
  x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
  streams.set(state, x);
  return x / 4294967296;
}
const held = new WeakMap();
const BANK_SKIP = 0.3;      // skips some bank/harbor trades

// a sloppy spot pick: ranks the open spots best-first and mostly takes one from the top few, sometimes
// a weaker one (Hard always takes the best). So Easy usually lands on a decent spot, not the best.
const TOPK = 2;
const SLIP = 0.05;
function easyPick(state, list, score) {
  if (!list.length) return undefined;
  const scored = list.map(x => ({ x, s: score(x) })).sort((a, b) => b.s - a.s);
  if (rnd(state) < SLIP) return scored[Math.floor(rnd(state) * scored.length)].x;
  return scored[Math.floor(rnd(state) * Math.min(TOPK, scored.length))].x;
}

function easyRobber(state, seat) {
  const hexes = [];
  for (let h = 0; h < state.board.hexes.length; h++) if (h !== state.robber && h !== state.pirate && E.robberOk(state, seat, h) && E.robberFogOk(state, seat, h)) hexes.push(h);
  const hex = hexes[Math.floor(rnd(state) * hexes.length)];
  const victims = E.robberVictims(state, seat, hex);
  const victim = victims.length ? victims[Math.floor(rnd(state) * victims.length)] : undefined;
  return { type: 'moveRobber', hex, victim };
}

function decide(state, seat) {
  if (state.phase === 'over') return null;
  if (state.step === 'discard') return hard.decide(state, seat); // forced: same sensible half

  if (state.trade && state.trade.from !== seat && state.step === 'main' && state.trade.responses[seat] === undefined) {
    const a = hard.decide(state, seat);
    if (a && a.type === 'respondTrade' && a.accept && rnd(state) < 0.3) return { type: 'respondTrade', id: a.id, accept: false };
    return a;
  }
  if (seat !== state.current) return null;

  switch (state.step) {
    case 'setupSettlement': {
      const opts = E.legalSettlements(state, seat, true);
      return { type: 'setupSettlement', vertex: easyPick(state, opts, v => hard.vertexScore(state, seat, v)) };
    }
    case 'setupRoad':
    case 'roadBuilding':
      return hard.decide(state, seat);
    case 'robber': return easyRobber(state, seat);
    case 'roll': {
      // don't bother with a Knight before rolling
      return { type: 'roll' };
    }
    case 'main': {
      if (held.get(state) === state.turnNo && !(state.trade && state.trade.from === seat)) return { type: 'endTurn' };
      const a = hard.decide(state, seat);
      if (!a) return a;
      // its own trade offer: decide it like Hard (accept or cancel)
      if (state.trade && state.trade.from === seat) return a;
      if (a.type === 'bankTrade' && rnd(state) < BANK_SKIP) return { type: 'endTurn' };
      if (a.type === 'offerTrade') return { type: 'endTurn' };
      if (['buildCity', 'buildSettlement', 'buyDev'].includes(a.type) && rnd(state) < 0.15) {
        // slower to build: sometimes hold the cards for a turn
        held.set(state, state.turnNo);
        return { type: 'endTurn' };
      }
      if (['playKnight', 'playMonopoly', 'playYearOfPlenty', 'playRoadBuilding'].includes(a.type) && rnd(state) < 0.3) return { type: 'endTurn' };
      return a;
    }
  }
  return null;
}

module.exports = { decide };
