'use strict';
const { decide } = require('./bot');
const E = require('./engine');
// Speed Mode: a time limit on each turn, picked by the host in the lobby (Off = unlimited, the default).
// The server owns the clock. Clients only display what the server sends (endsAt + serverNow), so a
// refresh or reconnect shows the same countdown.
//
// Numbers (seconds). Research behind them: Colonist.io's ranked 4-player games use a 60s turn timer,
// and its robber, robber-target and discard timers are much shorter than its turn / initial-placement
// timers (e.g. 20s vs 120s on "Fast"). CATAN Universe defaults to about 90s a turn and pauses the
// active player's timer while others discard. So: setup gets the full turn length, partner turns get
// half (they skip the roll and player trades), and a 7 (discards, moving the bandit) runs on its own
// shorter clock while the turn clock is paused.
const MODES = {
  off: null,
  '60': { turn: 60, setup: 60, partner: 30, discard: 35, robber: 35 },
  '120': { turn: 120, setup: 120, partner: 60, discard: 45, robber: 45 },
  '300': { turn: 300, setup: 300, partner: 150, discard: 60, robber: 60 },
};
const LABELS = { off: 'Off', '60': '60 sec', '120': '2 min', '300': '5 min' };
const WARN_SEC = 10;

function normMode(m) {
  const k = m === 60 || m === 120 || m === 300 ? String(m) : String(m || 'off');
  return MODES[k] !== undefined ? k : 'off';
}
function isOn(mode) { return !!MODES[normMode(mode)]; }

// Which clock a game position uses, and whose it is.
//   setup   - one clock per setup placement, covering the settlement and the road after it
//   turn    - one clock per main turn, from the start of the turn through the roll and building
//   partner - the 5-6 player partner turn (build, buy, bank trades; no roll)
//   discard - the 7 discard, a separate short clock for everyone who still owes cards
//   robber  - moving the bandit (after a 7 or a Knight), a separate short clock
// Entry counters live on room.clock (never on the deterministic game state): `entries` counts each
// entry into a discard or robber step, so a second bandit move in the same turn gets its own clock
// while one player's discard does not restart the shared discard clock; `setupN` / `partnerN`
// count setup placements and partner turns.
function phaseOf(g, c) {
  c = c || {};
  if (!g || g.phase === 'over') return null;
  if (g.step === 'discard') return { kind: 'discard', key: `d:${c.entries || 0}`, seat: null };
  if (g.step === 'robber') return { kind: 'robber', key: `r:${c.entries || 0}`, seat: g.current };
  if (g.phase === 'setup') return { kind: 'setup', key: `s:${c.setupN || 0}`, seat: g.current };
  if (g.pair) return { kind: 'partner', key: `p:${c.partnerN || 0}`, seat: g.current };
  return { kind: 'turn', key: `t:${g.turnNo}:${g.current}`, seat: g.current };
}

// Call before every sync. Counts entries into inner steps, setup placements and partner turns.
function stamp(g, c) {
  if (!g || !c) return;
  const inner = g.phase !== 'over' && (g.step === 'discard' || g.step === 'robber') ? g.step : null;
  if (inner && c.lastInner !== inner) c.entries = (c.entries || 0) + 1;
  c.lastInner = inner;
  if (g.phase === 'setup' && g.setup && g.setup.idx !== c.lastSetupIdx) { c.setupN = (c.setupN || 0) + 1; c.lastSetupIdx = g.setup.idx; }
  if (g.phase !== 'setup') c.lastSetupIdx = undefined;
  const partner = g.phase !== 'over' && g.pair ? g.pair.seat : null;
  if (partner !== null && c.lastPartner !== partner) c.partnerN = (c.partnerN || 0) + 1;
  c.lastPartner = partner;
}

// Outer clocks (setup / turn / partner) are paused while an inner clock (discard / robber) runs.
const isInner = (kind) => kind === 'discard' || kind === 'robber';

