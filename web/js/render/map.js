// Draws the hex world as a Golden Age atlas (docs/design/NOTES.md). Two layers:
//  * drawStatic(): everything that only depends on the view, the lens and toggles: the parchment, sea and
//    neighbours, province washes, terrain engraving per hexagon, the hex grid, rivers, waters, water-lining, shores,
//    borders and the canvas names. main.js renders it into an offscreen cache and blits it.
//  * drawOverlay(): hover and selection, drawn every frame on top.
// The breathing shorelines live on render/motion.js's own canvas; the neatline,
// scale bar and compass in render/frame.js.
// `vp` is the static layer's viewport: {x0, y0, x1, y1} in km, `s` = css px per km, `dpr` = device pixel ratio.
//
// The atlas art lives in render/art/: model.js (what the art derives once from world.json), geom.js (per-view
// paths and river ribbons), base.js (the static map), labels.js (names), paper.js (palette and engraved textures)
// and geo.js (RD New <-> WGS84).
import { smoothstep } from "../color.js";
import { stateIndex } from "../world.js";
import { drawIcon, hasIcon } from "../icons.js";
import { lodFor } from "./art/lod.js";
import { artOn, tokenBoxes, rimSpots, offTokens } from "./art/cityArt.js";
import { atlasModel } from "./art/model.js";
import { makeView, buildGeom } from "./art/geom.js";
import { renderBaseSteps, ANIM_RINGS } from "./art/base.js";
import { renderLabels } from "./art/labels.js";
import { P } from "./art/paper.js";

export const OCEAN_BG = P.paper; // the paper beyond the cache (kept under its old name for main.js and the trailer)

/**
 * z order of the built-in steps of drawStatic(). The atlas base is one step (WATER through FOG: parchment, land,
 * grid, terrain, rivers, waters, shores and borders); a registered static layer (app.registerStaticLayer, passed
 * here as opts.layers) with z below WATER draws under it, z from WATER up to RIVERS_BORDERS inside it (after the
 * hex grid, before the rivers: the railways at 45), any other z below LABELS on top of it, and z from LABELS up
 * after the names. Suggested slots: 45 rail, 55 wind parks, 65 sites, 85 trade routes, 95 labels over the names.
 */
export const Z = Object.freeze({
  WATER: 10, LAND: 20, GRID: 30, GLYPHS: 40, RIVERS_BORDERS: 50, CITIES: 60, FOG: 70, RESOURCES: 80, LABELS: 90,
});

/** Is a static layer drawn at this zoom? (its visible() and its minRpx / maxRpx range) */
export function layerActive(l, Rpx) {
  if (!l || typeof l.draw !== "function") return false;
  if (l.minRpx != null && Rpx < l.minRpx) return false;
  if (l.maxRpx != null && Rpx >= l.maxRpx) return false;
  try {
    return typeof l.visible !== "function" || l.visible() !== false;
  } catch (err) {
    layerError(l, "visible", err);
    return false;
  }
}

const failedLayers = new WeakSet();
/** Log a layer's first failure (per layer object) and carry on; the rest of the map still draws. */
export function layerError(l, what, err) {
  if (failedLayers.has(l)) return;
  failedLayers.add(l);
  console.error(`static layer "${l?.id}" ${what}() failed; it is skipped while it keeps failing`, err);
}

