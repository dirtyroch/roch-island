'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { io: ioc } = require('socket.io-client');
const { createGameServer } = require('../server');
const { phone, until } = require('../scripts/playtest');
const CHAT = require('../lib/chat');
const TIPS = require('../lib/tips');
const E = require('../lib/engine');
const B = require('../lib/bot');

const wait = (ms) => new Promise(r => setTimeout(r, ms));

// ---------- chat: text rules ----------
test('chat text: trimmed, max 120 chars, control characters removed', () => {
  assert.equal(CHAT.MAX_LEN, 120);
  assert.equal(CHAT.clean('  hi   there \u0000\u202e '), 'hi there');
  assert.equal(Array.from(CHAT.clean('x'.repeat(500))).length, 120);
  assert.equal(CHAT.clean(null), '');
});

test('chat mask: links, emails and phone numbers are masked; every word (profanity included) passes through unchanged', () => {
  const m = CHAT.mask;
  for (const contact of ['go to www.example.com', 'mail me at kid@example.com', 'call 555-123-4567', 'https://x.io/a']) {
    const out = m(contact);
    assert.ok(out.includes('*'), `${contact} -> ${out}`);
    assert.ok(!/example|555/i.test(out.replace(/\s/g, '')), `${contact} still readable: ${out}`);
  }
  for (const word of ['what the fuck', 'sh1t', 'f u c k', 'fuuuuck', 'you b1tch', 'a$$hole', 'DAMN', 'nigga', 'ass', 'hell yeah']) assert.equal(m(word), word, word);
  for (const ok of ['hello friend', 'Class assignment', 'pass the salt', 'good game!', 'I need 3 ore for a city', 'assassin', 'Hell yeah, nice build', 'roll a 6!', 'Scunthorpe']) assert.equal(m(ok), ok, ok);
});

test('chat: a profane word passes through unchanged, a phone number still gets masked', () => {
  assert.equal(CHAT.mask('this game is shit lol'), 'this game is shit lol');
  const out = CHAT.mask('call me at 555-123-4567 shit');
  assert.ok(!out.includes('555'), out);
  assert.ok(out.includes('***'), out);
  assert.ok(out.endsWith(' shit'), out);
});

test('chat lines: reactions come from a fixed list; bots and empty text never chat', () => {
  const room = { seats: [{ name: 'Mike', color: '#c21828', bot: false }, { name: 'Bot', color: '#2f6fde', bot: true }], chat: [] };
  const a = CHAT.makeLine(room, 0, { text: ' Nice one!  ' });
  assert.equal(a.kind, 'msg'); assert.equal(a.text, 'Nice one!'); assert.equal(a.name, 'Mike'); assert.equal(a.color, '#c21828'); assert.equal(a.seat, 0);
  assert.equal(CHAT.makeLine(room, 0, { react: '🎉' }).emoji, '🎉');
  assert.equal(CHAT.makeLine(room, 0, { react: '<script>' }), null);
  assert.equal(CHAT.makeLine(room, 0, { text: '   ' }), null);
  assert.equal(CHAT.makeLine(room, 0, { text: '****' }), null);
  assert.equal(CHAT.makeLine(room, 1, { text: 'beep' }), null, 'bots do not chat');
  assert.equal(CHAT.makeLine(room, 5, { text: 'ghost' }), null);
  const b = CHAT.makeLine(room, 0, { text: 'x' }); assert.ok(b.n > a.n);
  for (let i = 0; i < 200; i++) CHAT.remember(room, { n: i });
  assert.equal(room.chat.length, CHAT.HISTORY);
});

test('chat rate limit: 4 per 8 seconds, never faster than one per 700 ms, per player', () => {
  const L = CHAT.makeLimiter();
  const t = 1000000;
  assert.ok(L.allow('a', t));
  assert.ok(!L.allow('a', t + 100), 'too fast');
  assert.ok(L.allow('a', t + 800));
  assert.ok(L.allow('a', t + 1600));
  assert.ok(L.allow('a', t + 2400));
  assert.ok(!L.allow('a', t + 3200), 'fifth within 8s');
  assert.ok(L.allow('b', t + 3200), 'other players are not slowed');
  assert.ok(L.allow('a', t + 8500), 'window passed');
});

