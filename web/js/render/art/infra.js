// The engraved overlays of phase 4 (docs/design/NOTES.md §10, §11, §18), ported from the prototype
// (docs/design/index.html drawRail, drawStations, drawWindParks, turbineTo) onto the app's static layers:
//
//   prepareRail(infra) → lines          drawRail(ctx, lines, vp, o)          railways, quiet, under the rivers
//   drawStations(ctx, stations, vp, o) → [{item, x, y, r}]                  small paper rings, busiest first
//   prepareParks(resources) → parks     drawParks(ctx, parks, vp, o) → hits  offshore wind: outlines, names, turbines
//   parkAt(parks, x, y) → park | null   point-in-outline test in map km
//   placeName(ctx, text, sx, sy, r, o, style) → box | null                 a site name under (or beside) its badge
//
// Everything is drawn in css px of the cache canvas (o.screen()), from map-km data, into the CACHED static map: no
// motion (the turbines are drawn still, each at its own blade angle). o.z is the zoom relative to the home fit.
import { P, FONT_SC, FONT_IT, clamp, hash2 } from "./paper.js";

const TAU = Math.PI * 2;
const boxHit = (a, list) => list.some((b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]);
const discHit = (a, list, pad = 1) => list.some(([x, y, r]) => x + r + pad > a[0] && x - r - pad < a[2] && y + r + pad > a[1] && y - r - pad < a[3]);

function bboxOf(rings) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rings) {
    for (let i = 0; i < r.length; i += 2) {
      if (r[i] < x0) x0 = r[i];
      if (r[i] > x1) x1 = r[i];
      if (r[i + 1] < y0) y0 = r[i + 1];
      if (r[i + 1] > y1) y1 = r[i + 1];
    }
  }
  return [x0, y0, x1, y1];
}
// Where a name may stand, in css px of the cache canvas: the part of it on screen now, inside the neatline (the cache
// reaches 160 px beyond the screen, and a name cut by the frame at the home view looks careless), else the canvas.
function nameBox(o) {
  const W = o.cssW ?? Infinity, H = o.cssH ?? Infinity, out = [8, 8, W - 8, H - 8];
  const cam = !o.snapshot && o.app?.cam;
  if (!cam || !(cam.w > 0)) return out;
  const [ax, ay] = o.toScreen(...cam.toWorld(0, 0)), [bx, by] = o.toScreen(...cam.toWorld(cam.w, cam.h));
  return [Math.max(out[0], ax + 18), Math.max(out[1], ay + 58), Math.min(out[2], bx - 18), Math.min(out[3], by - 18)];
}
const bbVisible = (bb, vp, padKm) => !(bb[2] < vp.x0 - padKm || bb[0] > vp.x1 + padKm || bb[3] < vp.y0 - padKm || bb[1] > vp.y1 + padKm);

// --- railways -----------------------------------------------------------------------------------------------------

const RAIL_CLASS = { main: 0, regional: 1, freight: 2 };

/** infrastructure.json → [{cls 0 main | 1 regional | 2 freight, pts, bb}] */
export function prepareRail(infra) {
  return (infra?.rail || []).filter((r) => Array.isArray(r.pts) && r.pts.length >= 4)
    .map((r) => ({ cls: RAIL_CLASS[r.class] ?? 1, pts: r.pts, bb: bboxOf([r.pts]) }));
}

// One smoothed path per class, in css px: vertices under 1.5 px apart dropped, corners rounded with quadratic
// midpoint curves.
function railPaths(lines, vp, o, want) {
  const out = [new Path2D(), new Path2D(), new Path2D()];
  const pad = 20 / vp.s;
  for (const l of lines) {
    if (!want[l.cls] || !bbVisible(l.bb, vp, pad)) continue;
    const p = l.pts, xs = [], ys = [];
    for (let i = 0; i < p.length; i += 2) {
      const [x, y] = o.toScreen(p[i], p[i + 1]);
      if (xs.length && i < p.length - 2 && Math.hypot(x - xs[xs.length - 1], y - ys[ys.length - 1]) < 1.5) continue;
      xs.push(x);
      ys.push(y);
    }
    if (xs.length < 2) continue;
    const Q = out[l.cls];
    Q.moveTo(xs[0], ys[0]);
    for (let i = 1; i < xs.length - 1; i++) Q.quadraticCurveTo(xs[i], ys[i], (xs[i] + xs[i + 1]) / 2, (ys[i] + ys[i + 1]) / 2);
    Q.lineTo(xs[xs.length - 1], ys[ys.length - 1]);
  }
  return out;
}