// Options handed to a layer's draw() / warm(): the zoom, the visible cells and transform helpers.
function layerOpts(ctx, vp, w, opts, extra) {
  const { s, dpr } = vp;
  const Rpx = w.grid.R * s;
  return {
    Rpx, s, dpr, lod: lodFor(Rpx),
    z: s / (opts.fitScale || opts.app?.cam?.fitScale || s), // zoom relative to the home fit (NOTES z thresholds)
    // Shared screen-space registry for one render (css px of this canvas): `occupied` = [x, y, r] discs of the badges
    // drawn so far (sites, then resources, keep clear of them), `boxes` = [x0, y0, x1, y1] of names drawn by layers
    // (the canvas names avoid them).
    // `tokens` = cell → [x0, y0, x1, y1] boxes of the city tokens in view while the city art is drawn (cityArt.js).
    occupied: opts.occupied || [], boxes: opts.boxes || [], plates: opts.plates || [], tokens: opts.tokens || new Map(),
    cssW: vp.cssW ?? (vp.x1 - vp.x0) * s, cssH: vp.cssH ?? (vp.y1 - vp.y0) * s,
    lens: opts.lens || null, selectedCity: opts.selectedCity || null, showResources: !!opts.showResources,
    snapshot: !!opts.snapshot, app: opts.app || null,
    // ctx back to world units (km, the default when draw() is called) or to screen css px of this canvas
    world: () => ctx.setTransform(dpr * s, 0, 0, dpr * s, -vp.x0 * dpr * s, -vp.y0 * dpr * s),
    screen: () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0),
    toScreen: (x, y) => [(x - vp.x0) * s, (y - vp.y0) * s],
    ...extra,
  };
}

/**
 * Draw the static layer into ctx (see the header for `vp`; vp.cssW / vp.cssH are the canvas size in css px).
 * opts:
 *   lens            a lenses.json lens or null (terrain)
 *   showResources   draw resource icons
 *   resourceFilter  {types?: Set<typeId>, minValue?: number} | null: only matching resources are drawn
 *   selectedCity    the selected city
 *   labels = true   the canvas names (seas, rivers, provinces, neighbours)
 *   fitScale        the home-fit scale (css px per km); zoom thresholds are relative to it (default app.cam.fitScale)
 *   hits            optional object; gets hits.resources = [{item, x, y, r}] (x, y in km, r in css px)
 *   out             optional object; gets out.atlas = {vp, v, G} (the geometry the motion layer draws with)
 *   timings         optional {section: ms} for profiling (registered layers time as "layer:<id>")
 *   layers          registered static layers ({id, z, draw(ctx, vp, w, o), visible?, minRpx?, maxRpx?}, see
 *                   app.registerStaticLayer in main.js), drawn at their z (see Z)
 *   app             handed to the layers as o.app
 *   snapshot        true when drawing a share image (layers see o.snapshot; the breathing water-lines are drawn
 *                   still, since the motion layer is not part of the image)
 */
export function drawStatic(ctx, vp, w, opts) {
  const it = drawStaticSteps(ctx, vp, w, opts);
  while (!it.next().done);
}

/**
 * drawStatic() as a generator that yields between steps (each a few ms to a few tens of ms), so main.js can render
 * the next cache over several frames while the current one stays on screen. ctx must not be touched until done.
 */
