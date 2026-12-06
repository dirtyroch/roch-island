'use strict';
// Bot-only full games straight through the engine. Usage: node scripts/sim.js [games] [players]
const E = require('../lib/engine');
const { decide } = require('../lib/bot');

function playOne(seed, n, maxSteps = 20000) {
  const ps = Array.from({ length: n }, (_, i) => ({ id: 'b' + i, name: 'Bot ' + (i + 1), color: i, bot: true }));
  const s = E.newGame(ps, seed);
  let steps = 0;
  while (s.phase !== 'over' && steps < maxSteps) {
    const seats = [...new Set([...E.waitingOn(s), ...(s.trade ? s.players.map((_, i) => i) : [])])];
    let acted = false;
    for (const seat of seats) {
      const a = decide(s, seat);
      if (!a) continue;
      E.apply(s, seat, a);
      acted = true; steps++;
      break;
    }
    if (!acted) throw new Error('stuck at step ' + s.step + ' seed ' + seed);
    invariants(s);
  }
  return { s, steps };
}
function invariants(s) {
  for (const r of E.RES) {
    const tot = s.bank[r] + s.players.reduce((a, p) => a + p.hand[r], 0);
    const want = E.RULES[s.layout || 'classic'].bank;
    if (tot !== want) throw new Error(`resource ${r} total ${tot}`);
    if (s.bank[r] < 0 || s.players.some(p => p.hand[r] < 0)) throw new Error('negative ' + r);
  }
  const dev = s.devDeck.length + s.players.reduce((a, p) => a + p.dev.length, 0);
  const devWant = Object.values(E.RULES[s.layout || 'classic'].dev).reduce((a, b) => a + b, 0);
  if (dev > devWant) throw new Error('dev count');
  if (s.pair && s.pair.seat !== (s.pair.of + 3) % s.players.length) throw new Error('partner seat');
  if (s.pair && s.current !== s.pair.seat) throw new Error('partner not current');
}
module.exports = { playOne, invariants };

if (require.main === module) {
  const games = Number(process.argv[2] || 200), n = Number(process.argv[3] || 0);
  let done = 0, turns = 0, maxT = 0; const wins = {};
  const t0 = Date.now();
  for (let g = 1; g <= games; g++) {
    const players = n || (g % 2 ? 3 : 4);
    const { s } = playOne(g * 7919, players);
    if (s.phase !== 'over') { console.log('no finish seed', g * 7919, 'turns', s.turnNo); continue; }
    done++; turns += s.turnNo; maxT = Math.max(maxT, s.turnNo);
    wins[players + 'p seat' + s.winner] = (wins[players + 'p seat' + s.winner] || 0) + 1;
  }
  console.log(`${done}/${games} games finished, avg ${(turns / done).toFixed(1)} turns, max ${maxT}, ${Date.now() - t0}ms`);
  console.log(wins);
}