/**
 * The engraved railway (NOTES §11): a fine ink line over cross-ties (one wide dashed stroke, so the ties stay square
 * to the line on every curve). Main lines from the overview, regional from z 1.6, freight as a faint dash from 2.6.
 * Call inside the land clip, under the rivers. In lens mode the layer drops to 60%.
 */
export function drawRail(ctx, lines, vp, o) {
  const z = o.z, a = o.lens ? 0.6 : 1;
  const R = railPaths(lines, vp, o, [true, z >= 1.6, z >= 2.6]);
  ctx.save();
  ctx.lineJoin = "round";
  const track = (p, lw, al, tie, gap, tal) => {
    ctx.setLineDash([0.6, gap]);
    ctx.lineCap = "butt";
    ctx.strokeStyle = P.inkA(+(tal * a).toFixed(3));
    ctx.lineWidth = tie;
    ctx.stroke(p);
    ctx.setLineDash([]);
    ctx.lineCap = "round";
    ctx.strokeStyle = P.inkA(+(al * a).toFixed(3));
    ctx.lineWidth = lw;
    ctx.stroke(p);
  };
  if (z >= 2.6) {
    ctx.setLineDash([2.2, 2.4]);
    ctx.lineCap = "butt";
    ctx.strokeStyle = P.inkA(+(0.32 * a).toFixed(3));
    ctx.lineWidth = 0.55;
    ctx.stroke(R[2]);
    ctx.setLineDash([]);
  }
  if (z >= 1.6) track(R[1], 0.55, 0.46, 2.8, 6.5, 0.42);
  if (z < 1.6) track(R[0], 0.7, 0.5, 3, 5.5, 0.42);
  else track(R[0], 0.85, 0.62, 4, 5.2, 0.58);
  ctx.restore();
}

/**
 * Stations: small paper rings with an ink edge. Overview: each city's busiest station only; from z 1.6 every station
 * with 15,000 or more boardings and alightings; from 2.8 all. Busiest first; rings closer than 5.5 px are dropped.
 * Returns what was drawn, in map km (for hover).
 */
export function drawStations(ctx, stations, vp, o) {
  const z = o.z, list = [];
  for (const s of stations) {
    if (!(s.busiest || (z >= 1.6 && s.boardings >= 15000) || z >= 2.8)) continue;
    const [x, y] = o.toScreen(s.x, s.y);
    if (x < -5 || y < -5 || x > o.cssW + 5 || y > o.cssH + 5) continue;
    list.push([s.busiest ? 1 : 0, s.boardings || 0, x, y, s]);
  }
  list.sort((p, q) => q[0] - p[0] || q[1] - p[1]);
  const placed = [], p0 = new Path2D(), p1 = new Path2D(), r0 = z < 2.8 ? 1.7 : 2, drawn = [];
  for (const [m, , x, y, s] of list) {
    if (placed.some((q) => Math.abs(q[0] - x) < 5.5 && Math.abs(q[1] - y) < 5.5)) continue;
    placed.push([x, y]);
    const r = m ? r0 + 0.5 : r0, p = m ? p1 : p0;
    p.moveTo(x + r, y);
    p.arc(x, y, r, 0, TAU);
    drawn.push({ item: s, x: s.x, y: s.y, r: r + 2.5 });
  }
  ctx.save();
  ctx.fillStyle = P.seal;
  ctx.strokeStyle = P.inkA(o.lens ? 0.5 : 0.78);
  ctx.lineWidth = 0.7;
  ctx.fill(p0);
  ctx.stroke(p0);
  ctx.lineWidth = 0.85;
  ctx.fill(p1);
  ctx.stroke(p1);
  ctx.restore();
  return drawn;
}

