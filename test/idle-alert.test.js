'use strict';
// Idle-turn alert: which moments count as "you must act", plus the 5s timer / cancel behaviour with fake timers.
const test = require('node:test');
const assert = require('node:assert');
const IA = require('../public/idle-alert.js');

const seats = [{ bot: false, auto: false }, { bot: true, auto: true }, { bot: false, auto: false }];
const room = (extra) => Object.assign({ started: true, paused: null, seats }, extra);
const game = (o) => Object.assign({ phase: 'play', step: 'roll', current: 0, turnNo: 3, me: { seat: 0 }, discardNeed: null }, o);

test('actionKey: only when the local human is required to act', () => {
  assert.ok(IA.actionKey(room(), game()));
  assert.ok(IA.actionKey(room(), game({ step: 'main' })));
  assert.ok(IA.actionKey(room(), game({ phase: 'setup', step: 'setupSettlement' })));
  assert.ok(IA.actionKey(room(), game({ phase: 'setup', step: 'setupRoad' })));
  assert.ok(IA.actionKey(room(), game({ step: 'robber' })));
  assert.ok(IA.actionKey(room(), game({ step: 'roadBuilding', freeRoads: 2 })));
  // discard owed by me, even on someone else's turn
  assert.ok(IA.actionKey(room(), game({ step: 'discard', current: 2, discardNeed: { 0: 3 } })));
  // not owed by me
  assert.equal(IA.actionKey(room(), game({ step: 'discard', current: 0, discardNeed: { 2: 3 } })), null);
  // someone else's turn
  assert.equal(IA.actionKey(room(), game({ current: 2 })), null);
  // game over, lobby, paused, spectator, bot seat, bot covering an away player
  assert.equal(IA.actionKey(room(), game({ phase: 'over' })), null);
  assert.equal(IA.actionKey(room(), null), null);
  assert.equal(IA.actionKey(null, game()), null);
  assert.equal(IA.actionKey(room({ paused: { by: 'Mike' } }), game()), null);
  assert.equal(IA.actionKey(room(), game({ me: null })), null);
  assert.equal(IA.actionKey(room(), game({ current: 1, me: { seat: 1 } })), null);
  assert.equal(IA.actionKey(room({ seats: [{ bot: false, auto: true }, seats[1], seats[2]] }), game()), null);
});

test('actionKey: a new step, turn, or free road is a new action moment', () => {
  const a = IA.actionKey(room(), game({ step: 'roll' }));
  const b = IA.actionKey(room(), game({ step: 'main' }));
  const c = IA.actionKey(room(), game({ step: 'roll', turnNo: 4 }));
  assert.notEqual(a, b); assert.notEqual(a, c);
  assert.notEqual(IA.actionKey(room(), game({ step: 'roadBuilding', freeRoads: 2 })), IA.actionKey(room(), game({ step: 'roadBuilding', freeRoads: 1 })));
});

function harness() {
  let t = 0, id = 0;
  const timers = new Map(), intervals = new Map(), listeners = {};
  const mkEl = () => { const cls = new Set(['hidden']); return { className: '', setAttribute() {}, innerHTML: '', classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), has: (c) => cls.has(c) }, _cls: cls }; };
  const alertEl = mkEl();
  const body = mkEl(); body.appendChild = () => {};
  const doc = {
    body, hidden: false,
    getElementById: () => null, createElement: () => alertEl,
    addEventListener: (n, fn) => { (listeners[n] = listeners[n] || []).push(fn); },
  };
  const plays = [], stops = [];
  const audio = { playHandle: (n) => { plays.push([n, t]); return { stop: () => stops.push(t) }; } };
  let state = { room: room(), game: null };
  const ia = IA.create({
    document: doc, audio, getState: () => state, now: () => t,
    setTimeout: (fn, ms) => { const i = ++id; timers.set(i, { fn, at: t + ms }); return i; },
    clearTimeout: (i) => timers.delete(i),
    setInterval: (fn, ms) => { const i = ++id; intervals.set(i, { fn, ms, next: t + ms }); return i; },
    clearInterval: (i) => intervals.delete(i),
  });
  const advance = (ms) => {
    const end = t + ms;
    for (;;) {
      let nextAt = Infinity, kind = null, key = null;
      for (const [k, v] of timers) if (v.at < nextAt) { nextAt = v.at; kind = 't'; key = k; }
      for (const [k, v] of intervals) if (v.next < nextAt) { nextAt = v.next; kind = 'i'; key = k; }
      if (nextAt > end) break;
      t = nextAt;
      if (kind === 't') { const v = timers.get(key); timers.delete(key); v.fn(); }
      else { const v = intervals.get(key); v.next += v.ms; v.fn(); }
    }
    t = end;
  };
  return {
    ia, plays, stops, alertEl,
    set: (s) => { state = s; ia.update(); },
    advance,
    fire: (n) => (listeners[n] || []).forEach(fn => fn({})),
    on: () => !alertEl._cls.has('hidden'),
  };
}

test('timer: off before 5s, on after 5s with repeating alert, off right after interaction', () => {
  const h = harness();
  h.set({ room: room(), game: game() });
  h.advance(4900);
  assert.equal(h.on(), false);
  h.advance(200);
  assert.equal(h.on(), true);
  assert.deepEqual(h.plays.map(p => p[0]), ['turn_alert']);
  h.advance(4100);
  assert.equal(h.plays.length, 3, 'repeats every 2s');
  h.fire('pointerdown');
  assert.equal(h.on(), false);
  assert.equal(h.stops.length, 1, 'stops the sound that is playing');
  h.advance(10000);
  assert.equal(h.on(), false, 'stays off after cancelling within the same action');
  assert.equal(h.plays.length, 3);
  // next turn: fresh 5s
  h.set({ room: room(), game: game({ current: 2 }) });
  h.set({ room: room(), game: game({ turnNo: 4 }) });
  h.advance(5000);
  assert.equal(h.on(), true);
});

test('timer: interaction within 5s cancels; state refreshes do not restart the clock', () => {
  const h = harness();
  h.set({ room: room(), game: game() });
  h.advance(2000);
  h.set({ room: room(), game: game() }); // same position re-sent
  h.advance(2000);
  h.fire('keydown');
  h.advance(5000);
  assert.equal(h.on(), false);
  assert.equal(h.plays.length, 0);
});

test('timer: turn ending or game over stops a running alert', () => {
  const h = harness();
  h.set({ room: room(), game: game() });
  h.advance(5200);
  assert.equal(h.on(), true);
  h.set({ room: room(), game: game({ current: 2 }) });
  assert.equal(h.on(), false);
  h.set({ room: room(), game: game({ turnNo: 5 }) });
  h.advance(5200);
  assert.equal(h.on(), true);
  h.set({ room: room(), game: game({ turnNo: 5, phase: 'over' }) });
  assert.equal(h.on(), false);
  h.set({ room: room(), game: null });
  h.advance(9000);
  assert.equal(h.on(), false);
});

test('timer: post-roll main step waits 10s instead of 5s', () => {
  const h = harness();
  h.set({ room: room(), game: game({ step: 'roll' }) });
  h.fire('pointerdown');
  h.set({ room: room(), game: game({ step: 'main' }) });
  h.advance(5200);
  assert.equal(h.on(), false, 'still quiet past 5s after rolling');
  h.advance(4700);
  assert.equal(h.on(), false, 'still quiet at 9.9s');
  h.advance(200);
  assert.equal(h.on(), true, 'fires at 10s');
});
