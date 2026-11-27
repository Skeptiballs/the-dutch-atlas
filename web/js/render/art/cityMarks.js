// Landmarks drawn in elevation, as the engraved church towers and town halls on Golden Age maps (NOTES §20): an iron-gall
// outline, a pale stone or brick wash, the shadow side (east, the light comes from the north-west) hatched in
// hairlines, slit windows and a ground line. Drawn on the city tokens (cityToken.js).
//
// Every function draws with its base centre at (x, y) and rises to y − H (km); px = km per css px (line weights).
//   tower(g, x, y, H, px, style)   style: "spire" (a tower and a tall spire), "dom" (Utrecht: square stages and an
//                                  octagonal lantern), "lantern" (stages and an open lantern, Martinitoren), "pepper"
//                                  (Zwolle's Peperbus), "squat" (a short tower and a pyramid roof)
//   church(g, x, y, H, px, style)  the tower with a nave to the east
//   ridderzaal(g, x, y, H, px)     Den Haag: the Ridderzaal's gable between two turrets
//   burcht(g, x, y, H, px)         Leiden: the round shell keep on its mound, with trees
//   skyline(g, list, px)           modern towers: [{x, y, w, h, top}] in km, back to front
//   cableBridge(g, a, b, H, px)    Rotterdam's Erasmusbrug: deck from a to b ([x, y]), the bent pylon and its cables
import { P } from "./paper.js";

const INK = P.ink;
export const STONE = "#e6d5ab", STONE_D = "#cdb98a", BRICK = "#d69a7c", SLATE = "#8c98a0", COPPER = "#9bb79a";

function poly(g, pts) {
  g.beginPath();
  g.moveTo(pts[0], pts[1]);
  for (let k = 2; k < pts.length; k += 2) g.lineTo(pts[k], pts[k + 1]);
  g.closePath();
}
/** Fill a polygon in a wash, hatch the part east of xs (the shadow side), ink its outline. */
function part(g, pts, fill, px, { xs = null, lw = 0.6, hatchGap = 1.3 } = {}) {
  poly(g, pts);
  g.fillStyle = fill;
  g.fill();
  if (xs != null) {
    let x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let k = 0; k < pts.length; k += 2) { x1 = Math.max(x1, pts[k]); y0 = Math.min(y0, pts[k + 1]); y1 = Math.max(y1, pts[k + 1]); }
    if (x1 > xs) {
      g.save();
      poly(g, pts);
      g.clip();
      g.beginPath();
      const gap = hatchGap * px;
      for (let x = xs + gap * 0.5; x < x1 + (y1 - y0); x += gap) {
        g.moveTo(x, y1);
        g.lineTo(x - (y1 - y0) * 0.35, y0);
      }
      g.strokeStyle = P.inkA(0.42);
      g.lineWidth = 0.45 * px;
      g.stroke();
      g.restore();
    }
  }
  poly(g, pts);
  g.strokeStyle = INK;
  g.lineWidth = lw * px;
  g.stroke();
}
function ground(g, x, y, w, px) {
  g.beginPath();
  g.ellipse(x + w * 0.12, y + 0.4 * px, w * 0.75, Math.max(0.9 * px, w * 0.12), 0, 0, Math.PI * 2);
  g.fillStyle = P.inkA(0.16);
  g.fill();
}
function slits(g, x, y0, y1, n, px, w = 0.55) {
  g.beginPath();
  for (let k = 0; k < n; k++) {
    const yy = y0 + ((k + 0.5) * (y1 - y0)) / n;
    g.moveTo(x, yy - (y1 - y0) / n * 0.28);
    g.lineTo(x, yy + (y1 - y0) / n * 0.28);
  }
  g.strokeStyle = P.inkA(0.85);
  g.lineWidth = w * px;
  g.stroke();
}
function cross(g, x, y, s, px) {
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x, y - s);
  g.moveTo(x - s * 0.3, y - s * 0.68);
  g.lineTo(x + s * 0.3, y - s * 0.68);
  g.strokeStyle = INK;
  g.lineWidth = 0.5 * px;
  g.stroke();
}

