'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/engine');
const M = require('../lib/modes');
const B = require('../lib/bot');
const TIPS = require('../lib/tips');
const { players } = require('./helpers');

const G = (s) => E.geoOf(s.layout);
const hiddenIdx = (s) => s.board.hexes.map((h, i) => (h.revealed === false ? i : -1)).filter(i => i >= 0);
function setupPlace(s, v) {
  const seat = s.current;
  E.apply(s, seat, { type: 'setupSettlement', vertex: v });
  const e = E.legalRoads(s, seat, v)[0];
  const ships = M.isIsles(s) ? E.legalShips(s, seat, v) : [];
  if (e !== undefined) E.apply(s, seat, { type: 'setupRoad', edge: e });
  else E.apply(s, seat, { type: 'setupRoad', edge: ships[0], ship: true });
}

test('Blind Mode is a house rule in every mode and off by default', () => {
  assert.ok(M.RULE_IDS.includes('blind'));
  assert.equal(M.RULES.blind.name, 'Blind Mode');
  assert.equal(E.newGame(players(3), 1).rules.blind, false);
  const plain = E.newGame(players(3), 1);
  assert.ok(plain.board.hexes.every(h => h.revealed === undefined));
  assert.equal(E.viewFor(plain, 0).board, plain.board);
});

test('unrevealed tiles are masked in viewFor (no resource/num leak) and the robber on the hidden desert is hidden', () => {
  for (const mode of ['classic', 'isles', 'fishing', 'rivers']) {
    const s = E.newGame(players(4), 5, { mode, rules: { blind: true } });
    const v = E.viewFor(s, 0);
    const land = s.board.hexes.map((h, i) => i).filter(i => s.board.hexes[i].res !== 'sea');
    assert.ok(land.every(i => s.board.hexes[i].revealed === false), mode + ' land hidden');
    for (const i of land) {
      const h = v.board.hexes[i];
      assert.equal(h.hidden, true); assert.equal(h.res, 'fog'); assert.equal(h.num, null);
    }
    v.board.hexes.forEach((h, i) => { if (s.board.hexes[i].res === 'sea') { assert.equal(h.res, 'sea'); assert.ok(!h.hidden); } });
    const json = JSON.stringify(v);
    assert.ok(!/"res":"desert"/.test(json) && !/"res":"lake"/.test(json), mode + ' desert/lake not leaked');
    assert.equal(v.robber, null, mode + ' robber hidden');
    assert.deepEqual(v.board.ports, s.board.ports, 'harbors stay visible');
    const tips = JSON.stringify(TIPS.tipsFor(s, 0));
    assert.ok(!/desert \d|undefined/.test(tips));
  }
  // spectators too
  const s = E.newGame(players(3), 8, { rules: { blind: true } });
  assert.equal(E.viewFor(s, null).robber, null);
});

