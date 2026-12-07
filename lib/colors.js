'use strict';
// Player seat colors for Roch Island.
// Red, orange and pink are spread in hue and lightness so they stay apart
// on every tile and under common color-blindness. Orange and pink also get
// a secondary mark on pieces (a cream stripe / two cream dots) so they stay
// readable if hues collapse.
const SEATS = [
  { name: 'Red', hex: '#c21828', mark: 'plain' },
  { name: 'Blue', hex: '#2f6fde', mark: 'plain' },
  { name: 'Orange', hex: '#ff6d00', mark: 'stripe' },
  { name: 'Purple', hex: '#8a4fd8', mark: 'plain' },
  { name: 'Teal', hex: '#0fb3a6', mark: 'plain' },
  { name: 'Pink', hex: '#ff88f0', mark: 'dots' },
];

function relLum(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  return 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

function onColorText(hex) {
  // Light fills (orange, teal, pink) get dark ink; darker fills get cream.
  return relLum(hex) > 0.30 ? '#22303a' : '#fff8ec';
}

function markFor(hex) {
  const s = SEATS.find(x => x.hex.toLowerCase() === String(hex || '').toLowerCase());
  return s ? s.mark : 'plain';
}

const COLORS = SEATS.map(s => s.hex);
const COLOR_NAMES = SEATS.map(s => s.name);

function browserScript() {
  return `'use strict';
window.SEAT_PALETTE = ${JSON.stringify({ SEATS, COLORS, COLOR_NAMES })};
window.SEAT_PALETTE.markFor = function (hex) {
  var s = window.SEAT_PALETTE.SEATS.find(function (x) { return x.hex.toLowerCase() === String(hex || '').toLowerCase(); });
  return s ? s.mark : 'plain';
};
window.SEAT_PALETTE.onColorText = function (hex) {
  var m = /^#([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#fff8ec';
  var n = parseInt(m[1], 16);
  var lin = function (c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  var y = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return y > 0.30 ? '#22303a' : '#fff8ec';
};
`;
}

module.exports = { SEATS, COLORS, COLOR_NAMES, markFor, onColorText, relLum, browserScript };