export function tower(g, x, y, H, px, style = "spire") {
  const W = H * (style === "dom" ? 0.2 : style === "squat" ? 0.3 : 0.17);
  ground(g, x, y, W * 1.4, px);
  if (style === "dom") {
    // two square stages, a narrower third, the octagonal lantern and a short spire (the Dom's 112 m)
    const s1 = y - H * 0.4, s2 = y - H * 0.62, s3 = y - H * 0.84;
    part(g, [x - W / 2, y, x + W / 2, y, x + W / 2, s1, x - W / 2, s1], STONE, px, { xs: x });
    part(g, [x - W * 0.46, s1, x + W * 0.46, s1, x + W * 0.46, s2, x - W * 0.46, s2], STONE, px, { xs: x });
    const o = W * 0.34;
    part(g, [x - o, s2, x + o, s2, x + o, s3, x - o, s3], STONE, px, { xs: x + o * 0.2 });
    part(g, [x - o * 0.55, s3, x + o * 0.55, s3, x, y - H], STONE_D, px, { xs: x });
    // corner pinnacles on the stage tops
    g.beginPath();
    for (const [xx, yy, h] of [[x - W * 0.46, s2, H * 0.05], [x + W * 0.46, s2, H * 0.05], [x - W / 2, s1, H * 0.04], [x + W / 2, s1, H * 0.04]]) {
      g.moveTo(xx, yy);
      g.lineTo(xx, yy - h);
    }
    g.strokeStyle = INK;
    g.lineWidth = 0.55 * px;
    g.stroke();
    slits(g, x - W * 0.16, y - H * 0.08, s1 - H * 0.02, 2, px);
    slits(g, x + W * 0.16, y - H * 0.08, s1 - H * 0.02, 2, px);
    slits(g, x - W * 0.14, s1 - H * 0.03, s2 + H * 0.02, 1, px);
    slits(g, x + W * 0.14, s1 - H * 0.03, s2 + H * 0.02, 1, px);
    slits(g, x, s2 - H * 0.03, s3 + H * 0.03, 1, px);
    return;
  }
  if (style === "lantern" || style === "pepper") {
    const s1 = y - H * 0.5, s2 = y - H * 0.68;
    part(g, [x - W / 2, y, x + W / 2, y, x + W / 2, s1, x - W / 2, s1], STONE, px, { xs: x });
    part(g, [x - W * 0.4, s1, x + W * 0.4, s1, x + W * 0.4, s2, x - W * 0.4, s2], STONE, px, { xs: x });
    if (style === "pepper") {
      // the Peperbus: a round lantern, an onion and a pinnacle
      const r = W * 0.34, cy = s2 - r * 0.9;
      part(g, [x - r * 0.7, s2, x + r * 0.7, s2, x + r * 0.7, s2 - r * 0.5, x - r * 0.7, s2 - r * 0.5], STONE, px, { xs: x });
      g.beginPath();
      g.ellipse(x, cy - r * 0.3, r, r * 0.95, 0, 0, Math.PI * 2);
      g.fillStyle = COPPER;
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 0.6 * px;
      g.stroke();
      part(g, [x - r * 0.2, cy - r * 1.1, x + r * 0.2, cy - r * 1.1, x, y - H], COPPER, px);
    } else {
      const o = W * 0.3, s3 = y - H * 0.84;
      part(g, [x - o, s2, x + o, s2, x + o, s3, x - o, s3], STONE, px, { xs: x + o * 0.3 });
      g.beginPath();
      g.moveTo(x - o * 1.15, s3);
      g.quadraticCurveTo(x, s3 - H * 0.1, x + o * 1.15, s3);
      g.closePath();
      g.fillStyle = COPPER;
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 0.6 * px;
      g.stroke();
      g.beginPath();
      g.moveTo(x, s3 - H * 0.06);
      g.lineTo(x, y - H);
      g.stroke();
    }
    slits(g, x - W * 0.17, y - H * 0.1, s1 - H * 0.03, 2, px);
    slits(g, x + W * 0.17, y - H * 0.1, s1 - H * 0.03, 2, px);
    slits(g, x, s1 - H * 0.03, s2 + H * 0.03, 1, px);
    return;
  }
  if (style === "squat") {
    const s1 = y - H * 0.62;
    part(g, [x - W / 2, y, x + W / 2, y, x + W / 2, s1, x - W / 2, s1], STONE, px, { xs: x });
    part(g, [x - W * 0.58, s1, x + W * 0.58, s1, x, y - H], SLATE, px, { xs: x });
    slits(g, x, y - H * 0.12, s1 - H * 0.04, 2, px);
    return;
  }
  // "spire": a tower, a gallery and a tall slate spire
  const s1 = y - H * 0.52;
  part(g, [x - W / 2, y, x + W / 2, y, x + W / 2, s1, x - W / 2, s1], STONE, px, { xs: x });
  part(g, [x - W * 0.42, s1, x + W * 0.42, s1, x, y - H * 0.97], SLATE, px, { xs: x });
  cross(g, x, y - H * 0.96, H * 0.05, px);
  slits(g, x - W * 0.16, y - H * 0.1, s1 - H * 0.04, 2, px);
  slits(g, x + W * 0.16, y - H * 0.1, s1 - H * 0.04, 2, px);
}