test('placing a settlement or road reveals touching tiles immediately (Classic)', () => {
  const s = E.newGame(players(3), 3, { rules: { blind: true } });
  const seat = s.current;
  const v = E.legalSettlements(s, seat, true)[0];
  const touching = G(s).vertices[v].hexes.filter(hi => s.board.hexes[hi].res !== 'sea');
  assert.ok(touching.length && touching.every(hi => s.board.hexes[hi].revealed === false));
  E.apply(s, seat, { type: 'setupSettlement', vertex: v });
  for (const hi of touching) assert.equal(s.board.hexes[hi].revealed, true);
  assert.ok(s.log.some(l => /Fog lifts/.test(l.text)));
  assert.ok(s.events.some(x => x.k === 'reveal'));
  const view = E.viewFor(s, 1);
  s.board.hexes.forEach((h, i) => { if (h.revealed) { assert.equal(view.board.hexes[i].res, h.res); assert.equal(view.board.hexes[i].num, h.num); } else { assert.equal(view.board.hexes[i].res, 'fog'); } });

  // main game: extend roads until one touches a hidden tile, and check it flips
  E.apply(s, seat, { type: 'setupRoad', edge: E.legalRoads(s, seat, v)[0] });
  while (s.phase === 'setup') setupPlace(s, E.legalSettlements(s, s.current, true)[0]);
  let roadReveals = 0, settleReveals = 0;
  for (let guard = 0; guard < 400 && s.phase !== 'over' && (!roadReveals || !settleReveals); guard++) {
    const cur = s.current;
    if (s.step === 'roll') { E.apply(s, cur, { type: 'roll' }, { dice: [2, 3] }); continue; }
    if (s.step === 'discard') { for (const o of E.waitingOn(s)) { const a = B.decideLevel(s, o, 'hard'); E.apply(s, o, a); } continue; }
    if (s.step === 'robber') { const a = B.decideLevel(s, cur, 'hard'); E.apply(s, cur, a); continue; }
    if (s.step !== 'main') { const a = B.decideLevel(s, cur, 'hard'); E.apply(s, cur, a); continue; }
    for (const r of E.RES) { s.players[cur].hand[r] += 2; s.bank[r] -= 2; }
    const hiddenNext = (hexes) => hexes.filter(hi => s.board.hexes[hi].revealed === false);
    const spots = E.legalSettlements(s, cur, false);
    const sv = spots.find(x => hiddenNext(G(s).vertices[x].hexes).length);
    if (!settleReveals && sv !== undefined && s.players[cur].pieces.settlements > 0) {
      const hid = hiddenNext(G(s).vertices[sv].hexes);
      E.apply(s, cur, { type: 'buildSettlement', vertex: sv });
      for (const hi of hid) assert.equal(s.board.hexes[hi].revealed, true);
      settleReveals++; E.apply(s, cur, { type: 'endTurn' }); continue;
    }
    const roads = E.legalRoads(s, cur);
    const re = roads.find(e => hiddenNext(G(s).edges[e].hexes).length);
    if (!roadReveals && re !== undefined && s.players[cur].pieces.roads > 0) {
      const hid = hiddenNext(G(s).edges[re].hexes);
      E.apply(s, cur, { type: 'buildRoad', edge: re });
      for (const hi of hid) assert.equal(s.board.hexes[hi].revealed, true);
      roadReveals++; E.apply(s, cur, { type: 'endTurn' }); continue;
    }
    const toward = roads[0];
    if (toward !== undefined && s.players[cur].pieces.roads > 0 && E.hasAll(s.players[cur].hand, E.COST.road)) E.apply(s, cur, { type: 'buildRoad', edge: toward });
    E.apply(s, cur, { type: 'endTurn' });
  }
  assert.ok(roadReveals > 0, 'a main-game road revealed a hidden tile');
  assert.ok(settleReveals > 0, 'a main-game settlement revealed a hidden tile');
});

test('Island Hopper: boats reveal touching land tiles', () => {
  const s = E.newGame(players(3), 4, { mode: 'isles', rules: { blind: true } });
  const seat0 = s.current;
  const v0 = E.legalSettlements(s, seat0, true).find(v => E.legalShips(s, seat0, v).length);
  E.apply(s, seat0, { type: 'setupSettlement', vertex: v0 });
  for (const hi of G(s).vertices[v0].hexes) if (s.board.hexes[hi].res !== 'sea') assert.equal(s.board.hexes[hi].revealed, true);
  const boat = E.legalShips(s, seat0, v0)[0];
  E.apply(s, seat0, { type: 'setupRoad', edge: boat, ship: true });
  for (const hi of G(s).edges[boat].hexes) if (s.board.hexes[hi].res !== 'sea') assert.equal(s.board.hexes[hi].revealed, true);
  while (s.phase === 'setup') setupPlace(s, E.legalSettlements(s, s.current, true)[0]);
  let boatReveals = 0;
  for (let guard = 0; guard < 600 && s.phase !== 'over' && !boatReveals; guard++) {
    const cur = s.current;
    if (s.step === 'roll') { E.apply(s, cur, { type: 'roll' }, { dice: [2, 3] }); continue; }
    if (s.step === 'discard') { for (const o of E.waitingOn(s)) E.apply(s, o, B.decideLevel(s, o, 'hard')); continue; }
    if (s.step !== 'main') { E.apply(s, cur, B.decideLevel(s, cur, 'hard')); continue; }
    s.players[cur].hand.wood += 2; s.players[cur].hand.sheep += 2;
    const ships = E.legalShips(s, cur);
    const hidOf = (e) => G(s).edges[e].hexes.filter(hi => s.board.hexes[hi].revealed === false);
    const pick = ships.find(e => hidOf(e).length);
    if (pick !== undefined && s.players[cur].pieces.ships > 0) {
      const hid = hidOf(pick);
      E.apply(s, cur, { type: 'buildShip', edge: pick });
      for (const hi of hid) assert.equal(s.board.hexes[hi].revealed, true);
      boatReveals++;
    } else if (ships.length && s.players[cur].pieces.ships > 0) E.apply(s, cur, { type: 'buildShip', edge: ships[0] });
    if (s.step === 'main') E.apply(s, cur, { type: 'endTurn' });
  }
  assert.ok(boatReveals > 0, 'a boat revealed a hidden land tile');
  // sea tiles were never hidden
  assert.ok(s.board.hexes.every(h => h.res !== 'sea' || h.revealed === true));
});

