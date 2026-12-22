'use strict';
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const E = require('./lib/engine');
const { decideLevel, normLevel } = require('./lib/bot');
const pace = require('./lib/pace');
const SM = require('./lib/speedmode');
const MODES = require('./lib/modes');
const CHAT = require('./lib/chat');
const TIPS = require('./lib/tips');
const AV = require('./lib/avatars');
const { createFeedback } = require('./lib/feedback');

// The first four are the classic seats. Teal and Pink join for 5-6 player games.
// Red, orange and pink are spread in hue and lightness so they stay apart under
// common color-blindness. Orange roads are dashed, pink roads are dotted.
const { COLORS, COLOR_NAMES, browserScript } = require('./lib/colors');
const BOT_NAMES = ['Bot Bubba', 'Bot Dottie', 'Bot Earl', 'Bot Lulu', 'Bot Hank', 'Bot Pearl'];
const CODE_CHARS = 'BCDFGHJKLMNPQRSTVWXZ';
const MAX_SEATS = 6; // 3-4 seats play the classic island, 5-6 the big island with partner turns
const MIN_SEATS = 3;
const ROOM_TTL = 1000 * 60 * 60 * 12;

function cleanName(s) {
  return String(s || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
}
const validId = (id) => typeof id === 'string' && /^[a-z0-9-]{8,40}$/i.test(id);

function createGameServer(opts = {}) {
  // A fixed botDelay (tests, sims, BOT_DELAY) means "fast mode". Otherwise bots are paced by what just happened and the room speed.
  const fixedDelay = opts.botDelay ?? process.env.BOT_DELAY;
  const botDelay = fixedDelay === undefined || fixedDelay === '' ? null : Number(fixedDelay);
  const rnd = opts.rnd || Math.random;
  const rooms = new Map();
  const app = express();
  app.disable('x-powered-by');
  app.use('/audio', express.static(path.join(__dirname, 'public', 'audio'), { maxAge: '7d' }));
  app.use('/emoji', express.static(path.join(__dirname, 'public', 'emoji'), { maxAge: '7d' }));
  app.use('/fonts', express.static(path.join(__dirname, 'public', 'fonts'), { maxAge: '7d' }));
  // Service worker and manifest: always revalidate so app updates are picked up promptly.
  app.get('/sw.js', (_req, res) => res.set('Cache-Control', 'no-cache').type('application/javascript').sendFile(path.join(__dirname, 'public', 'sw.js')));
  app.get('/manifest.webmanifest', (_req, res) => res.set('Cache-Control', 'no-cache').type('application/manifest+json').sendFile(path.join(__dirname, 'public', 'manifest.webmanifest')));
  app.get('/seat-colors.js', (_req, res) => res.type('application/javascript').send(browserScript()));
  app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
  app.get(['/health', '/healthz'], (_req, res) => res.json({ ok: true, rooms: rooms.size }));
  // Player feedback (POST /api/feedback, admin GET /api/feedback). See lib/feedback.js.
  const feedback = createFeedback(opts.feedback || {});
  feedback.mount(app, express);
  const { LAYOUTS } = require('./lib/board');
  const geoJson = {};
  for (const [name, GEO] of Object.entries(LAYOUTS)) {
    geoJson[name] = JSON.stringify({
      layout: name,
      hexes: GEO.hexes.map(h => ({ x: h.x, y: h.y, vertices: h.vertices })),
      vertices: GEO.vertices.map(v => ({ x: v.x, y: v.y })),
      edges: GEO.edges.map(e => ({ v: e.v })),
      land: GEO.land || null, island: GEO.island || null,
    });
  }
  app.get('/geo.json', (req, res) => res.type('json').set('Cache-Control', 'public, max-age=86400').send(geoJson[geoJson[req.query.layout] ? req.query.layout : 'classic']));
  app.get('/r/:code', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
  app.get('/qr/:code.svg', async (req, res) => {
    const code = String(req.params.code || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    const proto = req.get('x-forwarded-proto') || req.protocol;
    try {
      const svg = await QRCode.toString(`${proto}://${req.get('host')}/r/${code}`, { type: 'svg', margin: 1, color: { dark: '#1d2b36', light: '#fff8ec' } });
      res.type('image/svg+xml').send(svg);
    } catch { res.status(500).end(); }
  });

  const server = http.createServer(app);
  const io = new Server(server, { maxHttpBufferSize: 1e5, pingInterval: 10000, pingTimeout: 20000 });

  function newCode() {
    let c;
    do { c = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(rnd() * CODE_CHARS.length)]).join(''); } while (rooms.has(c));
    return c;
  }
  function freeColor(room) { return COLORS.findIndex(c => !room.seats.some(s => s.color === c)); }

  function newRoom(host) {
    const room = { code: newCode(), hostId: host.id, seats: [], game: null, sockets: new Map(), timer: null, touched: Date.now(), errors: 0, speed: 'normal', paceN: 0, speedMode: 'off', botLevel: 'hard', mode: 'classic', rules: MODES.normRules(), clock: null, chat: [], chatN: 0, limiter: CHAT.makeLimiter() };
    rooms.set(room.code, room);
    return room;
  }
  const usedAvatars = (room) => room.seats.map(s => s.avatar);
  // a saved color is honored when it is still free; otherwise the next free one
  function colorFor(room, want) {
    const wi = COLORS.indexOf(want);
    return wi >= 0 && !room.seats.some(s => s.color === COLORS[wi]) ? wi : freeColor(room);
  }
  function addHuman(room, id, name, prefs = {}) {
    const ci = colorFor(room, prefs.color);
    const avatar = AV.isAvatar(prefs.avatar) ? prefs.avatar : AV.pickAvatar(usedAvatars(room), rnd);
    room.seats.push({ id, name: name || `Player ${room.seats.length + 1}`, color: COLORS[ci], colorName: COLOR_NAMES[ci], avatar, bot: false, auto: false, connected: true });
  }
  function addBot(room) {
    const used = new Set(room.seats.map(s => s.name));
    const name = BOT_NAMES.find(n => !used.has(n)) || 'Bot';
    const ci = freeColor(room);
    const avatar = AV.pickAvatar(usedAvatars(room), rnd, AV.BOT_AVATARS.some(e => !usedAvatars(room).includes(e)) ? AV.BOT_AVATARS : AV.AVATARS);
    room.seats.push({ id: 'bot-' + Math.random().toString(36).slice(2, 10), name, color: COLORS[ci], colorName: COLOR_NAMES[ci], avatar, bot: true, auto: true, connected: true });
  }
  const seatOf = (room, pid) => room.seats.findIndex(s => s.id === pid);

  function roomView(room) {
    return {
      code: room.code, hostId: room.hostId, started: !!room.game, speed: room.speed, speedMode: SM.normMode(room.speedMode), botLevel: normLevel(room.botLevel), mode: MODES.normMode(room.mode), modes: MODES.publicInfo(), rules: MODES.normRules(room.rules), ruleList: MODES.publicRules(), paused: room.pause ? { by: room.pause.by, at: room.pause.at } : null,
      seats: room.seats.map(s => ({ id: s.id, name: s.name, color: s.color, colorName: s.colorName, avatar: s.avatar, bot: s.bot, auto: s.auto, connected: s.connected })),
    };
  }
  // ---------- Speed Mode clock (server-authoritative) ----------
  const clockScale = Number(opts.clockScale || process.env.SPEED_SCALE || 1); // tests only: 0.01 = 100x faster
  // true when nobody human is on the clock: a bot seat, or a discard where only bots still owe cards
  const botOnClock = (room) => (kind, g) => {
    const seats = kind === 'discard' ? Object.keys((g.pending && g.pending.discard) || {}).map(Number) : [g.current];
    return seats.length > 0 && !seats.some(i => room.seats[i] && !room.seats[i].auto);
  };
  function armClock(room) {
    const c = room.clock;
    if (!room.game || !c) return;
    const a = c.active && !c.active.idle ? c.active : null;
    const tag = a ? a.key + ':' + a.endsAt : null;
    if (c.timerFor === tag) return;
    if (c.timer) { clearTimeout(c.timer); c.timer = null; }
    c.timerFor = tag;
    if (!a) return;
    const my = a;
    c.timer = setTimeout(() => {
      c.timer = null; c.timerFor = null;
      if (!rooms.has(room.code) || !room.game || room.clock !== c || c.active !== my) return;
      expireClock(room);
    }, Math.max(0, a.endsAt - Date.now()));
  }
  function expireClock(room) {
    const c = room.clock, g = room.game;
    const a = c.active;
    if (!a || g.phase === 'over') return;
    const res = SM.resolveTimeout(g, a, room);
    E.noteTimeout(g, res.seat, res.kind, res.did, timeoutText(g, res));
    broadcast(room);
  }
  function timeoutText(g, res) {
    const d = res.did;
    const who = g.players[res.seat] ? g.players[res.seat].name : 'Someone';
    if (res.kind === 'discard') {
      const names = [...new Set(res.autoSeats)].map(i => g.players[i].name);
      return `Time’s up: ${names.length ? names.join(', ') : 'players'} discarded automatically.`;
    }
    if (res.kind === 'setup') return `Time’s up: the bot placed for ${who}.`;
    if (res.kind === 'robber') {
      const bits = [];
      if (d.includes('tradeCancelled')) bits.push('their trade offer was cancelled');
      return `Time’s up: the bandit was moved for ${who}${bits.length ? ', ' + bits.join(', ') : ''}.`;
    }
    const bits = [];
    if (d.includes('tradeCancelled')) bits.push('their trade offer was cancelled');
    if (d.includes('tradeMade')) bits.push('the accepted trade went through');
    if (d.includes('rolled')) bits.push('the dice were rolled for them');
    if (d.includes('discarded')) bits.push('discards were made');
    if (d.includes('bandit')) bits.push('the bandit moved');
    if (d.includes('freeRoads')) bits.push('free roads were placed');
    if (d.includes('ended')) bits.push('their turn ended');
    return `${who} ran out of time${bits.length ? ': ' + bits.join(', ') : ''}.`;
  }

  function syncClock(room) {
    if (room.pause && room.game) { if (room.clock && room.clock.timer) { clearTimeout(room.clock.timer); room.clock.timer = null; room.clock.timerFor = null; } return; } // frozen
    if (!room.game) { if (room.clock && room.clock.timer) clearTimeout(room.clock.timer); room.clock = null; return; }
    SM.sync(room, Date.now(), botOnClock(room), clockScale);
    armClock(room);
  }
  function clockView(room) {
    const v = SM.view(room, room.pause ? room.pause.at : Date.now());
    if (room.pause) { v.frozen = true; v.now = Date.now(); if (v.active) v.frozenLeft = Math.max(0, v.active.endsAt - room.pause.at); } // clients show this fixed time left
    return v;
  }

  function broadcast(room) {
    room.touched = Date.now();
    syncClock(room);
    const rv = roomView(room);
    const cv = room.game ? clockView(room) : null;
    for (const [sid, pid] of room.sockets) {
      const sock = io.sockets.sockets.get(sid);
      if (!sock) { room.sockets.delete(sid); continue; }
      const seat = seatOf(room, pid);
      let tips = [];
      if (room.game && seat >= 0 && room.game.phase !== 'over') { try { tips = TIPS.tipsFor(room.game, seat); } catch (e) { tips = []; } }
      sock.emit('state', { you: pid, room: rv, game: room.game ? Object.assign(E.viewFor(room.game, seat >= 0 ? seat : null), { clock: cv, tips }) : null });
    }
    scheduleBots(room);
  }

  // Bots (and seats a host handed to a bot) act one step at a time with a short delay.
  function scheduleBots(room) {
    if (room.timer || !room.game || room.game.phase === 'over' || room.pause) return;
    const g = room.game;
    // what happened since the last look decides how long to wait (even when no bot is up yet)
    const fresh = (g.events || []).filter(e => e.n > room.paceN);
    room.paceN = g.evN || 0;
    const cand = new Set(E.waitingOn(g));
    if (g.trade) g.players.forEach((_, i) => cand.add(i));
    const ready = [...cand].filter(i => room.seats[i] && room.seats[i].auto);
    if (!ready.length) return;
    const wait = botDelay !== null ? botDelay : pace.delayFor(fresh, room.speed);
    room.timer = setTimeout(() => {
      room.timer = null;
      if (!rooms.has(room.code) || !room.game || room.game.phase === 'over') return;
      for (const i of ready) {
        if (!room.seats[i] || !room.seats[i].auto) continue;
        let a;
        try { a = decideLevel(room.game, i, room.botLevel); } catch (e) { a = null; console.error('bot decide', e); }
        if (!a) continue;
        try { E.apply(room.game, i, a); } catch (e) {
          room.errors++;
          console.error('bot move rejected', a, e.message);
          if (room.game.step === 'main' && room.game.current === i) { try { E.apply(room.game, i, { type: 'endTurn' }); } catch { /* ignore */ } }
        }
        broadcast(room);
        return;
      }
    }, wait);
  }

  function startGame(room) {
    const seed = Math.floor(rnd() * 2 ** 32);
    room.paceN = 0;
    if (room.clock && room.clock.timer) clearTimeout(room.clock.timer);
    room.clock = null; // a rematch starts fresh clocks; the chosen Speed Mode carries over
    room.pause = null;
    room.game = E.newGame(room.seats.map(s => ({ id: s.id, name: s.name, color: s.color, avatar: s.avatar, bot: s.bot })), seed, { mode: MODES.normMode(room.mode), rules: MODES.normRules(room.rules) });
  }

  io.on('connection', (socket) => {
    let room = null, pid = null;
    const oops = (msg) => socket.emit('oops', { msg });
    function attach(r, id) {
      room = r; pid = id;
      r.sockets.set(socket.id, id);
      socket.join(r.code);
      const s = r.seats[seatOf(r, id)];
      socket.emit('chatHistory', { lines: (r.chat || []).slice(-CHAT.HISTORY), reactions: CHAT.REACTIONS, max: CHAT.MAX_LEN });
      if (s) { s.connected = true; if (!s.bot && s.auto && s.autoBecause === 'away') { s.auto = false; s.autoBecause = null; } }
    }
    function detach() {
      if (!room) return;
      room.sockets.delete(socket.id);
      const still = [...room.sockets.values()].includes(pid);
      const s = room.seats[seatOf(room, pid)];
      if (s && !still) s.connected = false;
      const r = room; room = null;
      broadcast(r);
    }

    socket.on('hello', (d = {}) => {
      const code = String(d.code || '').toUpperCase();
      const r = rooms.get(code);
      if (!r || !validId(d.playerId)) return socket.emit('hello', { ok: false });
      if (seatOf(r, d.playerId) < 0 && !(d.join && !r.game && r.seats.length < MAX_SEATS)) return socket.emit('hello', { ok: false, room: code, started: !!r.game, full: r.seats.length >= MAX_SEATS });
      if (seatOf(r, d.playerId) < 0) addHuman(r, d.playerId, cleanName(d.name), d);
      if (room && room !== r) detach();
      attach(r, d.playerId);
      socket.emit('hello', { ok: true, code: r.code });
      broadcast(r);
    });
    socket.on('create', (d = {}) => {
      if (!validId(d.playerId)) return oops('Reload the page and try again.');
      if (room) detach();
      const r = newRoom({ id: d.playerId });
      addHuman(r, d.playerId, cleanName(d.name), d);
      attach(r, d.playerId);
      socket.emit('hello', { ok: true, code: r.code });
      broadcast(r);
    });
    socket.on('createSolo', (d = {}) => {
      if (!validId(d.playerId)) return oops('Reload the page and try again.');
      if (room) detach();
      const r = newRoom({ id: d.playerId });
      addHuman(r, d.playerId, cleanName(d.name) || 'Settler', d);
      const botCount = Math.max(2, Math.min(5, Number(d.bots) || 2));
      for (let i = 0; i < botCount && r.seats.length < MAX_SEATS; i++) addBot(r);
      attach(r, d.playerId);
      startGame(r);
      socket.emit('hello', { ok: true, code: r.code });
      broadcast(r);
    });
    socket.on('join', (d = {}) => {
      const code = String(d.code || '').toUpperCase().replace(/[^A-Z]/g, '');
      const r = rooms.get(code);
      if (!r) return oops('No room with that code.');
      if (!validId(d.playerId)) return oops('Reload the page and try again.');
      if (seatOf(r, d.playerId) < 0) {
        if (r.game) return oops('That game already started.');
        if (r.seats.length >= MAX_SEATS) return oops('That room is full (6 players).');
        addHuman(r, d.playerId, cleanName(d.name), d);
      }
      if (room && room !== r) detach();
      attach(r, d.playerId);
      socket.emit('hello', { ok: true, code: r.code });
      broadcast(r);
    });
    const hostOnly = () => room && room.hostId === pid;
    socket.on('addBot', () => {
      if (!hostOnly() || room.game) return;
      if (room.seats.length >= MAX_SEATS) return oops('All 6 seats are full.');
      addBot(room); broadcast(room);
    });
    socket.on('removeSeat', (d = {}) => {
      if (!room || room.game) return;
      const i = Number(d.seat);
      const s = room.seats[i];
      if (!s) return;
      if (!(hostOnly() || s.id === pid)) return;
      if (s.id === room.hostId) return oops('The host can’t leave their own room.');
      room.seats.splice(i, 1);
      for (const [sid, p] of room.sockets) if (p === s.id) { const so = io.sockets.sockets.get(sid); if (so) so.emit('kicked'); room.sockets.delete(sid); }
      broadcast(room);
    });
    socket.on('rename', (d = {}) => {
      if (!room || room.game) return;
      const s = room.seats[seatOf(room, pid)];
      const n = cleanName(d.name);
      if (s && n) { s.name = n; broadcast(room); }
    });
    // Lobby only: pick your buddy (emoji) and, if it is free, your color. Anything off the list is ignored.
    socket.on('setAvatar', (d = {}) => {
      if (!room || room.game) return;
      const s = room.seats[seatOf(room, pid)];
      if (!s) return;
      let changed = false;
      if (AV.isAvatar(d.avatar) && d.avatar !== s.avatar) { s.avatar = d.avatar; changed = true; }
      const ci = COLORS.indexOf(d.color);
      if (ci >= 0 && COLORS[ci] !== s.color && !room.seats.some(o => o !== s && o.color === COLORS[ci])) { s.color = COLORS[ci]; s.colorName = COLOR_NAMES[ci]; changed = true; }
      if (changed) broadcast(room);
    });
    socket.on('start', () => {
      if (!hostOnly() || room.game) return;
      if (room.seats.length < MIN_SEATS) return oops('You need 3 to 6 players. Add a bot to fill a seat.');
      startGame(room); broadcast(room);
    });
    socket.on('act', (a) => {
      if (!room || !room.game) return;
      const seat = seatOf(room, pid);
      if (seat < 0) return;
      if (room.pause) return oops('The host paused the game.');
      try { E.apply(room.game, seat, a); } catch (e) {
        if (e instanceof E.RuleError) return oops(e.message);
        console.error('act error', e); return oops('Something went wrong with that move.');
      }
      broadcast(room);
    });
    // Host can let a bot play a seat whose phone dropped; it hands back the moment they reconnect.
    socket.on('botCover', (d = {}) => {
      if (!hostOnly() || !room.game) return;
      const s = room.seats[Number(d.seat)];
      if (!s || s.bot || s.connected) return;
      s.auto = true; s.autoBecause = 'away';
      broadcast(room);
    });
    socket.on('speed', (d = {}) => {
      if (!hostOnly()) return;
      room.speed = pace.normSpeed(d.speed);
      broadcast(room);
    });
    // Lobby only: the host picks how clever the bots are (Easy / Hard = the usual bots / Extreme).
    socket.on('botLevel', (d = {}) => {
      if (!hostOnly() || room.game) return;
      const l = normLevel(d.level);
      if (l === room.botLevel) return;
      room.botLevel = l;
      broadcast(room);
    });
    // Lobby only: the host picks the Game Mode (Classic, Island Hopper, ...). It locks when the game starts.
    socket.on('gameMode', (d = {}) => {
      if (!hostOnly() || room.game) return;
      const m = MODES.normMode(d.mode);
      if (m === room.mode) return;
      room.mode = m;
      broadcast(room);
    });
    // Lobby only: the host turns house rules on or off. They lock when the game starts.
    socket.on('houseRule', (d = {}) => {
      if (!hostOnly() || room.game || !MODES.RULE_IDS.includes(d.rule)) return;
      room.rules = { ...MODES.normRules(room.rules), [d.rule]: !!d.on };
      broadcast(room);
    });
    // Lobby only: the host picks Speed Mode (a time limit per turn). It locks when the game starts.
    socket.on('speedMode', (d = {}) => {
      if (!hostOnly() || room.game) return;
      const m = SM.normMode(d.mode);
      if (m === room.speedMode) return;
      room.speedMode = m;
      broadcast(room);
    });
    // Room chat: seated humans only, links and personal details masked (no word filter), rate limited. Reactions are a short fixed list.
    socket.on('chat', (d = {}) => {
      if (!room) return;
      const seat = seatOf(room, pid);
      if (seat < 0) return;
      if (!room.limiter.allow(pid)) return socket.emit('chatSlow', { ms: CHAT.RATE.windowMs });
      const line = CHAT.makeLine(room, seat, d);
      if (!line) return;
      CHAT.remember(room, line);
      io.to(room.code).emit('chat', line);
    });
    // Host: freeze or resume the game for everyone (Speed Mode clock and bots stop; chat keeps working).
    socket.on('pauseGame', (d = {}) => {
      if (!hostOnly() || !room.game || room.game.phase === 'over') return;
      const want = !!d.on;
      if (want === !!room.pause) return;
      const now = Date.now();
      if (want) {
        const s = room.seats[seatOf(room, pid)];
        if (room.timer) { clearTimeout(room.timer); room.timer = null; }
        room.pause = { by: s ? s.name : 'The host', at: now };
      } else {
        const gap = now - room.pause.at;
        const c = room.clock;
        if (c) { if (c.active) c.active.endsAt += gap; if (c.outer && c.outer !== c.active && !c.outer.paused) c.outer.endsAt += gap; c.timerFor = null; }
        room.pause = null;
      }
      broadcast(room);
    });
    // Host: end the game for everybody. The final scores show for all players.
    socket.on('endGame', () => {
      if (!hostOnly() || !room.game || room.game.phase === 'over') return;
      const s = room.seats[seatOf(room, pid)];
      room.pause = null;
      if (room.timer) { clearTimeout(room.timer); room.timer = null; }
      E.endEarly(room.game, s ? s.name : 'The host');
      broadcast(room);
    });
    socket.on('rematch', () => {
      if (!hostOnly() || !room.game || room.game.phase !== 'over') return;
      if (room.timer) { clearTimeout(room.timer); room.timer = null; }
      startGame(room); broadcast(room);
    });
    socket.on('leaveRoom', () => {
      if (!room) return;
      const r = room;
      if (!r.game) {
        const i = seatOf(r, pid);
        if (i >= 0 && r.seats[i].id !== r.hostId) r.seats.splice(i, 1);
      } else if (r.game.phase !== 'over') {
        // leaving a game in progress: a bot takes the seat right away (they get it back if they rejoin)
        const sx = r.seats[seatOf(r, pid)];
        if (sx && !sx.bot && sx.id !== r.hostId) { sx.auto = true; sx.autoBecause = 'away'; }
      }
      socket.leave(r.code);
      detach();
    });
    socket.on('disconnect', detach);
  });

  const sweeper = setInterval(() => {
    const now = Date.now();
    for (const [code, r] of rooms) if (now - r.touched > ROOM_TTL && !r.sockets.size) { if (r.timer) clearTimeout(r.timer); if (r.clock && r.clock.timer) clearTimeout(r.clock.timer); rooms.delete(code); }
  }, 60000);
  sweeper.unref();

  return {
    app, server, io, rooms,
    refresh(code) { const r = rooms.get(code); if (r) broadcast(r); }, // test harness hook
    listen(port, cb) { return server.listen(port, cb); },
    close() { clearInterval(sweeper); for (const r of rooms.values()) { if (r.timer) clearTimeout(r.timer); if (r.clock && r.clock.timer) clearTimeout(r.clock.timer); } io.close(); server.close(); },
  };
}

module.exports = { createGameServer };

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  createGameServer().listen(port, () => console.log(`Roch Island on http://localhost:${port}`));
}
