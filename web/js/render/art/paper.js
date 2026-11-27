// The atlas palette and its engraved textures (docs/design/NOTES.md §1, §3): parchment, below-NAP hatching and the
// terrain marks. Tiles are painted once per device pixel ratio at screen scale; pat() anchors them to
// the world origin, so the engraving keeps its weight at every zoom and moves with the map.

export const P = {
  paper: "#efe3c3", panel: "#f4ead0", ink: "#3b2b1c", text: "#2d2014", muted: "#6b5638",
  verm: "#a8432a", vermDeep: "#8d2f22", seal: "#f6ecd2",
  inkA: (a) => `rgba(59,43,28,${a})`,
  seaTint: "rgba(96,140,138,.12)", band: "rgba(86,132,128,", riverCore: "#cbd7cc", paperCore: "#f1e6c8",
  halo: "rgba(241,231,203,.85)",
  // Province washes in world.json `states` order (PV20 Groningen .. PV31 Limburg): madder, ochre and verdigris so
  // that no two neighbours share a hue.
  wash: ["#d38c80", "#d9b45a", "#8fae7a", "#cf9a83", "#9cb98a", "#e0c46a", "#d48b85", "#e3cc80", "#93b07f", "#dcbc5e", "#d4917c", "#8fae7a"],
};

export const FONT_SC = "'IM Fell English SC', Georgia, serif";
export const FONT_IT = "'IM Fell English', Georgia, serif";

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function hash2(i, j) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function vnoise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return lerp(lerp(hash2(i, j), hash2(i + 1, j), u), lerp(hash2(i, j + 1), hash2(i + 1, j + 1), u), v);
}
export const fbm = (x, y) => vnoise(x, y) * 0.55 + vnoise(x * 2.03 + 17.1, y * 2.03 + 3.7) * 0.3 + vnoise(x * 4.1 + 5.3, y * 4.1 + 11.9) * 0.15;

const mkCanvas = (w, h) => {
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.round(w));
  cv.height = Math.max(1, Math.round(h));
  return cv;
};

let TILES = null, tilesDpr = 0;
function tile(name, w, h, dpr, draw) {
  const cv = mkCanvas(w * dpr, h * dpr);
  const g = cv.getContext("2d");
  g.scale(dpr, dpr);
  draw(g, w, h);
  TILES[name] = { cv, w, h };
}

