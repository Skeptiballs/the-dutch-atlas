// Canvas names of the atlas (NOTES §2, §4, §6): the neighbours, seas and lakes in italic, rivers in italic along their
// smoothed course, provinces in spaced small caps. Drawn into the static cache after the map; boxes never overlap.
import { P, FONT_SC, FONT_IT, clamp, lerp } from "./paper.js";

// minimum zoom (× the home fit) per river name
const RIVER_LBL = {
  Waal: 0, Maas: 0, IJssel: 0, Lek: 0.95, Nederrijn: 0.95, "Nieuwe Waterweg": 2.6, Noordzeekanaal: 2.2, "Amsterdam-Rijnkanaal": 2.6,
  "Oude Maas": 3, "Nieuwe Maas": 3.5, "Nieuwe Merwede": 3.2, "Boven-Merwede": 4.5, "Hollandsche IJssel": 4, Twentekanaal: 3,
  "Zwarte Water": 4, "Overijsselse Vecht": 3.2, "Utrechtse Vecht": 4, Amstel: 4.5, Eem: 4.5, Spaarne: 5, Julianakanaal: 3.5,
  "Maas-Waalkanaal": 4, Merwedekanaal: 4.5, "Noordhollandsch Kanaal": 3.5, "Schelde-Rijnverbinding": 3.5, "Kanaal door Walcheren": 4,
  "Kanaal door Zuid-Beveland": 4, "Kanaal Gent-Terneuzen": 3.2, "Oude IJssel": 3.5, Spui: 4, "Dordtsche Kil": 5,
};
const boxHit = (a, list) => list.some((b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]);
function haloText(ctx, t, x, y, halo = 3) {
  if (halo) {
    ctx.lineJoin = "round";
    ctx.strokeStyle = P.halo;
    ctx.lineWidth = halo;
    ctx.strokeText(t, x, y);
  }
  ctx.fillText(t, x, y);
}

/**
 * Draw the names into ctx (reset to css px). v: geom.js view, G: buildGeom(), M: atlasModel().
 * opts: {lens, blockers: [[x0, y0, x1, y1]] css px boxes to avoid, soft: boxes that every name but the seas and the
 * great lakes avoids (the map's badges, NOTES §18: Noordzee, Waddenzee and IJsselmeer keep their places), edge: css px
 * kept clear at the canvas edges}
 */
export function renderLabels(ctx, v, G, M, opts = {}) {
  const z = v.z, W = v.w, H = v.h, e = opts.edge ?? 6;
  ctx.save();
  ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  const spaced = "letterSpacing" in ctx;
  const setLS = (px) => { if (spaced) ctx.letterSpacing = `${px}px`; };
  const placed = (opts.blockers || []).slice();
  const soft = opts.soft || [];
  const inside = (b) => b[0] >= e && b[1] >= e && b[2] <= W - e && b[3] <= H - e;
  const put = (b, hard = false) => {
    if (!inside(b) || boxHit(b, placed) || (!hard && boxHit(b, soft))) return false;
    placed.push(b);
    return true;
  };

  // the neighbours
  ctx.fillStyle = P.inkA(0.5);
  for (const c of M.countryLabels) {
    ctx.font = `${c.size}px ${FONT_SC}`;
    setLS(7);
    const x = v.X(c.xy[0]), y = v.Y(c.xy[1]), tw = ctx.measureText(c.n).width;
    const box = c.rot ? [x - c.size, y - tw / 2, x + c.size, y + tw / 2] : [x - tw / 2, y - c.size, x + tw / 2, y + c.size];
    if (!put(box)) continue;
    ctx.save();
    ctx.translate(x, y);
    if (c.rot) ctx.rotate((c.rot * Math.PI) / 180);
    haloText(ctx, c.n, 3.5, 0, 0); // letterSpacing trails the last glyph: shift by half of it
    ctx.restore();
  }

  // seas and lakes
  for (const wl of M.waterLabels) {
    if (z < wl.z) continue;
    ctx.fillStyle = P.inkA(opts.lens ? 0.6 : 0.72);
    ctx.font = `italic ${wl.size}px ${FONT_IT}`;
    setLS(wl.ls);
    const tw = ctx.measureText(wl.n).width;
    let ok = false, sx = 0, sy = 0;
    for (const [x, y] of [wl.xy, ...wl.altXY]) {
      sx = v.X(x);
      sy = v.Y(y);
      const rx = wl.rot ? Math.abs(Math.sin((wl.rot * Math.PI) / 180)) * tw * 0.5 : 0;
      const box = [sx - tw / 2 - 4, sy - wl.size - rx, sx + tw / 2 + 4, sy + wl.size * (wl.sub ? 1.6 : 0.8) + rx];
      if (put(box, wl.z === 0)) { ok = true; break; }
    }
    if (!ok) continue;
    ctx.save();
    ctx.translate(sx, sy);
    if (wl.rot) ctx.rotate((wl.rot * Math.PI) / 180);
    haloText(ctx, wl.n, wl.ls / 2, 0, 0);
    if (wl.sub) {
      ctx.font = `italic 12px ${FONT_IT}`;
      setLS(2.5);
      ctx.fillStyle = P.inkA(0.55);
      ctx.fillText(wl.sub, 1.25, wl.size * 0.95);
    }
    ctx.restore();
  }

  riverLabels(ctx, v, G, z, put, setLS);

  // provinces: spaced small caps, until the map is close enough for the towns to carry it
  if (z < 5 && !opts.lens) {
    const size = z < 1.3 ? 12.5 : 14;
    ctx.font = `${size}px ${FONT_SC}`;
    setLS(+(size * 0.22).toFixed(1));
    ctx.fillStyle = P.inkA(0.5);
    for (const pl of M.provLabels) {
      if (pl.z && z < pl.z) continue;
      const sx = v.X(pl.xy[0]), sy = v.Y(pl.xy[1]), tw = ctx.measureText(pl.n).width;
      if (!put([sx - tw / 2, sy - size / 2, sx + tw / 2, sy + size / 2])) continue;
      ctx.lineJoin = "round";
      ctx.strokeStyle = "rgba(241,231,203,.55)";
      ctx.lineWidth = 3;
      const dx = (size * 0.22) / 2;
      ctx.strokeText(pl.n, sx + dx, sy);
      ctx.fillText(pl.n, sx + dx, sy);
    }
  }
  setLS(0);
  ctx.restore();
  return placed;
}

