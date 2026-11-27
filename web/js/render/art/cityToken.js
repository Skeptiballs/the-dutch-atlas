// The city tokens (docs/design/NOTES.md §20): each of the 40 cities as one compact cluster of buildings standing on its
// own hex, like usaciv's city tiles but in ink and watercolour, painted once per zoom bucket into a sprite by cityArt.js.
//
//  * A parchment hex plate on the city's hex, a shade deeper than the map paper, the province's wash faint at its rim,
//    a fine ink edge and a light shadow: the token is part of the map (the urban stipple under it is gone). The atlas
//    rivers run over the plate.
//  * On it, in plan: the moat and green rampart of the walled towns (a star where there were bastions), canals, a pond.
//  * Standing on it, seen from the south and a little above (fronts true, depth going up and to the right): gabled and
//    stepped-gable houses in terraces, a church or the town's landmark (cityMarks.js), and for the bigger cities
//    flat-roofed blocks and towers in light ochre and warm grey. Iron-gall outlines, a wash per face, the east faces
//    and roof slopes hatched.
//  * The cluster grows with the population (town, city, large city, metropolis) in footprint, count and height; it
//    always stays on the one plate.
import { rgba, riverClear, nearestOnLine, PLATE } from "./cityArt.js";
import { tower, church, ridderzaal, burcht, skyline, cableBridge } from "./cityMarks.js";
import { P } from "./paper.js";
import { rng } from "./sprites.js";

export const id = "token";

const TAU = Math.PI * 2;
const BX = 0.36, BY = -0.5; // the oblique: one unit of depth goes this far right and up

// Size classes: cluster radius, house scale, height scale, modern blocks and towers.
const CLASSES = [
  { id: "town", min: 0, rho: 0.4, rows: 4, hk: 1, modern: 0, towers: 0 },
  { id: "city", min: 1.2e5, rho: 0.48, rows: 5, hk: 1.1, modern: 0.08, towers: 0 },
  { id: "large", min: 2e5, rho: 0.56, rows: 6, hk: 1.2, modern: 0.1, towers: 1 },
  { id: "metropolis", min: 5e5, rho: 0.66, rows: 7, hk: 1.3, modern: 0.22, towers: 3 },
];
const classOf = (pop) => CLASSES.reduce((c, k) => (pop >= k.min ? k : c), CLASSES[0]);

// Hand-set touches (the rest is generated): walls "star" | "moat"; mark: the landmark; modern: a new town.
const PROFILE = {
  GM0363: { fan: true, mark: { kind: "tower", style: "lantern", at: [-0.18, -0.2], h: 0.52 } }, // Amsterdam
  GM0599: { bridge: "erasmus", mark: null, post: true }, // Rotterdam
  GM0518: { hof: true, mark: { kind: "ridderzaal", at: [0.02, 0.02], h: 0.3 } }, // Den Haag
  GM0344: { canal: "ns", mark: { kind: "tower", style: "dom", at: [0.1, 0.02], h: 0.82 } }, // Utrecht
  GM0546: { walls: "star", rhine: true, mark: { kind: "burcht", at: [0, 0.04], h: 0.2 } }, // Leiden
  GM0193: { walls: "star", mark: { kind: "tower", style: "pepper", h: 0.5 } }, // Zwolle
  GM0796: { walls: "star", mark: { kind: "church", style: "spire", h: 0.56 } }, // 's-Hertogenbosch
  GM0150: { walls: "moat", mark: { kind: "tower", style: "lantern", h: 0.5 } }, // Deventer
  GM0014: { walls: "star", mark: { kind: "tower", style: "lantern", h: 0.62 } }, // Groningen
  GM0935: { walls: "moat", mark: { kind: "church", style: "spire", h: 0.5 } }, // Maastricht
  GM0758: { walls: "star", mark: { kind: "church", style: "spire", h: 0.56 } }, // Breda
  GM0034: { modern: true, lake: true, mark: null }, // Almere
  GM0637: { modern: true, mark: null }, // Zoetermeer
  GM0394: { modern: true, mark: null }, // Haarlemmermeer
  GM0362: { modern: true, mark: null }, // Amstelveen
  GM0392: { walls: "star", mark: { kind: "church", style: "spire", h: 0.52 } }, // Haarlem
  GM0503: { walls: "moat", mark: { kind: "tower", style: "spire", h: 0.52 } }, // Delft
  GM0361: { walls: "star", mark: { kind: "tower", style: "spire", h: 0.46 } }, // Alkmaar
  GM0080: { walls: "star", mark: { kind: "tower", style: "squat", h: 0.4 } }, // Leeuwarden
  GM0307: { walls: "moat", mark: { kind: "tower", style: "spire", h: 0.52 } }, // Amersfoort
  GM0505: { walls: "moat", mark: { kind: "tower", style: "squat", h: 0.42 } }, // Dordrecht
  GM0268: { walls: "moat", mark: { kind: "church", style: "lantern", h: 0.46 } }, // Nijmegen
};

