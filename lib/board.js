'use strict';
// Static board geometry, pointy-top hexes. Two islands:
//  classic: 19 hexes (rows 3-4-5-4-3) for 3-4 players
//  big:     30 hexes (rows 3-4-5-6-5-4-3) for 5-6 players, the official 5-6 extension shape
// Everything here is deterministic; randomized parts (terrain, numbers, ports) live in engine.js.

const SQRT3 = Math.sqrt(3);

// rows: hexes per row, top to bottom. Each row is centered on x = 0.
function hexCenters(rows) {
  const out = [], mid = (rows.length - 1) / 2;
  rows.forEach((n, i) => {
    const r = i - mid;
    for (let k = 0; k < n; k++) out.push({ q: k, r, x: SQRT3 * (k - (n - 1) / 2), y: 1.5 * r });
  });
  return out;
}
function buildGeometry(rows) {
  const hexes = hexCenters(rows || [3, 4, 5, 4, 3]);
  const vertices = []; // {x,y,hexes:[],edges:[],adj:[]}
  const vKey = new Map();
  const edges = []; // {v:[a,b],hexes:[]}
  const eKey = new Map();
  const key = (x, y) => Math.round(x * 1000) + ',' + Math.round(y * 1000);

  hexes.forEach((h, hi) => {
    h.vertices = [];
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI / 180) * (60 * i - 30);
      const x = h.x + Math.cos(ang), y = h.y + Math.sin(ang);
      const k = key(x, y);
      let vi = vKey.get(k);
      if (vi === undefined) {
        vi = vertices.length;
        vertices.push({ x, y, hexes: [], edges: [], adj: [] });
        vKey.set(k, vi);
      }
      vertices[vi].hexes.push(hi);
      h.vertices.push(vi);
    }
    h.edges = [];
    for (let i = 0; i < 6; i++) {
      const a = h.vertices[i], b = h.vertices[(i + 1) % 6];
      const k = Math.min(a, b) + '-' + Math.max(a, b);
      let ei = eKey.get(k);
      if (ei === undefined) {
        ei = edges.length;
        edges.push({ v: [a, b], hexes: [] });
        eKey.set(k, ei);
        vertices[a].edges.push(ei);
        vertices[b].edges.push(ei);
        vertices[a].adj.push(b);
        vertices[b].adj.push(a);
      }
      edges[ei].hexes.push(hi);
      h.edges.push(ei);
    }
  });

  // hex neighbours (share an edge)
  hexes.forEach((h, hi) => {
    h.adj = [];
    for (const ei of h.edges) for (const o of edges[ei].hexes) if (o !== hi && !h.adj.includes(o)) h.adj.push(o);
  });

  // Coastal edges ordered clockwise around the island, for port placement.
  const coastal = edges.map((e, i) => ({ e, i })).filter(o => o.e.hexes.length === 1).map(o => {
    const a = vertices[o.e.v[0]], b = vertices[o.e.v[1]];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    return { i: o.i, ang: Math.atan2(my, mx), mx, my };
  }).sort((p, q) => p.ang - q.ang);

  return { hexes, vertices, edges, coastal: coastal.map(c => c.i) };
}

const GEO = buildGeometry([3, 4, 5, 4, 3]);
const GEO6 = buildGeometry([3, 4, 5, 6, 5, 4, 3]);
GEO.layout = 'classic'; GEO6.layout = 'big';

// Island Hopper frames: a hexagon of sea with a home island (M) and small outer islands (a-e).
// '.' is sea. Rows are centered like the other layouts. Outer islands never touch the home island,
// so reaching them takes ships.
const ISLE_MAPS = {
  isles: [
    'MM.a',
    'MMM.a',
    'MMMM..',
    'MMMM.bb',
    'MMM..b',
    '.....',
    'cc.d',
  ],
  isles6: [
    '.aa..',
    '....bb',
    'MMMM..b',
    'MMMMM...',
    'MMMMMM.cc',
    'MMMMM..c',
    'MMMM...',
    '....dd',
    'ee.d.',
  ],
};
function islesGeometry(name) {
  const rows = ISLE_MAPS[name];
  const geo = buildGeometry(rows.map(r => r.length));
  const flat = rows.join('');
  geo.layout = name;
  geo.land = flat.split('').map(c => c !== '.');
  // island id per hex: 0 = home island, 1.. = outer islands, -1 = sea
  const ids = { M: 0, a: 1, b: 2, c: 3, d: 4, e: 5 };
  geo.island = flat.split('').map(c => (c === '.' ? -1 : ids[c]));
  geo.islands = Math.max(...geo.island) + 1;
  return geo;
}
const ISLES = islesGeometry('isles');
const ISLES6 = islesGeometry('isles6');
const LAYOUTS = { classic: GEO, big: GEO6, isles: ISLES, isles6: ISLES6 };
const geoOf = (layout) => LAYOUTS[layout] || GEO;
module.exports = { GEO, GEO6, ISLES, ISLES6, ISLE_MAPS, LAYOUTS, geoOf, SQRT3 };
