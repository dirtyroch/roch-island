'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const AM = require('../public/audio-map');
const RochAudio = require('../public/audio');
const { createGameServer } = require('../server');
const { E, mainGame, give } = require('./helpers');

const AUDIO_DIR = path.join(__dirname, '..', 'public', 'audio');

test('every sound in the map ships as a small valid mp3 (total under 5 MB), and each has a credit', () => {
  let total = 0;
  const credits = fs.readFileSync(path.join(__dirname, '..', 'AUDIO-CREDITS.md'), 'utf8');
  const all = AM.FILES.concat(AM.MUSIC_FILES);
  assert.equal(AM.LOBBY_MUSIC.length, 4);
  assert.ok(AM.GAME_MUSIC.length >= 2 && AM.GAME_MUSIC.length <= 4);
  assert.ok(AM.VICTORY_MUSIC.length >= 1);
  assert.deepEqual(AM.MUSIC_FILES, AM.LOBBY_MUSIC.concat(AM.GAME_MUSIC, AM.VICTORY_MUSIC));
  assert.ok(AM.FILES.includes('game_start'));
  for (const name of all) {
    const buf = fs.readFileSync(path.join(AUDIO_DIR, name + '.mp3'));
    total += buf.length;
    const id3 = buf.slice(0, 3).toString() === 'ID3';
    const sync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
    assert.ok(id3 || sync, name + ' is not an mp3');
    assert.ok(buf.length > 500, name + ' is suspiciously small');
    assert.ok(credits.includes(name + '.mp3'), name + ' has no entry in AUDIO-CREDITS.md');
  }
  const musicBytes = AM.MUSIC_FILES.reduce((n, name) => n + fs.statSync(path.join(AUDIO_DIR, name + '.mp3')).size, 0);
  assert.ok(musicBytes < 5 * 1024 * 1024, 'music total ' + musicBytes);
  assert.ok(total < 5 * 1024 * 1024, 'audio total ' + total);
  const extra = fs.readdirSync(AUDIO_DIR).filter(f => !all.includes(f.replace(/\.mp3$/, '')));
  assert.deepEqual(extra, [], 'files not in the map');
});