export function* drawStaticSteps(ctx, vp, w, opts) {
  const { grid } = w;
  const { s, dpr } = vp;
  const Rpx = grid.R * s;
  const cssW = vp.cssW ?? (vp.x1 - vp.x0) * s, cssH = vp.cssH ?? (vp.y1 - vp.y0) * s;
  const { r0, r1, c0, c1 } = grid.range(vp.x0, vp.y0, vp.x1, vp.y1);

  const T = opts.timings; // optional {section: ms} for profiling
  let tMark = T ? performance.now() : 0;
  const lap = (name) => {
    if (!T) return;
    const t = performance.now();
    T[name] = (T[name] || 0) + t - tMark;
    tMark = t;
  };
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  const cells = [];
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) cells.push(r * grid.cols + c);

  // Registered static layers, by z (stable), drawn by upTo(z) before each built-in step.
  const layers = (opts.layers || []).filter((l) => layerActive(l, Rpx)).sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  let nextLayer = 0;
  let lo = null;
  const occupied = [], boxes = []; // see layerOpts: badges and names placed in this render, css px
  // The city banner plates (drawn on their own canvas over this one) as they stood in the last frame, moved into
  // this canvas: site badges and names keep clear of them (an approximation: plates move with hover and zoom).
  const plates = [];
  try {
    const a = opts.app;
    for (const b of [...(a?.bannerBoxes?.() || []), ...(a?.frame?.noteBoxes?.() || [])]) { // and the neatline notes
      const [x0, y0] = a.cam.toWorld(b[0], b[1]), [x1, y1] = a.cam.toWorld(b[2], b[3]);
      plates.push([(x0 - vp.x0) * s, (y0 - vp.y0) * s, (x1 - vp.x0) * s, (y1 - vp.y0) * s]);
    }
  } catch { /* no banners yet */ }
  // The city tokens in view (with the art on, NOTES §20): a site or resource badge on a city's hex stands on the
  // token's rim, not on its buildings, and its name keeps clear of every token.
  const tokens = new Map();
  if (artOn(Rpx, opts.lens)) {
    const toS = (x, y) => [(x - vp.x0) * s, (y - vp.y0) * s], m = 2 * Rpx;
    for (const [cell, city] of w.cityByCell) {
      const [x, y] = toS(grid.cx(cell), grid.cy(cell));
      if (x < -m || y < -m || x > cssW + m || y > cssH + m) continue;
      const b = tokenBoxes(w, city, Rpx, opts.lens, toS);
      if (b) tokens.set(cell, b);
    }
  }
  const upTo = (z) => {
    while (nextLayer < layers.length && (layers[nextLayer].z ?? 0) < z) {
      const l = layers[nextLayer++];
      lo ??= layerOpts(ctx, vp, w, opts, {
        cells, range: { r0, r1, c0, c1 }, occupied, boxes, plates, tokens,
        // clip to the smoothed land (hex coast) of this view; the transform is left in css px, call o.world() after
        clipLand: () => {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clip(G.land, "evenodd");
        },
      });
      ctx.save();
      lo.world();
      try {
        l.draw(ctx, vp, w, lo);
      } catch (err) {
        layerError(l, "draw", err);
      }
      ctx.restore();
      lap(`layer:${l.id}`);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  };

  // 1. The atlas: one pass from the parchment to the borders.
  const M = atlasModel(w);
  lap("model");
  const fit = opts.fitScale || opts.app?.cam?.fitScale || s;
  const v = makeView(s, vp.x0, vp.y0, cssW, cssH, dpr, fit);
  const G = buildGeom(M, v);
  lap("geometry");
  yield;
  // a share image sits under no layer that breathes; elsewhere the first rings live on the motion layer
  const still = opts.snapshot || opts.stillShore;
  upTo(Z.WATER);
  yield* renderBaseSteps(ctx, v, G, M, w, {
    lens: !!opts.lens, ringsFrom: still ? 1 : ANIM_RINGS + 1, key: opts.snapshot ? "snap" : opts.key || "", timings: T,
    beforeRivers: () => upTo(Z.RIVERS_BORDERS),
  });
  lap("atlas");
  yield;
  if (w.dim) {
    ctx.setTransform(dpr * s, 0, 0, dpr * s, -vp.x0 * dpr * s, -vp.y0 * dpr * s);
    drawBandEdge(ctx, w, r0, r1, c0, c1, s);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  // 2. Resources (screen space), then the names.
  upTo(Z.RESOURCES);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const placed = opts.showResources && w.resources?.count ? drawResources(ctx, vp, w, r0, r1, c0, c1, Rpx, opts.resourceFilter, occupied, plates, tokens) : [];
  if (opts.hits) opts.hits.resources = placed;
  lap("resources");
  upTo(Z.LABELS);
  // the canvas names keep clear of the names and badges the layers and resources placed
  const badgeBoxes = occupied.map(([x, y, r]) => [x - r, y - r, x + r, y + r]);
  if (opts.labels !== false) renderLabels(ctx, v, G, M, { lens: !!opts.lens, blockers: boxes, soft: badgeBoxes });
  lap("labels");
  upTo(Infinity);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (opts.out) opts.out.atlas = { vp: { ...vp, cssW, cssH }, v, G };
}

/**
 * Warm caches for a render of `vp` in idle time (main.js calls it for the next zoom steps). The atlas needs none
 * (its model is built once, its textures are screen-scale); registered layers with a warm(ctx, vp, w, o) get it
 * called with the same o as draw().
 */
export function warmSprites(ctx, vp, w, opts = {}) {
  const { grid } = w;
  const Rpx = grid.R * vp.s;
  atlasModel(w);
  const layers = (opts.layers || []).filter((l) => typeof l.warm === "function" && layerActive(l, Rpx));
  if (layers.length) {
    const { r0, r1, c0, c1 } = grid.range(vp.x0, vp.y0, vp.x1, vp.y1);
    const cells = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) cells.push(r * grid.cols + c);
    const lo = layerOpts(ctx, vp, w, opts, { cells, range: { r0, r1, c0, c1 } });
    for (const l of layers) {
      ctx.save();
      lo.world();
      try {
        l.warm(ctx, vp, w, lo);
      } catch (err) {
        layerError(l, "warm", err);
      }
      ctx.restore();
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

export function hexPath(ctx, grid, i, f = 1) {
  const x = grid.cx(i), y = grid.cy(i);
  ctx.beginPath();
  ctx.moveTo(x + grid.corners[0][0] * f, y + grid.corners[0][1] * f);
  for (let k = 1; k < 6; k++) ctx.lineTo(x + grid.corners[k][0] * f, y + grid.corners[k][1] * f);
  ctx.closePath();
}


// --- resources (screen space) --------------------------------------------------------------------------------------

export const RESOURCE_MIN_RPX = 11; // below this only each state's headline sites show (overview mode)
const RESOURCE_OVERVIEW_MIN_RPX = 2.5; // nothing at all below this
const RESOURCE_OVERVIEW_PER_STATE = 2;
const WINDMILL_MIN_RPX = 20; // about z 2.9 at 1440 × 900

// The atlas tints of the resource badges (NOTES §18): hand-colouring under the ink, in the palette of §1, instead
// of resources.json's bright usaciv colours. Fuel reads from the glyph first and the tint second.
export const RESOURCE_TINT = {
  nuclear: "#d9b45a", coal_plant: "#9a8a76", gas_plant: "#d4917c", power_plant: "#c2b08e",
  gas_field: "#8fb3b9", salt: "#bfc8c9", wind_offshore: "#9cb98a", wind_onshore: "#9cb98a", windmill: "#e0c46a",
};
/** Draw options for a resource item's badge (drawIcon): the atlas badge in its tint, muted when closed. */
export function resourceBadge(t, it) {
  return { atlas: "round", bg: RESOURCE_TINT[t.id] || "#d9c9a0", muted: it?.status === "closed" };
}
// Slots inside a hex (in R units) for 1, 2 and 3 icons; city cells push them off the skyline.
const RES_SLOTS = {
  free: [[[0, 0.08]], [[-0.36, 0.12], [0.36, 0.12]], [[-0.4, 0.22], [0.4, 0.22], [0, -0.34]]],
  city: [[[0.46, 0.4]], [[0.46, 0.4], [-0.46, 0.4]], [[0.46, 0.4], [-0.46, 0.4], [0, 0.66]]],
};

/** Icon diameter (css px) for a resource at this zoom; very large sites get a boost. */
export function resourceIconSize(Rpx, norm = 0) {
  if (Rpx < RESOURCE_MIN_RPX) return 13 + 2 * smoothstep(RESOURCE_OVERVIEW_MIN_RPX, RESOURCE_MIN_RPX, Rpx) + 2 * smoothstep(0.6, 1, norm);
  const base = Math.max(16, Math.min(24, 16 + (Rpx - RESOURCE_MIN_RPX) * 0.2));
  return base + 5 * smoothstep(0.45, 1, norm);
}

// Zoomed out: each state's few headline sites, so the resource layer still says something at the national view.
// Per state: the biggest site of each type (relative to the largest site of that type nationally), then up to
// RESOURCE_OVERVIEW_PER_STATE of distinct types, with types already picked often elsewhere discounted so the
// overview isn't a wall of coal plants. Cached on the prepared resources as Map<cell, item>.
function overviewItems(w, filter = null, sig = "") {
  const res = w.resources;
  if (res.overview && res.overviewSig === sig) return res.overview;
  const owner = w.raw.owner;
  const cand = new Map(); // state -> Map<type, item>
  for (const [i, list] of res.byCell) {
    const st = owner[i];
    if (st == null || st < 0) continue;
    if (!cand.has(st)) cand.set(st, new Map());
    const m = cand.get(st);
    for (const it of list) {
      if (filter && !filter(it)) continue;
      if (res.typeById.get(it.type)?.category === "heritage") continue; // the overview shows energy and minerals
      const cur = m.get(it.type);
      const sc = (x) => (res.norm.get(x) ?? 0) * (x.status === "closed" ? 0.4 : 1);
      if (!cur || sc(it) > sc(cur)) m.set(it.type, it);
    }
  }
  const used = new Map();
  const out = new Map();
  const states = [...cand.keys()].sort((a, b) => a - b);
  for (let round = 0; round < RESOURCE_OVERVIEW_PER_STATE; round++) {
    for (const st of states) {
      const m = cand.get(st);
      let best = null, bestScore = 0.02;
      for (const it of m.values()) {
        if (out.has(it.cell)) continue;
        const score = (res.norm.get(it) ?? 0) * (it.status === "closed" ? 0.4 : 1) * 0.8 ** (used.get(it.type) ?? 0);
        if (score > bestScore) { best = it; bestScore = score; }
      }
      if (!best) continue;
      out.set(best.cell, best);
      m.delete(best.type);
      used.set(best.type, (used.get(best.type) ?? 0) + 1);
    }
  }
  res.overview = out;
  res.overviewSig = sig;
  return out;
}

/** A predicate for app.state.resourceFilter ({types?: Set<typeId>, minValue?: number}), or null for "all". */
export function resourcePredicate(f) {
  if (!f || (!f.types && !(f.minValue > 0))) return null;
  return (it) => (!f.types || f.types.has(it.type)) && (!(f.minValue > 0) || (Number.isFinite(it.value) && it.value >= f.minValue));
}
/** A string that changes whenever the filter's effect changes (for cache keys). */
export function resourceFilterSig(f) {
  if (!f) return "";
  return `${f.types ? [...f.types].sort().join(",") : "*"}|${f.minValue ?? ""}`;
}

function drawResources(ctx, vp, w, r0, r1, c0, c1, Rpx, filterSpec = null, occupied = [], plates = [], tokens = new Map()) {
  if (Rpx < RESOURCE_OVERVIEW_MIN_RPX) return [];
  const filter = resourcePredicate(filterSpec);
  const overview = Rpx < RESOURCE_MIN_RPX ? overviewItems(w, filter, resourceFilterSig(filterSpec)) : null;
  const { grid } = w;
  const R = grid.R;
  const { typeById, byCell, norm } = w.resources;
  const perCell = overview ? 1 : Rpx < 26 ? 1 : Rpx < 42 ? 2 : 3;
  const badges = !overview && Rpx >= 24;
  const toS = (x, y) => [(x - vp.x0) * vp.s, (y - vp.y0) * vp.s];

  // Visible cells, best first (the first item of each list is that cell's best), so the most important
  // sites win the screen-space declutter below.
  const cells = [];
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const i = r * grid.cols + c;
      if (overview) {
        const it = overview.get(i);
        if (it) cells.push([i, [it]]);
        continue;
      }
      let list = byCell.get(i);
      if (list && filter) list = list.filter(filter);
      // the historic windmills (31 hexes, mostly in Holland) join only once the hexes are big enough (NOTES §18)
      if (list && Rpx < WINDMILL_MIN_RPX) list = list.filter((it) => it.type !== "windmill");
      if (list && list.length) cells.push([i, list]);
    }
  }
  // a closed site (the Groningen field) gives way to working ones
  const shut = (it) => (it.status === "closed" ? 1.5 : 0);
  const prio = overview ? (it) => shut(it) - (norm?.get(it) ?? 0) : (it) => typeById.get(it.type).cat * 2 + shut(it) - (norm?.get(it) ?? 0);
  cells.sort((a, b) => prio(a[1][0]) - prio(b[1][0]));

  const placed = []; // [x, y, r]
  // Zoomed out, icons keep clear of each other (fewer, more important ones); zoomed in they may touch. Badges the
  // site layers placed first (wonders, ports, airports) are kept clear of too, and so are the city dots.
  const gap = overview ? 1.6 ** 2 : (1.45 - 0.55 * smoothstep(13, 34, Rpx)) ** 2;
  const dots = []; // the city dots, kept clear at their own size
  for (const [cell] of w.cityByCell) {
    const [sx, sy] = toS(grid.cx(cell), grid.cy(cell));
    if (sx > -20 && sy > -20 && sx < vp.cssW + 20 && sy < vp.cssH + 20) dots.push([sx, sy, 4.5]);
  }
  const clear = (list, x, y, r, k) => list.every(([px, py, pr]) => (px - x) ** 2 + (py - y) ** 2 > (pr + r) ** 2 * k);
  const offPlates = (x, y, r) => plates.every((b) => x + r < b[0] || x - r > b[2] || y + r < b[1] || y - r > b[3]);
  const free = (x, y, r) => clear(placed, x, y, r, gap) && clear(occupied, x, y, r, 1.1) && clear(dots, x, y, r, 1) && offPlates(x, y, r);
  const draws = [], extras = [];
  for (const [i, list] of cells) {
    const n = Math.min(perCell, list.length);
    const city = w.cityByCell.has(i), tok = tokens.get(i);
    const slots = overview && !city ? [[0, 0]] : RES_SLOTS[city ? "city" : "free"][n - 1];
    let shown = 0, last = null;
    for (let k = 0; k < n; k++) {
      const it = list[k];
      const size = resourceIconSize(Rpx, norm?.get(it) ?? 0);
      const [cx, cy] = toS(grid.cx(i), grid.cy(i));
      let sx, sy;
      if (tok) {
        // on a city token: the first free spot on its rim, below and beside the buildings, off the other tokens
        const at = rimSpots(Rpx, size / 2).find(([ox, oy]) => free(cx + ox, cy + oy, size / 2) && offTokens(tokens, cx + ox, cy + oy, size / 2, i));
        if (!at) continue;
        [sx, sy] = [cx + at[0], cy + at[1]];
      } else {
        let [ox, oy] = [slots[k][0] * R * vp.s, slots[k][1] * R * vp.s];
        // in a city hex the badge stands beside the city dot, however small the hex is on screen
        const d = Math.hypot(ox, oy), need = city ? size * 0.5 + 6 : 0;
        if (d > 0 && d < need) { ox *= need / d; oy *= need / d; }
        [sx, sy] = [cx + ox, cy + oy];
        if (!free(sx, sy, size / 2)) continue;
      }
      placed.push([sx, sy, size / 2]);
      draws.push({ it, sx, sy, size, dim: w.dim && w.dim[i] });
      shown++;
      last = [sx, sy, size];
    }
    if (badges && last && list.length > shown) extras.push([last, list.length - shown]);
  }

  // Draw lowest priority first so the important ones sit on top where they touch.
  for (let k = draws.length - 1; k >= 0; k--) {
    const { it, sx, sy, size, dim } = draws[k];
    const t = typeById.get(it.type);
    if (dim) ctx.globalAlpha = 0.45;
    const id = t.icon || `r-${t.id}`;
    if (!hasIcon(id) || !drawIcon(ctx, id, sx, sy, size, resourceBadge(t, it))) {
      ctx.beginPath();
      ctx.arc(sx, sy, size / 2, 0, Math.PI * 2);
      ctx.fillStyle = P.panel;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = P.ink;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // "+2": more sites in the hex than fit; a small paper tab with an ink rule, figures in Garamond
  ctx.font = "500 10px 'EB Garamond', Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const [[sx, sy, size], n] of extras) {
    const text = `+${n}`;
    const bw = Math.max(13, ctx.measureText(text).width + 6), bh = 11;
    const bx = sx + size * 0.3, by = sy - size * 0.5 - 2;
    pill(ctx, bx, by, bw, bh);
    ctx.fillStyle = P.panel;
    ctx.fill();
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = P.ink;
    ctx.stroke();
    ctx.fillStyle = P.ink;
    ctx.fillText(text, bx + bw / 2, by + bh / 2 + 0.5);
  }
  for (const d of draws) occupied.push([d.sx, d.sy, d.size / 2]);
  // Where each icon landed, in km (so hit tests and highlight rings survive pans of the cached layer).
  return draws.map((d) => ({ item: d.it, x: vp.x0 + d.sx / vp.s, y: vp.y0 + d.sy / vp.s, r: d.size / 2 }));
}

function pill(ctx, x, y, w, h) {
  const r = h / 2;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x + r, y + h);
  ctx.arc(x + r, y + r, r, Math.PI / 2, (3 * Math.PI) / 2);
  ctx.closePath();
}

// --- lens band edge ------------------------------------------------------------------------------------------------

// A thin bright line where in-band cells meet dimmed cells, so the selected range reads as a region.
function drawBandEdge(ctx, w, r0, r1, c0, c1, s) {
  const { grid, dim } = w;
  const owner = w.raw.owner;
  ctx.beginPath();
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const i = r * grid.cols + c;
      if (owner[i] < 0 || dim[i]) continue;
      const x = grid.cx(i), y = grid.cy(i);
      for (let d = 0; d < 6; d++) {
        const j = grid.neighbour(i, d);
        if (j < 0 || owner[j] < 0 || !dim[j]) continue;
        const [ax, ay] = grid.corners[d], [bx, by] = grid.corners[(d + 1) % 6];
        ctx.moveTo(x + ax, y + ay);
        ctx.lineTo(x + bx, y + by);
      }
    }
  }
  ctx.lineCap = "round";
  ctx.strokeStyle = "rgba(244,234,208,.85)";
  ctx.lineWidth = 3 / s;
  ctx.stroke();
  ctx.strokeStyle = P.ink;
  ctx.lineWidth = 1.3 / s;
  ctx.stroke();
}