/** The texture tiles for this device pixel ratio (painted on first use). */
export function tiles(dpr = 1) {
  if (TILES && tilesDpr === dpr) return TILES;
  TILES = {};
  tilesDpr = dpr;
  tile("paper", 320, 320, dpr, (g, w, h) => {
    g.fillStyle = P.paper;
    g.fillRect(0, 0, w, h);
    const R = rng(11);
    for (let k = 0; k < (w * h) / 40; k++) {
      const x = R() * w, y = R() * h;
      g.fillStyle = R() < 0.5 ? `rgba(90,60,20,${0.025 + R() * 0.045})` : `rgba(255,250,235,${0.05 + R() * 0.07})`;
      g.fillRect(x, y, 0.7 + R() * 1.1, 0.7 + R() * 1.1);
    }
    g.lineWidth = 0.5;
    for (let k = 0; k < (w * h) / 2200; k++) {
      const x = R() * w, y = R() * h, a = R() * 6.28, l = 4 + R() * 14;
      g.strokeStyle = `rgba(120,90,40,${0.035 + R() * 0.045})`;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + (Math.cos(a) * l) / 2 + R() * 3, y + (Math.sin(a) * l) / 2, x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.stroke();
    }
  });
  // Below NAP: horizontal hairline hatching, denser where deeper.
  const hatch = (name, sp, a) => tile(name, 8, sp, dpr, (g, w) => { g.fillStyle = P.inkA(a); g.fillRect(0, 0, w, 0.55); });
  hatch("h1", 4, 0.3);
  hatch("h2", 3, 0.34);
  hatch("h3", 2, 0.36);
  // Lens mode, a hex without data: an open diagonal hatch on blank paper (drawn rotated), never a low value.
  tile("nodata", 8, 4.2, dpr, (g, w) => { g.fillStyle = P.inkA(0.42); g.fillRect(0, 0, w, 0.65); });
  tile("forest", 26, 22, dpr, (g) => {
    for (const [x, y] of [[6, 6], [17, 4.5], [11.5, 14], [22, 15.5], [3.5, 17]]) {
      const r = 2.1;
      g.strokeStyle = P.inkA(0.8);
      g.lineWidth = 0.55;
      g.beginPath(); g.moveTo(x, y + r * 0.7); g.lineTo(x, y + r * 1.9); g.stroke();
      g.fillStyle = "rgba(96,130,76,.6)";
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.stroke();
      g.beginPath();
      g.moveTo(x + r * 0.2, y - r * 0.55); g.lineTo(x + r * 0.75, y + r * 0.15);
      g.moveTo(x - r * 0.1, y - r * 0.05); g.lineTo(x + r * 0.4, y + r * 0.65);
      g.stroke();
    }
  });
  tile("heath", 16, 14, dpr, (g) => {
    g.strokeStyle = P.inkA(0.55);
    g.lineWidth = 0.55;
    g.beginPath();
    for (const [x, y] of [[4, 4], [12, 7.5], [5, 11.5]]) { g.moveTo(x - 1.5, y - 1.4); g.lineTo(x, y); g.lineTo(x + 1.5, y - 1.4); }
    g.stroke();
  });
  tile("dune", 9, 9, dpr, (g) => {
    g.fillStyle = P.inkA(0.5);
    for (const [x, y] of [[1.5, 2], [5.5, 1], [3.5, 5], [7.5, 5.5], [1, 7.5], [5.5, 8]]) g.fillRect(x, y, 0.75, 0.75);
  });
  tile("glass", 5, 5, dpr, (g) => { g.strokeStyle = P.inkA(0.42); g.lineWidth = 0.5; g.strokeRect(0.75, 0.75, 3, 3); });
  tile("arable", 11, 11, dpr, (g) => { g.fillStyle = P.inkA(0.35); g.fillRect(2, 3, 0.8, 0.8); g.fillRect(8, 8, 0.8, 0.8); });
  // Arable land: very light ruling, a furrow every 6 px.
  tile("furrow", 8, 6, dpr, (g, w) => { g.fillStyle = P.inkA(0.13); g.fillRect(0, 2.5, w, 0.5); });
  tile("hills", 20, 15, dpr, (g) => {
    const hill = (x, y, w, h) => {
      g.fillStyle = "rgba(150,120,70,.28)";
      g.strokeStyle = P.inkA(0.75);
      g.lineWidth = 0.55;
      g.beginPath(); g.moveTo(x - w, y); g.bezierCurveTo(x - w * 0.5, y - h, x + w * 0.3, y - h, x + w, y); g.fill(); g.stroke();
      g.lineWidth = 0.4;
      g.beginPath();
      for (let k = 1; k < 4; k++) { const hx = x + w * (k / 5); g.moveTo(hx, y - h * 0.6 * (1 - k / 5)); g.lineTo(hx - 0.8, y); }
      g.stroke();
    };
    hill(6, 7, 4.5, 4.5);
    hill(15, 14, 4, 4);
  });
  // High hills (South Limburg): bigger humps with longer hachures, set further apart than a tiling would.
  tile("hills2", 26, 19, dpr, (g) => {
    const hill = (x, y, w, h) => {
      g.fillStyle = "rgba(150,115,65,.26)";
      g.strokeStyle = P.inkA(0.78);
      g.lineWidth = 0.6;
      g.beginPath(); g.moveTo(x - w, y); g.bezierCurveTo(x - w * 0.55, y - h * 1.15, x + w * 0.25, y - h * 1.2, x + w, y); g.fill(); g.stroke();
      g.lineWidth = 0.4;
      g.beginPath();
      for (let k = 1; k < 5; k++) { const hx = x + w * (k / 6); g.moveTo(hx, y - h * 0.8 * (1 - k / 6)); g.lineTo(hx - 1, y); }
      g.stroke();
    };
    hill(7, 8, 5.5, 5.5);
    hill(19.5, 17.5, 5, 5);
  });
  tile("urban", 9, 8, dpr, (g) => { g.fillStyle = P.inkA(0.38); g.fillRect(1, 1.5, 2.5, 1.8); g.fillRect(5.5, 4.5, 2.2, 2); g.fillRect(1.5, 5.5, 1.6, 1.5); });
  tile("reeds", 14, 10, dpr, (g) => {
    g.strokeStyle = P.inkA(0.5);
    g.lineWidth = 0.5;
    g.beginPath();
    for (const [x, y] of [[3, 4], [10, 8.5]]) {
      g.moveTo(x - 2.2, y); g.lineTo(x + 2.2, y);
      g.moveTo(x, y); g.lineTo(x, y - 2.6);
      g.moveTo(x - 1.1, y); g.lineTo(x - 1.6, y - 2);
      g.moveTo(x + 1.1, y); g.lineTo(x + 1.6, y - 2);
    }
    g.stroke();
  });
  // Tidal waters (Wadden, Zeeland): a sparse sand stipple, after the droogten of the old sea charts.
  tile("shoal", 17, 15, dpr, (g) => {
    g.fillStyle = P.inkA(0.3);
    for (const [x, y] of [[2, 3], [11.5, 1.5], [7, 8.5], [15, 10], [3.5, 12.5]]) g.fillRect(x, y, 0.6, 0.6);
  });
  // Tonal stains: low-frequency noise laid over the world (moves with the map).
  const N = 96, cv = mkCanvas(N, N), g = cv.getContext("2d"), id = g.createImageData(N, N);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const f = fbm(i / 9 + 3, j / 9 + 7), k = 4 * (j * N + i), dark = f > 0.5;
      id.data[k] = dark ? 150 : 255;
      id.data[k + 1] = dark ? 105 : 250;
      id.data[k + 2] = dark ? 45 : 235;
      id.data[k + 3] = Math.round(Math.abs(f - 0.5) * 2 * 255 * (dark ? 0.55 : 0.45));
    }
  }
  g.putImageData(id, 0, 0);
  TILES.tonal = { cv, w: N, h: N };
  return TILES;
}

