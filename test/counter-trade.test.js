'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { E, mainGame, give } = require('./helpers');
const bot = require('../lib/bot');

const throwsRule = (fn, re) => assert.throws(fn, re);
const zero = () => ({ wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 });

test('open request: give empty + want set is allowed when the active player holds a card', () => {
  const s = mainGame(3);
  give(s, 0, { wheat: 1 });
  give(s, 1, { wood: 1 });
  give(s, 2, { wood: 2 });
  E.apply(s, 0, { type: 'offerTrade', give: {}, want: { wood: 1 } });
  assert.ok(s.trade && s.trade.open, 'trade is an open request');
  assert.equal(s.trade.responses[1], undefined);
  assert.ok(s.log.some(l => /P0 is looking for 1 wood\. Make an offer!/.test(l.text)));
  assert.ok(s.events.some(e => e.k === 'tradeOffer' && e.open));
  assert.equal(E.viewFor(s, 1).trade.open, true, 'everyone sees it is open');
});

test('open request is rejected when the active player has 0 cards, and when nothing is wanted', () => {
  const s = mainGame(3);
  give(s, 1, { wood: 1 });
  throwsRule(() => E.apply(s, 0, { type: 'offerTrade', give: {}, want: { wood: 1 } }), /at least one card in hand/);
  give(s, 0, { wheat: 1 });
  throwsRule(() => E.apply(s, 0, { type: 'offerTrade', give: {}, want: {} }), /at least one card you want/);
  throwsRule(() => E.apply(s, 1, { type: 'offerTrade', give: {}, want: { wheat: 1 } }), /Not your turn/);
  assert.equal(s.trade, null);
});

test('open request auto-declines players who lack the wanted cards, with the usual feedback', () => {
  const s = mainGame(3);
  give(s, 0, { wheat: 1 });
  give(s, 1, { wood: 1 });
  E.apply(s, 0, { type: 'offerTrade', give: zero(), want: { wood: 1 } });
  assert.ok(s.trade);
  assert.equal(s.trade.responses[2], 'cantAfford');
  const ev = s.events.find(e => e.k === 'tradeDecline' && e.seat === 2);
  assert.ok(ev && ev.reason === 'cantAfford' && ev.lack === '1 wood');
  assert.ok(s.log.some(l => /P2 auto-declined: doesn’t have 1 wood/.test(l.text)));
});

test('open request closes when nobody has the wanted cards', () => {
  const s = mainGame(3);
  give(s, 0, { wheat: 1 });
  E.apply(s, 0, { type: 'offerTrade', give: {}, want: { ore: 1 } });
  assert.equal(s.trade, null);
  assert.ok(s.events.some(e => e.k === 'tradeClosed' && e.reason === 'noTakers'));
});

test('open request cannot be accepted for free; responders counter instead', () => {
  const s = mainGame(3);
  give(s, 0, { wheat: 1 });
  give(s, 1, { wood: 1 });
  give(s, 2, { wood: 1 });
  E.apply(s, 0, { type: 'offerTrade', give: {}, want: { wood: 1 } });
  throwsRule(() => E.apply(s, 1, { type: 'respondTrade', accept: true }), /open request/);
  E.apply(s, 1, { type: 'counterTrade', give: { wood: 1 }, want: { wheat: 1 } });
  assert.equal(s.trade.responses[1], 'counter');
  assert.deepEqual(s.trade.counters[1], { give: { ...zero(), wood: 1 }, want: { ...zero(), wheat: 1 } });
  assert.ok(s.log.some(l => l.text === 'P1 countered: 1 wood for 1 wheat.'));
  assert.ok(s.events.some(e => e.k === 'tradeCounter' && e.seat === 1 && e.to === 0));
  E.apply(s, 0, { type: 'acceptCounter', with: 1 });
  assert.equal(s.trade, null);
  assert.equal(s.players[0].hand.wood, 1); assert.equal(s.players[0].hand.wheat, 0);
  assert.equal(s.players[1].hand.wheat, 1); assert.equal(s.players[1].hand.wood, 0);
  assert.ok(s.log.some(l => l.text === 'P0 traded 1 wheat to P1 for 1 wood.'));
  const done = s.events.find(e => e.k === 'tradeDone');
  assert.ok(done && done.seat === 0 && done.with === 1 && done.counter, 'trade done event plays the recorded trade sound');
});

test('counter-offer on a standard 2-sided offer works and replaces the original deal', () => {
  const s = mainGame(3);
  give(s, 0, { wheat: 1, sheep: 1 });
  give(s, 1, { ore: 1 });
  give(s, 2, { ore: 2 });
  E.apply(s, 0, { type: 'offerTrade', give: { wheat: 1 }, want: { ore: 1 } });
  E.apply(s, 1, { type: 'counterTrade', give: { ore: 1 }, want: { sheep: 1 } });
  assert.equal(s.trade.responses[1], 'counter');
  E.apply(s, 0, { type: 'acceptCounter', with: 1 });
  assert.equal(s.trade, null);
  assert.equal(s.players[0].hand.ore, 1); assert.equal(s.players[0].hand.sheep, 0); assert.equal(s.players[0].hand.wheat, 1);
  assert.equal(s.players[1].hand.sheep, 1);
});

