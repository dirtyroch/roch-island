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
  // proportional to the tiles, then scaled 1.05 (~25% wider than the old 108-unit
  // motif, and much taller). A hand-inked line drawing: three tall identical
  // crests curling right, each a long diagonal S-rise into a big open Hokusai
  // hook (tip under, pointing left/down inside a clearly visible opening). The
  // next crest starts at the bottom of the previous curl, so they overlap a
  // little diagonally — no flat shared baseline. Two bumpier lines sit below
  // with a clear gap. Stroke is light blue-white #eef4f8. Callers must not
  // rotate, mirror, or resize it.
  function wave() {
    const k = (S / 100) * 1.05;
    const ink = '#eef4f8';
    const sw = 4.32; // 4% of the 108-unit design width (scales with k)
    const o = 'fill="none" stroke="' + ink + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-linejoin="round"';
    const d = [
      `M-62.02,7.08 L-60.74,7.04 L-59.42,6.98 L-58.10,6.76 L-56.77,6.37 L-55.39,6.35 L-54.01,6.37 L-52.63,6.35 L-51.23,6.55 L-49.89,6.40 L-48.57,6.15 L-47.27,6.06 L-45.98,5.83 L-46.06,6.44 L-44.96,6.59 L-43.89,6.51 L-42.89,6.23 L-41.94,5.75 L-41.03,5.08 L-40.15,4.25 L-39.29,3.22 L-38.45,2.04 L-37.63,0.68 L-36.82,-0.83 L-36.03,-2.47 L-35.24,-4.28 L-34.47,-6.21 L-33.69,-8.28 L-32.91,-10.44 L-32.11,-12.72 L-31.30,-15.10 L-30.45,-17.56 L-29.56,-20.10 L-28.62,-22.72 L-27.63,-25.38 L-26.56,-28.11 L-25.82,-29.58 L-24.95,-30.84 L-23.96,-31.91 L-22.89,-32.75 L-21.76,-33.38 L-20.59,-33.79 L-19.41,-33.98 L-18.24,-33.98 L-17.09,-33.77 L-15.98,-33.38 L-14.90,-32.79 L-13.88,-32.01 L-12.92,-31.02 L-12.03,-29.84 L-11.00,-28.72 L-10.03,-27.51 L-9.15,-26.22 L-8.34,-24.84 L-7.63,-23.38 L-7.01,-21.87 L-6.49,-20.29 L-6.07,-18.65 L-5.74,-16.95 L-5.52,-15.22 L-5.40,-13.46 L-5.37,-11.65 L-5.44,-9.80 L-5.61,-7.94 L-5.87,-6.33 L-6.22,-4.79 L-6.67,-3.37 L-7.21,-2.02 L-7.85,-0.75 L-8.59,0.42 L-9.42,1.51 L-10.36,2.51 L-11.41,3.41 L-12.55,4.21 L-13.79,4.88 L-15.11,5.46 L-16.51,5.90 L-18.01,6.23 L-19.46,5.75 L-20.73,5.08 L-21.82,4.23 L-22.75,3.22 L-23.50,2.06 L-24.07,0.76 L-24.47,-0.66 L-24.68,-2.19 L-24.70,-3.81 L-24.51,-5.52 L-24.12,-7.28 L-23.49,-9.10 L-22.67,-10.51 L-21.74,-11.51 L-20.66,-12.06 L-19.52,-12.10 L-18.47,-11.60 L-17.66,-10.71`,
      `M-18.06,6.44 L-16.96,6.59 L-15.89,6.51 L-14.89,6.23 L-13.94,5.75 L-13.03,5.08 L-12.15,4.25 L-11.29,3.22 L-10.45,2.04 L-9.63,0.68 L-8.82,-0.83 L-8.03,-2.47 L-7.24,-4.28 L-6.47,-6.21 L-5.69,-8.28 L-4.91,-10.44 L-4.11,-12.72 L-3.30,-15.10 L-2.45,-17.56 L-1.56,-20.10 L-0.62,-22.72 L0.37,-25.38 L1.44,-28.11 L2.18,-29.58 L3.05,-30.84 L4.04,-31.91 L5.11,-32.75 L6.24,-33.38 L7.41,-33.79 L8.59,-33.98 L9.76,-33.98 L10.91,-33.77 L12.02,-33.38 L13.10,-32.79 L14.12,-32.01 L15.08,-31.02 L15.97,-29.84 L17.00,-28.72 L17.97,-27.51 L18.85,-26.22 L19.66,-24.84 L20.37,-23.38 L20.99,-21.87 L21.51,-20.29 L21.93,-18.65 L22.26,-16.95 L22.48,-15.22 L22.60,-13.46 L22.63,-11.65 L22.56,-9.80 L22.39,-7.94 L22.13,-6.33 L21.78,-4.79 L21.33,-3.37 L20.79,-2.02 L20.15,-0.75 L19.41,0.42 L18.58,1.51 L17.64,2.51 L16.59,3.41 L15.45,4.21 L14.21,4.88 L12.89,5.46 L11.49,5.90 L9.99,6.23 L8.54,5.75 L7.27,5.08 L6.18,4.23 L5.25,3.22 L4.50,2.06 L3.93,0.76 L3.53,-0.66 L3.32,-2.19 L3.30,-3.81 L3.49,-5.52 L3.88,-7.28 L4.51,-9.10 L5.33,-10.51 L6.26,-11.51 L7.34,-12.06 L8.48,-12.10 L9.53,-11.60 L10.34,-10.71`,
      `M9.94,6.44 L11.04,6.59 L12.11,6.51 L13.11,6.23 L14.06,5.75 L14.97,5.08 L15.85,4.25 L16.71,3.22 L17.55,2.04 L18.37,0.68 L19.18,-0.83 L19.97,-2.47 L20.76,-4.28 L21.53,-6.21 L22.31,-8.28 L23.09,-10.44 L23.89,-12.72 L24.70,-15.10 L25.55,-17.56 L26.44,-20.10 L27.38,-22.72 L28.37,-25.38 L29.44,-28.11 L30.18,-29.58 L31.05,-30.84 L32.04,-31.91 L33.11,-32.75 L34.24,-33.38 L35.41,-33.79 L36.59,-33.98 L37.76,-33.98 L38.91,-33.77 L40.02,-33.38 L41.10,-32.79 L42.12,-32.01 L43.08,-31.02 L43.97,-29.84 L45.00,-28.72 L45.97,-27.51 L46.85,-26.22 L47.66,-24.84 L48.37,-23.38 L48.99,-21.87 L49.51,-20.29 L49.93,-18.65 L50.26,-16.95 L50.48,-15.22 L50.60,-13.46 L50.63,-11.65 L50.56,-9.80 L50.39,-7.94 L50.13,-6.33 L49.78,-4.79 L49.33,-3.37 L48.79,-2.02 L48.15,-0.75 L47.41,0.42 L46.58,1.51 L45.64,2.51 L44.59,3.41 L43.45,4.21 L42.21,4.88 L40.89,5.46 L39.49,5.90 L37.99,6.23 L36.54,5.75 L35.27,5.08 L34.18,4.23 L33.25,3.22 L32.50,2.06 L31.93,0.76 L31.53,-0.66 L31.32,-2.19 L31.30,-3.81 L31.49,-5.52 L31.88,-7.28 L32.51,-9.10 L33.33,-10.51 L34.26,-11.51 L35.34,-12.06 L36.48,-12.10 L37.53,-11.60 L38.34,-10.71`,
      `M51.18,-5.96 L52.08,-4.21 L52.72,-2.38 L53.77,-0.92 L54.86,0.42 L56.18,1.39 L57.45,2.21 L58.52,3.13 L59.65,3.84 L60.72,4.67 L61.96,4.83`,
      `M-61.93,18.98 L-59.92,19.96 L-57.83,20.63 L-55.66,21.05 L-53.41,21.27 L-51.11,21.30 L-48.78,21.16 L-46.44,20.94 L-44.11,20.62 L-41.80,20.30 L-39.54,19.98 L-37.33,19.75 L-35.17,19.66 L-33.08,19.77 L-30.98,20.13 L-28.90,19.24 L-26.81,18.66 L-24.64,18.32 L-22.41,18.19 L-20.14,18.20 L-17.83,18.31 L-15.50,18.50 L-13.17,18.73 L-10.85,18.95 L-8.56,19.13 L-6.31,19.29 L-4.14,19.36 L-2.05,19.34 L0.10,19.20 L2.21,20.24 L4.25,20.91 L6.38,21.29 L8.58,21.41 L10.85,21.34 L13.15,21.11 L15.48,20.75 L17.80,20.34 L20.12,19.94 L22.40,19.59 L24.65,19.38 L26.84,19.36 L28.95,19.59 L31.01,20.12 L33.11,19.39 L35.22,18.95 L37.39,18.73 L39.60,18.64 L41.85,18.70 L44.14,18.81 L46.45,18.99 L48.78,19.20 L51.09,19.41 L53.39,19.62 L55.64,19.77 L57.84,19.87 L59.96,19.86 L62.00,19.70`,
      `M-61.87,32.98 L-59.83,32.27 L-57.75,31.81 L-55.61,31.55 L-53.41,31.45 L-51.16,31.48 L-48.86,31.59 L-46.53,31.76 L-44.20,31.95 L-41.88,32.16 L-39.59,32.33 L-37.34,32.42 L-35.16,32.42 L-33.05,32.27 L-30.99,31.90 L-28.93,32.87 L-26.81,33.48 L-24.63,33.80 L-22.41,33.87 L-20.15,33.73 L-17.87,33.45 L-15.57,33.08 L-13.26,32.66 L-10.95,32.27 L-8.65,31.94 L-6.39,31.70 L-4.17,31.59 L-2.03,31.65 L-0.02,31.90 L2.04,31.12 L4.17,30.66 L6.35,30.42 L8.58,30.41 L10.86,30.55 L13.16,30.84 L15.48,31.20 L17.79,31.63 L20.09,32.06 L22.38,32.45 L24.63,32.74 L26.85,32.88 L29.02,32.77 L30.94,32.41 L32.89,33.19 L35.08,33.70 L37.31,33.95 L39.58,33.98 L41.87,33.84 L44.18,33.58 L46.49,33.24 L48.81,32.90 L51.11,32.55 L53.39,32.23 L55.64,31.96 L57.83,31.80 L59.97,31.74 L62.02,31.84`
    ];
    return '<g class="wave-art" transform="scale(' + k + ')" pointer-events="none">' +
      d.map(p => '<path d="' + p + '" ' + o + '/>').join('') + '</g>';
  }
  window.ART = { icon, mark, markGroup, villager, wave, tree, sheep, wheat, bricks, mountain, cactus, S, R3, COLORS, RES_EMOJI, RES_NAME, PIPS, hexPoints, deco, token, settlement, city, bandit, logo };
})();