const WALLS = ["#ead9b4", "#e3c9a2", "#dcb393", "#efe2c4", "#d9a586"];
const ROOFS = ["#b4563d", "#a34a34", "#bf6b4b", "#8f4a38", "#7f8890"];
// the modern blocks and towers: light ochre and warm grey washes, in the palette of the houses
const MODERN = ["#e9dcbd", "#ddd4c2", "#e5d5b1", "#d8cfbe"];
const WATER = "#c4d7d7";

// --- layout ----------------------------------------------------------------------------------------------------------

export function layout(info, lod) {
  const pr = { mark: { kind: "church", style: "spire", h: 0.4 + Math.min(0.12, info.pop / 4e6) }, ...(PROFILE[info.id] || {}) };
  const R = info.R, cls = classOf(info.pop), close = lod === "close";
  const Rg = rng(info.seed ^ (close ? 0x2545f491 : 0));
  const ox = info.cx, oy = info.cy; // the token stands on the city's hex
  const s = close ? 26.4 : 15;
  const L = { ox, oy, lod, plate: PLATE * R, water: [], walls: null, items: [], R };
  const free = (x, y, m = 0.02 * R) => riverClear(info, ox + x, oy + y, s) > m;

  // the town's waters, in plan on the plate
  const wet = []; // {x0, y0, x1, y1} boxes the houses keep off, or {line, hw}
  const rho = cls.rho * R;
  if (pr.fan) {
    // Amsterdam: three canals in a half-moon round the old centre, open to the IJ in the north
    for (const f of [0.34, 0.52, 0.7]) {
      const pts = [];
      for (let k = 0; k <= 20; k++) {
        const a = (k / 20) * Math.PI;
        pts.push(Math.cos(a) * f * rho * 1.25, -0.12 * R + Math.sin(a) * f * rho);
      }
      L.water.push({ line: pts, w: 0.032 * R });
      wet.push({ line: pts, hw: 0.03 * R });
    }
  }
  if (pr.canal === "ns") {
    const pts = [-0.06 * R, -0.7 * R, -0.04 * R, -0.2 * R, -0.08 * R, 0.25 * R, -0.05 * R, 0.7 * R];
    L.water.push({ line: pts, w: 0.04 * R });
    wet.push({ line: pts, hw: 0.04 * R });
  }
  if (pr.rhine) {
    const pts = [-0.72 * R, 0.06 * R, -0.2 * R, 0.02 * R, 0.2 * R, -0.04 * R, 0.72 * R, -0.02 * R];
    L.water.push({ line: pts, w: 0.035 * R });
    wet.push({ line: pts, hw: 0.04 * R });
  }
  if (pr.hof) {
    const b = [-0.26 * R, -0.2 * R, -0.04 * R, -0.08 * R];
    L.water.push({ rect: b });
    wet.push({ box: [b[0] - 0.02 * R, b[1] - 0.12 * R, b[2] + 0.02 * R, b[3] + 0.04 * R] });
  }
  if (pr.lake) {
    L.water.push({ ellipse: [0.05 * R, 0.2 * R, 0.24 * R, 0.09 * R] });
    wet.push({ box: [-0.22 * R, 0.08 * R, 0.32 * R, 0.33 * R] });
  }
  // walls: the moat and rampart round the cluster, a star where the town had bastions
  if (pr.walls) {
    const N = pr.walls === "star" ? 8 : 12, rw = rho + 0.06 * R, bh = pr.walls === "star" ? 0.09 * R : 0.02 * R;
    const del = (pr.walls === "star" ? 0.3 : 0.2) * (TAU / N), th0 = Rg() * TAU, pts = [];
    for (let k = 0; k < N; k++) {
      const th = th0 + (k * TAU) / N;
      for (const [r, a] of [[rw, th - del], [rw + bh * 0.4, th - del * 0.85], [rw + bh, th], [rw + bh * 0.4, th + del * 0.85], [rw, th + del]]) {
        pts.push(Math.cos(a) * r * 1.08, Math.sin(a) * r * 0.9);
      }
    }
    L.walls = { pts, moat: 0.045 * R, ramp: 0.03 * R };
  }

  // the landmark
  const items = L.items;
  let markBox = null;
  if (pr.mark) {
    const [mx, my] = pr.mark.at ? [pr.mark.at[0] * R, pr.mark.at[1] * R] : [0, 0.02 * R];
    const h = pr.mark.h * R;
    const w = pr.mark.kind === "church" ? h * 0.75 : pr.mark.kind === "burcht" ? h * 1.4 : pr.mark.kind === "ridderzaal" ? h * 0.9 : h * 0.25;
    const x0 = pr.mark.kind === "church" ? mx - w * 0.15 : mx - w / 2;
    markBox = [x0 - 0.02 * R, my - 0.16 * R, x0 + w + 0.02 * R, my + 0.03 * R];
    items.push({ kind: "mark", m: pr.mark, x: mx, y: my, h });
  }

  // houses in terraces, row by row (each row's front line), within the cluster's ellipse
  const sz = close ? 1 : 1.3;
  const rowP = 0.135 * R * sz, rx = rho * 1.12, ry = rho * 0.92;
  const towers = [];
  const hit = (x0, y0, x1, y1) => {
    if (markBox && x1 > markBox[0] && x0 < markBox[2] && y1 > markBox[1] && y0 < markBox[3]) return true;
    for (const w of wet) {
      if (w.box) { if (x1 > w.box[0] && x0 < w.box[2] && y1 > w.box[1] && y0 < w.box[3]) return true; continue; }
      for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1], [(x0 + x1) / 2, (y0 + y1) / 2]]) if (nearestOnLine(w.line, x, y).d < w.hw) return true;
    }
    for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) if (!free(x, y)) return true;
    return false;
  };
  for (let y = -ry + rowP * 0.9; y <= ry; y += rowP) {
    const half = rx * Math.sqrt(Math.max(0, 1 - (y / ry) ** 2));
    if (half < 0.06 * R) continue;
    let x = -half + Rg() * 0.04 * R;
    const d = rowP * 0.62;
    while (x < half - 0.05 * R) {
      const modern = pr.modern ? Rg() < 0.75 : pr.post ? Rg() < 0.4 : Rg() < cls.modern * (1 - Math.hypot(x / rx, y / ry) * 0.6);
      const w = (modern ? 0.1 + Rg() * 0.05 : 0.06 + Rg() * 0.035) * R * sz;
      if (x + w > half) break;
      const cen = 1 - Math.min(1, Math.hypot(x / rx, y / ry));
      const hk = cls.hk * (0.85 + 0.4 * cen);
      const h = (modern ? (0.1 + Rg() * 0.08) * (1 + cen) : 0.07 + Rg() * 0.035) * R * hk * (close ? 1 : 1.12);
      if (!hit(x, y - d, x + w, y)) {
        items.push({
          kind: modern ? "flat" : "house", x, y, w, d, h,
          roof: modern ? null : Rg() < 0.4 ? "step" : Rg() < 0.75 ? "gable" : "eave",
          wall: modern ? MODERN[Math.floor(Rg() * MODERN.length)] : WALLS[Math.floor(Rg() * WALLS.length)],
          tile: ROOFS[Math.floor(Rg() * (ROOFS.length - (modern ? 0 : 1)))],
        });
      }
      x += w + (Rg() < 0.18 ? 0.035 * R : 0.004 * R);
    }
  }
  // towers for the large cities and metropolises: in the back half, clear of the landmark
  const nT = (pr.modern ? 2 : cls.towers) + (pr.post ? 1 : 0);
  for (let k = 0, tries = 0; k < nT && tries < 80; tries++) {
    const x = (Rg() - 0.5) * rx * 1.2, y = -Rg() * ry * 0.55 + (pr.post ? 0.2 * R : 0);
    const w = (0.075 + Rg() * 0.04) * R * sz, h = (0.3 + Rg() * 0.26) * R * (pr.post ? 1.12 : 1);
    if (hit(x - w / 2, y - 0.08 * R, x + w / 2, y)) continue;
    if (towers.some((t) => Math.abs(t.x - x) < (t.w + w) * 0.6)) continue;
    // a tower takes the place of the houses it stands on
    for (let i = items.length - 1; i >= 0; i--) {
      const b = items[i];
      if (b.kind !== "mark" && b.x < x + w / 2 && b.x + b.w > x - w / 2 && Math.abs(b.y - y) < rowP * 0.9) items.splice(i, 1);
    }
    const t = { kind: "tower", x, y, w, h, top: Rg() < 0.3 ? "slant" : Rg() < 0.3 ? "spire" : null, tint: MODERN[k % MODERN.length] };
    towers.push(t);
    items.push(t);
    k++;
  }
  // Rotterdam: the Erasmusbrug over the Maas where it crosses the plate
  if (pr.bridge === "erasmus") {
    const maas = info.rivers.find((r) => r.name === "Nieuwe Maas");
    if (maas) {
      const n = nearestOnLine(maas.pts, ox + 0.1 * R, oy + 0.1 * R);
      const hw = maas.hw(s) + 0.05 * R, nx = -n.ty, ny = n.tx;
      const a = [n.x - nx * hw - ox, n.y - ny * hw - oy], b = [n.x + nx * hw - ox, n.y + ny * hw - oy];
      items.push({ kind: "bridge", a, b, y: Math.max(a[1], b[1]), x: Math.min(a[0], b[0]), h: 0.5 * R });
    }
  }
  // trees in the gaps at the edge of the cluster
  const nTree = 4 + Math.round(cls.rho * 10);
  for (let k = 0, tries = 0; k < nTree && tries < 60; tries++) {
    const a = Rg() * TAU, r = (0.85 + Rg() * 0.25);
    const x = Math.cos(a) * rx * r, y = Math.sin(a) * ry * r + 0.02 * R;
    if (Math.hypot(x, y) > PLATE * R * 0.78 || hit(x - 0.02 * R, y - 0.02 * R, x + 0.02 * R, y)) continue;
    items.push({ kind: "tree", x, y, r: (0.022 + Rg() * 0.012) * R * sz });
    k++;
  }
  items.sort((a, b) => a.y - b.y || a.x - b.x);

  // boxes (km round the anchor)
  let top = 0;
  for (const it of items) {
    const h = it.kind === "mark" ? it.h * 1.05 : it.kind === "house" ? it.h + it.w * 0.75 + it.d * 0.5 : it.kind === "tree" ? it.r * 3 : (it.h || 0) * 1.15 + 0.1 * R;
    if (Math.abs(it.x) < PLATE * R) top = Math.min(top, it.y - h);
  }
  const pr0 = L.plate, pb = [-pr0, -pr0, pr0, pr0];
  L.box = { ground: [pb[0] - 0.08 * R, pb[1] - 0.08 * R, pb[2] + 0.12 * R, pb[3] + 0.14 * R] };
  let o = [pb[0], pb[1], pb[2], pb[3]];
  for (const it of items) {
    const h = it.kind === "mark" ? it.h * 1.1 : it.kind === "tree" ? it.r * 3 : (it.h || 0) + (it.w || 0) + 0.12 * R;
    o = [Math.min(o[0], it.x - 0.6 * R * 0.3), Math.min(o[1], it.y - h), Math.max(o[2], it.x + (it.w || 0.3 * R) + 0.15 * R), Math.max(o[3], it.y + 0.05 * R)];
  }
  L.box.over = o;
  L.keep = [-PLATE * R * 0.9, Math.min(-PLATE * R, top), PLATE * R * 0.9, PLATE * R];
  return L;
}

