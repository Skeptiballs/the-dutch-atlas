// The static atlas (docs/design/NOTES.md, hex-first since §15): parchment, water tints per hex class, neighbour fog,
// province washes, engraved terrain marks per hexagon, the hairline hex grid, rivers, water-lining, shore ink,
// borders along the hex edges and the dams.
// Everything here is drawn once per cache render; the four water-lines nearest the shore breathe on the motion
// layer (render/motion.js), so the base starts at ring `ringsFrom` (5) unless it is a still image.
import { P, pat, tiles, scratch } from "./paper.js";
import { W_COAST, W_LAKE, W_TIDAL } from "./model.js";

export const RING = { N: 9, sp: 2.6, lw: 0.55, alpha: (k) => 0.52 * Math.pow(1 - (k - 1) / 9, 1.25) + 0.05 };
export const ANIM_RINGS = 4;
export const DELTA_KEEP = 2;
// Water tints per hex class (open sea is P.seaTint): coastal shallows lighter, lakes fresh and a little bluer, the
// tidal waters (Wadden, Zeeland) a pale shallow green under a sparse sand stipple.
const WATER_TINT = { [W_COAST]: "rgba(104,148,140,.085)", [W_LAKE]: "rgba(86,138,156,.14)", [W_TIDAL]: "rgba(132,152,118,.1)" };
// The hex grid over the water: full strength next to the land, fading out over the next hexes (by hex steps to the
// nearest Dutch land).
const GRID_FADE = [1, 1, 1, 0.75, 0.45, 0.2];

// Cover ids (world.json tables.cover, phase 1 part 2) and their engraving.
const COVER = { WOODS: 1, HEATH: 2, DUNES: 3, GRASS: 4, ARABLE: 5, GLASS: 6, WETLAND: 7, URBAN: 8 };
const MARKS = {
  woods: { tint: "rgba(105,140,85,.2)", pat: "forest" },
  heath: { tint: "rgba(150,110,140,.16)", pat: "heath" },
  dunes: { tint: "rgba(214,180,100,.3)", pat: "dune" },
  arable: { pat: "furrow", rot: 20 },
  glass: { tint: "rgba(220,226,214,.5)", pat: "glass" },
  wetland: { tint: "rgba(120,150,138,.14)", pat: "reeds" },
  urban: { tint: "rgba(178,74,54,.3)", pat: "urban" },
  hills: { tint: "rgba(170,135,80,.16)", pat: "hills" },
  hills2: { tint: "rgba(165,128,78,.14)", pat: "hills2" },
};
const COVER_MARK = { [COVER.WOODS]: "woods", [COVER.HEATH]: "heath", [COVER.DUNES]: "dunes", [COVER.ARABLE]: "arable",
  [COVER.GLASS]: "glass", [COVER.WETLAND]: "wetland", [COVER.URBAN]: "urban" };

/** Stroke water-lines k1..k0 (outermost first): each ring is a wide ink stroke whose inside is cut away again. */
export function strokeRings(g, path, k0, k1, rad, am, pulse) {
  for (let k = k1; k >= k0; k--) {
    const r = rad(k), a = RING.alpha(k) * am * (pulse ? pulse(k) : 1);
    g.globalCompositeOperation = "source-over";
    g.strokeStyle = P.inkA(a.toFixed(3));
    g.lineWidth = 2 * r + RING.lw;
    g.stroke(path);
    g.globalCompositeOperation = "destination-out";
    g.strokeStyle = "#000";
    g.lineWidth = Math.max(0.01, 2 * r - RING.lw);
    g.stroke(path);
  }
  g.globalCompositeOperation = "source-over";
}
export function outsideClip(ctx, v, path) {
  const p = new Path2D();
  p.rect(-10, -10, v.w + 20, v.h + 20);
  p.addPath(path);
  ctx.clip(p, "evenodd");
}

