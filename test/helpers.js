'use strict';
const E = require('../lib/engine');
const { GEO } = E;

function players(n) { return Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i, color: i })); }

// A game already past setup with an empty board, ready for seat 0 to act in the main step.
function mainGame(n = 3, seed = 1) {
  const s = E.newGame(players(n), seed);
  s.phase = 'main'; s.setup = null; s.step = 'main'; s.current = 0; s.turnNo = 1; s.dice = [3, 4];
  return s;
}
function give(s, seat, bundle) { for (const [r, n] of Object.entries(bundle)) { s.players[seat].hand[r] += n; s.bank[r] -= n; } }
function settle(s, seat, v, type = 'settlement') { s.buildings[v] = { owner: seat, type }; }
function road(s, seat, e) { s.roads[e] = seat; }
// Perimeter path: consecutive coastal edges share a vertex.
function coastPath(start, len) { const out = []; for (let i = 0; i < len; i++) out.push(GEO.coastal[(start + i) % 30]); return out; }
function sharedVertex(e1, e2) { return GEO.edges[e1].v.find(v => GEO.edges[e2].v.includes(v)); }
module.exports = { E, GEO, players, mainGame, give, settle, road, coastPath, sharedVertex };