// --- painting --------------------------------------------------------------------------------------------------------

export function paint(g, L, info, pass, px) {
  g.lineJoin = "round";
  g.lineCap = "round";
  if (pass === "ground") return paintGround(g, L, info, px);
  for (const it of L.items) {
    if (it.kind === "house" || it.kind === "flat") building(g, it, px, L.lod === "close");
    else if (it.kind === "tower") skyline(g, [{ ...it, x: it.x }], px);
    else if (it.kind === "tree") tree(g, it, px);
    else if (it.kind === "bridge") cableBridge(g, it.a, it.b, it.h, px);
    else if (it.kind === "mark") {
      const m = it.m;
      if (m.kind === "tower") tower(g, it.x, it.y, it.h, px, m.style);
      else if (m.kind === "church") church(g, it.x - it.h * 0.1, it.y, it.h, px, m.style);
      else if (m.kind === "ridderzaal") ridderzaal(g, it.x, it.y, it.h, px);
      else if (m.kind === "burcht") burcht(g, it.x, it.y, it.h, px);
    }
  }
}

function hexPath(x, y, r) {
  const p = new Path2D();
  for (let k = 0; k < 6; k++) {
    const a = ((60 * k - 30) * Math.PI) / 180;
    k ? p.lineTo(x + r * Math.cos(a), y + r * Math.sin(a)) : p.moveTo(x + r * Math.cos(a), y + r * Math.sin(a));
  }
  p.closePath();
  return p;
}

