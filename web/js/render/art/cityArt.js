// City art at high zoom (docs/design/NOTES.md §20): from a hex radius of ART_MIN_RPX css px each of the 40 cities is
// drawn as a game token (cityToken.js): a cluster of buildings standing on a parchment hex plate on its own hex,
// instead of the dot over the urban stipple. Below that, and in lens mode, nothing changes.
//
// This module is the shared hook. It works out what the token needs to know about each city (its hex, the rivers
// that run past it), and registers two static layers that stamp one cached sprite per city, pass and zoom bucket:
//   ground  z 46: the plates, under the rivers, borders and names (and over the railways), so the atlas water runs over
//   over    z 53: what stands up or spans the water: the buildings, landmarks in elevation, bridges
// The banners ask artBox() where a drawing stands on screen, so the plate can sit beside it (render/banners.js); the
// site and resource badges on a city's hex ask tokenBoxes() and rimSpots() to stand on the token's rim, not on it.
//
// cityToken.js exports: id, layout(info, lod) → L (km geometry, cached per city and LOD; L.ox, L.oy is the sprite
// anchor, L.box = {ground, over} sprite boxes in km around it, L.keep the box the banner keeps clear of) and
// paint(g, L, info, pass, px) (g in km around the anchor; px = km per css px, for line weights).
import { atlasModel } from "./model.js";
import { P } from "./paper.js";
import { getSprite, drawSprite, spriteStats } from "./sprites.js";

export const ART_MIN_RPX = 40; // css px hex radius from which the cities are drawn
export const CLOSE_RPX = 70; // the finer layout (close zoom) from here
export const PLATE = 0.86; // the token's hex plate: corner radius × R (pointy-top, like the grid)

let impl = null; // cityToken.js, once loaded
const stats = { painted: 0, paintMs: 0, maxMs: 0, drawMs: 0 };
export const cityArtStats = () => ({ ...stats, sprites: spriteStats() });

/** Is the city art drawn at this zoom (hex radius in css px) and lens? */
export const artOn = (Rpx, lens) => !!impl && !lens && Rpx >= ART_MIN_RPX;
export const lodFor = (Rpx) => (Rpx >= CLOSE_RPX ? "close" : "near");

// --- per city ---------------------------------------------------------------------------------------------------------

const infos = new WeakMap(); // w → Map(id → info)

/**
 * What the token knows about a city (once per world): rank, population, its hex (the token stands on it), the rivers
 * near it with a ribbon half-width, the province wash and a seed.
 */
export function cityInfo(w, city) {
  let m = infos.get(w);
  if (!m) infos.set(w, (m = new Map()));
  let it = m.get(city.id);
  if (it) return it;
  const g = w.grid, R = g.R, cx = g.cx(city.cell), cy = g.cy(city.cell);
  const x0 = cx - R, y0 = cy - R, x1 = cx + R, y1 = cy + R;
  const M = atlasModel(w);
  const rivers = [];
  for (const r of M.rivers) {
    if (r.bb[2] < x0 - 1 || r.bb[0] > x1 + 1 || r.bb[3] < y0 - 1 || r.bb[1] > y1 + 1) continue;
    const p2 = r.prio === 2;
    // the atlas ribbon's half-width (core and bank, geom.js riverGeom) in km at scale s (css px per km)
    const hw = (s) => (0.5 * r.w * 0.9 * Math.pow(s, 0.6) * (p2 ? 0.72 : 1) + (p2 ? 0.4 : 0.52)) / s;
    // only the stretch near the city (a contiguous slice of the segments within 3 km of its hexes)
    const p = r.pts, near = (k) => p[k] > x0 - 3 && p[k] < x1 + 3 && p[k + 1] > y0 - 3 && p[k + 1] < y1 + 3;
    let k0 = -1, k1 = -1;
    for (let k = 0; k < p.length; k += 2) if (near(k)) { if (k0 < 0) k0 = k; k1 = k; }
    if (k0 < 0) continue;
    const pts = p.slice(Math.max(0, k0 - 2), Math.min(p.length, k1 + 4));
    if (pts.length < 4) continue;
    rivers.push({ name: r.name, kind: r.kind, prio: r.prio, w: r.w, pts, hw });
  }
  const owner = w.raw.owner[city.cell];
  it = {
    city, id: city.id, rank: city.ranks?.population ?? 40, pop: city.population || 0, cell: city.cell, cx, cy, R,
    bbox: [x0, y0, x1, y1], rivers, wash: P.wash[(owner >= 0 ? owner : 0) % P.wash.length], seed: hashStr(city.id),
  };
  m.set(city.id, it);
  return it;
}

