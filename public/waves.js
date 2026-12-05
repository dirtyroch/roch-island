'use strict';
// Wave motif metrics and collision-free placement in board SVG units.
// The drawing itself lives in art.js; this module only sizes and places it.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WAVE = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  const SQRT3 = Math.sqrt(3);
  const S = 100;
  const VIEWBOX = { x0: -540, y0: -500, x1: 540, y1: 500 };
  const EDGE_MARGIN = 16;
  const SAND_R = 505;          // islandOutline() default, flat-top hex
  const SAND_CLEAR = 12;
  const PORT_R = 33;
  const PORT_CLEAR = 10;
  const PIER_HALF = 3;         // stroke-width 6
  const PIER_CLEAR = 8;
  const TOKEN_R = 29 + 1.5;
  const TOKEN_CLEAR = 8;
  const BANDIT_R = 28;
  const BANDIT_CLEAR = 8;
  const BOB_X = 0.12;          // CSS waveBob: translate(12%, -10%) of fill-box
  const BOB_Y = -0.10;
  const GRID = 4;
  const EXTRA_SEP = 10;        // extra gap beyond the required 15% motif-height margin
  const PORT_SLOTS = [0, 3, 7, 10, 13, 17, 20, 23, 27];
  // Design-space path bbox of ART.wave() (before scale k and before stroke).
  const DESIGN = { minX: -67.48, maxX: 67.48, minY: -29.23, maxY: 29.23 };
  const STROKE = 4.32;
  const SCALE = (S / 100) * 1.05;

  // The 12-anchor layout shipped in 00e45f5. Whole motifs overlap in every corner.
  const LEGACY_SPOTS_00E45F5 = [
    { x: 400, y: -380, cls: '' },
    { x: 370, y: -420, cls: 'w2' },
    { x: 420, y: -300, cls: 'w3' },
    { x: -400, y: -380, cls: 'w2' },
    { x: -360, y: -420, cls: '' },
    { x: -430, y: -350, cls: 'w3' },
    { x: 400, y: 380, cls: '' },
    { x: 370, y: 420, cls: 'w3' },
    { x: 420, y: 300, cls: 'w2' },
    { x: -400, y: 380, cls: 'w3' },
    { x: -360, y: 420, cls: '' },
    { x: -430, y: 350, cls: 'w2' }
  ];

  function waveMetrics() {
    const pad = STROKE / 2;
    const minX = (DESIGN.minX - pad) * SCALE;
    const maxX = (DESIGN.maxX + pad) * SCALE;
    const minY = (DESIGN.minY - pad) * SCALE;
    const maxY = (DESIGN.maxY + pad) * SCALE;
    const width = maxX - minX;
    const height = maxY - minY;
    const bobX = BOB_X * width;
    const bobY = BOB_Y * height;
    const margin = 0.15 * height;
    return {
      minX, maxX, minY, maxY, width, height, bobX, bobY, margin,
      scale: SCALE, stroke: STROKE,
      swept: { minX, maxX: maxX + bobX, minY: minY + bobY, maxY },
      minSep: margin + EXTRA_SEP
    };
  }

  function sweptBox(x, y, m) {
    m = m || waveMetrics();
    return {
      x0: x + m.swept.minX,
      y0: y + m.swept.minY,
      x1: x + m.swept.maxX,
      y1: y + m.swept.maxY
    };
  }

  // Gap between AABBs. Negative means they overlap by that much along the thinner overlap axis.
  function boxGap(a, b) {
    const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
    const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    const intersects = ox > 0 && oy > 0;
    let sep;
    if (intersects) sep = -Math.min(ox, oy);
    else if (ox > 0) sep = Math.min(Math.abs(a.y1 - b.y0), Math.abs(b.y1 - a.y0));
    else if (oy > 0) sep = Math.min(Math.abs(a.x1 - b.x0), Math.abs(b.x1 - a.x0));
    else {
      const gx = Math.min(Math.abs(a.x1 - b.x0), Math.abs(b.x1 - a.x0));
      const gy = Math.min(Math.abs(a.y1 - b.y0), Math.abs(b.y1 - a.y0));
      sep = Math.hypot(gx, gy);
    }
    return { intersects, sep, overlapX: ox, overlapY: oy };
  }

  // Flat-top hex, radius = center to vertex (islandOutline).
  function inFlatTopHex(x, y, R) {
    const px = Math.abs(x), py = Math.abs(y);
    if (px > R + 1e-9) return false;
    if (py > R * SQRT3 / 2 + 1e-9) return false;
    return px + py / SQRT3 <= R + 1e-9;
  }

  function hexVertices(R) {
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 180 * (60 * i);
      pts.push({ x: Math.cos(a) * R, y: Math.sin(a) * R });
    }
    return pts;
  }

  function segmentsIntersect(a, b, c, d) {
    const den = (d.y - c.y) * (b.x - a.x) - (d.x - c.x) * (b.y - a.y);
    if (Math.abs(den) < 1e-12) return false;
    const ua = ((d.x - c.x) * (a.y - c.y) - (d.y - c.y) * (a.x - c.x)) / den;
    const ub = ((b.x - a.x) * (a.y - c.y) - (b.y - a.y) * (a.x - c.x)) / den;
    return ua >= 0 && ua <= 1 && ub >= 0 && ub <= 1;
  }

  function pointInAabb(p, b) {
    return p.x >= b.x0 - 1e-9 && p.x <= b.x1 + 1e-9 && p.y >= b.y0 - 1e-9 && p.y <= b.y1 + 1e-9;
  }

  function aabbHitsHex(b, R) {
    const corners = [
      { x: b.x0, y: b.y0 }, { x: b.x1, y: b.y0 },
      { x: b.x0, y: b.y1 }, { x: b.x1, y: b.y1 }
    ];
    for (const p of corners) if (inFlatTopHex(p.x, p.y, R)) return true;
    const verts = hexVertices(R);
    for (const p of verts) if (pointInAabb(p, b)) return true;
    const rectEdges = [
      [{ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y0 }],
      [{ x: b.x1, y: b.y0 }, { x: b.x1, y: b.y1 }],
      [{ x: b.x1, y: b.y1 }, { x: b.x0, y: b.y1 }],
      [{ x: b.x0, y: b.y1 }, { x: b.x0, y: b.y0 }]
    ];
    for (let i = 0; i < 6; i++) {
      const a = verts[i], c = verts[(i + 1) % 6];
      for (const [p, q] of rectEdges) if (segmentsIntersect(a, c, p, q)) return true;
    }
    return false;
  }

  // Positive = how far the box sits outside the hex (min over samples). Negative = intrusion.
  function hexClearance(b, R) {
    let min = Infinity;
    const step = 6;
    for (let x = b.x0; x <= b.x1; x += step) {
      for (let y = b.y0; y <= b.y1; y += step) {
        const ax = Math.abs(x), ay = Math.abs(y);
        const d = Math.min(R - (ax + ay / SQRT3), R * SQRT3 / 2 - ay, R - ax);
        if (-d < min) min = -d;
      }
    }
    // include corners
    for (const [x, y] of [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]]) {
      const ax = Math.abs(x), ay = Math.abs(y);
      const d = Math.min(R - (ax + ay / SQRT3), R * SQRT3 / 2 - ay, R - ax);
      if (-d < min) min = -d;
    }
    return min;
  }

  function circleClearance(b, cx, cy, r) {
    const qx = Math.max(b.x0, Math.min(cx, b.x1));
    const qy = Math.max(b.y0, Math.min(cy, b.y1));
    return Math.hypot(cx - qx, cy - qy) - r;
  }

  function segmentClearance(b, x1, y1, x2, y2, r) {
    let min = Infinity;
    const n = 16;
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t;
      const qx = Math.max(b.x0, Math.min(x, b.x1));
      const qy = Math.max(b.y0, Math.min(y, b.y1));
      const d = Math.hypot(x - qx, y - qy) - r;
      if (d < min) min = d;
    }
    return min;
  }

  function edgeClearance(b) {
    return Math.min(
      b.x0 - (VIEWBOX.x0 + EDGE_MARGIN),
      (VIEWBOX.x1 - EDGE_MARGIN) - b.x1,
      b.y0 - (VIEWBOX.y0 + EDGE_MARGIN),
      (VIEWBOX.y1 - EDGE_MARGIN) - b.y1
    );
  }

  function portGeometry(geo, ports) {
    const list = [];
    const src = resolvePorts(geo, ports);
    for (const p of src) {
      const a = geo.vertices[p.v[0]], b = geo.vertices[p.v[1]];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, len = Math.hypot(mx, my) || 1;
      list.push({
        px: (mx + mx / len * 0.62) * S,
        py: (my + my / len * 0.62) * S,
        ax: a.x * S, ay: a.y * S,
        bx: b.x * S, by: b.y * S
      });
    }
    return list;
  }

  function resolvePorts(geo, ports) {
    if (ports && ports.length) {
      return ports.map(p => ({ v: p.v.slice() }));
    }
    if (geo.coastal && geo.edges) {
      return PORT_SLOTS.map(slot => {
        const edge = geo.edges[geo.coastal[slot]];
        return { v: edge.v.slice() };
      });
    }
    throw new Error('wave placement needs ports or coastal geometry');
  }

  function portClearance(b, portList) {
    let min = Infinity;
    for (const p of portList) {
      min = Math.min(min, circleClearance(b, p.px, p.py, PORT_R));
      min = Math.min(min, segmentClearance(b, p.ax, p.ay, p.px, p.py, PIER_HALF));
      min = Math.min(min, segmentClearance(b, p.bx, p.by, p.px, p.py, PIER_HALF));
    }
    return min;
  }

  function pieceClearance(b, geo) {
    let min = Infinity;
    const hexes = geo.hexes || [];
    for (const h of hexes) {
      const tx = h.x * S, ty = h.y * S;
      min = Math.min(min, circleClearance(b, tx, ty, TOKEN_R));
      min = Math.min(min, circleClearance(b, tx, ty - 4, BANDIT_R));
      min = Math.min(min, circleClearance(b, tx, ty - 40, BANDIT_R));
    }
    return min;
  }

  function clearance(b, portList, geo) {
    return Math.min(
      edgeClearance(b),
      hexClearance(b, SAND_R) - SAND_CLEAR,
      portClearance(b, portList) - PORT_CLEAR,
      pieceClearance(b, geo) - TOKEN_CLEAR
    );
  }

  function forbiddenReasons(b, portList, geo) {
    const reasons = [];
    if (edgeClearance(b) < -1e-6) reasons.push('board-edge');
    if (aabbHitsHex(b, SAND_R + SAND_CLEAR) || hexClearance(b, SAND_R) < SAND_CLEAR - 1e-6) reasons.push('sand');
    if (portClearance(b, portList) < PORT_CLEAR - 1e-6) reasons.push('port-or-pier');
    if (pieceClearance(b, geo) < TOKEN_CLEAR - 1e-6) reasons.push('token-or-robber');
    return reasons;
  }

  function checkLayout(spots, geo, ports) {
    const m = waveMetrics();
    const portList = portGeometry(geo, ports);
    const boxes = spots.map((s, i) => Object.assign({ i, x: s.x, y: s.y, cls: s.cls || '' }, sweptBox(s.x, s.y, m)));
    const overlaps = [];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const g = boxGap(boxes[i], boxes[j]);
        if (g.intersects || g.sep < m.margin - 1e-6) {
          overlaps.push({
            a: i, b: j,
            ax: boxes[i].x, ay: boxes[i].y,
            bx: boxes[j].x, by: boxes[j].y,
            intersects: g.intersects,
            sep: g.sep,
            margin: m.margin
          });
        }
      }
    }
    const forbidden = [];
    for (const b of boxes) {
      const reasons = forbiddenReasons(b, portList, geo);
      if (reasons.length) forbidden.push({ i: b.i, x: b.x, y: b.y, reasons, box: { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 } });
    }
    return { ok: overlaps.length === 0 && forbidden.length === 0, overlaps, forbidden, metrics: m, count: spots.length };
  }

  function cornerPred(name) {
    if (name === 'TR') return (x, y) => x > 0 && y < 0;
    if (name === 'TL') return (x, y) => x < 0 && y < 0;
    if (name === 'BR') return (x, y) => x > 0 && y > 0;
    return (x, y) => x < 0 && y > 0;
  }

  function bestPair(pool, minSep, m) {
    let best = null, score = -1e9;
    for (let i = 0; i < pool.length; i++) {
      const A = pool[i];
      for (let j = i + 1; j < pool.length; j++) {
        const B = pool[j];
        const g = boxGap(A.box, B.box);
        if (g.intersects || g.sep + 1e-9 < minSep) continue;
        const inset = Math.min(A.clear, B.clear);
        const sc = inset * 1000 + Math.min(g.sep, 40) + (A.clear + B.clear) * 0.05;
        if (sc > score) {
          score = sc;
          best = [A, B];
        }
      }
    }
    return best;
  }

  function placeWaves(geo, ports) {
    const m = waveMetrics();
    const portList = portGeometry(geo, ports);
    const cands = [];
    for (let y = VIEWBOX.y0 + 20; y <= VIEWBOX.y1 - 20; y += GRID) {
      for (let x = VIEWBOX.x0 + 20; x <= VIEWBOX.x1 - 20; x += GRID) {
        const box = sweptBox(x, y, m);
        if (aabbHitsHex(box, SAND_R + SAND_CLEAR)) continue;
        const clear = clearance(box, portList, geo);
        if (clear >= -1e-6) cands.push({ x, y, box, clear });
      }
    }
    const minSep = m.minSep;
    const spots = [];
    const classes = ['', 'w2', 'w3'];
    let ci = 0;
    for (const name of ['TR', 'TL', 'BR', 'BL']) {
      const pred = cornerPred(name);
      const pool = cands.filter(c => pred(c.x, c.y));
      const pair = bestPair(pool, minSep, m);
      const picked = pair || (pool.length ? [pool.slice().sort((a, b) => b.clear - a.clear)[0]] : []);
      for (const p of picked) {
        spots.push({ x: p.x, y: p.y, cls: classes[ci++ % 3] });
      }
    }
    return spots;
  }

  return {
    S, SQRT3, VIEWBOX, EDGE_MARGIN, SAND_R, SAND_CLEAR, PORT_R, PORT_CLEAR,
    PIER_HALF, PIER_CLEAR, TOKEN_R, TOKEN_CLEAR, BANDIT_R, BANDIT_CLEAR,
    BOB_X, BOB_Y, PORT_SLOTS, LEGACY_SPOTS_00E45F5,
    waveMetrics, sweptBox, boxGap, inFlatTopHex, aabbHitsHex,
    checkLayout, placeWaves, portGeometry
  };
}));
