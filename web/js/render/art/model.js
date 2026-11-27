// The atlas model: everything the atlas art derives once from world.json (contract v3) and keeps for every render.
// The hex is the truth (docs/design/NOTES.md §15): every coast, lake shore, water tint, wash and border is derived
// from the cells' classes (`owner`, `water`). The survey vectors `outline`, `waters` and `provinces` stay in the data
// but are not drawn. The paths are Path2D in map km (geom.js transforms them into each view):
//  * land / water: the land/water boundary of the hex grid, chained into closed loops and drawn as the quadratic
//    B-spline through the edge midpoints. That is usaciv's smoothed shore (render/art/water.js at ac47777: Chaikin
//    corner cutting through the hex-edge midpoints), taken to its limit: a hex zigzag becomes a calm curve that stays
//    within ~0.3 R of the hex edges. The grid is padded with clamped classes, so Belgium, Germany and the sea carry
//    on beyond the frame;
//  * areas: each province, the Netherlands and each water class: its hexes plus the wedges (cell centre to edge) of
//    the neighbouring cells of the other kind that the smoothed coast hands over to it (usaciv's corner lobes);
//  * the quiet waters (tidal waters, the delta lakes and ponds of up to three hexes), where only the two water-lines
//    nearest the shore are kept;
//  * borders along hex edges (provinces, the national border), chained into polylines;
//  * rivers generalised to the hex scale, two schematic dams and the label anchors.
import { makeGeo } from "./geo.js";
import { makeGrid } from "../../hex.js";

const MODELS = new WeakMap();
/** The atlas model of a prepared world (cached). */
export function atlasModel(w) {
  let m = MODELS.get(w);
  if (!m) {
    const t0 = performance.now();
    m = build(w);
    m.ms = performance.now() - t0;
    MODELS.set(w, m);
  }
  return m;
}

// world.json `water` classes
export const W_SEA = 1, W_COAST = 2, W_LAKE = 3, W_TIDAL = 4;
// What a stretch of coast has on its land side: a province index (>= 0), foreign land, or the far edge of the
// padding (not a shore, never drawn).
export const A_FOREIGN = -2, A_VIRTUAL = -9;
const PAD = 40; // cells of clamped padding around the grid for the land/water loops (~180 km each side)
export const RIVER_TOL = 1.4; // km: Douglas-Peucker tolerance of the rivers (about half a hex radius), then Chaikin x2
const DELTA_LAT = 51.98; // lakes south of this are delta lakes (Grevelingen, Veerse Meer, Volkerak-Zoommeer): quiet
const POND_MAX = 3; // enclosed waters of up to this many hexes are quiet too

export function bboxOf(r) {
  let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
  for (let i = 0; i < r.length; i += 2) {
    if (r[i] < a) a = r[i];
    if (r[i] > c) c = r[i];
    if (r[i + 1] < b) b = r[i + 1];
    if (r[i + 1] > d) d = r[i + 1];
  }
  return [a, b, c, d];
}

// --- hex boundaries -------------------------------------------------------------------------------------------------

/**
 * The boundary of the cells for which inside(i) holds, chained into closed loops of edge midpoints (km, shifted by
 * ox, oy), with one attribute per midpoint: attr(i, d, j) of the inside cell i whose edge d it is (j = the cell
 * outside, -1 beyond the grid). At every hex corner 0 or 2 boundary edges meet, so the chaining is unambiguous.
 */
function boundaryLoops(grid, inside, attr, ox = 0, oy = 0) {
  const K = grid.corners, ax = [], ay = [], bx = [], by = [], at = [];
  const key = (x, y) => Math.round(x * 64) * 131072 + Math.round(y * 64);
  const next = new Map();
  for (let i = 0; i < grid.size; i++) {
    if (!inside(i)) continue;
    const x = grid.cx(i), y = grid.cy(i);
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbour(i, d);
      if (j >= 0 && inside(j)) continue;
      const a = K[d], b = K[(d + 1) % 6];
      next.set(key(x + a[0], y + a[1]), ax.length);
      ax.push(x + a[0]); ay.push(y + a[1]); bx.push(x + b[0]); by.push(y + b[1]); at.push(attr(i, d, j));
    }
  }
  const used = new Uint8Array(ax.length), loops = [];
  for (let e0 = 0; e0 < ax.length; e0++) {
    if (used[e0]) continue;
    const es = [];
    for (let e = e0; e !== undefined && !used[e]; e = next.get(key(bx[e], by[e]))) { used[e] = 1; es.push(e); }
    const n = es.length, p = new Float64Array(2 * n), a = new Int16Array(n);
    es.forEach((e, k) => {
      p[2 * k] = (ax[e] + bx[e]) / 2 + ox;
      p[2 * k + 1] = (ay[e] + by[e]) / 2 + oy;
      a[k] = at[e];
    });
    taubin(p, n, SMOOTH_ITERS);
    loops.push({ p, a, n });
  }
  return loops;
}