/**
 * The plate: a light shadow, parchment a shade deeper than the map paper, the province's wash faint at the rim, a fine
 * ink edge; then walls and waters.
 */
function paintGround(g, L, info, px) {
  const p = hexPath(0, 0, L.plate);
  g.save();
  g.shadowColor = "rgba(59,43,28,.17)";
  const upx = g.getTransform().a;
  g.shadowBlur = 3 * px * upx;
  g.shadowOffsetX = 0.6 * px * upx;
  g.shadowOffsetY = 1.3 * px * upx;
  g.fillStyle = "#ecdfbd";
  g.fill(p);
  g.restore();
  g.save();
  g.clip(p);
  g.strokeStyle = rgba(info.wash, 0.2);
  g.lineWidth = L.plate * 0.16;
  g.stroke(p);
  g.restore();
  g.strokeStyle = P.inkA(0.72);
  g.lineWidth = 0.7 * px;
  g.stroke(p);
  // a faint ground under the cluster: cobbles and gardens
  g.save();
  g.clip(hexPath(0, 0, L.plate - 3 * px));
  g.beginPath();
  g.ellipse(0, 0, L.plate * 0.66, L.plate * 0.56, 0, 0, TAU);
  g.fillStyle = "rgba(190,160,110,.12)";
  g.fill();
  g.restore();
  if (L.walls) {
    const W = L.walls, line = new Path2D();
    for (let k = 0; k < W.pts.length; k += 2) k ? line.lineTo(W.pts[k], W.pts[k + 1]) : line.moveTo(W.pts[k], W.pts[k + 1]);
    line.closePath();
    g.save();
    g.lineJoin = "miter";
    const out = new Path2D();
    out.rect(-50, -50, 100, 100);
    out.addPath(line);
    g.save();
    g.clip(out, "evenodd");
    g.strokeStyle = P.inkA(0.75);
    g.lineWidth = 2 * W.moat + 1.1 * px;
    g.stroke(line);
    g.strokeStyle = WATER;
    g.lineWidth = 2 * W.moat;
    g.stroke(line);
    g.restore();
    g.save();
    g.clip(line);
    g.strokeStyle = "rgba(142,171,120,.85)";
    g.lineWidth = 2 * W.ramp;
    g.stroke(line);
    g.setLineDash([0.5 * px, 1.3 * px]);
    g.lineCap = "butt";
    g.strokeStyle = P.inkA(0.42);
    g.lineWidth = 2 * W.ramp * 0.8;
    g.stroke(line);
    g.restore();
    g.strokeStyle = P.inkA(0.85);
    g.lineWidth = 0.6 * px;
    g.stroke(line);
    g.restore();
  }
  for (const w of L.water) {
    if (w.line) {
      const p = new Path2D();
      for (let k = 0; k < w.line.length; k += 2) k ? p.lineTo(w.line[k], w.line[k + 1]) : p.moveTo(w.line[k], w.line[k + 1]);
      g.lineCap = "butt";
      g.strokeStyle = P.inkA(0.75);
      g.lineWidth = w.w + 1.1 * px;
      g.stroke(p);
      g.strokeStyle = WATER;
      g.lineWidth = w.w;
      g.stroke(p);
      continue;
    }
    g.beginPath();
    if (w.rect) g.rect(w.rect[0], w.rect[1], w.rect[2] - w.rect[0], w.rect[3] - w.rect[1]);
    else g.ellipse(w.ellipse[0], w.ellipse[1], w.ellipse[2], w.ellipse[3], 0, 0, TAU);
    g.fillStyle = WATER;
    g.fill();
    g.strokeStyle = P.inkA(0.75);
    g.lineWidth = 0.6 * px;
    g.stroke();
  }
}