// --- per-frame overlay ------------------------------------------------------------------------------------------

const reducedMotion = (() => {
  try {
    return matchMedia("(prefers-reduced-motion: reduce)");
  } catch {
    return { matches: false };
  }
})();
const stillPage = () => reducedMotion.matches || (typeof document !== "undefined" && document.body?.classList.contains("still"));

// A selected province inks its border in over SELECT_ANIM_MS, then rests, so an idle map draws nothing.
const SELECT_ANIM_MS = 650;
let selAnim = { key: null, t0: 0 };

/** True while the overlay animates (the selected province's border inking in); main keeps requesting frames. */
export function isAnimating(state) {
  if (state?.selectedState == null || stillPage()) return false;
  return selAnim.key !== state.selectedState || performance.now() - selAnim.t0 < SELECT_ANIM_MS;
}

// A province as the hex model draws it (NOTES §15): its area (hexes plus the wedges the smoothed coast hands it),
// its hex-edge border with other land, its stretch of the smoothed coast, and the length for the ink-in.
const provPaths = new WeakMap();
function provincePath(w, si) {
  let m = provPaths.get(w);
  if (!m) provPaths.set(w, (m = new Map()));
  if (m.has(si)) return m.get(si);
  const H = atlasModel(w).hex;
  let out = null;
  if (H.prov[si]) {
    const outside = new Path2D();
    outside.rect(-1e4, -1e4, 2e4 + w.raw.width, 2e4 + w.raw.height);
    outside.addPath(H.prov[si]);
    out = { area: H.prov[si], outside, edge: H.provEdge[si], coast: H.provCoast[si], len: H.provLen[si] };
  }
  m.set(si, out);
  return out;
}

