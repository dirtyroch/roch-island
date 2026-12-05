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
  // One shared wave symbol, drawn in hex-radius units (S = 100) so it stays
  // proportional to the tiles. A hand-inked line drawing: three identical
  // crests curling right (Hokusai hook, tip under pointing left/down), a low
  // left tail, a short right flick, and two gentle lines underneath. Nothing
  // is filled. Stroke is a light blue-white so it stays clear on both the
  // dark edge water and the lighter shallows; the reference navy disappeared
  // on #1d5f80. Callers must not rotate, mirror, or resize it.
  function wave() {
    const k = S / 100;
    const ink = '#eef4f8';
    const sw = 4.32; // 4% of the 108-unit motif width
    const o = 'fill="none" stroke="' + ink + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-linejoin="round"';
    const d = [
      `M-54.01,0.40 L-53.02,0.37 L-51.98,0.32 L-50.91,0.27 L-49.80,0.03 L-48.66,-0.14 L-47.47,-0.08 L-46.25,-0.06 L-45.00,-0.06 L-43.72,0.11 L-42.42,0.15 L-41.10,-0.01 L-39.75,-0.07 L-38.38,-0.10 L-36.99,-0.23 L-37.01,0.20 L-36.14,0.16 L-35.30,-0.05 L-34.50,-0.40 L-33.73,-0.89 L-32.96,-1.51 L-32.21,-2.24 L-31.48,-3.09 L-30.77,-4.04 L-30.08,-5.08 L-29.40,-6.18 L-28.72,-7.34 L-28.02,-8.52 L-27.29,-9.72 L-26.53,-10.91 L-25.71,-12.07 L-24.85,-13.20 L-24.20,-13.85 L-23.47,-14.33 L-22.71,-14.62 L-21.94,-14.74 L-21.17,-14.71 L-20.41,-14.53 L-19.67,-14.19 L-18.95,-13.69 L-18.28,-13.01 L-17.67,-12.15 L-17.23,-11.28 L-16.88,-10.38 L-16.65,-9.49 L-16.50,-8.60 L-16.44,-7.73 L-16.47,-6.89 L-16.57,-6.07 L-16.77,-5.26 L-17.08,-4.47 L-17.52,-3.71 L-17.95,-3.25 L-18.45,-2.91 L-19.00,-2.69 L-19.57,-2.60 L-20.12,-2.64 L-20.65,-2.79 L-21.14,-3.05 L-21.57,-3.41 L-21.94,-3.87 L-22.21,-4.44 L-22.38,-4.95 L-22.35,-5.47 L-22.11,-5.91 L-21.70,-6.19 L-21.22,-6.29 L-20.77,-6.20`,
      `M-16.46,-2.36 L-15.54,-1.82 L-14.54,-1.46 L-13.59,-0.97 L-12.61,-0.46 L-11.55,-0.19 L-10.47,0.09 L-9.35,0.15 L-8.24,-0.01 L-7.15,-0.02 L-6.08,-0.10 L-5.03,-0.11 L-4.00,0.08 L-3.14,0.16 L-2.30,-0.05 L-1.50,-0.40 L-0.73,-0.89 L0.04,-1.51 L0.79,-2.24 L1.52,-3.09 L2.23,-4.04 L2.92,-5.08 L3.60,-6.18 L4.28,-7.34 L4.98,-8.52 L5.71,-9.72 L6.47,-10.91 L7.29,-12.07 L8.15,-13.20 L8.80,-13.85 L9.53,-14.33 L10.29,-14.62 L11.06,-14.74 L11.83,-14.71 L12.59,-14.53 L13.33,-14.19 L14.05,-13.69 L14.72,-13.01 L15.33,-12.15 L15.77,-11.28 L16.12,-10.38 L16.35,-9.49 L16.50,-8.60 L16.56,-7.73 L16.53,-6.89 L16.43,-6.07 L16.23,-5.26 L15.92,-4.47 L15.48,-3.71 L15.05,-3.25 L14.55,-2.91 L14.00,-2.69 L13.43,-2.60 L12.88,-2.64 L12.35,-2.79 L11.86,-3.05 L11.43,-3.41 L11.06,-3.87 L10.79,-4.44 L10.62,-4.95 L10.65,-5.47 L10.89,-5.91 L11.30,-6.19 L11.78,-6.29 L12.23,-6.20`,
      `M16.57,-2.41 L17.50,-1.89 L18.41,-1.35 L19.33,-0.73 L20.37,-0.39 L21.44,-0.13 L22.54,0.01 L23.67,-0.12 L24.77,-0.10 L25.85,-0.05 L26.93,-0.05 L27.99,0.16 L29.01,0.19 L29.86,0.16 L30.70,-0.05 L31.50,-0.40 L32.27,-0.89 L33.04,-1.51 L33.79,-2.24 L34.52,-3.09 L35.23,-4.04 L35.92,-5.08 L36.60,-6.18 L37.28,-7.34 L37.98,-8.52 L38.71,-9.72 L39.47,-10.91 L40.29,-12.07 L41.15,-13.20 L41.80,-13.85 L42.53,-14.33 L43.29,-14.62 L44.06,-14.74 L44.83,-14.71 L45.59,-14.53 L46.33,-14.19 L47.05,-13.69 L47.72,-13.01 L48.33,-12.15 L48.77,-11.28 L49.12,-10.38 L49.35,-9.49 L49.50,-8.60 L49.56,-7.73 L49.53,-6.89 L49.43,-6.07 L49.23,-5.26 L48.92,-4.47 L48.48,-3.71 L48.05,-3.25 L47.55,-2.91 L47.00,-2.69 L46.43,-2.60 L45.88,-2.64 L45.35,-2.79 L44.86,-3.05 L44.43,-3.41 L44.06,-3.87 L43.79,-4.44 L43.62,-4.95 L43.65,-5.47 L43.89,-5.91 L44.30,-6.19 L44.78,-6.29 L45.23,-6.20`,
      `M49.57,-2.41 L50.67,-1.67 L51.70,-0.91 L52.83,-0.54 L53.95,-0.40 L55.01,-0.32 L56.02,-0.17 L57.02,0.10 L58.01,0.03`,
      `M-53.99,7.06 L-51.81,7.36 L-49.60,7.59 L-47.35,7.76 L-45.08,7.88 L-42.79,7.94 L-40.49,7.95 L-38.20,7.90 L-35.91,7.82 L-33.64,7.70 L-31.39,7.59 L-29.18,7.49 L-26.99,7.42 L-24.81,7.17 L-22.59,7.00 L-20.35,6.89 L-18.08,6.84 L-15.79,6.81 L-13.50,6.80 L-11.21,6.81 L-8.92,6.82 L-6.64,6.84 L-4.39,6.87 L-2.17,6.92 L0.02,6.98 L2.21,7.28 L4.41,7.51 L6.65,7.66 L8.92,7.75 L11.20,7.77 L13.50,7.74 L15.79,7.66 L18.08,7.57 L20.35,7.47 L22.60,7.40 L24.82,7.37 L27.00,7.39 L29.19,7.25 L31.41,7.16 L33.66,7.12 L35.92,7.10 L38.21,7.09 L40.50,7.08 L42.79,7.08 L45.08,7.10 L47.35,7.12 L49.60,7.16 L51.82,7.22 L54.00,7.27`,
      `M-53.98,13.35 L-51.80,13.18 L-49.59,13.07 L-47.34,12.98 L-45.08,12.92 L-42.80,12.88 L-40.50,12.85 L-38.21,12.85 L-35.92,12.86 L-33.65,12.89 L-31.40,12.94 L-29.18,12.97 L-27.00,12.99 L-24.81,13.23 L-22.59,13.38 L-20.35,13.46 L-18.08,13.46 L-15.80,13.41 L-13.51,13.33 L-11.22,13.25 L-8.93,13.16 L-6.66,13.09 L-4.41,13.04 L-2.19,13.00 L-0.00,12.98 L2.18,12.80 L4.40,12.68 L6.65,12.62 L8.92,12.60 L11.21,12.62 L13.50,12.69 L15.79,12.79 L18.07,12.91 L20.34,13.05 L22.59,13.17 L24.81,13.26 L26.99,13.29 L29.16,13.47 L31.39,13.57 L33.64,13.60 L35.92,13.57 L38.21,13.51 L40.50,13.44 L42.79,13.36 L45.08,13.27 L47.35,13.19 L49.60,13.10 L51.82,13.01 L54.00,12.92`
    ];
    return '<g class="wave-art" transform="scale(' + k + ')" pointer-events="none">' +
      d.map(p => '<path d="' + p + '" ' + o + '/>').join('') + '</g>';
  }
  window.ART = { icon, mark, markGroup, villager, wave, tree, sheep, wheat, bricks, mountain, cactus, S, R3, COLORS, RES_EMOJI, RES_NAME, PIPS, hexPoints, deco, token, settlement, city, bandit, logo };
})();