/** A church: the tower at the west end and a nave with its roof to the east. */
export function church(g, x, y, H, px, style = "spire") {
  const W = H * 0.17, nl = H * 0.62, nh = H * 0.24;
  ground(g, x + nl * 0.4, y, nl * 0.75, px);
  part(g, [x, y, x + nl, y, x + nl, y - nh, x, y - nh], STONE, px, { xs: x + nl * 0.62 });
  part(g, [x - W * 0.1, y - nh, x + nl + W * 0.1, y - nh, x + nl - nh * 0.3, y - nh * 1.85, x + W * 0.3, y - nh * 1.85], BRICK, px, { xs: x + nl * 0.62 });
  // the windows of the nave
  g.beginPath();
  for (let k = 1; k < 4; k++) {
    const xx = x + (nl * k) / 4;
    g.moveTo(xx, y - nh * 0.25);
    g.lineTo(xx, y - nh * 0.7);
  }
  g.strokeStyle = P.inkA(0.8);
  g.lineWidth = 0.55 * px;
  g.stroke();
  tower(g, x, y, H, px, style);
}

/** The Ridderzaal: a steep gable between two slender round turrets with pointed caps. */
export function ridderzaal(g, x, y, H, px) {
  const W = H * 0.62, wh = H * 0.42;
  ground(g, x, y, W * 0.7, px);
  part(g, [x - W / 2, y, x + W / 2, y, x + W / 2, y - wh, x, y - H * 0.86, x - W / 2, y - wh], BRICK, px, { xs: x + W * 0.1 });
  // the great window and the door
  g.beginPath();
  g.moveTo(x - W * 0.12, y - wh * 0.95);
  g.lineTo(x - W * 0.12, y - wh * 1.35);
  g.quadraticCurveTo(x, y - wh * 1.6, x + W * 0.12, y - wh * 1.35);
  g.lineTo(x + W * 0.12, y - wh * 0.95);
  g.closePath();
  g.fillStyle = P.inkA(0.35);
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 0.5 * px;
  g.stroke();
  g.beginPath();
  g.moveTo(x - W * 0.08, y);
  g.lineTo(x - W * 0.08, y - wh * 0.45);
  g.lineTo(x + W * 0.08, y - wh * 0.45);
  g.lineTo(x + W * 0.08, y);
  g.stroke();
  for (const sx of [-1, 1]) {
    const tx = x + (sx * W) / 2, tw = W * 0.14, th = H * 0.72;
    part(g, [tx - tw / 2, y, tx + tw / 2, y, tx + tw / 2, y - th, tx - tw / 2, y - th], STONE, px, { xs: tx });
    part(g, [tx - tw * 0.7, y - th, tx + tw * 0.7, y - th, tx, y - H], SLATE, px, { xs: tx });
  }
}