// A city's gemeente as hexes (cities.json `footprint`, else its anchor hex): the fill and the outer hex edges. Cached.
const footprints = new WeakMap();
function footprintPath(w, city) {
  let fp = footprints.get(city);
  if (fp) return fp;
  const { grid } = w;
  const cells = Array.isArray(city.footprint) && city.footprint.length ? city.footprint : [city.cell];
  const set = new Set(cells);
  const area = new Path2D(), edge = new Path2D();
  const C = grid.corners;
  for (const i of set) {
    const x = grid.cx(i), y = grid.cy(i);
    area.moveTo(x + C[0][0], y + C[0][1]);
    for (let k = 1; k < 6; k++) area.lineTo(x + C[k][0], y + C[k][1]);
    area.closePath();
    for (let d = 0; d < 6; d++) {
      if (set.has(grid.neighbour(i, d))) continue;
      edge.moveTo(x + C[d][0], y + C[d][1]);
      edge.lineTo(x + C[(d + 1) % 6][0], y + C[(d + 1) % 6][1]);
    }
  }
  fp = { area, edge };
  footprints.set(city, fp);
  return fp;
}

// Selected province (the rest under a parchment veil, its border in vermilion), the hovered province's border, the
// hover outline and the selected city's gemeente. ctx is in world transform. `now` (ms) drives the ink-in; now === 0 (share images) draws it still.
export function drawOverlay(ctx, cam, w, state, now = performance.now()) {
  const { grid } = w;
  const s = cam.scale;
  const si = state.selectedState != null ? stateIndex(w, state.selectedState) : -1;
  if (now && selAnim.key !== state.selectedState) selAnim = { key: state.selectedState, t0: now };
  const p = !now || stillPage() ? 1 : Math.min(1, Math.max(0, (now - selAnim.t0) / SELECT_ANIM_MS));
  if (si >= 0) {
    const pp = provincePath(w, si);
    if (pp) {
      const H = atlasModel(w).hex, big = [-1e4, -1e4, 2e4 + w.raw.width, 2e4 + w.raw.height];
      // a parchment veil over everything but the province's own (smoothed) land
      ctx.save();
      ctx.fillStyle = "rgba(239,229,200,.46)";
      ctx.save();
      ctx.clip(H.water, "evenodd");
      ctx.fillRect(...big);
      ctx.restore();
      ctx.clip(H.land, "evenodd");
      ctx.clip(pp.outside, "evenodd");
      ctx.fillRect(...big);
      ctx.restore();
      // its border in vermilion: the hex edges inside the land, the coast inside the province
      const e = p < 1 ? 1 - Math.pow(1 - p, 3) : 1;
      const ink = (path) => {
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        if (e < 1) ctx.setLineDash([pp.len * e, pp.len]);
        ctx.strokeStyle = "rgba(244,234,208,.9)";
        ctx.lineWidth = 4.2 / s;
        ctx.stroke(path);
        ctx.strokeStyle = P.verm;
        ctx.lineWidth = 1.8 / s;
        ctx.stroke(path);
      };
      ctx.save();
      ctx.clip(H.land, "evenodd");
      ink(pp.edge);
      ctx.restore();
      ctx.save();
      ctx.clip(pp.area);
      ink(pp.coast);
      ctx.restore();
    }
  }
  // Hovered province (a click cue): its border in a quiet ink line, unless it is the selected one.
  const hi = state.hoverState != null && state.hoverState !== si ? state.hoverState : -1;
  if (hi >= 0) {
    const pp = provincePath(w, hi);
    if (pp) {
      const H = atlasModel(w).hex;
      ctx.save();
      ctx.fillStyle = "rgba(255,249,232,.16)"; // the province lifts a little, like paper catching the light
      ctx.fill(pp.area);
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.strokeStyle = P.inkA(0.62);
      ctx.lineWidth = 1.6 / s;
      ctx.save();
      ctx.clip(H.land, "evenodd");
      ctx.stroke(pp.edge);
      ctx.restore();
      ctx.clip(pp.area);
      ctx.stroke(pp.coast);
      ctx.restore();
    }
  }
  // The selected city's gemeente (its footprint hexes): a light vermilion wash inside a vermilion outline.
  const city = state.selectedCity;
  if (city && city.cell != null) {
    const fp = footprintPath(w, city);
    ctx.lineJoin = "round";
    ctx.fillStyle = "rgba(168,67,42,.10)";
    ctx.fill(fp.area);
    ctx.strokeStyle = "rgba(244,234,208,.9)";
    ctx.lineWidth = 4 / s;
    ctx.stroke(fp.edge);
    ctx.strokeStyle = P.verm;
    ctx.lineWidth = 1.7 / s;
    ctx.stroke(fp.edge);
  }
  if (state.hoverCell >= 0) {
    hexPath(ctx, grid, state.hoverCell);
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(244,234,208,.75)";
    ctx.lineWidth = 3 / s;
    ctx.stroke();
    ctx.strokeStyle = P.inkA(0.8);
    ctx.lineWidth = 1.1 / s;
    ctx.stroke();
  }
}