const patCache = new WeakMap();
/**
 * A repeating pattern of tile `name` for ctx, anchored at css-px point (ox, oy) of the canvas (the world origin),
 * optionally rotated (degrees). ctx must be in a css-px transform (dpr scale only).
 */
export function pat(ctx, name, dpr, ox, oy, rot = 0) {
  const T = tiles(dpr)[name];
  let m = patCache.get(ctx);
  if (!m || m.dpr !== dpr) patCache.set(ctx, (m = { dpr }));
  let p = m[name];
  if (!p) p = m[name] = ctx.createPattern(T.cv, "repeat");
  let M;
  if (rot) M = new DOMMatrix().translateSelf(ox, oy).rotateSelf(-rot);
  else M = new DOMMatrix().translateSelf(((ox % T.w) + T.w) % T.w, ((oy % T.h) + T.h) % T.h);
  p.setTransform(M.scaleSelf(1 / dpr));
  return p;
}

const scr = {};
/** A reusable scratch canvas of exactly w x h device px. */
export function scratch(key, w, h) {
  let s = scr[key];
  if (!s) {
    const cv = mkCanvas(1, 1);
    s = scr[key] = { cv, ctx: cv.getContext("2d") };
  }
  if (s.cv.width !== w || s.cv.height !== h) {
    s.cv.width = w;
    s.cv.height = h;
  }
  return s;
}