// --- offshore wind parks -------------------------------------------------------------------------------------------

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L > 0 ? clamp(((px - ax) * dx + (py - ay) * dy) / L, 0, 1) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/**
 * resources.json wind_offshore items → parks: {item, name, op, polys: [{ring, op}], bb, small, turbines: [{x, y, d, ph}]}.
 * A polygon takes its part's status when outline and parts line up (Hollandse Kust West: VI operational, VII under
 * construction), else the family's. Only operational parks carry turbines. Each turbine gets the spacing d (km) at
 * which it joins the pattern: nested Poisson-disc thinning from 12 km down (÷1.2 a step), turbines deepest inside
 * their park first, one seed per park always shown. A view draws those with d × px-per-km ≥ the glyph gap, so the
 * overview is sparse and even, more join as the map zooms in, and none ever disappears (NOTES §10).
 */
export function prepareParks(resources) {
  const items = (resources?.items || []).filter((it) => it.type === "wind_offshore" && Array.isArray(it.outline));
  const parks = items.map((it, pi) => {
    const parts = Array.isArray(it.parts) && it.parts.length === it.outline.length ? it.parts : null;
    const polys = it.outline.map((poly, k) => ({
      rings: poly, op: (parts ? parts[k].status : it.status) === "operational",
    }));
    const rings = polys.flatMap((p) => p.rings);
    const bb = bboxOf(rings);
    const op = it.status === "operational";
    const turbines = [];
    const tp = op && Array.isArray(it.turbine_pts) ? it.turbine_pts : [];
    for (let i = 0; i < tp.length; i += 2) {
      const x = tp[i], y = tp[i + 1];
      let inner = Infinity;
      for (const r of rings) for (let k = 0; k < r.length; k += 2) {
        const k2 = (k + 2) % r.length;
        inner = Math.min(inner, segDist(x, y, r[k], r[k + 1], r[k2], r[k2 + 1]));
      }
      turbines.push({ x, y, d: 0, pri: inner + hash2(i, pi) * 0.05, ph: hash2(i + 3, pi * 7) * TAU });
    }
    const area = Number.isFinite(it.area_km2) ? it.area_km2 : (bb[2] - bb[0]) * (bb[3] - bb[1]);
    return { item: it, name: it.name, op, polys, bb, small: area < 50, turbines, offmap: !!it.offmap };
  });
  // nested Poisson-disc order over all turbines (the parks are far apart, so one pass serves them all)
  const all = parks.flatMap((p) => p.turbines.map((t) => ({ t, p })));
  all.sort((a, b) => b.t.pri - a.t.pri);
  const on = [];
  for (const p of parks) {
    const first = all.find((e) => e.p === p);
    if (first) { first.t.d = 1e9; on.push(first.t); }
  }
  for (let r = 12; r > 0.45; r /= 1.2) {
    for (const { t } of all) {
      if (t.d) continue;
      if (on.every((o2) => (o2.x - t.x) ** 2 + (o2.y - t.y) ** 2 >= r * r)) { t.d = r; on.push(t); }
    }
  }
  for (const { t } of all) if (!t.d) t.d = 0.4;
  return parks;
}