const layouts = new Map(); // `${id}|${lod}` → L
function layoutOf(w, city, lod) {
  const k = `${impl.id}|${city.id}|${lod}`;
  let L = layouts.get(k);
  if (!L) layouts.set(k, (L = impl.layout(cityInfo(w, city), lod)));
  return L;
}

/**
 * Where the city's drawing stands on screen, [x0, y0, x1, y1] css px (the part the banner keeps clear of), or null
 * when the art is not drawn (zoomed out, or a lens).
 */
export function artBox(w, city, cam, lens) {
  const Rpx = w.grid.R * cam.scale;
  if (!artOn(Rpx, lens) || city.cell == null) return null;
  const L = layoutOf(w, city, lodFor(Rpx));
  const k = L.keep;
  if (!k) return null;
  const [ax, ay] = cam.toScreen(L.ox + k[0], L.oy + k[1]), [bx, by] = cam.toScreen(L.ox + k[2], L.oy + k[3]);
  return [ax, ay, bx, by];
}

/**
 * The token on a city's hex as css px boxes, for the site and resource badges on that hex and their names to keep
 * clear of: the plate's middle band, its lower tip, and its upper tip with everything that stands over it. toS(x, y)
 * maps km to the css px of the canvas being drawn. Null when the art is not drawn.
 */
export function tokenBoxes(w, city, Rpx, lens, toS) {
  if (!artOn(Rpx, lens) || city.cell == null) return null;
  const L = layoutOf(w, city, lodFor(Rpx));
  const r = PLATE * w.grid.R, a = r * 0.866, top = Math.min(-r, L.keep?.[1] ?? -r);
  return [[-a, -r / 2, a, r / 2], [-a / 2, r / 2, a / 2, r], [-a, top, a, -r / 2]].map(([x0, y0, x1, y1]) => {
    const [ax, ay] = toS(L.ox + x0, L.oy + y0), [bx, by] = toS(L.ox + x1, L.oy + y1);
    return [ax, ay, bx, by];
  });
}

/**
 * Where a badge of radius r (css px) goes on a city's hex while the token is drawn: offsets (css px) from the hex
 * centre, best first, on the plate's rim below and beside the buildings (never above them, where they stand up).
 */
export function rimSpots(Rpx, r) {
  const d = Math.max(0.9 * PLATE * Rpx + 0.35 * r, r + 7);
  return [45, 135, 90, 0, 180].map((a) => [d * Math.cos((a * Math.PI) / 180), d * Math.sin((a * Math.PI) / 180)]);
}

/** Is a badge disc (css px) clear of every token in `tokens` (cell → tokenBoxes) other than the one on hex `own`? */
export function offTokens(tokens, x, y, r, own) {
  for (const [cell, boxes] of tokens) {
    if (cell === own) continue;
    for (const b of boxes) if (x + r > b[0] && x - r < b[2] && y + r > b[1] && y - r < b[3]) return false;
  }
  return true;
}

// --- the static layers ------------------------------------------------------------------------------------------------

// Device px per km, rounded up to a sixth of an octave: a sprite is drawn at most 12% smaller than it was painted.
const bucket = (v) => 2 ** (Math.ceil(Math.log2(v) * 6 - 1e-9) / 6);