// Taubin smoothing of a closed polygon (a shrink pass, then an inflate pass, per iteration): irons the one-hex steps
// of the midpoint polygon into organic curves without shrinking the islands the way plain averaging would.
const SMOOTH_ITERS = 4;
function taubin(p, n, iters) {
  if (n < 5) return;
  const q = new Float64Array(p.length);
  for (let it = 0; it < 2 * iters; it++) {
    const f = it % 2 ? -0.53 : 0.5;
    for (let k = 0; k < n; k++) {
      const a = (k + n - 1) % n, b = (k + 1) % n;
      q[2 * k] = p[2 * k] + f * ((p[2 * a] + p[2 * b]) / 2 - p[2 * k]);
      q[2 * k + 1] = p[2 * k + 1] + f * ((p[2 * a + 1] + p[2 * b + 1]) / 2 - p[2 * k + 1]);
    }
    p.set(q);
  }
}

// Segment k of a loop runs from mid(p[k], p[k+1]) through control point p[k+1] to mid(p[k+1], p[k+2]); its attribute
// is that of p[k+1] (the hex edge it rounds).
const segAttr = (L, k) => L.a[(k + 1) % L.n];
function splineRun(P, L, k0, count) {
  const p = L.p, n = L.n, X = (k) => p[2 * (((k % n) + n) % n)], Y = (k) => p[2 * (((k % n) + n) % n) + 1];
  P.moveTo((X(k0) + X(k0 + 1)) / 2, (Y(k0) + Y(k0 + 1)) / 2);
  for (let k = k0; k < k0 + count; k++) P.quadraticCurveTo(X(k + 1), Y(k + 1), (X(k + 1) + X(k + 2)) / 2, (Y(k + 1) + Y(k + 2)) / 2);
}
/** The closed smoothed loop (the quadratic B-spline through the edge midpoints). */
function splineLoop(P, L) {
  splineRun(P, L, 0, L.n);
  P.closePath();
}
/** Runs of consecutive segments whose attribute passes pred: [[k0, count]] (count === n: the whole loop). */
function runsOf(L, pred) {
  const n = L.n, ok = (k) => pred(segAttr(L, k));
  let s = -1;
  for (let k = 0; k < n; k++) if (ok(k) && !ok(k - 1 + (k ? 0 : n))) { s = k; break; }
  if (s < 0) return ok(0) ? [[0, n]] : [];
  const out = [];
  for (let k = s, seen = 0; seen < n;) {
    if (!ok(k % n)) { k++; seen++; continue; }
    let c = 0;
    while (c < n && ok((k + c) % n)) c++;
    out.push([k % n, c]);
    k += c;
    seen += c;
  }
  return out;
}

// Hex-edge segments [[ax, ay, bx, by]] chained into polylines (Path2D) through shared corners; also their length.
function chainEdges(segs) {
  const key = (x, y) => `${Math.round(x * 64)},${Math.round(y * 64)}`;
  const at = new Map();
  segs.forEach((s, k) => {
    for (const e of [0, 2]) {
      const q = key(s[e], s[e + 1]);
      if (!at.has(q)) at.set(q, []);
      at.get(q).push(k);
    }
  });
  const used = new Uint8Array(segs.length), P = new Path2D();
  let len = 0;
  const walk = (x, y, out) => {
    for (;;) {
      const k = (at.get(key(x, y)) || []).find((q) => !used[q]);
      if (k === undefined) return;
      used[k] = 1;
      const s = segs[k], fwd = key(s[0], s[1]) === key(x, y);
      x = fwd ? s[2] : s[0];
      y = fwd ? s[3] : s[1];
      out.push(x, y);
    }
  };
  for (let k0 = 0; k0 < segs.length; k0++) {
    if (used[k0]) continue;
    used[k0] = 1;
    const s = segs[k0], head = [], tail = [];
    walk(s[2], s[3], tail);
    walk(s[0], s[1], head);
    const pts = [];
    for (let i = head.length - 2; i >= 0; i -= 2) pts.push(head[i], head[i + 1]);
    pts.push(s[0], s[1], s[2], s[3], ...tail);
    P.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) { P.lineTo(pts[i], pts[i + 1]); len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]); }
  }
  return { path: P, len };
}