test('event mapping: every required game moment has a sound', () => {
  const rnd = () => 0;
  const first = (ev, me = 0) => AM.mapEvent(ev, me, rnd).map(x => x.sound);
  assert.deepEqual(first({ k: 'start' }), ['game_start']);
  assert.deepEqual(first({ k: 'roll', seat: 1 }), ['dice1']);
  assert.match(AM.mapEvent({ k: 'roll' }, 0, () => 0.99)[0].sound, /^dice[123]$/);
  assert.deepEqual(first({ k: 'gain', seat: 0, res: ['ore', 'wood', 'wheat'] }), ['get_wood', 'get_wheat', 'get_ore']);
  assert.deepEqual(first({ k: 'gain', seat: 1, res: ['wood'] }), [], 'other players’ hands stay quiet');
  for (const [r, f] of Object.entries({ wood: 'get_wood', sheep: 'get_sheep', wheat: 'get_wheat', brick: 'get_brick', ore: 'get_ore' })) assert.deepEqual(first({ k: 'gain', seat: 0, res: [r] }), [f]);
  assert.deepEqual(first({ k: 'build', seat: 1, piece: 'road' }), ['build_road']);
  assert.deepEqual(first({ k: 'build', seat: 1, piece: 'settlement' }), ['build_settlement']);
  assert.deepEqual(first({ k: 'build', seat: 1, piece: 'city' }), ['build_city']);
  assert.deepEqual(first({ k: 'devBuy', seat: 1 }), ['dev_buy']);
  assert.deepEqual(first({ k: 'knight', seat: 1 }), ['bandit']);
  assert.deepEqual(first({ k: 'seven' }), ['bandit']);
  assert.deepEqual(first({ k: 'bandit', seat: 1 }), ['knight']);
  assert.deepEqual(first({ k: 'steal', from: 1, to: 2 }), ['steal']);
  assert.deepEqual(first({ k: 'steal', from: null, to: 2, card: 'monopoly', res: 'ore', n: 3 }), ['dev_buy'], 'Monopoly is not the thief sound');
  assert.deepEqual(first({ k: 'devEmpty' }), []);
  assert.deepEqual(first({ k: 'discard', seat: 1 }), ['discard']);
  assert.deepEqual(first({ k: 'tradeOffer', seat: 1 }), ['trade_offer']);
  assert.deepEqual(first({ k: 'tradeDone', seat: 1, with: 2 }), ['trade_accept']);
  assert.deepEqual(first({ k: 'tradeDecline', seat: 1, to: 0 }), ['trade_decline']);
  assert.deepEqual(first({ k: 'tradeDecline', seat: 1, to: 2 }), [], 'only the offerer hears a decline');
  assert.deepEqual(first({ k: 'tradeClosed', seat: 0 }), ['trade_decline']);
  assert.deepEqual(first({ k: 'tradeClosed', seat: 1 }), [], 'only the offerer hears the no-takers close');
  assert.deepEqual(first({ k: 'bankTrade', seat: 1 }), ['bank_trade']);
  assert.deepEqual(first({ k: 'achieve', seat: 1, what: 'road' }), ['achievement']);
  assert.deepEqual(first({ k: 'achieve', seat: 1, what: 'army' }), ['achievement']);
  assert.deepEqual(first({ k: 'win', seat: 1 }), ['victory']);
  assert.deepEqual(first({ k: 'turn', seat: 0 }, 0), ['your_turn']);
  assert.deepEqual(first({ k: 'turn', seat: 1 }, 0), [], 'the chime is only for your own turn');
  assert.deepEqual(first({ k: 'nonsense' }), []);
  assert.deepEqual(first(null), []);
  for (const f of ['dice1', 'dice2', 'dice3', 'tap', 'waves', 'game_start']) assert.ok(AM.FILES.includes(f));
  // all mapped sounds exist in FILES
  const kinds = ['start', 'roll', 'seven', 'gain', 'build', 'devBuy', 'devPlay', 'knight', 'bandit', 'steal', 'discard', 'tradeOffer', 'tradeDecline', 'tradeClosed', 'tradeDone', 'bankTrade', 'achieve', 'win', 'turn'];
  for (const k of kinds) for (const me of [0, 1, 2]) for (const piece of ['road', 'settlement', 'city']) {
    for (const it of AM.mapEvent({ k, seat: 0, to: 0, from: 1, with: 0, piece, res: ['wood', 'brick', 'sheep', 'wheat', 'ore'] }, me, rnd)) assert.ok(AM.FILES.includes(it.sound), k + ' -> ' + it.sound);
  }
});

test('plan: events are spaced out, batches are capped, a win replaces the rest', () => {
  const evs = [{ n: 1, k: 'roll', seat: 1 }, { n: 2, k: 'gain', seat: 0, res: ['wood', 'ore'] }, { n: 3, k: 'build', seat: 0, piece: 'road' }];
  const p = AM.plan(evs, 0, () => 0);
  assert.deepEqual(p.map(x => x.sound), ['dice1', 'get_wood', 'get_ore', 'build_road']);
  for (let i = 1; i < p.length; i++) assert.ok(p[i].at > p[i - 1].at, 'sounds must not pile on one instant');
  const many = Array.from({ length: 30 }, (_, i) => ({ n: i, k: 'build', seat: 0, piece: 'road' }));
  assert.ok(AM.plan(many, 0).length <= 8);
  const win = AM.plan([{ n: 1, k: 'roll' }, { n: 2, k: 'build', seat: 0, piece: 'city' }, { n: 3, k: 'win', seat: 0 }], 0, () => 0);
  assert.deepEqual(win.map(x => x.sound), ['victory']);
  assert.deepEqual(AM.plan([], 0), []);
  assert.deepEqual(AM.plan(undefined, 0), []);
  assert.ok(p.every(x => x.vol > 0 && x.vol <= 1));
});