// room.clock = { mode, limits, active, outer, timer, forced, ...counters }
// `bots(kind, g)` says whether nobody human is on the clock (a bot seat, or every seat that owes a
// discard is a bot). Those clocks sit idle: the bot scheduler moves, and nothing is shown.
const GRACE_MS = 1500;
function sync(room, now = Date.now(), bots = () => false, scale = 1) {
  const mode = normMode(room.speedMode);
  const g = room.game;
  const c = room.clock || (room.clock = { active: null, outer: null, timer: null, forced: null });
  if (c.mode !== mode) { c.active = null; c.outer = null; c.forced = null; c.mode = mode; }
  c.limits = MODES[mode];
  stamp(g, c);
  const ph = c.limits ? phaseOf(g, c) : null;
  if (!ph) {
    if (c.timer) clearTimeout(c.timer);
    c.timer = null; c.active = null; c.outer = null; c.forced = null;
    return null;
  }
  if (c.forced && (g.turnNo !== c.forced.turnNo || g.current !== c.forced.seat)) c.forced = null;
  const limit = Math.round(c.limits[ph.kind] * 1000 * scale);
  const idle = !!bots(ph.kind, g);
  if (c.active && c.active.key === ph.key) {
    // a bot seat handed back to a person (or the other way around) mid-clock
    if (c.active.idle && !idle) { c.active.endsAt = now + limit; c.active.idle = false; }
    else if (!c.active.idle && idle) c.active.idle = true;
    return c.active;
  }

  const leavingInner = c.active && isInner(c.active.kind);
  let next;
  if (isInner(ph.kind)) {
    if (c.outer && !c.outer.paused) { c.outer.remaining = Math.max(0, c.outer.endsAt - now); c.outer.paused = true; }
    next = { kind: ph.kind, key: ph.key, seat: ph.seat, limit, endsAt: now + limit, idle };
  } else {
    // back to the same outer clock a bandit step paused (e.g. a Knight played before the roll)
    const back = leavingInner && c.outer && c.outer.key === ph.key ? c.outer : null;
    if (back && back.paused) { back.endsAt = now + back.remaining; back.paused = false; }
    next = back || { kind: ph.kind, key: ph.key, seat: ph.seat, limit, endsAt: now + limit };
    next.idle = idle;
    c.outer = next;
  }
  // the player's turn already ran out: whatever is left of it (the bandit, then ending the turn) goes quickly
  if (c.forced && ph.kind !== 'discard') next.endsAt = Math.min(next.endsAt, now + Math.round(GRACE_MS * Math.min(1, scale * 10)));
  c.active = next;
  return next;
}

function view(room, now = Date.now()) {
  const mode = normMode(room.speedMode);
  const c = room.clock;
  const a = c && c.active && !c.active.idle ? c.active : null;
  const out = { mode, label: LABELS[mode], warn: WARN_SEC, now, limits: MODES[mode] };
  if (!a) return out;
  out.active = { kind: a.kind, seat: a.seat, endsAt: a.endsAt, limit: a.limit };
  if (c.outer && c.outer !== a) {
    const left = c.outer.paused ? c.outer.remaining : Math.max(0, c.outer.endsAt - now);
    out.paused = { kind: c.outer.kind, seat: c.outer.seat, remaining: left, limit: c.outer.limit };
  }
  return out;
}

// ---------- what happens when a clock runs out ----------

function tryApply(state, seat, action) {
  try { E.apply(state, seat, action); return true; } catch (e) {
    if (!(e instanceof E.RuleError)) console.error('speed mode apply', action, e);
    return false;
  }
}
function botAction(state, seat) {
  try { return decide(state, seat); } catch (e) { console.error('speed mode decide', e); return null; }
}

// Settle every open trade offer when a turn runs out. If someone already accepted, the offer
// goes through with the first player who accepted (the bot's own rule). Otherwise it is cancelled.
// Returns 'made', 'cancelled' or null.
function settleTrades(state) {
  if (!state.trade) return null;
  const from = state.trade.from;
  const accepted = state.players.some(p => p.seat !== from && state.trade.responses[p.seat] === 'accept');
  if (accepted) {
    const a = botAction(state, from);
    if (a && a.type === 'confirmTrade' && tryApply(state, from, a)) return 'made';
  }
  if (state.trade) { tryApply(state, from, { type: 'cancelTrade' }); return 'cancelled'; }
  return null;
}

// The player on the clock. For the shared discard clock it is the turn's player (the 7 roller).
function ownerOf(state, clock) {
  if (clock && clock.kind === 'robber' && state.step === 'robber' && state.pending && state.pending.mover !== undefined) return state.pending.mover;
  return clock && clock.seat !== null && clock.seat !== undefined ? clock.seat : state.current;
}