function hexGeometry(w, geo, mark = () => {}) {
  const W = w.raw, grid = w.grid, owner = W.owner, water = w.water, K = grid.corners;
  const { cols, rows } = grid, n = grid.size;

  // land / water, on a padded grid whose extra cells copy the class of the nearest real cell
  const PG = makeGrid({ radius: grid.R, cols: cols + 2 * PAD, rows: rows + 2 * PAD });
  const real = (ip) => {
    const r = ((ip / PG.cols) | 0) - PAD, c = (ip % PG.cols) - PAD;
    return r >= 0 && c >= 0 && r < rows && c < cols ? r * cols + c : -1;
  };
  const clampCell = (ip) => {
    const r = Math.min(rows - 1, Math.max(0, ((ip / PG.cols) | 0) - PAD)), c = Math.min(cols - 1, Math.max(0, (ip % PG.cols) - PAD));
    return r * cols + c;
  };
  const isLand = (i) => owner[i] !== -1;
  const landP = new Uint8Array(PG.size);
  for (let ip = 0; ip < PG.size; ip++) landP[ip] = isLand(clampCell(ip)) ? 1 : 0;
  const ox = -PAD * grid.W, oy = -PAD * grid.H;
  const coastLoops = boundaryLoops(PG, (ip) => landP[ip] === 1, (ip, d, jp) => {
    if (jp < 0) return A_VIRTUAL;
    const i = real(ip);
    return i >= 0 ? Math.max(-2, owner[i]) : A_FOREIGN;
  }, ox, oy);
  mark("hex:loops");
  const land = new Path2D();
  for (const L of coastLoops) splineLoop(land, L);
  const x0 = ox - 50, y0 = oy - 50, x1 = (cols + PAD) * grid.W + 50, y1 = (rows + PAD) * grid.H + 50;
  const sea = new Path2D(); // everything outside the smoothed land (even-odd)
  sea.rect(x0, y0, x1 - x0, y1 - y0);
  sea.addPath(land);

  // coast strokes: everything real, the Dutch coast, the foreign coast, and per province (one segment longer at
  // both ends, so the wash band reaches the hex-edge border it meets)
  const nProv = W.states.length;
  const coast = new Path2D(), coastNL = new Path2D(), coastForeign = new Path2D();
  const provCoast = Array.from({ length: nProv }, () => new Path2D()), provCoastLen = new Float64Array(nProv);
  const runLen = (L, k0, c) => {
    let s = 0;
    for (let k = k0; k < k0 + c; k++) {
      const a = ((k % L.n) + L.n) % L.n, b = (a + 1) % L.n;
      s += Math.hypot(L.p[2 * b] - L.p[2 * a], L.p[2 * b + 1] - L.p[2 * a + 1]);
    }
    return s;
  };
  for (const L of coastLoops) {
    for (const [k0, c] of runsOf(L, (a) => a !== A_VIRTUAL)) splineRun(coast, L, k0, c);
    for (const [k0, c] of runsOf(L, (a) => a >= 0)) splineRun(coastNL, L, k0, c);
    for (const [k0, c] of runsOf(L, (a) => a === A_FOREIGN)) splineRun(coastForeign, L, k0, c);
    for (let p = 0; p < nProv; p++) {
      for (const [k0, c] of runsOf(L, (a) => a === p)) {
        if (c === L.n) splineLoop(provCoast[p], L);
        else splineRun(provCoast[p], L, k0 - 1, c + 2);
        provCoastLen[p] += runLen(L, k0, c);
      }
    }
  }

  mark("hex:coast");
  // areas: hexes plus the wedges the smoothed coast hands over
  const hexP = (P, i) => {
    const x = grid.cx(i), y = grid.cy(i);
    P.moveTo(x + K[0][0], y + K[0][1]);
    for (let k = 1; k < 6; k++) P.lineTo(x + K[k][0], y + K[k][1]);
    P.closePath();
  };
  const wedgeP = (P, i, d) => {
    const x = grid.cx(i), y = grid.cy(i), a = K[d], b = K[(d + 1) % 6];
    P.moveTo(x, y);
    P.lineTo(x + a[0], y + a[1]);
    P.lineTo(x + b[0], y + b[1]);
    P.closePath();
  };
  const prov = Array.from({ length: nProv }, () => new Path2D());
  const nl = new Path2D(), wet = new Path2D();
  const cls = { [W_COAST]: new Path2D(), [W_LAKE]: new Path2D(), [W_TIDAL]: new Path2D() };
  const provSegs = Array.from({ length: nProv }, () => []), innerSegs = [], natSegs = [];
  for (let i = 0; i < n; i++) {
    const o = owner[i], x = grid.cx(i), y = grid.cy(i);
    if (o >= 0) hexP(prov[o], i);
    else if (o === -1 && cls[water[i]]) hexP(cls[water[i]], i);
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbour(i, d);
      if (j < 0) continue;
      const oj = owner[j];
      if (o === -1 && oj >= 0) wedgeP(prov[oj], i, d);
      if (o !== -1 && oj === -1 && cls[water[j]]) wedgeP(cls[water[j]], i, d);
      if (o >= 0 && oj !== -1 && oj !== o) {
        const a = K[d], b = K[(d + 1) % 6], seg = [x + a[0], y + a[1], x + b[0], y + b[1]];
        provSegs[o].push(seg);
        if (oj === A_FOREIGN) natSegs.push(seg);
        else if (i < j) innerSegs.push(seg);
      }
    }
  }
  for (const p of prov) nl.addPath(p);
  for (const c in cls) wet.addPath(cls[c]);
  mark("hex:areas");
  const provEdge = provSegs.map(chainEdges);
  const nat = chainEdges(natSegs).path, inner = chainEdges(innerSegs).path;
  // the wash band of a province pools along its hex-edge borders and its coast
  const provBand = prov.map((_, p) => {
    const P = new Path2D(provEdge[p].path);
    P.addPath(provCoast[p]);
    return P;
  });

  mark("hex:borders");
  // the quiet waters, smoothed like the coast: tidal water, the delta lakes and the small enclosed waters (a pond of
  // one to three hexes would otherwise fill up with rings)
  const yDelta = geo.toKm(4.4, DELTA_LAT)[1];
  const pond = new Uint8Array(n), comp = new Int32Array(n).fill(-1);
  for (let i0 = 0; i0 < n; i0++) {
    if (owner[i0] !== -1 || comp[i0] >= 0) continue;
    const cellsC = [i0];
    let open = false;
    comp[i0] = i0;
    for (let q = 0; q < cellsC.length; q++) {
      for (let d = 0; d < 6; d++) {
        const j = grid.neighbour(cellsC[q], d);
        if (j < 0) { open = true; continue; }
        if (owner[j] === -1 && comp[j] < 0) { comp[j] = i0; cellsC.push(j); }
      }
    }
    if (!open && cellsC.length <= POND_MAX) for (const i of cellsC) pond[i] = 1;
  }
  const quietCell = (i) => water[i] === W_TIDAL || (water[i] === W_LAKE && grid.cy(i) > yDelta) || pond[i] === 1;
  const quiet = new Path2D();
  for (const L of boundaryLoops(grid, quietCell, () => 0)) splineLoop(quiet, L);

  // hex steps from every water cell to the nearest Dutch land (the grid fades out to sea)
  const dist = new Uint8Array(n).fill(255);
  let front = [];
  for (let i = 0; i < n; i++) if (owner[i] >= 0) { dist[i] = 0; front.push(i); }
  for (let step = 1; step <= 8 && front.length; step++) {
    const nx = [];
    for (const i of front) {
      for (let d = 0; d < 6; d++) {
        const j = grid.neighbour(i, d);
        if (j >= 0 && owner[j] === -1 && dist[j] === 255) { dist[j] = step; nx.push(j); }
      }
    }
    front = nx;
  }

  mark("hex:quiet");
  return {
    land, water: sea, coast, coastNL, coastForeign, nl, wet, cls, prov, provBand, provCoast,
    provEdge: provEdge.map((e) => e.path), provLen: provEdge.map((e, p) => e.len + provCoastLen[p]), nat, inner, quiet, dist,
    loops: coastLoops.length,
  };
}

