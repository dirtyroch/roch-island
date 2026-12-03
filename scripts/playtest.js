'use strict';
// End-to-end playtest over real sockets: N "phone" clients (driven by the bot brain) + server bots,
// including a mid-game disconnect/refresh for one phone. Usage: node scripts/playtest.js [games] [humans] [bots]
const { io: ioc } = require('socket.io-client');
const { createGameServer } = require('../server');
const { decide } = require('../lib/bot');

function phone(url, pid, name) {
  const s = ioc(url, { transports: ['websocket'], forceNew: true, reconnection: false });
  const c = { s, pid, name, last: null, oops: [] };
  s.on('state', (d) => { c.last = d; });
  s.on('oops', (d) => c.oops.push(d.msg));
  return c;
}
const wait = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 5000, what = 'condition') {
  const t0 = Date.now();
  while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + what); await wait(5); }
}

async function playGame({ humans = 2, bots = 2, refreshAt = 15, timeoutMs = 120000 } = {}) {
  const srv = createGameServer({ botDelay: 1 });
  await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.server.address().port}`;
  const report = { refreshOk: false, rejected: 0 };
  try {
    const phones = [];
    for (let i = 0; i < humans; i++) phones.push(phone(url, 'phone-' + i + '-abcdef', 'Kid ' + (i + 1)));
    await until(() => phones.every(p => p.s.connected), 3000, 'connect');
    phones[0].s.emit('create', { playerId: phones[0].pid, name: phones[0].name });
    await until(() => phones[0].last, 3000, 'room');
    const code = phones[0].last.room.code;
    for (const p of phones.slice(1)) p.s.emit('join', { code, playerId: p.pid, name: p.name });
    await until(() => phones[0].last.room.seats.length === humans, 3000, 'joins');
    for (let i = 0; i < bots; i++) { phones[0].s.emit('addBot'); await until(() => phones[0].last.room.seats.length === humans + i + 1, 3000, 'bot'); }
    phones[0].s.emit('start');
    const room = srv.rooms.get(code);
    await until(() => room.game, 3000, 'start');
    const t0 = Date.now();
    let refreshed = false;
    while (room.game.phase !== 'over') {
      if (Date.now() - t0 > timeoutMs) throw new Error('game did not finish, step ' + room.game.step + ' turn ' + room.game.turnNo);
      const g = room.game;
      if (!refreshed && g.turnNo >= refreshAt && humans > 1) {
        // phone 1 "refreshes": socket drops, a new socket says hello with the same saved id
        refreshed = true;
        const old = phones[1];
        const handBefore = JSON.stringify(g.players[1].hand);
        old.s.disconnect();
        await until(() => !room.seats[1].connected, 3000, 'offline');
        const np = phone(url, old.pid, old.name);
        await until(() => np.s.connected, 3000, 'reconnect');
        np.s.emit('hello', { code, playerId: old.pid });
        await until(() => np.last && np.last.game && np.last.game.me, 3000, 'state after refresh');
        report.refreshOk = np.last.game.me.seat === 1 && JSON.stringify(np.last.game.me.hand) === JSON.stringify(room.game.players[1].hand) && room.seats[1].connected;
        report.handPreserved = handBefore;
        phones[1] = np;
      }
      // each phone acts when the server is waiting on it (or a trade wants an answer)
      let acted = false;
      for (let i = 0; i < humans; i++) {
        const a = decide(room.game, i);
        if (!a) continue;
        const sig = () => [room.game.logN, room.game.step, room.game.turnNo, room.game.robber, JSON.stringify(room.game.trade)].join('|');
        const before = sig();
        const nOops = phones[i].oops.length;
        phones[i].s.emit('act', a);
        await until(() => phones[i].oops.length > nOops || sig() !== before || room.game.phase === 'over', 3000, 'ack ' + a.type);
        if (phones[i].oops.length > nOops) { report.rejected++; throw new Error('server rejected a legal-looking move: ' + JSON.stringify(a) + ' ' + phones[i].oops.at(-1)); }
        acted = true;
        break;
      }
      if (!acted) await wait(2);
    }
    await until(() => phones.every(p => p.last && p.last.game && p.last.game.phase === 'over'), 3000, 'final state to phones');
    const g = room.game;
    Object.assign(report, { winner: g.winner, turns: g.turnNo, vp: g.players.map((_, i) => require('../lib/engine').totalVP(g, i)), botErrors: room.errors, ms: Date.now() - t0 });
    for (const p of phones) p.s.disconnect();
    return report;
  } finally { srv.close(); }
}
module.exports = { playGame, phone, until, wait };

if (require.main === module) {
  (async () => {
    const games = Number(process.argv[2] || 5), humans = Number(process.argv[3] || 2), bots = Number(process.argv[4] || 2);
    let ok = 0;
    for (let i = 0; i < games; i++) {
      const r = await playGame({ humans, bots });
      console.log(`game ${i + 1}: winner seat ${r.winner}, ${r.turns} turns, VP ${r.vp.join('/')}, refresh ok: ${r.refreshOk}, bot errors: ${r.botErrors}, ${r.ms}ms`);
      if (r.refreshOk || humans < 2) if (!r.botErrors) ok++;
    }
    console.log(`${ok}/${games} games finished cleanly over sockets`);
    process.exit(ok === games ? 0 : 1);
  })().catch(e => { console.error(e); process.exit(1); });
}