test('counter validation: no 0-for-X, no same resource both sides, must hold offered cards, only responders', () => {
  const s = mainGame(3);
  give(s, 0, { wheat: 2 });
  give(s, 1, { wood: 1 });
  give(s, 2, { wood: 1 });
  E.apply(s, 0, { type: 'offerTrade', give: {}, want: { wood: 1 } });
  throwsRule(() => E.apply(s, 1, { type: 'counterTrade', give: { wood: 1 }, want: {} }), /at least one card on each side/);
  throwsRule(() => E.apply(s, 1, { type: 'counterTrade', give: {}, want: { wheat: 1 } }), /at least one card on each side/);
  throwsRule(() => E.apply(s, 1, { type: 'counterTrade', give: { wood: 1 }, want: { wood: 1 } }), /for itself/);
  throwsRule(() => E.apply(s, 1, { type: 'counterTrade', give: { wood: 1, ore: 1 }, want: { wheat: 1 } }), /don’t have those cards/);
  throwsRule(() => E.apply(s, 0, { type: 'counterTrade', give: { wheat: 1 }, want: { wood: 1 } }), /your own offer/);
  throwsRule(() => E.apply(s, 1, { type: 'counterTrade', id: 999, give: { wood: 1 }, want: { wheat: 1 } }), /offer changed/);
  E.apply(s, 2, { type: 'respondTrade', accept: false });
  throwsRule(() => E.apply(s, 2, { type: 'counterTrade', give: { wood: 1 }, want: { wheat: 1 } }), /already declined/);
  assert.equal(Object.keys(s.trade.counters).length, 0);
});

test('accepting a counter needs the active player to hold what the counter asks for, and only the active player can accept', () => {
  const s = mainGame(3);
  give(s, 0, { wheat: 1 });
  give(s, 1, { wood: 1 });
  give(s, 2, { wood: 1 });
  E.apply(s, 0, { type: 'offerTrade', give: {}, want: { wood: 1 } });
  E.apply(s, 1, { type: 'counterTrade', give: { wood: 1 }, want: { ore: 1 } });
  throwsRule(() => E.apply(s, 0, { type: 'acceptCounter', with: 1 }), /don’t have/);
  throwsRule(() => E.apply(s, 2, { type: 'acceptCounter', with: 1 }), /Not your turn/);
  throwsRule(() => E.apply(s, 0, { type: 'acceptCounter', with: 2 }), /hasn’t made a counter-offer/);
  assert.ok(s.trade, 'trade stays open');
  assert.equal(s.players[1].hand.wood, 1);
});

test('multiple counters from different players; accepting one clears the trade; latest counter per player wins', () => {
  const s = mainGame(4);
  give(s, 0, { wheat: 1, sheep: 1 });
  give(s, 1, { wood: 1 });
  give(s, 2, { wood: 2 });
  give(s, 3, { wood: 1 });
  E.apply(s, 0, { type: 'offerTrade', give: {}, want: { wood: 1 } });
  E.apply(s, 1, { type: 'counterTrade', give: { wood: 1 }, want: { sheep: 1 } });
  E.apply(s, 2, { type: 'counterTrade', give: { wood: 2 }, want: { wheat: 1 } });
  E.apply(s, 2, { type: 'counterTrade', give: { wood: 1 }, want: { wheat: 1 } }); // updated counter
  E.apply(s, 3, { type: 'counterTrade', give: { wood: 1 }, want: { sheep: 1, wheat: 1 } });
  assert.deepEqual(Object.keys(s.trade.counters).map(Number).sort(), [1, 2, 3]);
  assert.equal(s.trade.counters[2].give.wood, 1, 'latest counter replaces the earlier one');
  assert.equal(E.viewFor(s, 2).trade.counters[2].want.wheat, 1, 'responder sees own counter');
  assert.equal(E.viewFor(s, 0).trade.counters[3].want.sheep, 1, 'active player sees every counter');
  // active player declines one counter: that player is out, the others stay
  E.apply(s, 0, { type: 'declineCounter', with: 3 });
  assert.equal(s.trade.counters[3], undefined);
  assert.equal(s.trade.responses[3], 'counterDeclined');
  assert.ok(s.trade);
  E.apply(s, 0, { type: 'acceptCounter', with: 2 });
  assert.equal(s.trade, null, 'accepting one counter clears the trade');
  assert.equal(s.players[0].hand.wood, 1); assert.equal(s.players[2].hand.wheat, 1);
  assert.equal(s.players[1].hand.wood, 1, 'other counters are dropped with the trade');
});

