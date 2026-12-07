'use strict';
// Head-to-head bot difficulty sims. Usage: node scripts/diff-sim.js games players "easy,hard,hard,hard"
const E = require('../lib/engine');
const B = require('../lib/bot');

function playGame(seed, levels) {
  const n = levels.length;
  const ps = levels.map((_, i) => ({ id: 'b' + i, name: 'Bot ' + (i + 1), color: i, bot: true }));
  const s = E.newGame(ps, seed);
  let steps = 0;
  while (s.phase !== 'over' && steps < 30000) {
    const seats = [...new Set([...E.waitingOn(s), ...(s.trade ? s.players.map((_, i) => i) : [])])];
    let acted = false;
    for (const seat of seats) {
      const a = B.decideLevel(s, seat, levels[seat]);
      if (!a) continue;
      try { E.apply(s, seat, a); } catch (e) { throw new Error(`illegal ${levels[seat]} ${JSON.stringify(a)} ${e.message} step ${s.step}`); }
      acted = true; steps++;
      break;
    }
    if (!acted) throw new Error('stuck ' + s.step);
  }
  return { winner: s.winner, turns: s.turnNo, over: s.phase === 'over' };
}

function match(games, lineup, offset = 0) {
  const n = lineup.length;
  const seatWins = lineup.map(() => 0);
  const winsByLevelAcc = {};
  let unfinished = 0;
  for (let g = 0; g < games; g++) {
    // rotate lineup so each level sits in every seat equally
    const rot = (g + offset) % n;
    const levels = lineup.map((_, i) => lineup[(i + rot) % n]);
    const r = playGame(g * 7919 + 17 + offset * 104729, levels);
    if (!r.over) { unfinished++; continue; }
    winsByLevelAcc[levels[r.winner]] = (winsByLevelAcc[levels[r.winner]] || 0) + 1;
    seatWins[r.winner]++;
  }
  const byLevel = winsByLevelAcc;
  const perSeatLevel = {};
  lineup.forEach(l => perSeatLevel[l] = (perSeatLevel[l] || 0) + 1);
  const rate = {};
  for (const l of Object.keys(byLevel)) rate[l] = +(100 * byLevel[l] / perSeatLevel[l] / (games - unfinished)).toFixed(1);
  return { seatWins, byLevel, perSeatLevel, rate, unfinished };
}

if (require.main === module) {
  const games = Number(process.argv[2] || 500), n = Number(process.argv[3] || 4);
  const lineup = (process.argv[4] || 'easy,hard,hard,hard').split(',');
  const t0 = Date.now();
  const r = match(games, lineup);
  const byLevel = r.byLevel;
  const seats = {}; lineup.forEach(l => seats[l] = (seats[l] || 0) + 1);
  console.log(JSON.stringify({ games, n, lineup: lineup.join(','), winsByLevel: byLevel, perSeat: r.seatWins, seatsPerLevel: seats, unfinished: r.unfinished, ms: Date.now() - t0 }));
}
module.exports = { playGame, match };
