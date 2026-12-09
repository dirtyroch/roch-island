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
  const PORT_SLOTS_BIG = [0, 3, 7, 10, 14, 17, 21, 24, 28, 31, 35];
  // The sand is a flat-top hexagon: |y| <= yt and |x| + |y|/sqrt3 <= xv. The classic island is a
  // regular one (radius 505). The big 5-6 player island (rows 3-4-5-6-5-4-3) keeps the same top
  // edge and the same margins around the outer tiles, so it is 87 units wider each side and
  // 150 taller each side. fit/pan mirror app.js fitBoard() and clampVB() for each island.
  const LAYOUTS = {
    classic: {
      name: 'classic', sand: 505,
      fit: { x: -540, y: -500, w: 1080, h: 1000 }, pan: { x0: -600, x1: 600, y0: -560, y1: 560 }, slots: PORT_SLOTS, near: 700,
    },
    big: {
      name: 'big', sand: { xv: 505 + 50 * SQRT3, yt: 505 * SQRT3 / 2 + 150 },
      fit: { x: -630, y: -650, w: 1260, h: 1300 }, pan: { x0: -690, x1: 690, y0: -710, y1: 710 }, slots: PORT_SLOTS_BIG, near: 880,
    },
    // Island Hopper frames (hexagons of radius 3 and 4): same margins as classic, scaled by frame size
    isles: {
      name: 'isles', sand: { xv: 707, yt: 612 },
      fit: { x: -756, y: -700, w: 1512, h: 1400 }, pan: { x0: -840, x1: 840, y0: -784, y1: 784 }, slots: [], near: 980,
    },
    isles6: {
      name: 'isles6', sand: { xv: 909, yt: 787 },
      fit: { x: -972, y: -900, w: 1944, h: 1800 }, pan: { x0: -1080, x1: 1080, y0: -1008, y1: 1008 }, slots: [], near: 1260,
    },
  };
  function layoutOf(g) {
    if (!g) return LAYOUTS.classic;
    if (typeof g === 'string') return LAYOUTS[g] || LAYOUTS.classic;
    if (g.sand && g.fit) return g;
    if (g.layout && LAYOUTS[g.layout]) return LAYOUTS[g.layout];
    return g.hexes && g.hexes.length > 19 ? LAYOUTS.big : LAYOUTS.classic;
  }
  // A number R means the regular classic-style hexagon of radius R; an object is used as is.
  function sandOf(R) { return typeof R === 'number' ? { xv: R, yt: R * SQRT3 / 2 } : R; }
  // Grow the sand outward by c, the same way SAND_R + c grows the regular one.
  function grow(R, c) { if (typeof R === 'number') return R + c; return { xv: R.xv + c, yt: R.yt + c * SQRT3 / 2 }; }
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

  // Flat-top hex (islandOutline). R is a radius (classic) or a sand shape { xv, yt }.
  function inFlatTopHex(x, y, R) {
    const z = sandOf(R);
    const px = Math.abs(x), py = Math.abs(y);
    if (px > z.xv + 1e-9) return false;
    if (py > z.yt + 1e-9) return false;
    return px + py / SQRT3 <= z.xv + 1e-9;
  }

  function hexVertices(R) {
    if (typeof R === 'number') {
      const pts = [];
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 180 * (60 * i);
        pts.push({ x: Math.cos(a) * R, y: Math.sin(a) * R });
      }
      return pts;
    }
    const xt = R.xv - R.yt / SQRT3;
    return [{ x: R.xv, y: 0 }, { x: xt, y: R.yt }, { x: -xt, y: R.yt }, { x: -R.xv, y: 0 }, { x: -xt, y: -R.yt }, { x: xt, y: -R.yt }];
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
  function hexClearance(b, R0) {
    const z = sandOf(R0), R = z.xv, YT = z.yt;
    let min = Infinity;
    const step = 6;
    for (let x = b.x0; x <= b.x1; x += step) {
      for (let y = b.y0; y <= b.y1; y += step) {
        const ax = Math.abs(x), ay = Math.abs(y);
        const d = Math.min(R - (ax + ay / SQRT3), YT - ay, R - ax);
        if (-d < min) min = -d;
      }
    }
    // include corners
    for (const [x, y] of [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]]) {
      const ax = Math.abs(x), ay = Math.abs(y);
      const d = Math.min(R - (ax + ay / SQRT3), YT - ay, R - ax);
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

  function edgeClearance(b, lay) {
    const f = (lay || LAYOUTS.classic).fit;
    const V = { x0: f.x, y0: f.y, x1: f.x + f.w, y1: f.y + f.h };
    return Math.min(
      b.x0 - (V.x0 + EDGE_MARGIN),
      (V.x1 - EDGE_MARGIN) - b.x1,
      b.y0 - (V.y0 + EDGE_MARGIN),
      (V.y1 - EDGE_MARGIN) - b.y1
    );
  }

  function portGeometry(geo, ports) {
    const list = [];
    const src = resolvePorts(geo, ports);
    for (const p of src) {
      const a = geo.vertices[p.v[0]], b = geo.vertices[p.v[1]];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, len = Math.hypot(mx, my) || 1;
      list.push({
        px: (mx + (p.out ? p.out[0] : mx / len) * 0.62) * S,
        py: (my + (p.out ? p.out[1] : my / len) * 0.62) * S,
        ax: a.x * S, ay: a.y * S,
        bx: b.x * S, by: b.y * S
      });
    }
    return list;
  }

  function resolvePorts(geo, ports) {
    if (ports && ports.length) {
      return ports.map(p => (p.out ? { v: p.v.slice(), out: p.out } : { v: p.v.slice() }));
    }
    if (geo.coastal && geo.edges) {
      return layoutOf(geo).slots.map(slot => {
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
    const lay = layoutOf(geo);
    return Math.min(
      edgeClearance(b, lay),
      hexClearance(b, lay.sand) - SAND_CLEAR,
      portClearance(b, portList) - PORT_CLEAR,
      pieceClearance(b, geo) - TOKEN_CLEAR
    );
  }

  function forbiddenReasons(b, portList, geo) {
    const reasons = [], lay = layoutOf(geo);
    if (edgeClearance(b, lay) < -1e-6) reasons.push('board-edge');
    if (aabbHitsHex(b, grow(lay.sand, SAND_CLEAR)) || hexClearance(b, lay.sand) < SAND_CLEAR - 1e-6) reasons.push('sand');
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
    const lay = layoutOf(geo), f = lay.fit;
    const cands = [];
    for (let y = f.y + 20; y <= f.y + f.h - 20; y += GRID) {
      for (let x = f.x + 20; x <= f.x + f.w - 20; x += GRID) {
        const box = sweptBox(x, y, m);
        if (aabbHitsHex(box, grow(lay.sand, SAND_CLEAR))) continue;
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


  // ---------------------------------------------------------------------------
  // Whole-ocean fill. The sea is one flat color that matches the page, and
  // waves are scattered over every part of the ocean the player can pan or zoom
  // to. Blue-noise by random sequential placement, then a shuffled fill pass so
  // no big hole is left. Deterministic (fixed seed) so every phone gets the
  // same ocean, and nothing moves while the waves bob.
  // ---------------------------------------------------------------------------
  const FIT = { w: 1080, h: 1000 };   // app.js fitBoard()
  const ZOOM_MIN_DIV = 4, ZOOM_MAX_MUL = 1.3; // zoomAt()
  const PAN = { x0: -600, x1: 600, y0: -560, y1: 560 }; // clampVB()
  const OCEAN_GAP = 30;        // clear water between any two wave boxes (min is 15% of height)
  const OCEAN_SAND_CLEAR = 22;
  const OCEAN_PORT_CLEAR = 18;
  const OCEAN_SEED = 20261205;
  const OCEAN_MAX_HALF = { x: 3200, y: 3200 };
  const MAX_EMPTY_R = 125;       // largest empty circle of open water allowed, in board units (a wave is 146 wide)

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // Every world rect the board view can show for a board-wrap of rw x rh pixels:
  // the union over zoom levels of (pan range + half the visible window).
  function reachableBounds(rw, rh, layout) {
    const lay = layoutOf(layout), FIT = lay.fit, PAN = lay.pan;
    let hx = 0, hy = 0;
    const wMin = FIT.w / ZOOM_MIN_DIV, wMax = FIT.w * ZOOM_MAX_MUL;
    for (let i = 0; i <= 16; i++) {
      const w = wMin + (wMax - wMin) * i / 16, h = w * FIT.h / FIT.w;
      const k = Math.max(w / rw, h / rh);
      const visW = rw * k, visH = rh * k;
      // viewBox x in [PAN.x0 - 0.7w, PAN.x1 - 0.3w]; the view is centered on it.
      const cx = Math.max(Math.abs(PAN.x0 - 0.7 * w + w / 2), Math.abs(PAN.x1 - 0.3 * w + w / 2));
      const cy = Math.max(Math.abs(PAN.y0 - 0.7 * h + h / 2), Math.abs(PAN.y1 - 0.3 * h + h / 2));
      hx = Math.max(hx, cx + visW / 2);
      hy = Math.max(hy, cy + visH / 2);
    }
    hx = Math.min(hx + 60, OCEAN_MAX_HALF.x);
    hy = Math.min(hy + 60, OCEAN_MAX_HALF.y);
    return { x0: -hx, x1: hx, y0: -hy, y1: hy };
  }

  function oceanForbidden(b, portList, geo) {
    // Waves, with bob, stay off the sand, ports, piers, tokens and robber.
    // The board edge no longer matters: the ocean has none.
    const lay = layoutOf(geo), N = lay.near;
    if (b.x0 > N || b.x1 < -N || b.y0 > N || b.y1 < -N) return false;
    if (aabbHitsHex(b, grow(lay.sand, OCEAN_SAND_CLEAR))) return true;
    if (hexClearance(b, lay.sand) < OCEAN_SAND_CLEAR - 1e-6) return true;
    if (portClearance(b, portList) < OCEAN_PORT_CLEAR - 1e-6) return true;
    if (pieceClearance(b, geo) < TOKEN_CLEAR - 1e-6) return true;
    return false;
  }

  function placeOcean(geo, ports, bounds, opts) {
    opts = opts || {};
    const m = waveMetrics();
    const gap = Math.max(opts.gap || OCEAN_GAP, m.minSep);
    const rnd = mulberry32(opts.seed || OCEAN_SEED);
    const portList = portGeometry(geo, ports);
    const B = bounds || reachableBounds(400, 600, geo);
    const cell = 120;
    const hash = new Map();
    const key = (i, j) => i + ',' + j;
    const placed = [];
    const hw = m.swept.maxX - m.swept.minX, hh = m.swept.maxY - m.swept.minY;
    function fits(x, y) {
      const b = sweptBox(x, y, m);
      // inflate by the gap: a neighbor may not intrude on the inflated box
      const gx0 = b.x0 - gap, gx1 = b.x1 + gap, gy0 = b.y0 - gap, gy1 = b.y1 + gap;
      const i0 = Math.floor(gx0 / cell), i1 = Math.floor(gx1 / cell);
      const j0 = Math.floor(gy0 / cell), j1 = Math.floor(gy1 / cell);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const list = hash.get(key(i, j));
        if (!list) continue;
        for (const q of list) {
          if (q.x1 > gx0 && q.x0 < gx1 && q.y1 > gy0 && q.y0 < gy1) return null;
        }
      }
      if (oceanForbidden(b, portList, geo)) return null;
      return b;
    }
    function add(x, y, b) {
      const spot = { x, y, cls: ['', 'w2', 'w3'][Math.floor(rnd() * 3)], x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 };
      placed.push(spot);
      const i0 = Math.floor(b.x0 / cell), i1 = Math.floor(b.x1 / cell);
      const j0 = Math.floor(b.y0 / cell), j1 = Math.floor(b.y1 / cell);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const k = key(i, j);
        if (!hash.has(k)) hash.set(k, []);
        hash.get(k).push(spot);
      }
    }
    const xMin = B.x0 - m.swept.minX, xMax = B.x1 - m.swept.maxX;
    const yMin = B.y0 - m.swept.minY, yMax = B.y1 - m.swept.maxY;
    // 1) random darts: organic, blue-noise-like scatter
    const area = (xMax - xMin) * (yMax - yMin);
    const darts = Math.round(area / ((hw + gap) * (hh + gap)) * 4);
    for (let n = 0; n < darts; n++) {
      const x = xMin + rnd() * (xMax - xMin), y = yMin + rnd() * (yMax - yMin);
      const b = fits(x, y);
      if (b) add(x, y, b);
    }
    // 2) fill pass: shuffled fine grid so any remaining hole that can hold a wave gets one
    const step = 10;
    const cells = [];
    for (let y = yMin; y <= yMax; y += step) for (let x = xMin; x <= xMax; x += step) cells.push([x, y]);
    for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = cells[i]; cells[i] = cells[j]; cells[j] = t; }
    for (const [x0, y0] of cells) {
      const x = x0 + (rnd() - 0.5) * step, y = y0 + (rnd() - 0.5) * step;
      const b = fits(x, y);
      if (b) add(x, y, b);
    }
    // stable order: top-to-bottom, so the DOM reads naturally and diffs are clean
    placed.sort((a, b) => a.y - b.y || a.x - b.x);
    return placed.map(p => ({ x: round1(p.x), y: round1(p.y), cls: p.cls }));
  }
  function round1(n) { return Math.round(n * 10) / 10; }

  function distPointBox(px, py, b) {
    const dx = Math.max(b.x0 - px, 0, px - b.x1), dy = Math.max(b.y0 - py, 0, py - b.y1);
    return Math.hypot(dx, dy);
  }
  function distPointSeg(px, py, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay, L = vx * vx + vy * vy || 1;
    let t = ((px - ax) * vx + (py - ay) * vy) / L; t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
  }

  // Largest empty circle of open water in `rect` (world units): its center is
  // water, and it touches a wave box, the sand, or a port at its edge.
  // `boxes` are world AABBs (with stroke and bob); `portList` is portGeometry()
  // (or any [{px, py}]). Returns { r, x, y }.
  function largestEmptyWater(boxes, rect, portList, step, layout) {
    step = step || 16;
    const lay = layoutOf(layout), SAND = lay.sand, N = lay.near;
    const hv = hexVertices(SAND);
    const inRect = boxes.filter(b => b.x1 > rect.x0 - 400 && b.x0 < rect.x1 + 400 && b.y1 > rect.y0 - 400 && b.y0 < rect.y1 + 400);
    let best = { r: 0, x: 0, y: 0 };
    for (let y = rect.y0; y <= rect.y1; y += step) {
      for (let x = rect.x0; x <= rect.x1; x += step) {
        if (inFlatTopHex(x, y, SAND)) continue;
        let r = Infinity, dead = false;
        for (const p of portList) {
          const d = Math.hypot(x - p.px, y - p.py) - PORT_R;
          if (d <= 0) { dead = true; break; }
          if (d < r) r = d;
        }
        if (dead) continue;
        if (Math.abs(x) < N && Math.abs(y) < N) {
          for (let i = 0; i < 6; i++) {
            const a = hv[i], c = hv[(i + 1) % 6];
            const d = distPointSeg(x, y, a.x, a.y, c.x, c.y);
            if (d < r) r = d;
          }
        }
        for (const b of inRect) {
          const d = distPointBox(x, y, b);
          if (d < r) { r = d; if (r <= best.r) break; }
        }
        if (r > best.r && r < Infinity) best = { r, x, y };
      }
    }
    return best;
  }

  return {
    S, SQRT3, VIEWBOX, EDGE_MARGIN, SAND_R, SAND_CLEAR, PORT_R, PORT_CLEAR,
    PIER_HALF, PIER_CLEAR, TOKEN_R, TOKEN_CLEAR, BANDIT_R, BANDIT_CLEAR,
    BOB_X, BOB_Y, PORT_SLOTS, PORT_SLOTS_BIG, LEGACY_SPOTS_00E45F5, LAYOUTS, layoutOf, sandOf, grow, hexVertices,
    waveMetrics, sweptBox, boxGap, inFlatTopHex, aabbHitsHex,
    checkLayout, placeWaves, portGeometry,
    reachableBounds, placeOcean, largestEmptyWater, OCEAN_GAP, MAX_EMPTY_R, FIT, PAN
  };
}));