test('cursor: a refresh or reconnect never replays old events; later events play once', () => {
  const c = AM.makeCursor();
  const g = (evN, ns) => ({ evN, events: ns.map(n => ({ n, k: 'roll' })) });
  assert.deepEqual(c.next(g(5, [3, 4, 5])), [], 'first state after load stays quiet');
  assert.deepEqual(c.next(g(5, [3, 4, 5])), [], 'same state again');
  assert.deepEqual(c.next(g(7, [4, 5, 6, 7])).map(e => e.n), [6, 7]);
  assert.deepEqual(c.next(g(7, [4, 5, 6, 7])), []);
  assert.deepEqual(c.next(null), [], 'lobby');
  assert.deepEqual(c.next(g(2, [1, 2])).map(e => e.n), [1, 2], 'a game started from the lobby is heard from its first event');
  c.reset();
  assert.deepEqual(c.next(g(9, [8, 9])), []);
  // a rematch (evN drops because a new game replaced the old one) is heard from its first event
  const d = AM.makeCursor();
  d.next(g(40, [38, 39, 40]));
  assert.deepEqual(d.next(g(1, [1])).map(e => e.n), [1]);
});

test('engine emits structured, secret-free events and the view carries them for every seat', () => {
  const fresh = E.newGame([{ id: 'a', name: 'A', color: 0 }, { id: 'b', name: 'B', color: 1 }, { id: 'c', name: 'C', color: 2 }], 1);
  assert.equal(fresh.events[0].k, 'start');
  assert.deepEqual(Object.keys(fresh.events[0]).sort(), ['k', 'n']);
  const s = mainGame(3, 7);
  s.step = 'roll';
  E.apply(s, 0, { type: 'roll' });
  let v = E.viewFor(s, 1);
  assert.ok(v.evN >= 1);
  assert.ok(v.events.some(e => e.k === 'roll' && e.seat === 0 && Array.isArray(e.dice)));
  // buying a dev card says who, never which card
  const s2 = mainGame(3, 8);
  give(s2, 0, { sheep: 1, wheat: 1, ore: 1 });
  E.apply(s2, 0, { type: 'buyDev' });
  const ev = E.viewFor(s2, 2).events.find(e => e.k === 'devBuy');
  assert.deepEqual(Object.keys(ev).sort(), ['k', 'n', 'seat']);
  // bank trade + offers
  const s3 = mainGame(3, 9);
  give(s3, 0, { wood: 4 });
  E.apply(s3, 0, { type: 'bankTrade', give: 'wood', get: 'ore' });
  assert.ok(E.viewFor(s3, 1).events.some(e => e.k === 'bankTrade' && e.seat === 0));
  // no resource names leak in steal events
  const text = JSON.stringify(E.viewFor(s3, 1).events);
  assert.ok(!/steal.*(wood|ore)/.test(text));
  // the list stays bounded and numbered in order
  const s4 = mainGame(3, 3);
  for (let i = 0; i < 60; i++) { s4.step = 'roll'; try { E.apply(s4, s4.current, { type: 'roll' }); } catch { /* 7 flow */ } s4.step = 'main'; s4.pending = null; s4.current = (s4.current + 1) % 3; }
  const evs = E.viewFor(s4, 0).events;
  assert.ok(evs.length <= 16);
  for (let i = 1; i < evs.length; i++) assert.ok(evs[i].n > evs[i - 1].n);
});

// ---- the player, with fake browser pieces ----
function fakeCtx(opts = {}) {
  const log = { started: 0, resumed: 0, created: 0 };
  class Ctx {
    constructor() { if (opts.throwCtor) throw new Error('blocked'); this.state = opts.suspended ? 'suspended' : 'running'; this.currentTime = 0; this.destination = {}; log.created++; }
    createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
    createBuffer() { return {}; }
    createBufferSource() { return { connect() {}, disconnect() {}, start() { log.started++; }, stop() {} }; }
    decodeAudioData(buf, ok, bad) { if (opts.badDecode) { bad(new Error('x')); return; } ok({ duration: 1 }); }
    resume() { log.resumed++; this.state = 'running'; return Promise.resolve(); }
    suspend() { this.state = 'suspended'; }
  }
  return { Ctx, log };
}
const okFetch = async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) });
const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), m }; };