function poly(g, pts, fill, px, lw = 0.6) {
  g.beginPath();
  g.moveTo(pts[0], pts[1]);
  for (let k = 2; k < pts.length; k += 2) g.lineTo(pts[k], pts[k + 1]);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  g.strokeStyle = P.inkA(0.85);
  g.lineWidth = lw * px;
  g.stroke();
}
function hatchPoly(g, pts, px, gap = 1.2, alpha = 0.38, upright = false) {
  g.save();
  g.beginPath();
  g.moveTo(pts[0], pts[1]);
  for (let k = 2; k < pts.length; k += 2) g.lineTo(pts[k], pts[k + 1]);
  g.closePath();
  g.clip();
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let k = 0; k < pts.length; k += 2) { x0 = Math.min(x0, pts[k]); x1 = Math.max(x1, pts[k]); y0 = Math.min(y0, pts[k + 1]); y1 = Math.max(y1, pts[k + 1]); }
  g.beginPath();
  const h = y1 - y0, step = gap * px;
  for (let x = x0 - h; x < x1 + h; x += step) {
    g.moveTo(x, y1);
    g.lineTo(upright ? x : x + h * 0.6, y0);
  }
  g.strokeStyle = P.inkA(alpha);
  g.lineWidth = 0.4 * px;
  g.stroke();
  g.restore();
}
const darker = (hex, k) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * k));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
};