// --- rivers ---------------------------------------------------------------------------------------------------------

// Douglas-Peucker on [x, y, ...] between fixed vertices (junctions with other rivers and the ends), then Chaikin
// corner cutting twice on each piece (keeping its ends), so branches still leave their parent exactly.
function generalise(pts, fixed, tol) {
  const n = pts.length / 2;
  const keep = new Uint8Array(n);
  const dp = (a, b) => {
    const ax = pts[2 * a], ay = pts[2 * a + 1], bx = pts[2 * b], by = pts[2 * b + 1], L = Math.hypot(bx - ax, by - ay) || 1e-9;
    let best = -1, bd = tol;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[2 * i] - ax) * (by - ay) - (pts[2 * i + 1] - ay) * (bx - ax)) / L;
      if (d > bd) { bd = d; best = i; }
    }
    if (best < 0) return;
    keep[best] = 1;
    dp(a, best);
    dp(best, b);
  };
  const stops = [0];
  for (let i = 1; i < n - 1; i++) if (fixed[i]) stops.push(i);
  stops.push(n - 1);
  for (const s of stops) keep[s] = 1;
  for (let k = 0; k < stops.length - 1; k++) dp(stops[k], stops[k + 1]);
  const out = [];
  for (let k = 0; k < stops.length - 1; k++) {
    let piece = [];
    for (let i = stops[k]; i <= stops[k + 1]; i++) if (keep[i]) piece.push(pts[2 * i], pts[2 * i + 1]);
    for (let it = 0; it < 2; it++) piece = chaikinOpen(piece);
    if (k) piece = piece.slice(2); // the shared stop is already there
    out.push(...piece);
  }
  return Float64Array.from(out);
}
function chaikinOpen(p) {
  const n = p.length / 2;
  if (n < 3) return p;
  const out = [p[0], p[1]];
  for (let i = 0; i < n - 1; i++) {
    const x0 = p[2 * i], y0 = p[2 * i + 1], x1 = p[2 * i + 2], y1 = p[2 * i + 3];
    if (i > 0) out.push(0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1);
    if (i < n - 2) out.push(0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1);
  }
  out.push(p[2 * n - 2], p[2 * n - 1]);
  return out;
}

