'use strict';
// Player seat colors for Roch Island.
// Red, orange and pink are spread in hue and lightness so they stay apart
// on every tile and under common color-blindness. Houses stay plain. Roads
// keep a pattern in the owner's color: orange dashed, pink dotted, the rest solid.
const SEATS = [
  { name: 'Red', hex: '#c21828', road: 'solid' },
  { name: 'Blue', hex: '#2f6fde', road: 'solid' },
  { name: 'Orange', hex: '#ff6d00', road: 'dashed' },
  { name: 'Purple', hex: '#8a4fd8', road: 'solid' },
  { name: 'Teal', hex: '#0fb3a6', road: 'solid' },
  { name: 'Pink', hex: '#ff88f0', road: 'dotted' },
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

function roadStyle(hex) {
  const s = SEATS.find(x => x.hex.toLowerCase() === String(hex || '').toLowerCase());
  return s ? s.road : 'solid';
}

const COLORS = SEATS.map(s => s.hex);
const COLOR_NAMES = SEATS.map(s => s.name);

function browserScript() {
  return `'use strict';
window.SEAT_PALETTE = ${JSON.stringify({ SEATS, COLORS, COLOR_NAMES })};
window.SEAT_PALETTE.roadStyle = function (hex) {
  var s = window.SEAT_PALETTE.SEATS.find(function (x) { return x.hex.toLowerCase() === String(hex || '').toLowerCase(); });
  return s ? s.road : 'solid';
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

module.exports = { SEATS, COLORS, COLOR_NAMES, roadStyle, onColorText, relLum, browserScript };
