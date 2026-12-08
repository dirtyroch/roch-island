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

  // Road patterns (not painted on houses): EVERY color keeps a center line on its roads and each color
  // has its own pattern, so roads can be told apart by pattern alone. The road body is the exact player
  // hex, same fill as the house. Light bodies (yellow, teal, pink) get a near-black line, dark ones cream.
  const ROAD_STYLE = { '#c21828': 'solid', '#2f6fde': 'double', '#fff000': 'dashed', '#8a4fd8': 'dashdot', '#0fb3a6': 'zigzag', '#ff88f0': 'dotted' };
  const ROAD_LINE = { '#fff000': '#1b1b1b', '#0fb3a6': '#1b1b1b', '#ff88f0': '#1b1b1b' };
  function roadStyle(color) {
    const pal = (typeof window !== 'undefined' && window.SEAT_PALETTE && window.SEAT_PALETTE.roadStyle);
    if (pal) return window.SEAT_PALETTE.roadStyle(color);
    return ROAD_STYLE[String(color || '').toLowerCase()] || 'solid';
  }
  function roadLine(color) {
    const pal = (typeof window !== 'undefined' && window.SEAT_PALETTE && window.SEAT_PALETTE.roadLine);
    if (pal) return window.SEAT_PALETTE.roadLine(color);
    return ROAD_LINE[String(color || '').toLowerCase()] || '#fff8e0';
  }
  // The center line itself. x,y already in board pixels.
  function roadPattern(style, x1, y1, x2, y2, ink, ghost) {
    const op = ghost ? 0.4 : 1;
    const ln = (ax, ay, bx, by, w, dash) => `<line class="road-pattern" x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" stroke="${ink}" stroke-width="${w}" stroke-linecap="${dash ? 'round' : 'butt'}"${dash ? ` stroke-dasharray="${dash}"` : ''} opacity="${op}"/>`;
    const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1;
    const nx = -dy / L, ny = dx / L;
    if (style === 'dashed') return ln(x1, y1, x2, y2, 3.2, '10 8');
    if (style === 'dotted') return ln(x1, y1, x2, y2, 3.4, '3.5 7');
    if (style === 'dashdot') return ln(x1, y1, x2, y2, 3, '9 4.5 0.1 4.5');
    if (style === 'double') {
      const o = 2.3;
      return ln(x1 + nx * o, y1 + ny * o, x2 + nx * o, y2 + ny * o, 1.7) + ln(x1 - nx * o, y1 - ny * o, x2 - nx * o, y2 - ny * o, 1.7);
    }
    if (style === 'zigzag') {
      const step = 6, n = Math.max(2, Math.round(L / step)), amp = 2.6;
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n, side = i === 0 || i === n ? 0 : (i % 2 ? 1 : -1);
        pts.push((x1 + dx * t + nx * amp * side).toFixed(1) + ',' + (y1 + dy * t + ny * amp * side).toFixed(1));
      }
      return `<polyline class="road-pattern" points="${pts.join(' ')}" fill="none" stroke="${ink}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" opacity="${op}"/>`;
    }
    return ln(x1, y1, x2, y2, 2.8); // solid center stripe
  }
  // x,y already in board pixels (caller multiplies by S). Black outline, then a
  // full-opacity body in the player's color so the road matches the house.
  function road(x1, y1, x2, y2, color, cls) {
    const ghost = cls && String(cls).includes('ghost');
    const style = roadStyle(color);
    const bodyOp = ghost ? 0.7 : 1;
    const outlineOp = ghost ? 0.5 : 1;
    const pattern = roadPattern(style, x1, y1, x2, y2, roadLine(color), ghost);
    return `<g class="road${cls || ''}" data-road-style="${style}">` +
      `<line class="road-outline" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1b1b1b" stroke-width="16" stroke-linecap="round" opacity="${outlineOp}"/>` +
      `<line class="road-body" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="10" stroke-linecap="round" opacity="${bodyOp}"/>` +
      pattern + `</g>`;
  }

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
    g += `<g transform="translate(0,1) scale(.45)">${settlement(0, 0, (window.SEAT_PALETTE && window.SEAT_PALETTE.COLORS[0]) || '#c21828')}</g>`;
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
  // A small die face (1-6) as inline SVG, for the game log. Pips follow a real die.
  const PIP_AT = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
  function die(n, size) {
    size = size || 20;
    n = PIP_AT[n] ? n : 1;
    const pips = PIP_AT[n].map(([x, y]) => `<circle cx="${x * 24}" cy="${y * 24}" r="${n === 1 ? 13 : 9.5}" fill="${n === 1 ? '#e2453c' : '#22303a'}"/>`).join('');
    return `<svg class="die-mark" width="${size}" height="${size}" viewBox="-50 -50 100 100" aria-label="die showing ${n}" focusable="false" xmlns="http://www.w3.org/2000/svg"><rect x="-44" y="-44" width="88" height="88" rx="20" fill="#fffdf6" stroke="#22303a" stroke-width="7"/>${pips}</svg>`;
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
  // proportional to the tiles, then scaled 1.05. A hand-inked line drawing:
  // three tall identical crests curling right, each a complete curl — a long
  // diagonal S-rise into a big open Hokusai hook (tip under, pointing left/down
  // inside a clearly visible opening). A short flat stroke with a small clear
  // gap sits between the crests, so no stroke crosses or touches another curl.
  // Two bumpier lines sit below with a clear gap. Stroke is light blue-white
  // #eef4f8. Callers must not rotate, mirror, or resize it.
  function wave() {
    const k = (S / 100) * 1.05;
    const ink = '#eef4f8';
    const sw = 4.32; // 4% of the 108-unit design width (scales with k)
    const o = 'fill="none" stroke="' + ink + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-linejoin="round"';
    const d = [
      `M-67.48,3.74 L-66.58,3.69 L-65.62,3.65 L-64.66,3.45 L-63.70,3.07 L-62.70,3.08 L-61.66,3.10 L-60.60,3.11 L-59.53,3.33 L-58.50,3.19 L-57.48,2.94 L-56.46,2.84 L-55.45,2.58 L-55.52,3.18 L-54.62,3.29 L-53.77,3.22 L-52.95,2.99 L-52.20,2.60 L-51.48,2.06 L-50.77,1.38 L-50.09,0.57 L-49.41,-0.38 L-48.75,-1.47 L-48.11,-2.67 L-47.48,-4.00 L-46.85,-5.45 L-46.24,-6.99 L-45.63,-8.64 L-45.02,-10.39 L-44.38,-12.22 L-43.74,-14.12 L-43.07,-16.09 L-42.38,-18.13 L-41.63,-20.22 L-40.84,-22.35 L-39.98,-24.54 L-39.38,-25.72 L-38.67,-26.74 L-37.88,-27.59 L-37.00,-28.27 L-36.08,-28.76 L-35.13,-29.09 L-34.19,-29.23 L-33.24,-29.22 L-32.33,-29.05 L-31.43,-28.72 L-30.57,-28.25 L-29.76,-27.62 L-28.99,-26.84 L-28.28,-25.89 L-27.45,-24.99 L-26.68,-24.02 L-25.98,-22.98 L-25.34,-21.88 L-24.77,-20.72 L-24.28,-19.50 L-23.88,-18.24 L-23.55,-16.92 L-23.30,-15.57 L-23.13,-14.19 L-23.05,-12.78 L-23.03,-11.34 L-23.09,-9.87 L-23.23,-8.38 L-23.43,-7.09 L-23.71,-5.88 L-24.06,-4.74 L-24.48,-3.66 L-24.98,-2.65 L-25.55,-1.70 L-26.21,-0.83 L-26.96,-0.02 L-27.78,0.70 L-28.69,1.35 L-29.68,1.90 L-30.74,2.35 L-31.86,2.71 L-33.06,2.98 L-34.22,2.60 L-35.24,2.06 L-36.12,1.38 L-36.86,0.57 L-37.47,-0.36 L-37.94,-1.40 L-38.27,-2.54 L-38.44,-3.77 L-38.47,-5.07 L-38.33,-6.44 L-38.02,-7.86 L-37.52,-9.33 L-36.86,-10.47 L-36.09,-11.29 L-35.22,-11.75 L-34.25,-11.78 L-33.39,-11.35 L-32.73,-10.63`,
      `M-19.49,3.17 L-19.06,3.02 L-18.63,2.85 L-18.17,3.10 L-17.75,3.18 L-17.32,3.30 L-16.91,3.18 L-16.52,2.92 L-16.12,2.87 L-15.75,2.76 L-15.31,2.97 L-15.39,3.18 L-14.50,3.29 L-13.64,3.22 L-12.84,2.99 L-12.07,2.60 L-11.35,2.06 L-10.66,1.38 L-9.96,0.57 L-9.30,-0.38 L-8.63,-1.47 L-7.99,-2.67 L-7.36,-4.00 L-6.73,-5.45 L-6.12,-6.99 L-5.52,-8.64 L-4.89,-10.39 L-4.27,-12.22 L-3.62,-14.12 L-2.95,-16.09 L-2.25,-18.13 L-1.52,-20.22 L-0.71,-22.35 L0.14,-24.54 L0.73,-25.72 L1.45,-26.74 L2.25,-27.59 L3.12,-28.27 L4.04,-28.76 L4.98,-29.09 L5.94,-29.23 L6.88,-29.22 L7.80,-29.05 L8.69,-28.72 L9.55,-28.25 L10.36,-27.62 L11.12,-26.84 L11.84,-25.89 L12.67,-24.99 L13.44,-24.02 L14.14,-22.98 L14.78,-21.88 L15.34,-20.72 L15.84,-19.50 L16.25,-18.24 L16.56,-16.92 L16.81,-15.57 L16.98,-14.19 L17.08,-12.78 L17.09,-11.34 L17.03,-9.87 L16.89,-8.38 L16.69,-7.09 L16.41,-5.88 L16.06,-4.74 L15.64,-3.66 L15.14,-2.65 L14.56,-1.70 L13.91,-0.83 L13.16,-0.02 L12.34,0.70 L11.42,1.35 L10.44,1.90 L9.38,2.35 L8.26,2.71 L7.05,2.98 L5.90,2.60 L4.88,2.06 L4.00,1.38 L3.26,0.57 L2.65,-0.36 L2.18,-1.40 L1.86,-2.54 L1.68,-3.77 L1.66,-5.07 L1.80,-6.44 L2.11,-7.86 L2.61,-9.33 L3.26,-10.47 L4.02,-11.29 L4.91,-11.75 L5.87,-11.78 L6.73,-11.35 L7.39,-10.63`,
      `M20.61,3.09 L21.05,2.93 L21.50,3.09 L21.95,3.26 L22.38,3.24 L22.80,3.21 L23.20,2.89 L23.61,2.89 L24.00,2.84 L24.42,3.03 L24.84,3.10 L24.73,3.18 L25.61,3.29 L26.48,3.22 L27.28,2.99 L28.05,2.60 L28.77,2.06 L29.47,1.38 L30.16,0.57 L30.83,-0.38 L31.48,-1.47 L32.12,-2.67 L32.75,-4.00 L33.39,-5.45 L34.00,-6.99 L34.61,-8.64 L35.23,-10.39 L35.86,-12.22 L36.50,-14.12 L37.17,-16.09 L37.86,-18.13 L38.61,-20.22 L39.41,-22.35 L40.25,-24.54 L40.86,-25.72 L41.56,-26.74 L42.36,-27.59 L43.23,-28.27 L44.16,-28.76 L45.11,-29.09 L46.06,-29.23 L47.00,-29.22 L47.92,-29.05 L48.81,-28.72 L49.67,-28.25 L50.48,-27.62 L51.25,-26.84 L51.95,-25.89 L52.78,-24.99 L53.56,-24.02 L54.25,-22.98 L54.89,-21.88 L55.47,-20.72 L55.95,-19.50 L56.36,-18.24 L56.69,-16.92 L56.94,-15.57 L57.11,-14.19 L57.20,-12.78 L57.20,-11.34 L57.14,-9.87 L57.02,-8.38 L56.81,-7.09 L56.53,-5.88 L56.17,-4.74 L55.75,-3.66 L55.25,-2.65 L54.69,-1.70 L54.03,-0.83 L53.28,-0.02 L52.45,0.70 L51.55,1.35 L50.56,1.90 L49.50,2.35 L48.38,2.71 L47.17,2.98 L46.02,2.60 L45.00,2.06 L44.11,1.38 L43.38,0.57 L42.77,-0.36 L42.30,-1.40 L41.98,-2.54 L41.80,-3.77 L41.78,-5.07 L41.92,-6.44 L42.23,-7.86 L42.73,-9.33 L43.38,-10.47 L44.14,-11.29 L45.03,-11.75 L45.98,-11.78 L46.84,-11.35 L47.50,-10.63`,
      `M59.98,2.57 L60.88,2.80 L61.78,3.19 L62.73,3.17 L63.67,2.93 L64.61,2.74 L65.56,2.75 L66.55,3.00 L67.48,2.87`,
      `M-67.39,15.24 L-65.19,16.21 L-62.92,16.89 L-60.55,17.31 L-58.11,17.52 L-55.61,17.55 L-53.07,17.42 L-50.53,17.19 L-47.99,16.88 L-45.49,16.55 L-43.02,16.24 L-40.61,16.01 L-38.25,15.92 L-35.97,16.02 L-33.70,16.39 L-31.45,15.51 L-29.17,14.92 L-26.80,14.58 L-24.38,14.44 L-21.91,14.45 L-19.39,14.57 L-16.86,14.76 L-14.32,14.98 L-11.80,15.20 L-9.31,15.39 L-6.88,15.54 L-4.50,15.61 L-2.23,15.59 L0.09,15.45 L2.39,16.49 L4.62,17.15 L6.94,17.54 L9.34,17.67 L11.81,17.60 L14.31,17.36 L16.84,17.01 L19.38,16.60 L21.89,16.19 L24.39,15.85 L26.83,15.64 L29.20,15.61 L31.50,15.84 L33.75,16.37 L36.02,15.66 L38.31,15.21 L40.67,14.98 L43.09,14.90 L45.55,14.95 L48.03,15.07 L50.56,15.25 L53.09,15.46 L55.61,15.68 L58.09,15.87 L60.55,16.03 L62.94,16.12 L65.25,16.11 L67.47,15.96`,
      `M-67.33,28.23 L-65.11,27.52 L-62.84,27.07 L-60.52,26.81 L-58.11,26.71 L-55.66,26.73 L-53.14,26.84 L-50.62,27.01 L-48.09,27.20 L-45.56,27.41 L-43.06,27.58 L-40.62,27.68 L-38.25,27.68 L-35.95,27.52 L-33.72,27.15 L-31.47,28.12 L-29.17,28.73 L-26.80,29.05 L-24.38,29.12 L-21.91,28.98 L-19.43,28.70 L-16.92,28.33 L-14.41,27.92 L-11.89,27.53 L-9.41,27.19 L-6.95,26.95 L-4.53,26.84 L-2.20,26.90 L-0.02,27.15 L2.22,26.38 L4.54,25.91 L6.91,25.68 L9.34,25.66 L11.81,25.81 L14.33,26.09 L16.84,26.46 L19.36,26.89 L21.88,27.32 L24.36,27.71 L26.81,28.00 L29.22,28.13 L31.56,28.03 L33.69,27.66 L35.81,28.45 L38.19,28.96 L40.61,29.20 L43.08,29.23 L45.56,29.09 L48.06,28.83 L50.59,28.50 L53.11,28.15 L55.61,27.80 L58.11,27.48 L60.55,27.22 L62.94,27.05 L65.25,27.00 L67.48,27.09`
    ];
    return '<g class="wave-art" transform="scale(' + k + ')" pointer-events="none">' +
      d.map(p => '<path d="' + p + '" ' + o + '/>').join('') + '</g>';
  }
  window.ART = { icon, mark, die, markGroup, villager, wave, tree, sheep, wheat, bricks, mountain, cactus, S, R3, COLORS, RES_EMOJI, RES_NAME, PIPS, hexPoints, deco, token, settlement, city, road, roadStyle, roadLine, bandit, logo };
})();
