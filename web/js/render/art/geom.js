// Per-render geometry of the atlas: the model's hex-derived km paths moved into the css px of one canvas (the static
// cache or a share image). Also the river ribbons of NOTES §4 (over the generalised courses of §15): centripetal
// Catmull-Rom through the projected points, tapered filled ribbons, banks first and water second.
import { smooth } from "./paper.js";

/** A view onto a canvas: s css px per km, (x0, y0) the km point at the canvas's top-left, w x h css px. */
export function makeView(s, x0, y0, w, h, dpr = 1, fitScale = s) {
  return {
    s, x0, y0, w, h, dpr, z: s / (fitScale || s),
    X: (x) => (x - x0) * s, Y: (y) => (y - y0) * s,
    wx: (px) => x0 + px / s, wy: (py) => y0 + py / s,
  };
}
export const bbVis = (v, bb, m = 30) => v.X(bb[2]) > -m && v.X(bb[0]) < v.w + m && v.Y(bb[3]) > -m && v.Y(bb[1]) < v.h + m;

// --- rivers -----------------------------------------------------------------------------------------------------
function sampleCR(P, U) {
  const n = P.length / 2;
  if (n < 2) return null;
  const xs = [], ys = [], tx = [], ty = [], us = [];
  for (let i = 0; i < n - 1; i++) {
    const x1 = P[2 * i], y1 = P[2 * i + 1], x2 = P[2 * i + 2], y2 = P[2 * i + 3];
    const x0 = i > 0 ? P[2 * i - 2] : 2 * x1 - x2, y0 = i > 0 ? P[2 * i - 1] : 2 * y1 - y2;
    const x3 = i < n - 2 ? P[2 * i + 4] : 2 * x2 - x1, y3 = i < n - 2 ? P[2 * i + 5] : 2 * y2 - y1;
    const d1 = Math.sqrt(Math.hypot(x1 - x0, y1 - y0)) || 1e-3, d2 = Math.sqrt(Math.hypot(x2 - x1, y2 - y1)) || 1e-3, d3 = Math.sqrt(Math.hypot(x3 - x2, y3 - y2)) || 1e-3;
    const a1 = 3 * d1 * (d1 + d2), a2 = 3 * d3 * (d3 + d2);
    const b1x = (d1 * d1 * x2 - d2 * d2 * x0 + (2 * d1 * d1 + 3 * d1 * d2 + d2 * d2) * x1) / a1;
    const b1y = (d1 * d1 * y2 - d2 * d2 * y0 + (2 * d1 * d1 + 3 * d1 * d2 + d2 * d2) * y1) / a1;
    const b2x = (d3 * d3 * x1 - d2 * d2 * x3 + (2 * d3 * d3 + 3 * d3 * d2 + d2 * d2) * x2) / a2;
    const b2y = (d3 * d3 * y1 - d2 * d2 * y3 + (2 * d3 * d3 + 3 * d3 * d2 + d2 * d2) * y2) / a2;
    const L = Math.hypot(x2 - x1, y2 - y1), m = Math.max(1, Math.min(14, Math.ceil(L / 3)));
    for (let j = i === 0 ? 0 : 1; j <= m; j++) {
      const t = j / m, mt = 1 - t;
      xs.push(mt * mt * mt * x1 + 3 * mt * mt * t * b1x + 3 * mt * t * t * b2x + t * t * t * x2);
      ys.push(mt * mt * mt * y1 + 3 * mt * mt * t * b1y + 3 * mt * t * t * b2y + t * t * t * y2);
      let dx = 3 * mt * mt * (b1x - x1) + 6 * mt * t * (b2x - b1x) + 3 * t * t * (x2 - b2x);
      let dy = 3 * mt * mt * (b1y - y1) + 6 * mt * t * (b2y - b1y) + 3 * t * t * (y2 - b2y);
      let dl = Math.hypot(dx, dy);
      if (dl < 1e-6) { dx = x2 - x1; dy = y2 - y1; dl = Math.hypot(dx, dy) || 1; }
      tx.push(dx / dl);
      ty.push(dy / dl);
      us.push(U[i] + (U[i + 1] - U[i]) * t);
    }
  }
  const al = new Float64Array(xs.length);
  for (let i = 1; i < xs.length; i++) al[i] = al[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
  return { xs, ys, tx, ty, us, al, n: xs.length };
}
// A filled ribbon of half-width hw(u) along the samples, with round caps.
function ribbon(path, S, hw) {
  const n = S.n, H = new Float64Array(n);
  for (let i = 0; i < n; i++) H[i] = hw(S.us[i]);
  for (let i = 0; i < n; i++) {
    const x = S.xs[i] - S.ty[i] * H[i], y = S.ys[i] + S.tx[i] * H[i];
    if (i) path.lineTo(x, y); else path.moveTo(x, y);
  }
  {
    const i = n - 1, h = H[i], nx = -S.ty[i], ny = S.tx[i];
    for (let a = 1; a < 6; a++) {
      const th = (a * Math.PI) / 6, c = Math.cos(th), s = Math.sin(th);
      path.lineTo(S.xs[i] + h * (nx * c + S.tx[i] * s), S.ys[i] + h * (ny * c + S.ty[i] * s));
    }
  }
  for (let i = n - 1; i >= 0; i--) path.lineTo(S.xs[i] + S.ty[i] * H[i], S.ys[i] - S.tx[i] * H[i]);
  {
    const h = H[0], nx = -S.ty[0], ny = S.tx[0];
    for (let a = 1; a < 6; a++) {
      const th = (a * Math.PI) / 6, c = Math.cos(th), s = Math.sin(th);
      path.lineTo(S.xs[0] + h * (-nx * c - S.tx[0] * s), S.ys[0] + h * (-ny * c - S.ty[0] * s));
    }
  }
  path.closePath();
}
// Sources grow from 30% to full width over min(60% of the length, 75 km); branches, the Bovenrijn and canals don't.
const taperF = (r, u) => (r.taper ? 0.3 + 0.7 * smooth(0, Math.min(r.len * 0.6, 75), u) : 1);

function riverGeom(v, rivers) {
  const kW = 0.9 * Math.pow(v.s, 0.6);
  const R = { cas1: new Path2D(), cas2: new Path2D(), core: new Path2D(), S: {}, kW };
  for (const r of rivers) {
    if (!bbVis(v, r.bb, 40)) continue;
    const pts = [], U = [], p = r.pts, n = p.length / 2;
    let lx = -1e9, ly = -1e9;
    for (let i = 0; i < n; i++) {
      const x = v.X(p[2 * i]), y = v.Y(p[2 * i + 1]);
      if (i === 0 || i === n - 1 || Math.hypot(x - lx, y - ly) >= 1.4) { pts.push(x, y); U.push(r.cum[i]); lx = x; ly = y; }
    }
    const S = sampleCR(pts, U);
    if (!S) continue;
    const p2 = r.prio === 2, full = 0.5 * r.w * kW * (p2 ? 0.72 : 1);
    const hw = (u) => full * taperF(r, u);
    // the water core collapses smoothly into a single ink line as the river thins (no switch)
    const core = (u) => { const h = hw(u); return h * smooth(0.42, 0.85, h); };
    const bank = (u) => (p2 ? 0.4 : 0.52) * (0.6 + 0.4 * smooth(0.25, 1.0, hw(u)));
    ribbon(p2 ? R.cas2 : R.cas1, S, (u) => core(u) + bank(u));
    ribbon(R.core, S, core);
    S.core = core(r.len);
    S.r = r;
    R.S[r.name] = S;
  }
  return R;
}

/** Prio-2 rivers (and their names) appear from this zoom (x the home fit); the overview shows prio 1 only. */
export const RIVER_P2_Z = 1.8;

// A km Path2D of the model in the css px of view v.
const toView = (v) => {
  const m = new DOMMatrix([v.s, 0, 0, v.s, -v.x0 * v.s, -v.y0 * v.s]);
  return (p) => {
    const q = new Path2D();
    q.addPath(p, m);
    return q;
  };
};

/**
 * Geometry for view v from atlas model M: the model's hex-derived paths (model.js) moved into the view's css px,
 * the river ribbons and the dams. opts.masks (default true) also paints the water mask the water-lining is cut to
 * (a canvas of the view's device size): everything outside the smoothed hex land.
 */
export function buildGeom(M, v, { masks = true } = {}) {
  const t0 = performance.now();
  const H = M.hex, T = toView(v), g = { v };
  g.land = T(H.land); // even-odd
  g.water = T(H.water); // even-odd
  g.nl = T(H.nl);
  g.wet = T(H.wet); // the water hexes that are not open sea (coast, lake, tidal), with their wedges
  g.cls = {};
  for (const c in H.cls) g.cls[c] = T(H.cls[c]);
  g.prov = H.prov.map(T);
  g.provBand = H.provBand.map(T);
  g.delta = T(H.quiet); // the quiet waters (tidal and delta lakes), even-odd
  // the smoothed coast: the path the water-lines are struck from, and the shore ink
  g.shore = T(H.coast);
  g.inkNL = T(H.coastNL);
  g.inkForeign = T(H.coastForeign);
  g.nat = T(H.nat);
  g.inner = T(H.inner);
  g.dams = new Path2D();
  for (const d of M.dams) {
    g.dams.moveTo(v.X(d.pts[0]), v.Y(d.pts[1]));
    for (let i = 2; i < d.pts.length; i += 2) g.dams.lineTo(v.X(d.pts[i]), v.Y(d.pts[i + 1]));
  }
  g.riv = riverGeom(v, v.z < RIVER_P2_Z ? M.rivers.filter((r) => r.prio !== 2) : M.rivers);
  if (masks) {
    const W = Math.round(v.w * v.dpr), Hh = Math.round(v.h * v.dpr);
    const wm = document.createElement("canvas");
    wm.width = W;
    wm.height = Hh;
    const m = wm.getContext("2d");
    m.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    m.fillStyle = "#fff";
    m.fillRect(0, 0, v.w, v.h);
    m.globalCompositeOperation = "destination-out";
    m.fill(g.land, "evenodd");
    g.waterMask = wm;
  }
  g.ms = performance.now() - t0;
  return g;
}