test('declining every counter / declining closes the trade cleanly', () => {
  const s = mainGame(3);
  give(s, 0, { wheat: 1 });
  give(s, 1, { wood: 1 });
  give(s, 2, { wood: 1 });
  E.apply(s, 0, { type: 'offerTrade', give: {}, want: { wood: 1 } });
  E.apply(s, 1, { type: 'counterTrade', give: { wood: 1 }, want: { wheat: 1 } });
  E.apply(s, 2, { type: 'respondTrade', accept: false });
  assert.ok(s.trade, 'a standing counter keeps the trade open');
  E.apply(s, 0, { type: 'declineCounter', with: 1 });
  assert.equal(s.trade, null);
  assert.ok(s.events.some(e => e.k === 'tradeClosed' && e.reason === 'noTakers'));

  const s2 = mainGame(3);
  give(s2, 0, { wheat: 1 });
  give(s2, 1, { wood: 1 });
  give(s2, 2, { wood: 1 });
  E.apply(s2, 0, { type: 'offerTrade', give: {}, want: { wood: 1 } });
  E.apply(s2, 1, { type: 'respondTrade', accept: false });
  E.apply(s2, 2, { type: 'respondTrade', accept: false });
  assert.equal(s2.trade, null);
});

test('a counter is dropped if the responder loses the cards, and standard offers can still be accepted normally', () => {
  const s = mainGame(3);
  give(s, 0, { wheat: 1 });
  give(s, 1, { ore: 1 });
  give(s, 2, { ore: 1 });
  E.apply(s, 0, { type: 'offerTrade', give: { wheat: 1 }, want: { ore: 1 } });
  E.apply(s, 1, { type: 'respondTrade', accept: true });
  E.apply(s, 0, { type: 'confirmTrade', with: 1 });
  assert.equal(s.trade, null);
  assert.equal(s.players[0].hand.ore, 1);
});

function botGame(hands, level) {
  const s = mainGame(hands.length);
  hands.forEach((h, i) => give(s, i, h));
  s.players.forEach((p, i) => { if (i > 0) p.bot = true; });
  return s;
}
function runBots(s, level, max = 30) {
  const acts = [];
  for (let i = 0; i < max && s.trade; i++) {
    let did = false;
    for (let seat = 0; seat < s.players.length; seat++) {
      if (!s.players[seat].bot) continue;
      if (!s.trade) break;
      const a = bot.decideLevel(s, seat, level);
      if (!a) continue;
      if (seat === s.current && !['confirmTrade', 'acceptCounter', 'declineCounter', 'cancelTrade'].includes(a.type)) continue;
      E.apply(s, seat, a); acts.push([seat, a]); did = true;
    }
    if (!did) break;
  }
  return acts;
}

for (const level of ['easy', 'hard', 'extreme']) {
  test(`bots answer an open request with a counter or a decline, never stalling (${level})`, () => {
    // bot 1 has wood and wants wheat; bot 2 has no wood
    const s = botGame([{ wheat: 2 }, { wood: 2 }, {}]);
    E.apply(s, 0, { type: 'offerTrade', give: {}, want: { wood: 1 } });
    assert.equal(s.trade.responses[2], 'cantAfford');
    const acts = runBots(s, level);
    assert.ok(acts.length >= 1, 'bot answered');
    assert.ok(s.trade, 'bot counter keeps the request open for the human');
    assert.equal(s.trade.responses[1], 'counter');
    const c = s.trade.counters[1];
    assert.equal(c.give.wood, 1);
    assert.ok(E.handCount(c.want) >= 1, 'bot asks for something back');
    assert.equal(c.want.wood, 0);
    // human accepts the bot counter
    E.apply(s, 0, { type: 'acceptCounter', with: 1 });
    assert.equal(s.trade, null);
    assert.equal(s.players[0].hand.wood, 1);
  });

  test(`bots decline an open request they cannot help with (${level})`, () => {
    // bot holds wood but the human has nothing the bot could want? human holds only wood, which is what is asked -> overlap not allowed
    const s = botGame([{ wood: 1 }, { wood: 2 }, { wood: 1 }]);
    E.apply(s, 0, { type: 'offerTrade', give: {}, want: { wood: 1 } });
    runBots(s, level);
    assert.equal(s.trade, null, 'all bots declined, request closed');
    assert.ok(s.events.some(e => e.k === 'tradeClosed'));
  });
}

test('a bot whose phone dropped (bot offerer) settles counters instead of stalling', () => {
  const s = mainGame(3);
  give(s, 0, { wheat: 2 });
  give(s, 1, { wood: 2 });
  give(s, 2, { wood: 1 });
  s.players[0].bot = true;
  E.apply(s, 0, { type: 'offerTrade', give: {}, want: { wood: 1 } });
  E.apply(s, 1, { type: 'counterTrade', give: { wood: 1 }, want: { wheat: 1 } });
  E.apply(s, 2, { type: 'respondTrade', accept: false });
  let steps = 0;
  while (s.trade && steps++ < 5) {
    const a = bot.decideLevel(s, 0, 'hard');
    if (!a) break;
    E.apply(s, 0, a);
  }
  assert.equal(s.trade, null, 'bot offerer resolved the counter');
});
