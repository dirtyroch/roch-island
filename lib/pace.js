'use strict';
// How long the server waits before the next bot action, so people can follow what just happened.
// The wait depends on the biggest thing that just happened (from the structured events) and on the room's speed.
const SPEEDS = { slow: 1.6, normal: 1, fast: 0.35 };
// seconds at Normal speed
const BASE = {
  start: 3.8, roll: 2.8, seven: 2.8, bandit: 2.8, knight: 2.6, steal: 2.4, devPlay: 2.6, devBuy: 2.2,
  tradeOffer: 2.6, tradeDone: 2.6, tradeDecline: 2.0, bankTrade: 1.9, achieve: 2.2, build: 1.8,
  discard: 1.6, gain: 1.4, turn: 1.3,
};
const DEFAULT_BASE = 1.4;
const MIN_MS = 350;

function normSpeed(s) { return Object.prototype.hasOwnProperty.call(SPEEDS, s) ? s : 'normal'; }

// events: the events produced since the last bot step (may be empty). Returns milliseconds.
function delayFor(events, speed) {
  const scale = SPEEDS[normSpeed(speed)];
  let base = 0;
  for (const e of events || []) base = Math.max(base, BASE[e && e.k] || 0);
  if (!base) base = DEFAULT_BASE;
  return Math.max(MIN_MS, Math.round(base * scale * 1000));
}

module.exports = { SPEEDS, BASE, normSpeed, delayFor };