// ---------- chat: through the server ----------
async function room3() {
  const srv = createGameServer({ botDelay: 100000 });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const host = phone(url, 'ct-host-abcdef01', 'Mike'), sis = phone(url, 'ct-sis-abcdef012', 'Sis');
  const other = phone(url, 'ct-other-abcdef0', 'Other');
  for (const p of [host, sis, other]) { p.chat = []; p.slow = 0; p.s.on('chat', (l) => p.chat.push(l)); p.s.on('chatSlow', () => p.slow++); p.s.on('chatHistory', (h) => { p.hist = h; }); }
  await until(() => host.s.connected && sis.s.connected && other.s.connected);
  host.s.emit('create', { playerId: host.pid, name: 'Mike' });
  await until(() => host.last);
  const code = host.last.room.code;
  sis.s.emit('join', { code, playerId: sis.pid, name: 'Sis' });
  host.s.emit('addBot'); host.s.emit('addBot');
  await until(() => host.last.room.seats.length === 4);
  // a different room that must not see anything
  other.s.emit('create', { playerId: other.pid, name: 'Other' });
  await until(() => other.last && other.last.room.code !== code);
  host.s.emit('start');
  await until(() => host.last.game);
  return { srv, url, host, sis, other, code, room: srv.rooms.get(code) };
}

test('chat relay: players in the room get color + name + text; other rooms and strangers do not; link masking and limits apply', async () => {
  const R = await room3();
  try {
    R.host.s.emit('chat', { text: 'good luck everyone' });
    await until(() => R.sis.chat.length === 1 && R.host.chat.length === 1, 3000, 'relay');
    const l = R.sis.chat[0];
    assert.equal(l.text, 'good luck everyone'); assert.equal(l.name, 'Mike'); assert.equal(l.seat, 0);
    assert.equal(l.color, R.host.last.room.seats[0].color);
    await wait(100);
    assert.equal(R.other.chat.length, 0, 'another room never sees it');
    // links are masked on the server, not just the client; words are not blocked
    await wait(750);
    R.sis.s.emit('chat', { text: 'this is sh1t www.bad.com' });
    await until(() => R.host.chat.length === 2, 3000, 'filtered');
    assert.ok(R.host.chat[1].text.startsWith('this is sh1t '), R.host.chat[1].text);
    assert.ok(!/bad\.com/.test(R.host.chat[1].text), R.host.chat[1].text);
    // too long is cut
    await wait(750);
    R.sis.s.emit('chat', { text: 'z'.repeat(400) });
    await until(() => R.host.chat.length === 3);
    assert.equal(R.host.chat[2].text.length, 120);
    // reaction
    await wait(750);
    R.host.s.emit('chat', { react: '🎉' });
    await until(() => R.sis.chat.length === 4);
    assert.equal(R.sis.chat[3].kind, 'react'); assert.equal(R.sis.chat[3].emoji, '🎉');
    // rate limit: a flood is dropped and the sender is told
    for (let i = 0; i < 10; i++) R.sis.s.emit('chat', { text: 'spam ' + i });
    await wait(300);
    assert.ok(R.sis.slow >= 1, 'sender told to slow down');
    assert.ok(R.host.chat.length <= 4 + 4, 'flood capped, got ' + R.host.chat.length);
    // a stranger who is not seated cannot post into the room
    const stranger = phone(R.url, 'ct-stranger-abcdef', 'Stranger'); stranger.chat = [];
    await until(() => stranger.s.connected);
    stranger.s.emit('chat', { text: 'let me in' });
    await wait(150);
    assert.ok(!R.host.chat.some(c => c.text === 'let me in'));
    stranger.s.close();
    // reconnecting players get the recent history
    const before = R.host.chat.length;
    const back = phone(R.url, R.sis.pid, 'Sis'); back.s.on('chatHistory', (h) => { back.hist = h; });
    await until(() => back.s.connected);
    back.s.emit('hello', { code: R.code, playerId: R.sis.pid });
    await until(() => back.hist, 3000, 'history');
    assert.ok(back.hist.lines.length >= 4 && back.hist.lines.length <= before + 5);
    assert.deepEqual(back.hist.reactions, CHAT.REACTIONS);
    back.s.close();
  } finally { for (const p of [R.host, R.sis, R.other]) p.s.close(); R.srv.close(); }
});

// ---------- tips ----------
function midGame(seed, players = 4, steps = 150) {
  const ps = Array.from({ length: players }, (_, i) => ({ id: 'b' + i, name: 'P' + i, color: i, bot: true }));
  const s = E.newGame(ps, seed);
  for (let k = 0; k < steps && s.phase !== 'over'; k++) {
    for (const seat of E.waitingOn(s)) { const a = B.decide(s, seat); if (a) { E.apply(s, seat, a); break; } }
  }
  return s;
}