/** The park whose outline holds (x, y) in map km (even-odd over its rings), or null. */
export function parkAt(parks, x, y) {
  for (const p of parks) {
    if (x < p.bb[0] || x > p.bb[2] || y < p.bb[1] || y > p.bb[3]) continue;
    let inside = false;
    for (const poly of p.polys) for (const r of poly.rings) {
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
    if (inside) return p;
  }
  return null;
}

// A turbine in the engraving's weights: a tiny base, a hairline tower to the hub at 60% of the size, three slender
// blades 44% long (a straight leading edge, a curved trailing edge) round a pin-head hub. Added to shared paths.
function turbineTo(T, B, x, y, s, ang) {
  const h = s * 0.6, hy = y - h, L = s * 0.44, w = Math.max(0.45, s * 0.05);
  T.moveTo(x - 0.9, y);
  T.lineTo(x + 0.9, y);
  T.moveTo(x, y);
  T.lineTo(x, hy + 0.6);
  for (let k = 0; k < 3; k++) {
    const a = ang + k * 2.0944, ux = Math.cos(a), uy = Math.sin(a), nx = uy, ny = -ux;
    B.moveTo(x - nx * w * 0.35, hy - ny * w * 0.35);
    B.lineTo(x + ux * L, hy + uy * L);
    B.quadraticCurveTo(x + ux * L * 0.3 + nx * w * 2.1, hy + uy * L * 0.3 + ny * w * 2.1, x + nx * w * 0.5, hy + ny * w * 0.5);
    B.closePath();
  }
  B.moveTo(x + 0.85, hy);
  B.arc(x, hy, 0.85, 0, TAU);
}

/** The turbine glyph alone (for the legend and the Almanac), in css px at (x, y) = its foot. */
export function drawTurbineGlyph(ctx, x, y, size, ang = -Math.PI / 2 + 0.3) {
  const T = new Path2D(), B = new Path2D();
  turbineTo(T, B, x, y, size, ang);
  ctx.lineCap = "round";
  ctx.lineWidth = 0.6;
  ctx.strokeStyle = P.inkA(0.78);
  ctx.stroke(T);
  ctx.fillStyle = P.inkA(0.86);
  ctx.fill(B);
}

function ringsPath(o, rings, p = new Path2D()) {
  for (const r of rings) {
    let [lx, ly] = o.toScreen(r[0], r[1]);
    p.moveTo(lx, ly);
    for (let i = 2; i < r.length; i += 2) {
      const [x, y] = o.toScreen(r[i], r[i + 1]);
      if (i < r.length - 2 && Math.abs(x - lx) + Math.abs(y - ly) < 0.6) continue;
      p.lineTo(x, y);
      lx = x;
      ly = y;
    }
    p.closePath();
  }
  return p;
}

const haloText = (ctx, t, x, y, halo = 3) => {
  ctx.lineJoin = "round";
  ctx.strokeStyle = P.halo;
  ctx.lineWidth = halo;
  ctx.strokeText(t, x, y);
  ctx.fillText(t, x, y);
};

/**
 * Offshore wind parks (NOTES §10): operating parks an engraved dotted outline over a 30% paper wash that calms the
 * water-lining; parks under construction or planned a fainter dashed hairline, no wash, no turbines. One small italic
 * name per park, tried seaward first; the three parks under 50 km² are named from z 1.6. Then the still turbines.
 * Names go into o.boxes (the canvas names keep clear of them). Returns the drawn turbines' count.
 */
export function drawParks(ctx, parks, vp, o) {
  const s = vp.s, W = o.cssW, H = o.cssH, la = o.lens ? 0.7 : 1;
  const vis = parks.filter((p) => bbVisible(p.bb, vp, 30 / s));
  if (!vis.length) return 0;
  const op = new Path2D(), dev = new Path2D();
  for (const p of vis) for (const poly of p.polys) ringsPath(o, poly.rings, poly.op ? op : dev);
  ctx.save();
  ctx.lineJoin = "round";
  ctx.fillStyle = "rgba(244,236,214,.3)";
  ctx.fill(op, "evenodd");
  ctx.setLineDash([0.01, 2.7]);
  ctx.lineCap = "round";
  ctx.lineWidth = 1.15;
  ctx.strokeStyle = P.inkA(o.lens ? 0.45 : 0.66);
  ctx.stroke(op);
  ctx.setLineDash([3.2, 2.6]);
  ctx.lineCap = "butt";
  ctx.lineWidth = 0.6;
  ctx.strokeStyle = P.inkA(o.lens ? 0.25 : 0.4);
  ctx.stroke(dev);
  ctx.setLineDash([]);

  // names
  const sb = (bb) => {
    const [a, b] = o.toScreen(bb[0], bb[1]), [c, d] = o.toScreen(bb[2], bb[3]);
    return [a - 3, b - 3, c + 3, d + 3];
  };
  const outl = vis.map((p) => p.polys.flatMap((poly) => poly.rings.map((r) => sb(bboxOf([r])))));
  const names = [], nb = nameBox(o);
  ctx.font = `italic 11px ${FONT_IT}`;
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0.4px";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  vis.forEach((p, gi) => {
    if (p.small && o.z < 1.6) return;
    const [l, t, r, b] = sb(p.bb), cx = (l + r) / 2, cy = (t + b) / 2;
    if (r < 0 || l > W || b < 0 || t > H) return;
    const tw = ctx.measureText(p.name).width, hh = 6.5;
    const cands = [[l - 7 - tw / 2, cy], [cx, b + 5 + hh], [cx, t - 5 - hh], [r + 7 + tw / 2, cy]];
    // a name may sit inside a large outline (first choice for parks without turbines), never on another park
    if (r - l > tw * 1.2 && b - t > 30) cands.splice(p.op ? 1 : 0, 0, [cx, cy]);
    const others = outl.filter((_, j) => j !== gi).flat();
    for (const [x, y] of cands) {
      const box = [x - tw / 2 - 2, y - hh, x + tw / 2 + 2, y + hh];
      if (box[0] < nb[0] || box[2] > nb[2] || box[1] < nb[1] || box[3] > nb[3] || boxHit(box, others) || boxHit(box, o.boxes)) continue;
      ctx.fillStyle = P.inkA((p.op ? 0.7 : 0.5) * la);
      haloText(ctx, p.name, x, y, 3);
      o.boxes.push(box);
      names.push(box);
      break;
    }
  });
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";

  // turbines: the subset whose spacing keeps GAP px between glyphs; never under a name
  const th = clamp(7 + s * 0.45, 9.5, 18), GAP = 10 + th * 0.5;
  const T0 = new Path2D(), B0 = new Path2D(), T1 = new Path2D(), B1 = new Path2D();
  let nt = 0;
  for (const p of vis) {
    for (const t of p.turbines) {
      const q = t.d * s;
      if (q < GAP) continue;
      const [x, y0] = o.toScreen(t.x, t.y), y = y0 + th * 0.2;
      if (x < -20 || y < -10 || x > W + 20 || y > H + 30) continue;
      if (o.boxes.some((b) => x > b[0] - 5 && x < b[2] + 5 && y > b[1] - 2 && y < b[3] + th + 2)) continue;
      const full = q >= GAP * 1.2;
      turbineTo(full ? T1 : T0, full ? B1 : B0, x, y, th, t.ph);
      nt++;
    }
  }
  if (nt) {
    ctx.lineCap = "round";
    ctx.lineWidth = 0.6;
    for (const [T, B, a] of [[T0, B0, 0.62], [T1, B1, 1]]) {
      ctx.strokeStyle = P.inkA(+(0.78 * a * la).toFixed(3));
      ctx.stroke(T);
      ctx.fillStyle = P.inkA(+(0.86 * a * la).toFixed(3));
      ctx.fill(B);
    }
  }
  ctx.restore();
  return nt;
}