export function hexTo(p, v, grid, i, k = 1) {
  const cx = v.X(grid.cx(i)), cy = v.Y(grid.cy(i)), C = grid.corners, s = v.s * k;
  p.moveTo(cx + C[0][0] * s, cy + C[0][1] * s);
  for (let j = 1; j < 6; j++) p.lineTo(cx + C[j][0] * s, cy + C[j][1] * s);
  p.closePath();
}
// The wedge of cell i towards its neighbour d (centre to edge d): where the smoothed coast hands a water hex's
// corner to the land next to it, that land's colour and marks carry on into it.
function wedgeTo(p, v, grid, i, d) {
  const cx = v.X(grid.cx(i)), cy = v.Y(grid.cy(i)), A = grid.corners[d], B = grid.corners[(d + 1) % 6], s = v.s;
  p.moveTo(cx, cy);
  p.lineTo(cx + A[0] * s, cy + A[1] * s);
  p.lineTo(cx + B[0] * s, cy + B[1] * s);
  p.closePath();
}
// Each visible Dutch hex (add(i, hexTo)) and every wedge of a water hex next to one (add(j, wedgeTo(.., d))).
function eachLandPiece(v, grid, owner, cells, add) {
  for (const i of cells) {
    if (owner[i] >= 0) add(i, (p) => hexTo(p, v, grid, i));
    else if (owner[i] === -1) {
      for (let d = 0; d < 6; d++) {
        const j = grid.neighbour(i, d);
        if (j >= 0 && owner[j] >= 0) add(j, (p) => wedgeTo(p, v, grid, i, d));
      }
    }
  }
}

/** The cells whose hexagon touches view v. */
export function visibleCells(v, grid) {
  const m = grid.R * 1.2;
  const { r0, r1, c0, c1 } = grid.range(v.wx(0) - m, v.wy(0) - m, v.wx(v.w) + m, v.wy(v.h) + m);
  const out = [];
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push(r * grid.cols + c);
  return out;
}

/**
 * Draw the static atlas into ctx (any transform; it is reset to css px). v: geom.js view, G: buildGeom(M, v),
 * M: atlasModel(w). opts: {lens (truthy = lens colours from w.colors), ringsFrom = 1, key (scratch-canvas key),
 * timings}. Returns the ms it took.
 */
export function renderBase(ctx, v, G, M, w, opts = {}) {
  const it = renderBaseSteps(ctx, v, G, M, w, opts);
  let r;
  while (!(r = it.next()).done);
  return r.value;
}

/**
 * The same as a generator that yields between its steps (none much over a stroke of the shoreline), so main.js can
 * spread a re-render over several frames while the old cache stays on screen. Nothing else may draw into ctx (or
 * the scratch canvases of opts.key) until it is done.
 */
