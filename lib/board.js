'use strict';
// Static board geometry for a 19-hex island (radius 2), pointy-top hexes.
// Everything here is deterministic; randomized parts (terrain, numbers, ports) live in engine.js.

const SQRT3 = Math.sqrt(3);

function buildGeometry() {
  const hexes = [];
  for (let r = -2; r <= 2; r++) {
    for (let q = -2; q <= 2; q++) {
      if (Math.abs(q + r) > 2) continue;
      hexes.push({ q, r, x: SQRT3 * (q + r / 2), y: 1.5 * r });
    }
  }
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

const GEO = buildGeometry();
module.exports = { GEO, SQRT3 };