// --- site names ----------------------------------------------------------------------------------------------------

/**
 * A site's name next to its badge (badge centre sx, sy and radius r, css px): under it first, then right, left and
 * above; never over another name (o.boxes) or another badge (o.occupied, its own excepted), always inside the canvas.
 * style: {font, color, ls (letter spacing px), skipSelf: the badge's own disc, avoid: more [x0, y0, x1, y1] boxes to keep
 * clear of (the city tokens, for a badge on a city hex), lean: -1 | 1 (that badge stands left or right of the token's
 * centre)}. Returns the box or null.
 */
export function placeName(ctx, text, sx, sy, r, o, style = {}) {
  if (!text) return null;
  const nb = nameBox(o);
  ctx.save();
  ctx.font = style.font || `11px ${FONT_SC}`;
  const ls = style.ls ?? 0.5;
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${ls}px`;
  ctx.textBaseline = "middle";
  const tw = ctx.measureText(text).width, hh = 6.5;
  const lean = style.lean || 0; // a badge on a city token's rim: first under it, running away from the token
  const cands = [
    ...(lean ? [[sx - lean * r * 0.4, sy + r + 3 + hh, lean > 0 ? "left" : "right"]] : []),
    [sx, sy + r + 3 + hh, "center"], [sx + r + 4, sy, "left"], [sx - r - 4, sy, "right"], [sx, sy - r - 3 - hh, "center"],
  ];
  const others = o.occupied.filter((d) => d !== style.skipSelf);
  let out = null;
  for (const [x, y, align] of cands) {
    const x0 = align === "center" ? x - tw / 2 : align === "left" ? x : x - tw;
    const box = [x0 - 2, y - hh, x0 + tw + 2, y + hh];
    if (box[0] < nb[0] || box[1] < nb[1] || box[2] > nb[2] || box[3] > nb[3]) continue;
    if (boxHit(box, o.boxes) || boxHit(box, o.plates || []) || boxHit(box, style.avoid || []) || discHit(box, others)) continue;
    ctx.textAlign = align;
    ctx.fillStyle = style.color || P.inkA(0.82);
    haloText(ctx, text, align === "center" ? x + ls / 2 : x, y, 3);
    o.boxes.push(box);
    out = box;
    break;
  }
  ctx.restore();
  return out;
}

export { FONT_SC, FONT_IT };