// Run out the active clock. Returns a short list of what happened:
//   { seat, kind, did: ['rolled','placed','discarded','bandit','tradeMade','tradeCancelled','ended'] }
// Rules:
//  - setup: the bot places the missing settlement and/or road (a placed settlement stays).
//  - turn / partner: cancel (or finish an accepted) trade, roll if not rolled, then end the turn.
//    Nothing is built or bought with the player's cards.
//  - discard: everyone who still owes cards discards the bot's choice.
//  - robber: the bot moves the bandit and steals.
// Any forced step met along the way (a 7's discards, the bandit, free Road Building roads) is
// resolved with the bot's choice so the turn can actually end.
function resolveTimeout(state, clock, room) {
  const c = (room && room.clock) || {};
  stamp(state, c);
  const ph = phaseOf(state, c) || {};
  const kind = clock ? clock.kind : ph.kind;
  const seat = ownerOf(state, clock);
  const res = { seat, kind, did: [], autoSeats: [] };
  if (!state || state.phase === 'over') return res;

  const inner = isInner(kind);
  if (!inner || kind === 'robber') {
    const t = settleTrades(state);
    if (t) res.did.push(t === 'made' ? 'tradeMade' : 'tradeCancelled');
  }
  if (inner) {
    if (kind === 'discard' && !(c.forced && c.forced.seat === state.current)) {
      // the shared discard clock ran out: everyone who still owes cards discards the bot's choice
      for (let i = 0; i < 40 && state.phase !== 'over' && state.step === 'discard'; i++) if (!stepOnce(state, res)) break;
      return res;
    }
    // the bandit clock ran out, or the turn itself already ran out: settle the 7 completely
    for (let i = 0; i < 40 && state.phase !== 'over' && isInner((phaseOf(state, c) || {}).kind); i++) if (!stepOnce(state, res)) break;
    if (c.forced && state.phase !== 'over' && state.current === c.forced.seat) finishTurn(state, c, res);
    return res;
  }

  for (let i = 0; i < 80 && state.phase !== 'over'; i++) {
    stamp(state, c);
    const now = phaseOf(state, c);
    if (!now) break;
    // still on the same setup placement / turn / partner turn? (a 7 or free roads in between is fine)
    const same = (clock && now.key === clock.key) || isInner(now.kind) || state.step === 'roadBuilding';
    if (!same) break;
    if (state.step === 'main') {
      if (tryApply(state, state.current, { type: 'endTurn' })) res.did.push('ended');
      break;
    }
    if (state.step === 'discard') {
      // a 7 from the auto-roll: the roller discards now; anyone else keeps the short discard clock,
      // and this turn is marked to finish right after the 7
      if (state.pending.discard[state.current]) stepOnceFor(state, state.current, res);
      break;
    }
    if (!stepOnce(state, res)) {
      // never leave the game stuck
      if (state.step === 'roadBuilding') { tryApply(state, state.current, { type: 'endRoadBuilding' }); continue; }
      break;
    }
  }
  // the turn is still open (a 7 is being settled): finish it as soon as those short clocks are done
  if (room && room.clock && state.phase !== 'over' && !res.did.includes('ended') && !res.did.includes('placed') && (kind === 'turn' || kind === 'partner')) {
    room.clock.forced = { turnNo: state.turnNo, seat: state.current };
  }
  return res;
}
// End the turn that already ran out, settling whatever forced step is in the way first.
function finishTurn(state, c, res) {
  for (let i = 0; i < 40 && state.phase !== 'over'; i++) {
    if (state.step === 'main') { if (tryApply(state, state.current, { type: 'endTurn' })) res.did.push('ended'); return; }
    if (state.step === 'roll') { if (!tryApply(state, state.current, { type: 'roll' })) return; res.did.push('rolled'); continue; }
    if (state.step === 'discard') { for (const s of Object.keys(state.pending.discard).map(Number)) stepOnceFor(state, s, res); continue; }
    if (!stepOnce(state, res)) { if (state.step === 'roadBuilding') { tryApply(state, state.current, { type: 'endRoadBuilding' }); continue; } return; }
  }
}

function stepOnceFor(state, seat, res) {
  const a = botAction(state, seat);
  if (a && tryApply(state, seat, a)) { res.autoSeats.push(seat); if (!res.did.includes('discarded')) res.did.push('discarded'); return true; }
  return false;
}

// One forced action, chosen by the bot.
function stepOnce(state, res) {
  const step = state.step;
  if (step === 'discard') {
    const owed = Object.keys(state.pending.discard).map(Number);
    let any = false;
    for (const s of owed) {
      const a = botAction(state, s);
      if (a && tryApply(state, s, a)) { any = true; res.autoSeats.push(s); }
    }
    if (any && !res.did.includes('discarded')) res.did.push('discarded');
    return any;
  }
  const seat = state.current;
  if (step === 'roll') {
    // always roll on a timeout: a bot might play a Knight first, which would add another bandit step
    if (tryApply(state, seat, { type: 'roll' })) { res.did.push('rolled'); return true; }
    return false;
  }
  const a = botAction(state, seat);
  if (!a) return false;
  if (step === 'main') {
    if (a.type === 'endTurn') { if (tryApply(state, seat, a)) { res.did.push('ended'); return true; } }
    return false;
  }
  if (step === 'robber') { if (tryApply(state, seat, a)) { res.did.push('bandit'); return true; } return false; }
  if (step === 'setupSettlement' || step === 'setupRoad') { if (tryApply(state, seat, a)) { if (!res.did.includes('placed')) res.did.push('placed'); return true; } return false; }
  if (step === 'roadBuilding') { if (tryApply(state, seat, a)) { if (!res.did.includes('freeRoads')) res.did.push('freeRoads'); return true; } return tryApply(state, seat, { type: 'endRoadBuilding' }); }
  return false;
}
module.exports = { MODES, LABELS, WARN_SEC, normMode, isOn, phaseOf, stamp, sync, view, isInner, resolveTimeout };