/** Leiden's Burcht: the mound, hatched, and the round crenellated shell keep on it, with two trees inside. */
export function burcht(g, x, y, H, px) {
  const W = H * 1.25, mh = H * 0.42, kh = H * 0.32, kw = W * 0.62;
  ground(g, x, y, W * 0.6, px);
  // the mound: a low dome with hachures
  g.beginPath();
  g.moveTo(x - W / 2, y);
  g.bezierCurveTo(x - W * 0.36, y - mh, x + W * 0.36, y - mh, x + W / 2, y);
  g.closePath();
  g.fillStyle = "rgba(143,174,122,.75)";
  g.fill();
  g.save();
  g.clip();
  g.beginPath();
  for (let k = -6; k <= 6; k++) {
    const xx = x + (k * W) / 14;
    g.moveTo(xx, y);
    g.lineTo(xx + (xx - x) * 0.25, y - mh);
  }
  g.strokeStyle = P.inkA(0.38);
  g.lineWidth = 0.45 * px;
  g.stroke();
  g.restore();
  g.beginPath();
  g.moveTo(x - W / 2, y);
  g.bezierCurveTo(x - W * 0.36, y - mh, x + W * 0.36, y - mh, x + W / 2, y);
  g.strokeStyle = INK;
  g.lineWidth = 0.6 * px;
  g.stroke();
  // the keep: a drum with merlons
  const top = y - mh * 0.78, base = top + kh * 0.05;
  const k0 = x - kw / 2, k1 = x + kw / 2, kt = top - kh;
  // trees behind the parapet
  for (const [dx, r] of [[-0.14, 0.16], [0.12, 0.19]]) {
    g.beginPath();
    g.arc(x + dx * W, kt - r * H * 0.25, r * H * 0.55, 0, Math.PI * 2);
    g.fillStyle = "rgba(118,150,98,.9)";
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = 0.5 * px;
    g.stroke();
  }
  const pts = [k0, base, k1, base, k1, kt];
  const n = 7;
  for (let k = n; k >= 0; k--) {
    const xa = k0 + ((k1 - k0) * k) / n;
    pts.push(xa, kt);
    if (k > 0) {
      const xb = k0 + ((k1 - k0) * (k - 0.5)) / n;
      pts.push(xa, kt - kh * 0.16, xb, kt - kh * 0.16, xb, kt);
    }
  }
  part(g, pts, STONE, px, { xs: x + kw * 0.1 });
  g.beginPath();
  g.moveTo(x - kw * 0.08, base);
  g.lineTo(x - kw * 0.08, base - kh * 0.5);
  g.lineTo(x + kw * 0.08, base - kh * 0.5);
  g.lineTo(x + kw * 0.08, base);
  g.strokeStyle = INK;
  g.lineWidth = 0.5 * px;
  g.stroke();
}

/**
 * Modern towers in elevation: a light ochre or warm grey wash, fine floor lines, the east third in a warm shade wash
 * hatched upright, a crisp outline.
 */