test('player: preloads, plays after unlock, honors mute', async () => {
  const { Ctx, log } = fakeCtx({ suspended: true });
  const a = RochAudio.create({ AudioContext: Ctx, fetch: okFetch, storage: mem(), files: ['dice1', 'tap'] });
  assert.equal(a.play('dice1'), false, 'nothing plays before the first tap');
  a.unlock();
  await a.preload();
  assert.equal(log.resumed, 1);
  assert.equal(a.loaded(), 2);
  assert.equal(a.play('dice1', 0.5), true);
  a.setSfx(false); a.setBgm(false);
  assert.equal(a.play('dice1'), false);
  assert.equal(a.muted, true);
  a.setSfx(true);
  assert.equal(a.play('nope'), false, 'unknown sound is skipped, not thrown');
  a.playPlan([{ sound: 'tap', at: 0.1, vol: 1 }, { sound: 'ghost', at: 0, vol: 1 }]);
  assert.ok(log.started >= 3);
});

test('player: missing files, failed fetches, bad decodes and blocked audio never throw', async () => {
  const cases = [
    { fetch: async () => ({ ok: false, status: 404 }) },
    { fetch: async () => { throw new Error('offline'); } },
    { fetch: okFetch, ctxOpts: { badDecode: true } },
    { fetch: null },
    { fetch: okFetch, ctxOpts: { throwCtor: true } },
    { noCtx: true, fetch: okFetch },
  ];
  for (const c of cases) {
    const { Ctx } = fakeCtx(c.ctxOpts);
    const a = RochAudio.create({ AudioContext: c.noCtx ? undefined : Ctx, fetch: c.fetch, storage: mem(), files: ['dice1', 'tap', 'waves'] });
    a.unlock(); await a.preload();
    assert.doesNotThrow(() => { a.play('dice1'); a.playPlan([{ sound: 'tap', at: 0, vol: 1 }]); a.setMusic(true); a.setMusic(false); a.setBgm(true); a.setBgm(false); a.setVolume(0.2); a.setBgmVol(0.4); a.suspend(); a.resume(); });
    assert.equal(a.play('dice1'), false);
    if (c.fetch && !c.noCtx && !(c.ctxOpts && c.ctxOpts.throwCtor)) assert.deepEqual(a.missing().sort(), ['dice1', 'tap', 'waves']);
  }
  // a storage that throws (private mode) is fine too
  const bad = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.doesNotThrow(() => { const a = RochAudio.create({ AudioContext: fakeCtx().Ctx, fetch: okFetch, storage: { getItem: () => null, setItem: bad.setItem }, files: [] }); a.setSfx(false); a.setVolume(1); });
});

test('player: settings default to sfx on, waves off, music on at a gentle volume, and persist', () => {
  const st = mem();
  const a = RochAudio.create({ AudioContext: fakeCtx().Ctx, fetch: okFetch, storage: st, files: [] });
  assert.deepEqual({ ...a.settings }, { sfx: true, music: false, vol: 0.7, bgm: true, bgmVol: 0.32, masterVol: 1, mute: false });
  a.setSfx(false); a.setMusic(true); a.setVolume(0.35); a.setBgm(false); a.setBgmVol(0.4);
  assert.equal(st.m.get('ri.sfx'), '0'); assert.equal(st.m.get('ri.music'), '1'); assert.equal(st.m.get('ri.vol'), '0.35');
  assert.equal(st.m.get('ri.bgm'), '0'); assert.equal(st.m.get('ri.bgmVol'), '0.4');
  const b = RochAudio.create({ AudioContext: fakeCtx().Ctx, fetch: okFetch, storage: st, files: [] });
  assert.deepEqual({ ...b.settings }, { sfx: false, music: true, vol: 0.35, bgm: false, bgmVol: 0.4, masterVol: 1, mute: false });
  b.setVolume(9); assert.equal(b.settings.vol, 1);
  b.setVolume(-3); assert.equal(b.settings.vol, 0);
  b.setBgmVol(9); assert.equal(b.settings.bgmVol, 1);
  b.setBgmVol(-3); assert.equal(b.settings.bgmVol, 0);
});