// --- the model --------------------------------------------------------------------------------------------------------

function build(w) {
  const W = w.raw, FW = W.width, FH = W.height;
  const TM = {};
  let tmk = performance.now();
  const mark = (k) => { const t = performance.now(); TM[k] = +(t - tmk).toFixed(1); tmk = t; };
  const geo = makeGeo(W.projection);
  const hex = hexGeometry(w, geo, mark);

  // rivers, generalised to the hex scale
  const vkey = (x, y) => `${Math.round(x * 100)},${Math.round(y * 100)}`;
  const vertexOwners = new Map();
  (W.rivers || []).forEach((r, k) => {
    for (let i = 0; i < r.pts.length; i += 2) {
      const key = vkey(r.pts[i], r.pts[i + 1]);
      if (!vertexOwners.has(key)) vertexOwners.set(key, new Set());
      vertexOwners.get(key).add(k);
    }
  });
  const probe = document.createElement("canvas").getContext("2d");
  const onLand = (x, y) => probe.isPointInPath(hex.land, x, y, "evenodd");
  // A mouth that stops short of the hex water carries on along its last direction until it reaches it (up to 6 km).
  const toWater = (pts) => {
    const n = pts.length / 2, x = pts[2 * n - 2], y = pts[2 * n - 1];
    if (!onLand(x, y)) return pts;
    const dx = x - pts[2 * n - 4], dy = y - pts[2 * n - 3], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
    for (let s = 0.1; s <= 6; s += 0.1) {
      if (!onLand(x + ux * s, y + uy * s)) return Float64Array.from([...pts, x + ux * (s + 0.6), y + uy * (s + 0.6)]);
    }
    return pts;
  };
  const rivers = (W.rivers || []).map((r, k) => {
    const raw = r.pts, n0 = raw.length / 2, fixed = new Uint8Array(n0);
    for (let i = 0; i < n0; i++) fixed[i] = vertexOwners.get(vkey(raw[2 * i], raw[2 * i + 1])).size > 1 ? 1 : 0;
    let pts = generalise(raw, fixed, RIVER_TOL);
    if (!fixed[n0 - 1]) pts = toWater(pts);
    const n = pts.length / 2, cum = new Float64Array(n);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
    const first = vertexOwners.get(vkey(raw[0], raw[1]));
    const branch = first && [...first].some((o) => o !== k);
    return {
      name: r.name, kind: r.kind, prio: r.prio || 1, w: r.w || 1, pts, cum, len: cum[n - 1], bb: bboxOf(pts),
      taper: r.kind === "river" && !branch && r.name !== "Bovenrijn",
    };
  });
  const riverByName = new Map(rivers.map((r) => [r.name, r]));
  mark("rivers");

  // --- labels ----------------------------------------------------------------------------------------------------
  const km = (lo, la) => geo.toKm(lo, la);
  // A water name sits on a water hex of a water at least three hexes big: its anchor, else the centre of the nearest
  // such hex within two steps; else the hexes do not show that water and it gets no name.
  const bodySize = (i0) => {
    const seen = new Set([i0]), q = [i0];
    for (let k = 0; k < q.length && seen.size < 3; k++) {
      for (let d = 0; d < 6; d++) { const j = w.grid.neighbour(q[k], d); if (j >= 0 && W.owner[j] === -1 && !seen.has(j)) { seen.add(j); q.push(j); } }
    }
    return seen.size;
  };
  const inWater = ([x, y]) => {
    const g = w.grid, i0 = g.cellAt(x, y);
    if (i0 < 0) return [x, y];
    let best = null, bd = 1e9;
    if (i0 >= 0 && W.owner[i0] === -1) return bodySize(i0) >= 3 ? [x, y] : null;
    const ring = new Set([i0]);
    for (let step = 0; step < 2; step++) for (const i of [...ring]) for (let d = 0; d < 6; d++) { const j = g.neighbour(i, d); if (j >= 0) ring.add(j); }
    for (const j of ring) {
      if (W.owner[j] !== -1 || bodySize(j) < 3) continue;
      const dd = Math.hypot(g.cx(j) - x, g.cy(j) - y);
      if (dd < bd) { bd = dd; best = [g.cx(j), g.cy(j)]; }
    }
    return best;
  };
  const provLabels = [["Groningen", 7.0, 53.06, 1.8], ["Fryslân", 5.82, 53.03], ["Drenthe", 6.58, 52.86], ["Overijssel", 6.55, 52.4],
    ["Flevoland", 5.55, 52.47], ["Gelderland", 6.35, 52.06], ["Utrecht", 5.24, 52.18, 1.8], ["Noord-Holland", 4.88, 52.73],
    ["Zuid-Holland", 4.38, 51.8], ["Zeeland", 3.72, 51.545], ["Noord-Brabant", 5.02, 51.43], ["Limburg", 5.8, 51.28]]
    .map(([n, lo, la, z]) => ({ n, xy: km(lo, la), z: z || 0 }));
  const waterLabels = [
    { n: "Noordzee", ll: [4.1, 53.33], size: 23, ls: 8, z: 0, sub: "Mare Germanicum", alt: [[3.3, 52.3]] },
    { n: "Waddenzee", ll: [5.67, 53.383], size: 15, ls: 4.5, z: 0, rot: -20 },
    { n: "IJsselmeer", ll: [5.34, 52.83], size: 14.5, ls: 3.5, z: 0 },
    { n: "Markermeer", ll: [5.21, 52.545], size: 12.5, ls: 2.5, z: 1.7 },
    { n: "Oosterschelde", ll: [3.98, 51.585], size: 12.5, ls: 2, z: 1.6, rot: -8 },
    { n: "Westerschelde", ll: [3.78, 51.405], size: 12.5, ls: 2, z: 1.6, rot: 6 },
    { n: "Grevelingen", ll: [3.99, 51.735], size: 11.5, ls: 1.5, z: 3 },
    { n: "Haringvliet", ll: [4.21, 51.79], size: 11.5, ls: 1.5, z: 3, rot: -14 },
    { n: "Hollandsch Diep", ll: [4.56, 51.68], size: 11.5, ls: 1.5, z: 3, rot: -4 },
    { n: "Eems", ll: [7.0, 53.36], size: 11.5, ls: 1.5, z: 2.4, rot: -55 },
    { n: "Veluwemeer", ll: [5.75, 52.39], size: 11, ls: 1, z: 3.6, rot: -40 },
  ].map((o) => ({ ...o, xy: inWater(km(...o.ll)), altXY: (o.alt || []).map((a) => inWater(km(...a))).filter(Boolean) }))
    .filter((o) => o.xy); // the Haringvliet is one hex of water at 4.6 km: no name
  const countryLabels = [{ n: "België", xy: km(4.62, 51.0), rot: 0, size: 15 }, { n: "Duitsland", xy: km(7.2, 51.95), rot: -90, size: 14 }];

  // The great dams as game improvements: one straight line each. The Afsluitdijk sits on the hex edges where the
  // IJsselmeer's lake hexes meet the Wadden's tidal hexes (a line fitted through their midpoints); the Houtribdijk,
  // with lake hexes on both sides, keeps its real course. Either way the line runs from the hex coast to the hex
  // coast: its ends are found by walking out from the middle until the smoothed land is reached.
  const g = w.grid, water = w.water;
  const fitEdge = (A, B, cA, cB) => {
    const mx = (A[0] + B[0]) / 2, my = (A[1] + B[1]) / 2, reach = Math.hypot(B[0] - A[0], B[1] - A[1]) / 2 + 4;
    const xs = [], ys = [];
    for (let i = 0; i < g.size; i++) {
      if (water[i] !== cA || Math.hypot(g.cx(i) - mx, g.cy(i) - my) > reach) continue;
      for (let d = 0; d < 6; d++) {
        const j = g.neighbour(i, d);
        if (j < 0 || water[j] !== cB) continue;
        const a = g.corners[d], b = g.corners[(d + 1) % 6];
        xs.push(g.cx(i) + (a[0] + b[0]) / 2);
        ys.push(g.cy(i) + (a[1] + b[1]) / 2);
      }
    }
    if (xs.length < 3) return null;
    const n = xs.length, cx = xs.reduce((p, q) => p + q) / n, cy = ys.reduce((p, q) => p + q) / n;
    let sxx = 0, sxy = 0, syy = 0;
    for (let k = 0; k < n; k++) { const dx = xs[k] - cx, dy = ys[k] - cy; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(th), uy = Math.sin(th);
    // the fitted line, oriented like A -> B
    const sgn = Math.sign((B[0] - A[0]) * ux + (B[1] - A[1]) * uy) || 1;
    return { mx: cx, my: cy, ux: ux * sgn, uy: uy * sgn };
  };
  const dams = [
    { a: [5.04, 52.935], b: [5.395, 53.103], between: [W_LAKE, W_TIDAL] }, // Afsluitdijk: Den Oever - Zurich
    { a: [5.295, 52.69], b: [5.43, 52.528] }, // Houtribdijk: Enkhuizen - Lelystad
  ].map(({ a, b, between }) => {
    const A = km(...a), B = km(...b);
    let L = between && fitEdge(A, B, ...between);
    if (!L) {
      const d = Math.hypot(B[0] - A[0], B[1] - A[1]);
      L = { mx: (A[0] + B[0]) / 2, my: (A[1] + B[1]) / 2, ux: (B[0] - A[0]) / d, uy: (B[1] - A[1]) / d };
    }
    const end = (sg) => {
      for (let s = 0; s < 40; s += 0.1) {
        const x = L.mx + sg * L.ux * s, y = L.my + sg * L.uy * s;
        if (onLand(x, y)) return [x + sg * L.ux * 0.4, y + sg * L.uy * 0.4];
      }
      return [L.mx + sg * L.ux * 15, L.my + sg * L.uy * 15];
    };
    const pts = new Float64Array([...end(-1), ...end(1)]);
    return { pts, bb: bboxOf(pts) };
  });
  mark("dams");

  return {
    FW, FH, geo, hex, rivers, riverByName, dams,
    provLabels, waterLabels, countryLabels,
    timing: TM,
    counts: { loops: hex.loops, rivers: rivers.length, riverPts: rivers.reduce((a, r) => a + r.pts.length / 2, 0) },
  };
}