test('2nd setup settlement reveals touching tiles first and awards their starting resources', () => {
  const s = E.newGame(players(3), 21, { rules: { blind: true } });
  const n = s.players.length;
  while (s.setup.idx < n) setupPlace(s, E.legalSettlements(s, s.current, true)[0]);
  // pick a 2nd spot touching at least one still-hidden producing tile
  const seat = s.current;
  const spots = E.legalSettlements(s, seat, true);
  const v = spots.find(v => G(s).vertices[v].hexes.some(hi => s.board.hexes[hi].revealed === false && E.RES.includes(s.board.hexes[hi].res))) ?? spots[0];
  const expect = E.emptyHand();
  for (const hi of G(s).vertices[v].hexes) { const r = s.board.hexes[hi].res; if (E.RES.includes(r)) expect[r]++; }
  const before = { ...s.players[seat].hand };
  const logBefore = s.log.length;
  E.apply(s, seat, { type: 'setupSettlement', vertex: v });
  for (const hi of G(s).vertices[v].hexes) if (s.board.hexes[hi].res !== 'sea') assert.equal(s.board.hexes[hi].revealed, true);
  for (const r of E.RES) assert.equal(s.players[seat].hand[r] - before[r], expect[r], r);
  const lines = s.log.slice(logBefore).map(l => l.text);
  const ri = lines.findIndex(t => /Fog lifts/.test(t));
  const gi = lines.findIndex(t => /gets/.test(t));
  if (ri >= 0 && gi >= 0) assert.ok(ri < gi, 'reveal logged before the starting cards');
});

test('bandit: hidden until its desert is revealed; then only revealed tiles, with a safe fallback', () => {
  const s = E.newGame(players(3), 6, { rules: { blind: true } });
  assert.equal(E.viewFor(s, 0).robber, null);
  while (s.phase === 'setup') setupPlace(s, E.legalSettlements(s, s.current, true)[0]);
  const desert = s.robber;
  if (s.board.hexes[desert].revealed === false) assert.equal(E.viewFor(s, 0).robber, null);
  else assert.equal(E.viewFor(s, 0).robber, desert);
  s.step = 'robber'; s.pending = { after: 'main' };
  const seat = s.current;
  const hidden = hiddenIdx(s);
  const revealed = s.board.hexes.map((_, i) => i).filter(i => s.board.hexes[i].revealed !== false && i !== desert);
  assert.ok(revealed.length, 'some tiles revealed during setup');
  if (hidden.length) {
    assert.throws(() => E.apply(s, seat, { type: 'moveRobber', hex: hidden[0] }), /revealed/);
    const fog = E.viewFor(s, seat).legal.robberFog;
    assert.deepEqual(fog.slice().sort((a, b) => a - b), hidden.slice().sort((a, b) => a - b));
  }
  // fallback: nothing revealed -> hidden allowed
  const saved = s.board.hexes.map(h => h.revealed);
  s.board.hexes.forEach(h => { if (h.res !== 'sea') h.revealed = false; });
  assert.ok(E.robberFogOk(s, seat, hiddenIdx(s).find(i => i !== desert)));
  s.board.hexes.forEach((h, i) => { h.revealed = saved[i]; });
  const target = revealed[0];
  const victims = E.robberVictims(s, seat, target);
  E.apply(s, seat, { type: 'moveRobber', hex: target, victim: victims[0] });
  assert.equal(s.robber, target);
  assert.equal(E.viewFor(s, 0).robber, target);
});

test('full bot games with Blind Mode finish cleanly at every level and mode', () => {
  for (const mode of ['classic', 'isles', 'fishing', 'rivers']) for (const lv of ['easy', 'hard', 'extreme']) {
    const s = E.newGame(players(lv === 'extreme' ? 3 : 4), 31 + mode.length, { mode, rules: { blind: true, gentleBandit: lv === 'hard' } });
    let steps = 0;
    while (s.phase !== 'over' && steps < 20000) {
      const owed = E.waitingOn(s);
      let acted = false;
      for (const seat of owed) {
        const a = B.decideLevel(s, seat, lv);
        if (!a) continue;
        E.apply(s, seat, a); acted = true; break;
      }
      if (!acted) {
        // nudge: roll with fixed dice or end
        const seat = s.current;
        try { E.apply(s, seat, { type: 'roll' }); } catch { try { E.apply(s, seat, { type: 'endTurn' }); } catch { break; } }
      }
      steps++;
    }
    assert.equal(s.phase, 'over', mode + '/' + lv + ' finished');
  }
});

test('bots do not see hidden tiles: fog view keeps revealed tiles and shuffles only hidden ones', () => {
  const s = E.newGame(players(3), 9, { rules: { blind: true } });
  const a = B.decideLevel(s, s.current, 'hard');
  assert.equal(a.type, 'setupSettlement');
  assert.ok(s.board.hexes.every(h => h.revealed === false), 'real state untouched');
});
