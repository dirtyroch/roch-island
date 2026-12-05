'use strict';
// Original SVG art for Roch Island. Hexes are pointy-top with radius 100 (board units x100).
(function () {
  const S = 100;
  const R3 = Math.sqrt(3);
  const COLORS = { wood: '#3c7a3a', sheep: '#93c256', wheat: '#e8b74a', brick: '#c2623c', ore: '#8b919c', desert: '#e3cd93' };
  // Legacy emoji map. Do not use in the UI: 🪨 (U+1FAA8 ROCK, Unicode 13 / Emoji 13, 2020)
  // renders as a white/tofu box on many Windows and older Chrome fonts. 🧱 (Unicode 11) is also
  // missing on some systems. All in-game resource icons are drawn as inline SVG via mark()/icon().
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
  function resArt(res) {
    return { wood: () => tree(0, -2, 1.9), sheep: () => sheep(0, 0, 2.1), wheat: () => wheat(0, 2, 1.7), brick: () => bricks(0, 0, 1.9), ore: () => mountain(0, 2, 1.7) }[res];
  }
  function resInner(res) {
    const piece = resArt(res);
    return `<rect x="-50" y="-50" width="100" height="100" rx="24" fill="${COLORS[res] || '#c5c5c5'}" stroke="#f3e2b3" stroke-width="6"/>` + (piece ? piece() : (res === 'any' ? `<text x="0" y="18" text-anchor="middle" font-size="70" font-weight="800" fill="#2b2118">?</text>` : ''));
  }
  // Small square resource badge for diagrams (original drawing, centred on x,y, size px wide).
  function icon(res, x, y, size) {
    const k = (size || 40) / 100;
    return `<g transform="translate(${x},${y}) scale(${k})">${resInner(res)}</g>`;
  }
  // Self-contained inline SVG for HTML (hand, costs, bank, trade, banners). No emoji fonts.
  function mark(res, size) {
    size = size || 22;
    const label = RES_NAME[res] || (res === 'any' ? 'Any' : String(res));
    return `<svg class="res-mark res-${res}" width="${size}" height="${size}" viewBox="-50 -50 100 100" aria-label="${label}" focusable="false" xmlns="http://www.w3.org/2000/svg">${resInner(res)}</svg>`;
  }
  // Same badge as a <g> for use inside the board SVG (ports, etc.).
  function markGroup(res, x, y, size) {
    const k = (size || 22) / 100;
    return `<g class="res-mark" transform="translate(${x},${y}) scale(${k})">${resInner(res)}</g>`;
  }
  function villager(x, y, color, job, seed) {
    const j = job || 'walk';
    const delay = (((seed || 0) * 17) % 100) / -20;
    let tool = '';
    if (j === 'farm' || j === 'dig') tool = `<g class="tool"><line x1="3" y1="0" x2="11" y2="8" stroke="#5b3a1e" stroke-width="1.7" stroke-linecap="round"/><path d="M8,8 l6,2 l-2,5 z" fill="${j === 'farm' ? '#6b7c32' : '#a0462a'}" stroke="#1b1b1b" stroke-width=".8"/></g>`;
    if (j === 'mine') tool = `<g class="tool"><line x1="3" y1="-1" x2="12" y2="-8" stroke="#4a4f57" stroke-width="1.7" stroke-linecap="round"/><path d="M10,-10 l6,-2 l1,5 z" fill="#6f7580" stroke="#1b1b1b" stroke-width=".8"/></g>`;
    if (j === 'chop') tool = `<g class="tool"><line x1="3" y1="0" x2="12" y2="-7" stroke="#5b3a1e" stroke-width="1.7" stroke-linecap="round"/><rect x="10.5" y="-10" width="6.5" height="3.8" rx="0.6" fill="#8b919c" stroke="#1b1b1b" stroke-width=".8"/></g>`;
    if (j === 'herd') tool = `<g class="tool"><line x1="3" y1="1" x2="9" y2="-8" stroke="#5b3a1e" stroke-width="1.6" stroke-linecap="round"/></g>`;
    return `<g class="villager v-${j}" style="--pc:${color};--vdelay:${delay}s" transform="translate(${Number(x).toFixed(1)},${Number(y).toFixed(1)})" pointer-events="none">` +
      `<circle cx="0" cy="-10" r="3.5" fill="${color}" stroke="#1b1b1b" stroke-width="1.15"/>` +
      `<line class="vb" x1="0" y1="-6.4" x2="0" y2="3" stroke="#1b1b1b" stroke-width="1.55" stroke-linecap="round"/>` +
      `<line class="arm a1" x1="0" y1="-4" x2="-5.2" y2="1.2" stroke="#1b1b1b" stroke-width="1.3" stroke-linecap="round"/>` +
      `<line class="arm a2" x1="0" y1="-4" x2="5.2" y2="1.2" stroke="#1b1b1b" stroke-width="1.3" stroke-linecap="round"/>` +
      tool +
      `<line class="leg l1" x1="0" y1="3" x2="-3.8" y2="11" stroke="#1b1b1b" stroke-width="1.4" stroke-linecap="round"/>` +
      `<line class="leg l2" x1="0" y1="3" x2="3.8" y2="11" stroke="#1b1b1b" stroke-width="1.4" stroke-linecap="round"/></g>`;
  }
  // Flat 2D cartoon crests: a short pointy zigzag with a curled foam tip.
  // kind 0 = three crests + curl, 1 = two bigger crests, 2 = tight four-point row.
  function wave(kind) {
    const k = ((Number(kind) % 3) + 3) % 3;
    const bo = 'fill="#2f86aa" stroke="#1b1b1b" stroke-width="2.8" stroke-linejoin="miter" stroke-miterlimit="3.4" stroke-linecap="round"';
    const fo = 'fill="#f7fcff"';
    let body, foam;
    if (k === 0) {
      body = 'M-48,12 L-32,-14 L-18,9 L-4,-18 L12,9 L26,-12 C33,-24 50,-18 38,-4 C34,2 42,12 50,12 L50,18 L-48,18 Z';
      foam = 'M-39.5,0 L-32,-14 L-24.5,0 Z M-12.5,-2 L-4,-18 L4.5,-2 Z M18.5,0 L26,-12 C31,-20 43,-14 34,-4 L28,2 Z';
    } else if (k === 1) {
      body = 'M-42,12 L-22,-18 L-8,7 L10,-20 C18,-32 38,-20 26,-6 C20,2 30,12 42,12 L42,18 L-42,18 Z';
      foam = 'M-31,-2 L-22,-18 L-13,-2 Z M1,-2 L10,-20 C16,-28 30,-20 22,-8 L14,0 Z';
    } else {
      body = 'M-50,10 L-38,-10 L-28,8 L-16,-13 L-6,8 L6,-10 L16,8 L28,-14 C34,-22 46,-14 36,-4 C32,2 40,10 50,10 L50,16 L-50,16 Z';
      foam = 'M-44,0 L-38,-10 L-32,0 Z M-22,-1 L-16,-13 L-10,-1 Z M0,0 L6,-10 L12,0 Z M22,0 L28,-14 C32,-20 42,-14 34,-4 L30,2 Z';
    }
    return `<g class="wave-art" pointer-events="none"><path ${bo} d="${body}"/><path ${fo} d="${foam}"/></g>`;
  }
  window.ART = { icon, mark, markGroup, villager, wave, tree, sheep, wheat, bricks, mountain, cactus, S, R3, COLORS, RES_EMOJI, RES_NAME, PIPS, hexPoints, deco, token, settlement, city, bandit, logo };
})();