function drawPass(ctx, vp, w, o, pass, cities, warmOnly) {
  const t0 = performance.now();
  const lod = lodFor(o.Rpx), dpr = vp.dpr || 1, b = bucket(vp.s * dpr);
  const m = 1.5 * w.grid.R;
  let clipped = false;
  for (const city of cities) {
    if (city.cell == null) continue;
    const info = cityInfo(w, city), bb = info.bbox;
    if (bb[2] < vp.x0 - m || bb[0] > vp.x1 + m || bb[3] < vp.y0 - m || bb[1] > vp.y1 + m) continue;
    const L = layoutOf(w, city, lod);
    const box = L.box?.[pass];
    if (!box) continue;
    if (L.ox + box[2] < vp.x0 || L.ox + box[0] > vp.x1 || L.oy + box[3] < vp.y0 || L.oy + box[1] > vp.y1) continue;
    const key = `city:${impl.id}|${pass}|${city.id}|${lod}|${dpr}`;
    const spr = getSprite(key, b, { x0: box[0], y0: box[1], x1: box[2], y1: box[3] }, (g, upx) => {
      const p0 = performance.now();
      impl.paint(g, L, info, pass, dpr / upx);
      const ms = performance.now() - p0;
      stats.painted++;
      stats.paintMs += ms;
      stats.maxMs = Math.max(stats.maxMs, ms);
    });
    if (warmOnly) continue;
    if (pass === "ground" && !clipped) {
      o.clipLand(); // the ground stays on the land, behind the smoothed coast
      o.world();
      clipped = true;
    }
    drawSprite(ctx, spr, L.ox, L.oy, 1);
  }
  if (!warmOnly) stats.drawMs = performance.now() - t0;
}

/** Load the token module and register its two static layers. Returns a promise. */
export async function installCityArt(app) {
  try {
    impl = await import("./cityToken.js");
  } catch (err) {
    console.error("city art failed to load", err);
    return;
  }
  const cities = () => app.state.cities || [];
  for (const [pass, z] of [["ground", 46], ["over", 53]]) {
    app.registerStaticLayer({
      id: `cityart-${pass}`, z, minRpx: ART_MIN_RPX,
      visible: () => !app.state.lens,
      sig: () => impl.id,
      draw: (ctx, vp, w, o) => drawPass(ctx, vp, w, o, pass, cities(), false),
      warm: (ctx, vp, w, o) => drawPass(ctx, vp, w, o, pass, cities(), true),
    });
  }
  app.cityArt = { stats: cityArtStats, info: (c) => cityInfo(app.w, c) };
  app.invalidate();
}

// --- helpers for the token -------------------------------------------------------------------------------

export function hashStr(s) {
  let h = 2166136261;
  for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 16777619);
  return h >>> 0;
}
/** rgba() of a #rrggbb colour at alpha a. */
export function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
/** Distance from (x, y) to a polyline [x0, y0, x1, y1, ...] and the nearest point's tangent: {d, x, y, tx, ty}. */
export function nearestOnLine(pts, x, y) {
  let best = { d: Infinity, x: 0, y: 0, tx: 1, ty: 0 };
  for (let k = 0; k + 3 < pts.length; k += 2) {
    const ax = pts[k], ay = pts[k + 1], dx = pts[k + 2] - ax, dy = pts[k + 3] - ay, L2 = dx * dx + dy * dy || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
    const px = ax + t * dx, py = ay + t * dy, d = Math.hypot(x - px, y - py);
    if (d < best.d) {
      const l = Math.sqrt(L2);
      best = { d, x: px, y: py, tx: dx / l, ty: dy / l };
    }
  }
  return best;
}
/** How far (x, y) lies outside the nearest river ribbon (km; negative inside), at scale s. */
export function riverClear(info, x, y, s) {
  let best = Infinity;
  for (const r of info.rivers) {
    const n = nearestOnLine(r.pts, x, y);
    best = Math.min(best, n.d - r.hw(s));
  }
  return best;
}