export function* renderBaseSteps(ctx, v, G, M, w, opts = {}) {
  const t0 = performance.now();
  const lens = !!opts.lens, dpr = v.dpr, W = v.w, H = v.h, ox = v.X(0), oy = v.Y(0);
  const T = tiles(dpr);
  const TT = opts.timings;
  let tk = TT ? performance.now() : 0;
  const lap = (k) => { if (!TT) return; if (TT.flush) ctx.getImageData(0, 0, 1, 1); const t = performance.now(); TT[k] = (TT[k] || 0) + t - tk; tk = t; };
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = pat(ctx, "paper", dpr, ox, oy);
  ctx.fillRect(0, 0, W, H);
  {
    const a = v.X(-160), b = v.Y(-160), c = v.X(M.FW + 160), d = v.Y(M.FH + 160);
    ctx.globalAlpha = lens ? 0.2 : 0.42;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "low";
    ctx.drawImage(T.tonal.cv, a, b, c - a, d - b);
    ctx.globalAlpha = 1;
  }
  lap("paper");
  yield;
  // water, per hex class (NOTES §15), inside the smoothed coast: open sea, lighter coastal shallows, fresh lakes,
  // and the tidal waters with a sparse sand stipple
  const grid = w.grid, owner = w.raw.owner;
  ctx.save();
  ctx.clip(G.water, "evenodd");
  ctx.save();
  outsideClip(ctx, v, G.wet);
  ctx.fillStyle = lens ? "rgba(96,140,138,.06)" : P.seaTint;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  ctx.globalAlpha = lens ? 0.5 : 1;
  for (const c of [W_COAST, W_LAKE, W_TIDAL]) {
    ctx.fillStyle = WATER_TINT[c];
    ctx.fill(G.cls[c]);
  }
  ctx.globalAlpha = 1;
  if (!lens) {
    ctx.clip(G.cls[W_TIDAL]);
    ctx.fillStyle = pat(ctx, "shoal", dpr, ox, oy);
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
  // the neighbours: a faint wash over the land that is not Dutch
  ctx.save();
  ctx.clip(G.land, "evenodd");
  outsideClip(ctx, v, G.nl);
  ctx.fillStyle = "rgba(176,150,105,.14)";
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  if (lens) { ctx.fillStyle = "rgba(250,245,232,.42)"; ctx.fillRect(0, 0, W, H); } // the parchment steps back

  lap("sea+foreign");
  yield;
  // --- land --------------------------------------------------------------------------------------------------
  const cells = visibleCells(v, grid);
  ctx.save();
  ctx.clip(G.land, "evenodd");
  if (lens) {
    // Data comes forward (NOTES §7, §17): each hex in its ramp colour at 90%, flat, so a gemeente reads as one patch.
    // A hex without data is blank paper under an open diagonal hatch, so it never reads as a low value.
    const groups = new Map(), none = new Path2D(), noData = w.noData;
    let anyNone = false;
    eachLandPiece(v, grid, owner, cells, (i, shape) => {
      if (noData && noData[i]) { shape(none); anyNone = true; return; }
      const col = w.colors[i];
      if (!groups.has(col)) groups.set(col, new Path2D());
      shape(groups.get(col));
    });
    ctx.globalAlpha = 0.9;
    for (const [col, p] of groups) { ctx.fillStyle = col; ctx.fill(p); }
    ctx.globalAlpha = 1;
    if (anyNone) {
      ctx.fillStyle = w.dim ? "rgba(236,228,206,.7)" : "rgba(246,240,224,.75)";
      ctx.fill(none);
      ctx.fillStyle = pat(ctx, "nodata", dpr, ox, oy, 45);
      ctx.fill(none);
    }
  } else {
    // Province washes: the pigment pools at the border (the hex edges and the smoothed coast), as in hand-coloured
    // copperplate.
    for (let k = 0; k < G.prov.length; k++) {
      const col = P.wash[k % P.wash.length];
      ctx.save();
      ctx.clip(G.prov[k]);
      ctx.fillStyle = hexA(col, 0.19);
      ctx.fill(G.prov[k]);
      ctx.lineJoin = "round";
      ctx.strokeStyle = hexA(col, 0.3);
      ctx.lineWidth = 14;
      ctx.stroke(G.provBand[k]);
      ctx.strokeStyle = hexA(col, 0.5);
      ctx.lineWidth = 3.5;
      ctx.stroke(G.provBand[k]);
      ctx.restore();
      if (k % 4 === 3) yield;
    }
    terrain(ctx, v, w, cells);
  }
  ctx.restore();
  lap("washes+terrain");
  yield;
  // hex grid: a hairline over the Dutch land that carries on over the water near it and fades out to sea; none over
  // the neighbours
  {
    const hexPx = grid.W * v.s;
    const a = lens ? (hexPx < 8 ? 0.14 : 0.24) : hexPx < 8 ? 0.07 : hexPx < 14 ? 0.11 : 0.16;
    const dist = M.hex.dist, fade = (i) => (i < 0 || owner[i] === -2 ? 0 : owner[i] >= 0 ? 1 : GRID_FADE[dist[i]] ?? 0);
    // each cell strokes its NE, E and SE edges, so every edge is drawn once, at the stronger of its two cells
    const buckets = new Map(), C = grid.corners, sk = v.s;
    for (const i of cells) {
      const cx = v.X(grid.cx(i)), cy = v.Y(grid.cy(i)), fi = fade(i);
      for (const d of [5, 0, 1]) {
        const f = Math.max(fi, fade(grid.neighbour(i, d)));
        if (!f) continue;
        let p = buckets.get(f);
        if (!p) buckets.set(f, (p = new Path2D()));
        const A = C[d], B = C[(d + 1) % 6];
        p.moveTo(cx + A[0] * sk, cy + A[1] * sk);
        p.lineTo(cx + B[0] * sk, cy + B[1] * sk);
      }
    }
    ctx.lineCap = "butt";
    ctx.lineWidth = 0.5;
    for (const [f, p] of buckets) {
      ctx.strokeStyle = P.inkA(+(a * f).toFixed(3));
      ctx.stroke(p);
    }
  }
  lap("grid");
  yield;
  // registered layers that sit under the rivers (the railways, NOTES §11 and §18): drawn here so the water story
  // stays on top of them
  if (opts.beforeRivers) {
    ctx.save();
    opts.beforeRivers(ctx);
    ctx.restore();
    lap("under-rivers");
  }
  // rivers, inside the smoothed Dutch land: every bank first, then every water core, so confluences and
  // bifurcations stay seamless
  ctx.save();
  ctx.clip(G.land, "evenodd");
  ctx.clip(G.nl);
  const R = G.riv;
  ctx.fillStyle = P.inkA(lens ? 0.4 : 0.62);
  ctx.fill(R.cas2);
  ctx.fillStyle = P.inkA(lens ? 0.5 : 0.88);
  ctx.fill(R.cas1);
  ctx.fillStyle = lens ? "#eceee2" : P.riverCore;
  ctx.fill(R.core);
  ctx.restore();

  lap("rivers");
  yield;
  // water-lining and the coastal colour band, cut to water
  {
    const S = scratch("wl" + (opts.key || ""), Math.round(W * dpr), Math.round(H * dpr)), g = S.ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.globalCompositeOperation = "source-over";
    g.clearRect(0, 0, W, H);
    g.lineJoin = "round";
    g.lineCap = "round";
    const rf = opts.ringsFrom || 1, am = lens ? 0.55 : 1;
    // the static rings are wide and many: one at a time
    const ring = (k) => k * RING.sp;
    for (let k = RING.N; k >= Math.max(rf, DELTA_KEEP + 1); k--) { strokeRings(g, G.shore, k, k, ring, am); yield; }
    // the quiet waters (tidal water, the delta lakes) keep only the rings nearest each shore, so they stay light
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = "#000";
    g.fill(G.delta, "evenodd");
    if (rf <= DELTA_KEEP) strokeRings(g, G.shore, rf, DELTA_KEEP, ring, am);
    if (!lens) {
      g.globalCompositeOperation = "destination-over";
      g.strokeStyle = P.band + ".09)";
      g.lineWidth = 30;
      g.stroke(G.shore);
      yield;
      g.strokeStyle = P.band + ".08)";
      g.lineWidth = 12;
      g.stroke(G.shore);
    }
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = "rgba(0,0,0,.4)";
    g.fill(G.delta, "evenodd");
    g.globalCompositeOperation = "destination-in";
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(G.waterMask, 0, 0);
    g.globalCompositeOperation = "source-over";
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(S.cv, 0, 0);
    ctx.restore();
  }
  lap("waterlining");
  yield;
  shoreInk(ctx, v, G, lens, opts.key || "");

  lap("shoreink");
  yield;
  // borders along the hex edges, inside the smoothed land: the national border as a vermilion band with a dash-dot
  // rule, the provinces as a dotted line
  ctx.save();
  ctx.clip(G.land, "evenodd");
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = lens ? "rgba(175,80,60,.22)" : "rgba(175,80,60,.3)";
  ctx.lineWidth = 6;
  ctx.stroke(G.nat);
  ctx.setLineDash([7, 2.5, 1.2, 2.5]);
  ctx.strokeStyle = P.ink;
  ctx.lineWidth = 1.05;
  ctx.stroke(G.nat);
  ctx.setLineDash([0.1, 3.3]);
  ctx.strokeStyle = P.inkA(lens ? 0.55 : 0.75);
  ctx.lineWidth = 1.45;
  ctx.stroke(G.inner);
  ctx.setLineDash([]);
  ctx.restore();
  // the great dams: one clean double rule each
  ctx.lineCap = "round";
  ctx.strokeStyle = P.ink;
  ctx.lineWidth = 2.3;
  ctx.stroke(G.dams);
  ctx.strokeStyle = P.paperCore;
  ctx.lineWidth = 0.95;
  ctx.stroke(G.dams);
  lap("borders");
  yield;
  ctx.restore();
  return performance.now() - t0;
}

// The shore ink: one line along the smoothed coast and lake shores (the foreign coast lighter), opened where a river
// meets the water.
function shoreInk(ctx, v, G, lens, key) {
  const W = v.w, H = v.h, dpr = v.dpr, S = scratch("sh" + key, Math.round(W * dpr), Math.round(H * dpr)), s = S.ctx;
  s.setTransform(dpr, 0, 0, dpr, 0, 0);
  s.globalCompositeOperation = "source-over";
  s.clearRect(0, 0, W, H);
  s.lineJoin = "round";
  s.lineCap = "round";
  s.strokeStyle = P.inkA(0.42);
  s.lineWidth = 0.8;
  s.stroke(G.inkForeign);
  s.strokeStyle = P.ink;
  s.lineWidth = 1.0;
  s.stroke(G.inkNL);
  s.globalCompositeOperation = "destination-out";
  s.fill(G.riv.core);
  s.globalCompositeOperation = "source-over";
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = lens ? 0.8 : 1;
  ctx.drawImage(S.cv, 0, 0);
  ctx.restore();
}

const _rgb = {};
function hexA(h, a) {
  let c = _rgb[h];
  if (!c) {
    const n = parseInt(h.slice(1), 16);
    c = _rgb[h] = `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
  }
  return `rgba(${c},${a})`;
}

// Engraved marks per hexagon (and the wedges the coast hands it), clipped to the land: below-NAP hatching (denser
// where deeper), land cover and relief.
// Screen-scale, world-anchored patterns. Reclaimed land is drawn like any other hex of its cover class (product
// decision: world.json `reclaimed` is kept for a later overlay, it does not change the tiles).
function terrain(ctx, v, w, cells) {
  const owner = w.raw.owner, elev = w.raw.elev, cover = w.cover, relief = w.relief, grid = w.grid;
  const groups = {};
  eachLandPiece(v, grid, owner, cells, (i, shape) => {
    const add = (k) => shape(groups[k] || (groups[k] = new Path2D()));
    const cv = cover[i], e = elev[i];
    const mark = COVER_MARK[cv];
    if (e < 0 && cv !== COVER.URBAN && cv !== COVER.GLASS) add(e < -3 ? "h3" : e < -1.2 ? "h2" : "h1");
    if (mark) add(mark);
    if (cv !== COVER.URBAN) {
      if (relief[i] >= 2) add("hills2");
      else if (relief[i] === 1 && !(mark === "woods" || mark === "heath" || mark === "dunes" || mark === "glass")) add("hills");
    }
  });
  const dpr = v.dpr, ox = v.X(0), oy = v.Y(0);
  const fp = (k, name, rot = 0) => { if (groups[k]) { ctx.fillStyle = pat(ctx, name, dpr, ox, oy, rot); ctx.fill(groups[k]); } };
  const tint = (k, col) => { if (groups[k] && col) { ctx.fillStyle = col; ctx.fill(groups[k]); } };
  fp("h1", "h1");
  fp("h2", "h2");
  fp("h3", "h3");
  for (const k of ["arable", "wetland", "heath", "woods", "dunes", "hills", "hills2", "glass", "urban"]) {
    const m = MARKS[k];
    tint(k, m.tint);
    fp(k, m.pat, m.rot || 0);
  }
}
