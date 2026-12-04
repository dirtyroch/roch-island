'use strict';
// Original SVG art for Roch Island. Hexes are pointy-top with radius 100 (board units x100).
(function () {
  const S = 100;
  const R3 = Math.sqrt(3);
  const COLORS = { wood: '#3c7a3a', sheep: '#93c256', wheat: '#e8b74a', brick: '#c2623c', ore: '#8b919c', desert: '#e3cd93' };
  const RES_EMOJI = { wood: '🌲', brick: '🧱', sheep: '🐑', wheat: '🌾', ore: '🪨', any: '❔' };
  const RES_NAME = { wood: 'Wood', brick: 'Brick', sheep: 'Sheep', wheat: 'Wheat', ore: 'Ore', desert: 'Desert' };
  const PIPS = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };

  function hexPoints(cx, cy, r) {
    const pts = [];
    for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i - 30); pts.push((cx + r * Math.cos(a)).toFixed(1) + ',' + (cy + r * Math.sin(a)).toFixed(1)); }
    return pts.join(' ');
  }
  function tree(x, y, s) {
    return `<g transform="translate(${x},${y}) scale(${s})"><rect x="-3" y="10" width="6" height="9" fill="#5b3a1e"/>` +
      `<path d="M0,-22 L13,0 L6,0 L16,13 L-16,13 L-6,0 L-13,0 Z" fill="#1f4f26" stroke="#173d1d" stroke-width="1.5"/></g>`;
  }
  function sheep(x, y, s) {
    return `<g transform="translate(${x},${y}) scale(${s})"><g fill="#fbf8ef" stroke="#c9c2ad" stroke-width="1">` +
      `<circle cx="-7" cy="0" r="7"/><circle cx="0" cy="-3" r="8"/><circle cx="7" cy="0" r="7"/><circle cx="0" cy="4" r="7"/></g>` +
      `<ellipse cx="13" cy="-2" rx="4.5" ry="5.5" fill="#3b3430"/><path d="M-6,9 v6 M5,9 v6" stroke="#3b3430" stroke-width="2.4"/></g>`;
  }
  function wheat(x, y, s) {
    let g = `<g transform="translate(${x},${y}) scale(${s})" stroke="#8a5a12" stroke-width="1.6" fill="#f7d77a">`;
    for (const dx of [-8, 0, 8]) {
      g += `<path d="M${dx},18 L${dx},-6" fill="none"/>`;
      for (let k = 0; k < 4; k++) g += `<ellipse cx="${dx - 3}" cy="${-4 - k * 5}" rx="2.6" ry="4" transform="rotate(-25 ${dx - 3} ${-4 - k * 5})"/><ellipse cx="${dx + 3}" cy="${-4 - k * 5}" rx="2.6" ry="4" transform="rotate(25 ${dx + 3} ${-4 - k * 5})"/>`;
    }
    return g + '</g>';
  }
  function bricks(x, y, s) {
    let g = `<g transform="translate(${x},${y}) scale(${s})" fill="#a0462a" stroke="#f0c9a8" stroke-width="1.4">`;
    for (let row = 0; row < 3; row++) for (let c = 0; c < 3 - (row % 2 ? 1 : 0); c++) {
      const ox = row % 2 ? -11 + c * 22 : -22 + c * 22;
      g += `<rect x="${ox - 10 + 11}" y="${-14 + row * 10}" width="20" height="9" rx="1"/>`;
    }
    return g + '</g>';
  }
  function mountain(x, y, s) {
    return `<g transform="translate(${x},${y}) scale(${s})"><path d="M-26,16 L-6,-18 L14,16 Z" fill="#5e636d"/><path d="M-6,-18 L-12,-8 L-8,-10 L-4,-6 L0,-11 Z" fill="#f5f5f5"/>` +
      `<path d="M-2,16 L14,-8 L30,16 Z" fill="#6f7580"/><path d="M14,-8 L9,0 L13,-2 L17,1 L19,-1 Z" fill="#f5f5f5"/></g>`;
  }
  function cactus(x, y, s) {
    return `<g transform="translate(${x},${y}) scale(${s})" fill="#4f8a3e" stroke="#2f5a25" stroke-width="1.5">` +
      `<rect x="-5" y="-22" width="10" height="40" rx="5"/><path d="M-5,0 h-8 a4,4 0 0 1 -4,-4 v-10 a3,3 0 0 1 6,0 v8 h6 Z"/>` +
      `<path d="M5,-4 h8 a4,4 0 0 0 4,-4 v-8 a3,3 0 0 0 -6,0 v6 h-6 Z"/></g>`;
  }
  function deco(res, cx, cy) {
    switch (res) {
      case 'wood': return tree(cx - 38, cy - 34, 1.1) + tree(cx + 36, cy - 32, 1.0) + tree(cx - 40, cy + 36, 0.95) + tree(cx + 40, cy + 38, 1.05) + tree(cx, cy - 58, 0.8);
      case 'sheep': return `<path d="M${cx - 80},${cy + 30} Q${cx - 30},${cy + 5} ${cx + 10},${cy + 30} T${cx + 85},${cy + 25}" fill="none" stroke="#7aa845" stroke-width="5"/>` + sheep(cx - 40, cy - 34, 1.1) + sheep(cx + 38, cy + 40, 1) + sheep(cx + 36, cy - 40, 0.8);
      case 'wheat': return wheat(cx - 42, cy - 34, 1) + wheat(cx + 42, cy - 34, 1) + wheat(cx - 40, cy + 40, 0.9) + wheat(cx + 40, cy + 40, 0.9);
      case 'brick': return bricks(cx - 36, cy - 38, 0.9) + bricks(cx + 38, cy + 36, 0.9) + bricks(cx + 36, cy - 40, 0.7);
      case 'ore': return mountain(cx - 34, cy - 40, 1.1) + mountain(cx + 34, cy + 38, 1) + mountain(cx + 30, cy - 46, 0.7);
      case 'desert': return cactus(cx - 34, cy - 10, 1.2) + cactus(cx + 38, cy + 16, 0.9) + `<circle cx="${cx + 30}" cy="${cy - 50}" r="12" fill="#f6b73c" opacity=".9"/>`;
    }
    return '';
  }
  function token(cx, cy, num) {
    const red = num === 6 || num === 8;
    let dots = '';
    const n = PIPS[num] || 0;
    for (let i = 0; i < n; i++) dots += `<circle cx="${cx + (i - (n - 1) / 2) * 6}" cy="${cy + 16}" r="2.3" fill="${red ? '#c62828' : '#3a2f25'}"/>`;
    return `<g class="token"><circle cx="${cx}" cy="${cy}" r="29" fill="#fbf1d6" stroke="#6b4f2a" stroke-width="3"/>` +
      `<text x="${cx}" y="${cy + 6}" text-anchor="middle" font-size="${num === 6 || num === 8 ? 27 : 25}" font-weight="800" fill="${red ? '#c62828' : '#2b2118'}">${num}</text>${dots}</g>`;
  }
  function settlement(x, y, color) {
    return `<g class="piece" transform="translate(${x},${y})"><path d="M-14,13 L-14,-4 L0,-17 L14,-4 L14,13 Z" fill="${color}" stroke="#1b1b1b" stroke-width="3.5" stroke-linejoin="round"/>` +
      `<rect x="-4" y="2" width="8" height="11" fill="#1b1b1b" opacity=".35"/></g>`;
  }
  function city(x, y, color) {
    return `<g class="piece" transform="translate(${x},${y})"><path d="M-22,16 L-22,-4 L-8,-4 L-8,-14 L2,-24 L12,-14 L12,-2 L22,-2 L22,16 Z" fill="${color}" stroke="#1b1b1b" stroke-width="3.5" stroke-linejoin="round"/>` +
      `<rect x="-16" y="3" width="6" height="6" fill="#1b1b1b" opacity=".35"/><rect x="-1" y="-10" width="6" height="7" fill="#1b1b1b" opacity=".35"/><rect x="12" y="5" width="6" height="11" fill="#1b1b1b" opacity=".35"/></g>`;
  }
  function bandit(x, y) {
    return `<g class="bandit" transform="translate(${x},${y})"><ellipse cx="0" cy="30" rx="20" ry="5" fill="#000" opacity=".25"/>` +
      `<path d="M-14,28 Q-16,2 0,0 Q16,2 14,28 Z" fill="#2a2a2e"/><circle cx="0" cy="-8" r="11" fill="#2a2a2e"/>` +
      `<rect x="-9" y="-11" width="18" height="5" fill="#c62828"/>` +
      `<ellipse cx="0" cy="-17" rx="20" ry="4.5" fill="#3d2b1a"/><path d="M-10,-17 Q-9,-31 0,-29 Q9,-31 10,-17 Z" fill="#3d2b1a"/></g>`;
  }
  function logo(target) {
    const pal = ['wood', 'wheat', 'brick', 'sheep', 'ore', 'wheat', 'wood'];
    let g = '';
    const pos = [[0, 0], [17.3, 0], [-17.3, 0], [8.66, 15], [-8.66, 15], [8.66, -15], [-8.66, -15]];
    pos.forEach(([x, y], i) => { g += `<polygon points="${hexPoints(x, y, 9.6)}" fill="${COLORS[pal[i]]}" stroke="#f6e6bd" stroke-width="1.4"/>`; });
    g += `<g transform="translate(0,1) scale(.45)">${settlement(0, 0, '#e2453c')}</g>`;
    target.innerHTML = g;
  }
  // Small square resource badge for diagrams (original drawing, centred on x,y, size px wide).
  function icon(res, x, y, size) {
    const k = (size || 40) / 100;
    const piece = { wood: () => tree(0, -2, 1.9), sheep: () => sheep(0, 0, 2.1), wheat: () => wheat(0, 2, 1.7), brick: () => bricks(0, 0, 1.9), ore: () => mountain(0, 2, 1.7) }[res];
    return `<g transform="translate(${x},${y}) scale(${k})"><rect x="-50" y="-50" width="100" height="100" rx="24" fill="${COLORS[res]}" stroke="#f3e2b3" stroke-width="6"/>` + (piece ? piece() : '') + '</g>';
  }
  window.ART = { icon, tree, sheep, wheat, bricks, mountain, cactus, S, R3, COLORS, RES_EMOJI, RES_NAME, PIPS, hexPoints, deco, token, settlement, city, bandit, logo };
})();