// a course for the name: resampled every `step` px and averaged, never the pixel wiggles of the river
function smoothCourse(S, step) {
  const L = S.al[S.n - 1], m = Math.max(2, Math.ceil(L / step));
  let xs = [], ys = [], j = 0;
  for (let k = 0; k <= m; k++) {
    const s = (L * k) / m;
    while (j < S.n - 2 && S.al[j + 1] < s) j++;
    const f = (s - S.al[j]) / (S.al[j + 1] - S.al[j] || 1);
    xs.push(lerp(S.xs[j], S.xs[j + 1], f));
    ys.push(lerp(S.ys[j], S.ys[j + 1], f));
  }
  for (let pass = 0; pass < 2; pass++) {
    const nx = [], ny = [];
    for (let i = 0; i < xs.length; i++) {
      let sx = 0, sy = 0;
      for (let d = -3; d <= 3; d++) { const k = clamp(i + d, 0, xs.length - 1); sx += xs[k]; sy += ys[k]; }
      nx.push(sx / 7);
      ny.push(sy / 7);
    }
    xs = nx;
    ys = ny;
  }
  const al = new Float64Array(xs.length);
  for (let i = 1; i < xs.length; i++) al[i] = al[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
  return { xs, ys, al, n: xs.length };
}

function riverLabels(ctx, v, G, z, put, setLS) {
  for (const name in RIVER_LBL) {
    if (z < RIVER_LBL[name]) continue;
    const S0 = G.riv.S[name];
    if (!S0 || S0.n < 2) continue;
    const S = smoothCourse(S0, 5), r = S0.r, major = r.prio === 1 && r.w >= 1.0, size = major ? 13 : 11.5;
    const ls = major ? (name.length < 6 ? 1.6 : 2) : 1.1;
    ctx.font = `italic ${size}px ${FONT_IT}`;
    setLS(0);
    const chars = [...name], cw = chars.map((ch) => ctx.measureText(ch).width), total = cw.reduce((a, b) => a + b, 0) + ls * (chars.length - 1);
    const L = S.al[S.n - 1];
    if (L < total * 1.4) continue;
    const pt = (s) => {
      s = clamp(s, 0, L);
      let lo = 0, hi = S.n - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S.al[m] < s) lo = m; else hi = m; }
      const f = (s - S.al[lo]) / (S.al[hi] - S.al[lo] || 1);
      return [lerp(S.xs[lo], S.xs[hi], f), lerp(S.ys[lo], S.ys[hi], f)];
    };
    const dir = (s, d) => {
      const a = pt(s - d), b = pt(s + d), dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
      return [dx / l, dy / l];
    };
    const off = S0.core + 5.5 + size * 0.4;
    for (const fr of [0.5, 0.44, 0.56, 0.38, 0.62, 0.32, 0.68, 0.26, 0.74, 0.2, 0.8, 0.14, 0.86]) {
      const c = L * fr, s0 = c - total / 2, s1 = c + total / 2;
      if (s0 < 0 || s1 > L) continue;
      const A = pt(s0), B = pt(s1);
      const cl = Math.hypot(B[0] - A[0], B[1] - A[1]);
      if (cl < total * 0.88) continue;
      let dev = 0;
      for (let k = 1; k < 8; k++) {
        const Q = pt(s0 + ((s1 - s0) * k) / 8);
        dev = Math.max(dev, Math.abs((Q[0] - A[0]) * (B[1] - A[1]) - (Q[1] - A[1]) * (B[0] - A[0])) / cl);
      }
      if (dev > 2.5 + total * 0.07) continue;
      // above the water, reading left to right
      const flip = B[0] < A[0], d = Math.max(9, total * 0.22), glyphs = [];
      let s = flip ? s1 : s0, bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
      for (let k = 0; k < chars.length; k++) {
        const mid = flip ? s - cw[k] / 2 : s + cw[k] / 2;
        let [tx, ty] = dir(mid, d);
        if (flip) { tx = -tx; ty = -ty; }
        const P0 = pt(mid), x = P0[0] + ty * off, y = P0[1] - tx * off;
        glyphs.push([chars[k], x, y, Math.atan2(ty, tx)]);
        bx0 = Math.min(bx0, x - 6); by0 = Math.min(by0, y - 7); bx1 = Math.max(bx1, x + 6); by1 = Math.max(by1, y + 7);
        s = flip ? s - cw[k] - ls : s + cw[k] + ls;
      }
      if (!put([bx0, by0, bx1, by1])) continue;
      ctx.fillStyle = P.inkA(major ? 0.86 : 0.74);
      ctx.lineJoin = "round";
      ctx.strokeStyle = P.halo;
      ctx.lineWidth = 3;
      for (const [ch, x, y, a] of glyphs) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        ctx.strokeText(ch, 0, 0);
        ctx.fillText(ch, 0, 0);
        ctx.restore();
      }
      break;
    }
  }
}