export function skyline(g, list, px) {
  for (const t of list) ground(g, t.x, t.y, t.w * 0.9, px);
  for (const t of list) {
    const { x, y, w, h } = t;
    const x0 = x - w / 2, x1 = x + w / 2, top = y - h;
    const body = [x0, y, x1, y, x1, top, x0, top];
    const cap = t.top === "slant" ? [x0, top, x1, top, x1, top - w * 0.45] : null;
    poly(g, body);
    g.fillStyle = t.tint || "#e6dbc0";
    g.fill();
    g.save();
    poly(g, body);
    g.clip();
    g.beginPath();
    const step = Math.max(2 * px, h / 34);
    for (let yy = y - step; yy > top + step * 0.4; yy -= step) {
      g.moveTo(x0, yy);
      g.lineTo(x1, yy);
    }
    g.strokeStyle = P.inkA(0.2);
    g.lineWidth = 0.4 * px;
    g.stroke();
    const xs = x + w * 0.2, gap = 1.5 * px;
    g.fillStyle = "rgba(150,118,78,.2)";
    g.fillRect(xs, top, x1 - xs, y - top);
    g.beginPath();
    for (let xx = xs + gap / 2; xx < x1; xx += gap) {
      g.moveTo(xx, y);
      g.lineTo(xx, top);
    }
    g.strokeStyle = P.inkA(0.26);
    g.lineWidth = 0.4 * px;
    g.stroke();
    g.restore();
    if (cap) {
      poly(g, cap);
      g.fillStyle = t.tint || "#e6dbc0";
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 0.55 * px;
      g.stroke();
    }
    poly(g, body);
    g.strokeStyle = INK;
    g.lineWidth = 0.6 * px;
    g.stroke();
    if (t.top === "spire") {
      g.beginPath();
      g.moveTo(x, top);
      g.lineTo(x, top - h * 0.14);
      g.stroke();
    }
  }
}

/**
 * The Erasmusbrug: the deck from a to b (km), and over it the bent white pylon with its fans of cables, standing at
 * 35% of the way from a.
 */
export function cableBridge(g, a, b, H, px) {
  const [ax, ay] = a, [bx, by] = b;
  const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
  const dw = Math.max(1.7 * px, L * 0.06);
  // the deck in plan: paper between two ink lines
  const deck = [ax + nx * dw, ay + ny * dw, bx + nx * dw, by + ny * dw, bx - nx * dw, by - ny * dw, ax - nx * dw, ay - ny * dw];
  poly(g, deck);
  g.fillStyle = "#f3ead2";
  g.fill();
  g.beginPath();
  g.moveTo(deck[0], deck[1]);
  g.lineTo(deck[2], deck[3]);
  g.moveTo(deck[4], deck[5]);
  g.lineTo(deck[6], deck[7]);
  g.strokeStyle = INK;
  g.lineWidth = 0.6 * px;
  g.stroke();
  // the pylon in elevation, rising from the deck with its knee
  const t = 0.36, px0 = ax + dx * t, py0 = ay + dy * t;
  const knee = [px0 - H * 0.13, py0 - H * 0.5], top = [px0 + H * 0.02, py0 - H];
  g.beginPath();
  g.moveTo(px0 - H * 0.09, py0);
  g.lineTo(knee[0] - H * 0.035, knee[1]);
  g.lineTo(top[0] - H * 0.025, top[1]);
  g.lineTo(top[0] + H * 0.03, top[1]);
  g.lineTo(knee[0] + H * 0.05, knee[1] + H * 0.02);
  g.lineTo(px0 + H * 0.09, py0);
  g.closePath();
  g.fillStyle = "#f4efe2";
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 0.65 * px;
  g.stroke();
  // cables: a fan to the long span and two back-stays
  g.beginPath();
  for (let k = 1; k <= 7; k++) {
    const f = t + ((1 - t) * k) / 8;
    g.moveTo(top[0] + (knee[0] - top[0]) * (k / 16), top[1] + (knee[1] - top[1]) * (k / 16));
    g.lineTo(ax + dx * f, ay + dy * f);
  }
  for (const f of [0.06, 0.16]) {
    g.moveTo(top[0], top[1] + H * 0.04);
    g.lineTo(ax + dx * f, ay + dy * f);
  }
  g.strokeStyle = P.inkA(0.7);
  g.lineWidth = 0.4 * px;
  g.stroke();
}
