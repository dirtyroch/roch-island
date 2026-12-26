'use strict';
// "How to play" for total beginners: step cards with original diagrams drawn as inline SVG.
(function () {
  const A = window.ART;
  const C = { ink: '#2b2118', sand: '#ecd9a3', sea: '#2a7a9c', red: '#c21828', blue: '#2f6fde', green: '#2f9e55', gold: '#f5b83c', paper: '#fffaf0', warn: '#c62828' };
  const RES = ['wood', 'brick', 'sheep', 'wheat', 'ore'];
  const svg = (w, h, inner) => `<svg class="hw-svg" viewBox="0 0 ${w} ${h}" role="img" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
  const tx = (x, y, s, size = 15, weight = 700, fill = C.ink, anchor = 'middle') => `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}" fill="${fill}">${s}</text>`;
  const at = (x, y, k, inner) => `<g transform="translate(${x},${y}) scale(${k})">${inner}</g>`;
  const house = (x, y, color = C.red, k = 1.2) => at(x, y, k, A.settlement(0, 0, color));
  const town = (x, y, color = C.red, k = 1.1) => at(x, y, k, A.city(0, 0, color));
  const pill = (x, y, w, h, fill, stroke = '#6b4f2a') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="2.5"/>`;
  const star = (x, y, r, fill = C.gold) => {
    const pts = [];
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; pts.push((x + rr * Math.cos(a)).toFixed(1) + ',' + (y + rr * Math.sin(a)).toFixed(1)); }
    return `<polygon points="${pts.join(' ')}" fill="${fill}" stroke="#8a5a12" stroke-width="2.5" stroke-linejoin="round"/>`;
  };
  const arrow = (x1, y1, x2, y2, color = C.ink, w = 4) => {
    const a = Math.atan2(y2 - y1, x2 - x1), h = 9;
    const p1 = [x2 - h * Math.cos(a - 0.5), y2 - h * Math.sin(a - 0.5)], p2 = [x2 - h * Math.cos(a + 0.5), y2 - h * Math.sin(a + 0.5)];
    return `<line x1="${x1}" y1="${y1}" x2="${x2 - 4 * Math.cos(a)}" y2="${y2 - 4 * Math.sin(a)}" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/><polygon points="${x2},${y2} ${p1[0]},${p1[1]} ${p2[0]},${p2[1]}" fill="${color}"/>`;
  };
  const die = (x, y, n, s = 44) => {
    const P = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] }[n];
    return `<rect x="${x - s / 2}" y="${y - s / 2}" width="${s}" height="${s}" rx="${s * 0.2}" fill="#fff" stroke="#2b2118" stroke-width="3"/>` + P.map(([dx, dy]) => `<circle cx="${x + dx * s * 0.25}" cy="${y + dy * s * 0.25}" r="${s * 0.075}" fill="${C.ink}"/>`).join('');
  };
  const tile = (cx, cy, r, res, num) => `<polygon points="${A.hexPoints(cx, cy, r - 2)}" fill="${A.COLORS[res]}" stroke="#f3e2b3" stroke-width="4"/>` + at(cx, cy, r / 100, A.deco(res, 0, 0)) + (num ? at(cx, cy, r / 100 * 0.85, A.token(0, 0, num)) : '');
  const road = (x1, y1, x2, y2, color, w = 12) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1b1b1b" stroke-width="${w + 5}" stroke-linecap="round"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`;
  const ghost = (x1, y1, x2, y2, color) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="10" stroke-linecap="round" stroke-dasharray="3 12" />`;
  const mark = (x, y, ok) => `<circle cx="${x}" cy="${y}" r="15" fill="${ok ? C.green : C.warn}" stroke="#fff" stroke-width="3"/>` + (ok ? `<path d="M${x - 7},${y} l5,6 l9,-12" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>` : `<path d="M${x - 6},${y - 6} l12,12 M${x + 6},${y - 6} l-12,12" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`);
  const icons = (list, x, y, size, gap) => list.map((r, i) => A.icon(r, x + i * (size + gap) + size / 2, y, size)).join('');
  const person = (x, y, color) => `<circle cx="${x}" cy="${y - 16}" r="13" fill="${color}" stroke="#1b1b1b" stroke-width="3"/><path d="M${x - 22},${y + 28} Q${x - 22},${y + 2} ${x},${y + 2} Q${x + 22},${y + 2} ${x + 22},${y + 28} Z" fill="${color}" stroke="#1b1b1b" stroke-width="3"/>`;
  const hat = (x, y, k = 1) => at(x, y, k, `<ellipse cx="0" cy="8" rx="26" ry="6" fill="#6b4524" stroke="#1b1b1b" stroke-width="2.5"/><path d="M-13,8 Q-12,-14 0,-12 Q12,-14 13,8 Z" fill="#8a5a2e" stroke="#1b1b1b" stroke-width="2.5"/><rect x="-13" y="0" width="26" height="5" fill="${C.red}"/>`);

  const CARDS = [
    {
      title: 'The goal', color: '#ffe9b8',
      art: svg(340, 200, `
        ${star(170, 92, 78)}${tx(170, 112, '10', 54, 900, '#fff')}
        ${house(48, 132, C.red, 1.5)}${tx(48, 172, '+1', 20, 800)}
        ${town(292, 132, C.blue, 1.4)}${tx(292, 172, '+2', 20, 800)}
        ${arrow(80, 118, 108, 108, C.ink, 3)}${arrow(260, 118, 232, 108, C.ink, 3)}`),
      text: ['Be the first player to reach <b>10 points</b> on your own turn. That’s the whole game.', 'You earn points by building <b>settlements</b> and <b>cities</b> on the island, and by winning a couple of bonuses. You get there by collecting cards, trading, and building smart.'],
    },
    {
      title: 'Your turn in 3 steps', color: '#dff1f7',
      art: svg(340, 230, `
        ${[60, 170, 280].map((x, i) => `<circle cx="${x}" cy="82" r="48" fill="#fff" stroke="#2b2118" stroke-width="4"/><circle cx="${x - 36}" cy="44" r="15" fill="${C.red}" stroke="#fff" stroke-width="3"/>${tx(x - 36, 50, i + 1, 17, 900, '#fff')}`).join('')}
        ${die(48, 80, 4, 34)}${die(76, 92, 3, 34)}
        ${arrow(146, 74, 194, 74, C.blue, 5)}${arrow(194, 92, 146, 92, C.green, 5)}
        ${house(280, 90, C.red, 1.7)}
        ${arrow(112, 82, 120, 82, C.ink, 1)}
        ${tx(60, 154, 'Roll', 18)}${tx(170, 154, 'Collect', 18)}${tx(170, 174, '&amp; trade', 15, 600)}${tx(280, 154, 'Build', 18)}
        ${pill(80, 190, 180, 34, C.gold)}${tx(170, 213, 'then tap End turn', 16, 800)}`),
      text: ['<b>1. Roll</b> the two dice. Whatever number comes up pays out cards to everybody it touches.', '<b>2. Collect and trade.</b> Swap cards with other players or the bank if you need something.', '<b>3. Build</b> a road, settlement, city or card with the cards you have. Then tap <b>End turn</b>.'],
    },
    {
      title: 'Starting out', color: '#e9f6df',
      art: svg(340, 190, `
        ${[0, 1, 2, 3].map(i => `${house(48 + i * 82, 62, [C.red, C.blue, '#fff000', '#8a4fd8'][i], 1.15)}${tx(48 + i * 82, 100, i + 1, 18, 900)}`).join('')}
        ${[3, 2, 1, 0].map((c, i) => `${house(48 + i * 82, 148, [C.red, C.blue, '#fff000', '#8a4fd8'][c], 1.0)}${tx(48 + i * 82, 182, c + 1, 16, 900)}`).join('')}
        ${arrow(300, 62, 322, 62, C.ink, 3)}${arrow(22, 148, 8, 148, C.ink, 3)}`),
      text: ['Before the first roll, everyone places <b>2 settlements and 2 roads</b> for free. Go around once, then back the other way. Each road goes right next to the settlement you just placed.', 'Your <b>second</b> settlement gives you starting cards: one for each tile it touches. So pick spots next to lots of different resources.'],
    },
    {
      title: 'The island', color: '#ffe9b8',
      art: svg(340, 250, `
        ${[['wood', 'Wood'], ['brick', 'Brick'], ['sheep', 'Sheep'], ['wheat', 'Wheat'], ['ore', 'Ore'], ['desert', 'Desert']].map(([r, n], i) => {
          const x = 60 + (i % 3) * 110, y = 56 + Math.floor(i / 3) * 112;
          return tile(x, y, 46, r, null) + tx(x, y + 66, n, 16);
        }).join('')}`),
      text: ['The island is made of <b>19 tiles</b> (a bigger <b>30-tile</b> island with 5 or 6 players). Five kinds of tile make five kinds of card: wood, brick, sheep, wheat and ore.', 'The <b>desert</b> makes nothing. The bandit starts there.'],
    },
    {
      title: 'Why numbers matter', color: '#fff0c9',
      art: svg(340, 214, (() => {
        const pips = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 7: 6, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };
        let o = tx(170, 22, 'How often each number rolls', 15, 700);
        for (let n = 2; n <= 12; n++) {
          const x = 14 + (n - 2) * 30.5, h = pips[n] * 17, red = n === 6 || n === 8;
          o += `<rect x="${x}" y="${170 - h}" width="25" height="${h}" rx="5" fill="${n === 7 ? '#9aa1ab' : red ? C.red : '#d9b56a'}" stroke="#6b4f2a" stroke-width="2"/>${tx(x + 12.5, 192, n, 15, 800, red ? C.red : C.ink)}`;
        }
        return o + `<path d="M178,38 L150,52 M178,38 L226,52" stroke="${C.red}" stroke-width="3" fill="none" stroke-linecap="round"/>${tx(178, 34, '6 and 8 are the luckiest', 13.5, 800, C.red)}`;
      })()),
      text: ['Every tile has a number token. When that number is rolled, the tile pays out. <b>Taller bars come up more often.</b>', 'The red <b>6</b> and <b>8</b> are the best numbers to sit next to. A 2 or a 12 almost never happens. A <b>7</b> pays nothing: it wakes up the bandit.'],
    },
    {
      title: 'Harbors', color: '#dff1f7',
      art: svg(340, 236, `
        <rect width="340" height="120" fill="${C.sea}"/><path d="M0,120 L340,120 L340,236 L0,236 Z" fill="${C.sand}"/>
        ${[[84, 'any', '3:1'], [256, 'sheep', '2:1']].map(([x, t, r]) => `
          ${road(x - 30, 120, x, 62, '#9a7442', 5)}${road(x + 30, 120, x, 62, '#9a7442', 5)}
          <circle cx="${x}" cy="56" r="36" fill="#fff8ec" stroke="#6b4f2a" stroke-width="3.5"/>${tx(x, 52, r, 22, 900)}
          ${t === 'any' ? tx(x, 76, 'any card', 12.5, 700) : A.icon('sheep', x, 71, 26)}
          ${house(x - 30, 128, C.red, 1)}${house(x + 30, 128, C.red, 1)}`).join('')}
        ${tx(84, 180, '3 of the same', 15)}${tx(84, 200, 'for any 1 card', 15, 600)}
        ${tx(256, 180, '2 sheep', 15)}${tx(256, 200, 'for any 1 card', 15, 600)}`),
      text: ['Normally you can trade <b>4 of the same card for 1</b> card from the bank.', 'Build a settlement on a corner next to a harbor and the deal gets better: <b>3-for-1</b> at a plain harbor, or <b>2-for-1</b> for the one resource shown.'],
    },
    {
      title: 'How you get cards', color: '#e9f6df',
      art: svg(340, 300, (() => {
        const R = 62, V = [170, 124];
        const cs = [[V[0], V[1] + R, 'wheat', 5], [V[0] - R * 0.866, V[1] - R / 2, 'wood', 8], [V[0] + R * 0.866, V[1] - R / 2, 'ore', 10]];
        let o = cs.map(([x, y, r, n]) => tile(x, y, R, r, n)).join('');
        o += house(V[0], V[1], C.red, 1.5);
        const chips = [[8, 'wood', 'wood'], [5, 'wheat', 'wheat'], [10, 'ore', 'ore']];
        chips.forEach(([n, r], i) => {
          const x = 14 + i * 108;
          o += pill(x, 238, 100, 48, '#fff') + tx(x + 26, 268, n, 20, 900, n === 8 ? C.red : C.ink) + `<path d="M${x + 39} 262h16m-6-6 6 6-6 6" fill="none" stroke="${C.ink}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>` + A.icon(r, x + 76, 262, 34);
        });
        return o + tx(170, 22, 'Your settlement touches 3 tiles', 15) + tx(224, 226, '', 1);
      })()),
      text: ['Say your settlement touches three tiles. Roll an <b>8</b> and you get <b>1 wood</b>. Roll a <b>5</b>, get <b>1 wheat</b>. Roll a <b>10</b>, get <b>1 ore</b>.', 'A <b>city</b> in the same spot would pay <b>2</b> cards instead of 1. Your friends collect too when the number touches their buildings.'],
    },
    {
      title: 'What things cost', color: '#fff0c9',
      art: svg(340, 268, (() => {
        const rows = [
          ['Road', 'no points', ['wood', 'brick'], (x, y) => road(x - 18, y + 4, x + 18, y - 4, C.red, 9)],
          ['Settlement', '1 point', ['wood', 'brick', 'sheep', 'wheat'], (x, y) => house(x, y + 4, C.red, 0.85)],
          ['City', '2 points', ['wheat', 'wheat', 'ore', 'ore', 'ore'], (x, y) => town(x, y + 4, C.red, 0.75)],
          ['Card', 'a surprise', ['sheep', 'wheat', 'ore'], (x, y) => `<rect x="${x - 14}" y="${y - 20}" width="28" height="38" rx="5" fill="#ece2fb" stroke="#2b2118" stroke-width="3"/>${tx(x, y + 6, '?', 24, 900)}`],
        ];
        return rows.map(([n, sub, cost, ico], i) => {
          const y = 36 + i * 62;
          return `<rect x="4" y="${y - 28}" width="332" height="56" rx="14" fill="#fff" stroke="#e2d3a8" stroke-width="2"/>${ico(32, y)}${tx(66, y - 2, n, 15, 800, C.ink, 'start')}${tx(66, y + 16, sub, 12.5, 600, '#6b5a40', 'start')}${icons(cost, 160, y, 29, 3)}`;
        }).join('');
      })()),
      text: ['Spend cards to build. Tap <b>Build</b> in the game and it shows what you can afford.', 'Cities are upgrades: you turn one of your own settlements into a city. <b>Cards</b> are development cards, explained a few pages on.'],
    },
    {
      title: 'Where can I build?', color: '#e9f6df',
      art: svg(340, 210, (() => {
        const P = [[30, 118], [80, 90], [130, 118], [180, 90], [230, 118], [280, 90], [320, 112]];
        let o = '';
        for (let i = 0; i < P.length - 1; i++) o += `<line x1="${P[i][0]}" y1="${P[i][1]}" x2="${P[i + 1][0]}" y2="${P[i + 1][1]}" stroke="#d6bd7c" stroke-width="12" stroke-linecap="round"/>`;
        P.forEach(([x, y]) => { o += `<circle cx="${x}" cy="${y}" r="6" fill="#fff" stroke="#6b4f2a" stroke-width="2.5"/>`; });
        o += house(130, 112, C.red, 1.35) + mark(80, 62, false) + mark(180, 62, false) + mark(30, 150, true) + mark(230, 150, true);
        o += tx(80, 44, '1 step', 13, 800, C.warn) + tx(180, 44, '1 step', 13, 800, C.warn) + tx(30, 186, '2 steps', 13, 800, C.green) + tx(230, 186, '2 steps', 13, 800, C.green);
        return o;
      })()),
      text: ['A settlement needs a <b>gap of two steps</b> from any other settlement or city, yours or anyone’s. Corners right next to a building are blocked.', 'After the setup, a new settlement also has to <b>touch one of your roads</b>. Glowing dots in the game show every legal spot.'],
    },
    {
      title: 'Roads must connect', color: '#e9f6df',
      art: svg(340, 210, `
        ${road(50, 120, 105, 90, C.red)}${road(105, 90, 160, 120, C.red)}
        ${ghost(160, 120, 215, 90, C.green)}${mark(190, 72, true)}${tx(190, 50, 'touches my road', 13, 800, C.green)}
        ${ghost(240, 130, 295, 102, C.warn)}${mark(268, 156, false)}${tx(268, 190, 'floating', 13, 800, C.warn)}
        ${house(50, 116, C.red, 1.3)}`),
      text: ['Roads go on the lines between tiles, <b>along the coast too</b>, but never out in the water. Each road has to <b>touch your own road, house or city</b>.', 'You can’t build a road <b>through someone else’s house or city</b>. Roads open up new places to settle and can earn Longest Road.'],
    },
    {
      title: 'Rolling a 7: the bandit', color: '#f0e3f7',
      art: svg(340, 210, `
        ${die(48, 62, 3, 40)}${die(98, 62, 4, 40)}${tx(150, 72, '= 7', 26, 900)}
        ${arrow(190, 66, 214, 66, C.ink, 4)}
        ${tile(262, 74, 56, 'wheat', 8)}
        ${at(262, 62, 0.75, A.bandit(0, 0))}
        ${pill(204, 150, 132, 44, '#fff')}${tx(270, 170, 'no cards from', 13.5, 700)}${tx(270, 186, 'this tile now', 13.5, 700)}
        ${[0, 1, 2].map(i => `<rect x="${24 + i * 8}" y="${142 + i * -3}" width="34" height="46" rx="5" fill="#fff" stroke="#2b2118" stroke-width="3"/>`).join('')}${tx(112, 176, '8+ = half', 16, 800, C.warn)}`),
      text: ['When someone rolls a <b>7</b>, nobody collects. Instead:', '<b>1.</b> Anyone with <b>more than 7 cards</b> gives back half.<br><b>2.</b> The roller moves the bandit to any other tile. That tile makes nothing until the bandit leaves.<br><b>3.</b> The roller steals 1 random card from a player next to that tile.'],
    },
    {
      title: 'Development cards', color: '#ece2fb',
      art: '',
      body: () => {
        const rows = [
          ['Knight', 'Move the bandit and steal a card. 3 played Knights can win Largest Army.', hat(22, 24, 0.8)],
          ['Road Building', 'Build 2 roads for free.', `${road(6, 34, 22, 14, C.red, 7)}${road(24, 34, 40, 14, C.red, 7)}`],
          ['Year of Plenty', 'Take any 2 cards from the bank.', `<rect x="6" y="16" width="32" height="24" rx="4" fill="${C.gold}" stroke="#1b1b1b" stroke-width="2.5"/><rect x="19" y="16" width="6" height="24" fill="${C.red}"/><path d="M22,16 q-10,-14 -14,-4 q4,6 14,4 q10,2 14,-4 q-4,-10 -14,4" fill="${C.red}" stroke="#1b1b1b" stroke-width="2"/>`],
          ['Monopoly', 'Name a card type. Everybody gives you all of theirs.', `<ellipse cx="22" cy="36" rx="16" ry="6" fill="#d8a62b" stroke="#1b1b1b" stroke-width="2.5"/><ellipse cx="22" cy="28" rx="16" ry="6" fill="#f2c14e" stroke="#1b1b1b" stroke-width="2.5"/><ellipse cx="22" cy="20" rx="16" ry="6" fill="#f7d77a" stroke="#1b1b1b" stroke-width="2.5"/>`],
          ['Victory Point', 'Worth 1 point. Keep it secret. It counts by itself.', star(22, 24, 18)],
        ];
        return `<ul class="hw-list">${rows.map(([n, d, ic]) => `<li><svg viewBox="0 0 44 48" width="44" height="48" aria-hidden="true">${ic}</svg><div><b>${n}</b><span>${d}</span></div></li>`).join('')}</ul>`;
      },
      text: ['Buy a card with sheep, wheat and ore. There are 25 cards in the deck; when they’re gone, no one can buy more. You can’t play it the turn you buy it, and you can play <b>one per turn</b>. (You can play a Knight before you roll.)'],
    },
    {
      title: 'Trading', color: '#dff1f7',
      art: svg(340, 276, `
        ${tx(10, 18, 'With another player', 14, 800, C.ink, 'start')}
        ${person(46, 62, C.red)}${person(294, 62, C.blue)}
        ${A.icon('wood', 124, 46, 34)}${arrow(112, 70, 228, 70, C.ink, 3)}${A.icon('sheep', 216, 46, 34)}${arrow(228, 88, 112, 88, C.ink, 3)}
        ${tx(10, 126, 'With the bank (4 for 1)', 14, 800, C.ink, 'start')}
        ${icons(['wood', 'wood', 'wood', 'wood'], 18, 160, 38, 6)}${arrow(204, 160, 246, 160, C.ink, 4)}${A.icon('ore', 276, 160, 44)}
        ${tx(10, 220, 'With a harbor (3 or 2 for 1)', 14, 800, C.ink, 'start')}
        ${icons(['sheep', 'sheep'], 18, 250, 38, 6)}${arrow(112, 250, 154, 250, C.ink, 4)}${A.icon('brick', 184, 250, 44)}`),
      text: ['On your turn, tap <b>Trade</b>. Pick what you give and what you want, and offer it to everyone. Anyone can <b>accept, decline, or counter-offer</b> with their own deal, and you can accept a counter. You choose who to trade with.', 'Leave <b>You give</b> empty to send an open <b>“I need…”</b> request. Players who have it can counter-offer what they want back.', 'No takers? Trade with the bank. Only the player whose turn it is can start a trade.'],
    },
    {
      title: '5 or 6 players', color: '#dff1f7',
      art: svg(340, 250, (() => {
        const cols = (window.SEAT_PALETTE && window.SEAT_PALETTE.COLORS) || ['#c21828', '#2f6fde', '#fff000', '#8a4fd8', '#0fb3a6', '#ff88f0'];
        const pos = cols.map((c, i) => { const a = -Math.PI / 2 + i * Math.PI / 3; return [170 + Math.cos(a) * 92, 128 + Math.sin(a) * 86]; });
        let o = `<circle cx="170" cy="128" r="58" fill="${C.sand}" stroke="#d6bd7c" stroke-width="4"/>` + die(152, 128, 5, 30) + die(188, 128, 2, 30);
        o += arrow(pos[0][0] + 6, pos[0][1] + 30, pos[3][0] + 6, pos[3][1] - 44, C.ink, 4);
        pos.forEach(([x, y], i) => { o += at(x, y, 0.62, person(0, 0, cols[i])); });
        o += pill(4, 12, 110, 30, C.gold) + tx(59, 33, '1. Rolls', 15, 900) + pill(226, 210, 110, 30, '#bfe3f0') + tx(281, 231, '2. Partner', 15, 900);
        return o;
      })()),
      text: ['With 5 or 6 players the island grows to <b>30 tiles</b> and there are more cards. After each turn, the player <b>3 seats along</b> gets a <b>partner turn</b>: build, buy a card, play one card, or trade with the bank.', 'A partner turn has <b>no dice roll</b> and <b>no trades with players</b>. You can win on it. So you get to act twice as often and never wait long.'],
    },
    {
      title: 'Bonus points', color: '#fff0c9',
      art: svg(340, 250, (() => {
        let o = tx(10, 20, 'Longest Road', 15, 800, C.ink, 'start') + pill(236, 4, 100, 30, C.gold) + tx(286, 25, '+2 points', 15, 900);
        const pts = [[26, 74], [76, 50], [126, 74], [176, 50], [226, 74], [276, 50]];
        for (let i = 0; i < 5; i++) o += road(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], C.blue, 11) + tx((pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2 + 30, i + 1, 14, 800, '#6b5a40');
        o += tx(170, 118, '5 or more roads in one chain', 13.5, 600, '#6b5a40');
        o += tx(10, 158, 'Largest Army', 15, 800, C.ink, 'start') + pill(236, 142, 100, 30, C.gold) + tx(286, 163, '+2 points', 15, 900);
        o += hat(70, 208, 1.2) + hat(170, 208, 1.2) + hat(270, 208, 1.2) + tx(170, 244, '3 or more Knights played', 13.5, 600, '#6b5a40');
        return o;
      })()),
      text: ['Build the <b>longest unbroken road</b> (at least 5) to take Longest Road. Play the <b>most Knights</b> (at least 3) to take Largest Army.', 'Each bonus is worth <b>2 points</b>, but someone else can steal it by beating you. A rival house or city in the middle of your road <b>cuts it in two</b>. Ties: the holder keeps it; if two others tie, nobody gets it.'],
    },
    {
      title: 'Speed Mode', color: '#e3f4ea',
      art: svg(340, 230, (() => {
        const face = (cx, cy, r, frac, col) => `<circle cx="${cx}" cy="${cy}" r="${r + 7}" fill="#c9a15a" stroke="#1b1b1b" stroke-width="3"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="#fffdf6" stroke="#1b1b1b" stroke-width="3"/><rect x="${cx - 7}" y="${cy - r - 17}" width="14" height="12" rx="3" fill="#c9a15a" stroke="#1b1b1b" stroke-width="3"/>` +
          [0, 1, 2, 3].map(i => { const a = i * Math.PI / 2; return `<line x1="${cx + Math.sin(a) * (r - 8)}" y1="${cy - Math.cos(a) * (r - 8)}" x2="${cx + Math.sin(a) * (r - 2)}" y2="${cy - Math.cos(a) * (r - 2)}" stroke="#1b1b1b" stroke-width="3"/>`; }).join('') +
          `<line x1="${cx}" y1="${cy}" x2="${cx + Math.sin(frac * 2 * Math.PI) * (r - 16)}" y2="${cy - Math.cos(frac * 2 * Math.PI) * (r - 16)}" stroke="${col}" stroke-width="5" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="4" fill="${col}"/>`;
        const seg = (x, label, on) => pill(x, 12, 76, 34, on ? '#1f7a4d' : '#eef2f4', on ? '#14532f' : '#9aa5ab') + tx(x + 38, 35, label, 16, 900, on ? '#fff' : C.ink);
        let o = seg(10, 'Off', false) + seg(92, '60 sec', true) + seg(174, '2 min', false) + seg(256, '5 min', false);
        o += face(78, 132, 40, 0.3, C.green) + face(262, 132, 40, 0.88, C.warn);
        o += pill(150, 112, 80, 36, '#fff', '#9aa5ab') + tx(190, 137, '0:42', 20, 900);
        o += pill(222, 176, 80, 36, '#ffd84d', '#8a6a12') + tx(262, 201, '0:07', 20, 900, '#4a2d00');
        o += tx(78, 206, 'Plenty of time', 14, 800, '#3f6b4c') + tx(190, 92 + 140, '', 1);
        return o;
      })()),
      text: ['In the lobby the host can pick <b>Speed Mode</b>: <b>Off</b> (no limit, the usual game), <b>60 sec</b>, <b>2 min</b> or <b>5 min</b> per turn. It locks when the game starts, and a countdown shows at the top of every phone.', 'In the last <b>10 seconds</b> the clock turns <b>yellow</b>. When time runs out the game finishes your turn for you: it rolls if you haven’t, cancels an open trade offer, and ends the turn. Discards and moving the bandit after a 7 get their own shorter clock, and your turn clock pauses meanwhile. Partner turns get half the time. Bots are never slowed down.', 'The host also picks <b>Bot difficulty</b> in the lobby: <b>Easy</b> (beginner-friendly, makes weaker picks), <b>Hard</b> (the usual bots) or <b>Extreme</b> (plans ahead, counts cards and goes after the leader).', 'The <b>Chat | Tips</b> box (bottom right on a computer, the 💬 button on a phone) lets everyone chat with quick emoji reactions, and the <b>Tips</b> tab gives a new strategy tip every turn. The <b>☰ menu</b> (or the Esc key) has audio, game settings, this guide, and <b>End game</b> (host only: it also has <b>Pause for everyone</b>).'],
    },
    {
      title: 'Game modes: Island Hopper', color: '#dff1f7',
      art: svg(340, 200, `
        <rect x="0" y="0" width="340" height="200" rx="16" fill="${C.sea}" opacity=".85"/>
        ${tile(70, 100, 46, 'wood', 6)}${tile(70 + 40, 100 + 69, 46, 'sheep', 5)}
        ${tile(270, 70, 46, 'ore', 8)}
        ${house(118, 62, C.red, 1)}
        <line x1="150" y1="72" x2="216" y2="52" stroke="${C.red}" stroke-width="6" stroke-dasharray="4 9" stroke-linecap="round"/>
        <g transform="translate(184,62)"><path d="M-22 2 L22 2 L14 14 L-14 14 Z" fill="${C.red}" stroke="#1d2b36" stroke-width="3"/><line x1="0" y1="2" x2="0" y2="-24" stroke="#1d2b36" stroke-width="3"/><path d="M2 -22 L18 -2 L2 -2 Z" fill="#fff" stroke="#1d2b36" stroke-width="2.5"/></g>
        ${pill(214, 128, 112, 32, C.gold)}${tx(270, 150, 'New island +2', 14, 900)}`),
      text: ['The host picks a <b>Game Mode</b> in the lobby. <b>Classic</b> is the usual island. In <b>Island Hopper</b> you start on a home island and sail to small islands across the sea.',
        'A <b>boat</b> costs <b>1 wood + 1 sheep</b>. Boats go on sea edges and chain like roads. A boat line and a road only join at one of your houses or cities. Once a turn you can move the open end of a boat line.',
        'On a 7, move the bandit on land <b>or</b> the pirate on the sea. Boats can’t be built or moved next to the pirate, and it steals from boat owners.',
        'Your first house on each outer island is worth <b>+2 points</b>. Longest Road counts roads and boats. First to <b>12</b> wins.',
        '<b>Fishing Village</b>: six fishing spots on the coast and a lake in the middle catch fish for nearby houses (1 each, 2 for a city). Spend them from Build: 2 bandit to the lake, 3 steal a card, 4 any resource, 5 free road, 7 development card. Someone may also fish up the <b>old boot</b>: whoever holds it needs 1 more point to win, and can pass it to a player with at least as many points.',
        '<b>River Bridges</b>: a river crosses the island. A road over it is a <b>bridge</b> (2 brick + 1 wood) and pays 1 gold coin; a house on the riverbank pays 1 coin (a city there 1 more). 2 coins buy any resource, and whoever alone has the most coins (at least 3) gets +1 point.',
        '<b>House rules</b> (any mode, host picks): <b>Harbor Boss</b> gives +2 to whoever has the most harbor points (house on a harbor 1, city 2, at least 3) and the goal goes up by 1. <b>Gentle Bandit</b> keeps the bandit and pirate away from anyone with 2 points or fewer. <b>Quick Start</b> makes your second starting piece a city. <b>Blind Mode</b> is fog of war: every land tile starts hidden under mist (the sea and harbors stay visible, and so does the bandit once its desert is found). A tile flips face-up for everyone as soon as any settlement, road or boat touches it. Your second starting settlement reveals its tiles first, then gives you one starting card from each. The bandit can only move to tiles that are already revealed.'],
    },
    {
      title: 'Adding up to 10', color: '#ffe9b8',
      art: svg(340, 220, `
        ${tx(170, 22, 'One way to reach 10 points', 15, 800)}
        ${[0, 1, 2].map(i => town(38 + i * 54, 74, C.red, 1)).join('')}${tx(92, 118, '3 cities = 6', 14, 800)}
        ${house(214, 70, C.red, 1.2)}${tx(214, 118, '1 settlement = 1', 13, 800)}
        ${pill(36, 140, 130, 32, C.gold)}${tx(101, 162, 'Longest Road = 2', 14, 900)}
        ${star(236, 156, 20)}${tx(292, 162, '= 1', 15, 900)}
        ${tx(170, 205, '6 + 1 + 2 + 1 = 10 points. You win!', 16, 900, C.green)}`),
      text: ['Points are worth: settlement <b>1</b>, city <b>2</b>, Longest Road <b>2</b>, Largest Army <b>2</b>, secret Victory Point card <b>1</b>.', 'Check the ⭐ on each player’s box at the top of the game. Tap a player to see more. Good luck, and have fun!'],
    },
  ];

  const tipsBlock = '<div class="hw-tips"><b>Quick tips:</b> pick starting spots next to 6s and 8s with different resources. Build settlements early, because they pay out every turn. And trade! Friendly trades help everybody.</div>';

  function render() {
    return CARDS.map((c, i) => `<article class="hw-card" data-i="${i}" style="--bg:${c.color}">
      ${c.art ? `<div class="hw-art">${c.art}</div>` : ''}
      <h3>${c.title}</h3>
      ${c.body ? c.body() : ''}
      ${c.text.map(t => `<p>${t}</p>`).join('')}
      ${i === CARDS.length - 1 ? tipsBlock : ''}
    </article>`).join('');
  }

  window.HOWTO = { count: CARDS.length, render, titles: CARDS.map(c => c.title) };
})();