/** One building: the east wall, the roof, the front with its gable; windows at close zoom; a cast shadow. */
function building(g, b, px, close) {
  const { x, y, w, d, h } = b;
  const dx = BX * d, dy = BY * d; // depth offset
  // cast shadow to the south-east
  g.beginPath();
  g.moveTo(x + w, y);
  g.lineTo(x + w + h * 0.32, y + h * 0.1);
  g.lineTo(x + w + h * 0.32 + dx, y + h * 0.1 + dy);
  g.lineTo(x + w + dx, y + dy);
  g.closePath();
  g.fillStyle = P.inkA(0.14);
  g.fill();
  const xr = x + w, yt = y - h;
  // east wall
  const side = [xr, y, xr + dx, y + dy, xr + dx, yt + dy, xr, yt];
  poly(g, side, darker(b.wall, 0.84), px);
  hatchPoly(g, side, px, 1.3, 0.3, true);
  if (b.kind === "flat") {
    const top = [x, yt, xr, yt, xr + dx, yt + dy, x + dx, yt + dy];
    poly(g, top, "#eee2c4", px);
    const front = [x, y, xr, y, xr, yt, x, yt];
    poly(g, front, b.wall, px);
    if (close) floors(g, x, y, w, h, px);
    return;
  }
  const hr = b.roof === "eave" ? w * 0.4 : w * 0.62;
  if (b.roof === "eave") {
    // ridge along the street: the front slope of the roof faces us
    const r0 = [x + dx * 0.5, yt + dy * 0.5 - hr], r1 = [xr + dx * 0.5, yt + dy * 0.5 - hr];
    const back = [r0[0], r0[1], r1[0], r1[1], xr + dx, yt + dy];
    poly(g, [xr, yt, xr + dx, yt + dy, r1[0], r1[1]], darker(b.tile, 0.78), px);
    hatchPoly(g, [xr, yt, xr + dx, yt + dy, r1[0], r1[1]], px, 1.2, 0.35);
    void back;
    poly(g, [x, yt, xr, yt, r1[0], r1[1], r0[0], r0[1]], b.tile, px);
    poly(g, [x, y, xr, y, xr, yt, x, yt], b.wall, px);
    if (close) windows(g, x, y, w, h, px);
    return;
  }
  // gable to the street: the two roof slopes run back from the front gable
  const ax = x + w / 2, ay = yt - hr;
  const rightSlope = [xr, yt, ax, ay, ax + dx, ay + dy, xr + dx, yt + dy];
  poly(g, rightSlope, darker(b.tile, 0.8), px);
  hatchPoly(g, rightSlope, px, 1.15, 0.36);
  const leftSlope = [x, yt, ax, ay, ax + dx, ay + dy, x + dx, yt + dy];
  poly(g, leftSlope, b.tile, px);
  // the facade with its gable, stepped or plain
  const f = [x, y, xr, y, xr, yt];
  if (b.roof === "step") {
    const n = 3;
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n;
      f.push(xr - (w / 2) * t0 - (w / 2) * 0.0, yt - hr * t1 * 0.92, xr - (w / 2) * t1, yt - hr * t1 * 0.92);
    }
    f.push(ax, ay - hr * 0.05);
    for (let k = n - 1; k >= 0; k--) {
      const t0 = k / n, t1 = (k + 1) / n;
      f.push(x + (w / 2) * t1, yt - hr * t1 * 0.92, x + (w / 2) * t0, yt - hr * t1 * 0.92);
    }
    f.push(x, yt);
  } else f.push(ax, ay, x, yt);
  poly(g, f, b.wall, px);
  if (close) windows(g, x, y, w, h, px);
}
function windows(g, x, y, w, h, px) {
  const cols = w > 2 * 5.5 * px ? 2 : 1, rows = Math.max(1, Math.floor(h / (4.2 * px)));
  if (w < 4.5 * px) return;
  g.beginPath();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = x + (w * (c + 0.5)) / cols, cy = y - h + (h * (r + 0.42)) / rows;
      g.rect(cx - 0.7 * px, cy - 1.1 * px, 1.4 * px, 2.0 * px);
    }
  }
  g.fillStyle = P.inkA(0.55);
  g.fill();
}
function floors(g, x, y, w, h, px) {
  g.beginPath();
  for (let yy = y - 2.4 * px; yy > y - h + 1.2 * px; yy -= 2.4 * px) {
    g.moveTo(x + 0.8 * px, yy);
    g.lineTo(x + w - 0.8 * px, yy);
  }
  g.strokeStyle = P.inkA(0.3);
  g.lineWidth = 0.45 * px;
  g.setLineDash([1.4 * px, 0.9 * px]);
  g.stroke();
  g.setLineDash([]);
}
function tree(g, t, px) {
  const { x, y, r } = t;
  g.beginPath();
  g.ellipse(x + r * 0.5, y, r * 0.9, r * 0.35, 0, 0, TAU);
  g.fillStyle = P.inkA(0.14);
  g.fill();
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x, y - r);
  g.strokeStyle = P.inkA(0.8);
  g.lineWidth = 0.6 * px;
  g.stroke();
  g.beginPath();
  g.arc(x, y - r * 1.6, r, 0, TAU);
  g.fillStyle = "rgba(122,154,100,.92)";
  g.fill();
  g.strokeStyle = P.inkA(0.8);
  g.lineWidth = 0.55 * px;
  g.stroke();
  g.beginPath();
  g.arc(x + r * 0.35, y - r * 1.45, r * 0.55, -0.3, 1.9);
  g.strokeStyle = P.inkA(0.35);
  g.lineWidth = 0.45 * px;
  g.stroke();
}