test('player: pause-menu master volume and mute persist, clamp, and drive the final output gain', () => {
  const st = mem();
  const f = fakeCtx();
  const a = RochAudio.create({ AudioContext: f.Ctx, fetch: okFetch, storage: st, files: [] });
  a.setMasterVol(0.4); a.setMute(true);
  assert.equal(st.m.get('ri.master'), '0.4'); assert.equal(st.m.get('ri.mute'), '1');
  assert.equal(a.muted, true);
  const b = RochAudio.create({ AudioContext: f.Ctx, fetch: okFetch, storage: st, files: [] });
  assert.equal(b.settings.masterVol, 0.4); assert.equal(b.settings.mute, true);
  b.setMute(false); assert.equal(b.muted, false);
  b.setMasterVol(7); assert.equal(b.settings.masterVol, 1);
});

test('server serves every audio file with HTTP 200, and a missing one is a plain 404 (game still loads)', async () => {
  const srv = createGameServer({ botDelay: 1 });
  await new Promise(r => srv.listen(0, r));
  const port = srv.server.address().port;
  const get = (p) => new Promise((resolve, reject) => http.get({ port, path: p }, (res) => { res.resume(); res.on('end', () => resolve(res)); }).on('error', reject));
  try {
    for (const f of AM.FILES.concat(AM.MUSIC_FILES)) {
      const res = await get(`/audio/${f}.mp3`);
      assert.equal(res.statusCode, 200, f);
      assert.match(res.headers['content-type'], /audio|mpeg/);
    }
    assert.equal((await get('/audio/not-there.mp3')).statusCode, 404);
    assert.equal((await get('/')).statusCode, 200);
    for (const f of ['audio.js', 'audio-map.js', 'howto.js']) assert.equal((await get('/' + f)).statusCode, 200, f);
  } finally { srv.close(); }
});


test('player: background music starts after unlock, rotates tracks, and stops cleanly', async () => {
  const { Ctx, log } = fakeCtx();
  const a = RochAudio.create({
    AudioContext: Ctx,
    fetch: okFetch,
    storage: mem(),
    files: ['tap', 'game_start'],
    musicFiles: ['music_inn', 'music_bard', 'music_market', 'music_battle', 'music_victory'],
    playlists: { lobby: ['music_inn', 'music_bard', 'music_market'], game: ['music_battle'], victory: ['music_victory'] },
    random: () => 0, // always pick the first available (then skip the one just played)
  });
  assert.equal(a.nowPlaying(), null);
  assert.equal(a.scene, 'lobby');
  a.unlock();
  await a.preload();
  // default bgm is on, so preload starts a current track plus one upcoming
  assert.equal(a.nowPlaying(), 'music_inn');
  assert.ok(log.started >= 2, 'current + upcoming tracks are scheduled');
  a.setScene('game');
  assert.equal(a.scene, 'game');
  assert.equal(a.nowPlaying(), 'music_battle');
  a.setScene('victory');
  assert.equal(a.nowPlaying(), 'music_victory');
  a.setScene('lobby');
  assert.equal(a.nowPlaying(), 'music_inn');
  a.setBgm(false);
  assert.equal(a.nowPlaying(), null);
  a.setBgm(true);
  assert.ok(a.nowPlaying());
  a.setBgmVol(0.2);
  assert.equal(a.settings.bgmVol, 0.2);
  assert.doesNotThrow(() => a.play('game_start'));
});

test('how to play: 17 original cards, no mention of any other game name', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'howto.js'), 'utf8');
  const sandbox = { window: {} };
  new Function('window', fs.readFileSync(path.join(__dirname, '..', 'public', 'art.js'), 'utf8'))(sandbox.window);
  new Function('window', src)(sandbox.window);
  const H = sandbox.window.HOWTO;
  assert.equal(H.count, 17);
  assert.equal(H.titles.length, 17);
  const html = H.render();
  assert.equal((html.match(/class="hw-card/g) || []).length, 17);
  assert.ok((html.match(/<svg/g) || []).length >= 13, 'cards carry inline diagrams');
  assert.ok(!/catan|settlers/i.test(html), 'must not name the original game');
  for (const must of ['10 points', 'Roll', '7', 'Longest Road', 'Largest Army', 'harbor', 'gap of two', 'partner turn', '30 tiles', 'Speed Mode', 'Bot difficulty']) assert.ok(html.includes(must), must);
});