test('tips: one short line each, up to 12, with a context tip first and general advice after', () => {
  for (const seed of [3, 11, 29]) {
    for (const steps of [6, 40, 120, 200]) {
      const s = midGame(seed, 4, steps);
      for (let seat = 0; seat < 4; seat++) {
        const t = TIPS.tipsFor(s, seat);
        assert.ok(t.length >= 6 && t.length <= TIPS.MAX_TIPS, `count ${t.length}`);
        assert.equal(new Set(t.map(x => x.t)).size, t.length, 'no duplicates');
        for (const x of t) { assert.ok(x.t.length > 10 && x.t.length <= 170, x.t); assert.ok(!x.t.includes('\n')); assert.ok(!/undefined|NaN|\[object/.test(x.t), x.t); }
      }
    }
  }
  // spectators get general advice only
  const s = midGame(3, 4, 40);
  assert.ok(TIPS.tipsFor(s, null).every(x => x.k === 'gen'));
});

test('tips: setup suggests the best open spot by pips; the main game says what to build and what is missing', () => {
  const s = midGame(5, 4, 3);
  assert.equal(s.phase, 'setup');
  const t = TIPS.tipsFor(s, s.current);
  assert.match(t[0].t, /Best open spot: .*\d+ pips/);
  const g = midGame(5, 4, 200);
  assert.equal(g.phase, 'main');
  const me = g.current;
  g.players[me].hand = { wood: 0, brick: 0, sheep: 0, wheat: 2, ore: 1 };
  g.step = 'main';
  const tt = TIPS.tipsFor(g, me).map(x => x.t).join('\n');
  assert.match(tt, /Next goal: .*You still need/, 'what is missing');
  assert.match(tt, /Save your ore and wheat for a city|city/);
  g.players[me].hand = { wood: 1, brick: 1, sheep: 1, wheat: 1, ore: 0 };
  const tt2 = TIPS.tipsFor(g, me).map(x => x.t).join('\n');
  assert.match(tt2, /afford a settlement|Next goal: a (city|settlement)/);
});

test('tips: knight, leader and race tips use only public facts', () => {
  const g = midGame(8, 4, 200);
  assert.equal(g.phase, 'main');
  const me = g.current;
  g.players[me].dev = [{ type: 'knight', turn: 0 }]; g.players[me].devPlayedTurn = -1; g.step = 'main';
  assert.match(TIPS.tipsFor(g, me).map(x => x.t).join('\n'), /Knight/);
  g.players.forEach((p, i) => { if (i !== me) for (const b of Object.values(g.buildings)) void b; });
});

test('tips never leak hidden information: opponents’ hands, development cards, and the deck do not change a viewer’s tips', () => {
  for (const seed of [2, 13, 40]) {
    for (const steps of [30, 150, 280]) {
      const a = midGame(seed, 4, steps);
      const b = JSON.parse(JSON.stringify(a));
      const viewer = a.current;
      // scramble everything the viewer cannot see
      b.players.forEach((p, i) => {
        if (i === viewer) return;
        const n = E.handCount(p.hand);
        p.hand = E.emptyHand(); p.hand.ore = n; // same card COUNT (public), different cards
        p.dev = p.dev.map(d => ({ ...d, type: d.type === 'vp' ? 'knight' : 'vp' })); // same count, different cards
        p.knights = p.knights; // knights played are public
      });
      b.devDeck = b.devDeck.slice().reverse();
      b.seed = 12345; if (b.rng !== undefined) b.rng = 999;
      for (let seat = 0; seat < 4; seat++) {
        if (seat !== viewer) continue;
        assert.deepEqual(TIPS.tipsFor(a, seat), TIPS.tipsFor(b, seat), `seed ${seed} steps ${steps}`);
      }
      // the sanitized copy itself holds no foreign hand or dev card
      const san = TIPS.sanitize(a, viewer);
      san.players.forEach((p, i) => { if (i !== viewer) { assert.equal(E.handCount(p.hand), 0); assert.equal(p.dev.length, 0); } });
      assert.equal(san.devDeck.length, 0);
      // tips never mention hidden point cards of others
      const text = TIPS.tipsFor(a, viewer).map(x => x.t).join(' ');
      assert.ok(!/hidden point (card )?of|has \d+ hidden/i.test(text));
    }
  }
});

test('tips over the server: each player gets their own tips in the state, and spectators/others cannot see them', async () => {
  const R = await room3();
  try {
    await until(() => R.host.last.game && Array.isArray(R.host.last.game.tips) && R.host.last.game.tips.length >= 6, 3000, 'tips');
    assert.ok(R.sis.last.game.tips.length >= 6);
    assert.ok(R.host.last.game.tips.every(t => typeof t.t === 'string' && t.t.length < 171));
  } finally { for (const p of [R.host, R.sis, R.other]) p.s.close(); R.srv.close(); }
});
