// City banners for the 40 cities, in the atlas dress (docs/design/NOTES.md §6 and §16). Drawn in screen space on
// their own canvas, above the breathing shorelines.
//
//      ┌──────┬──────────────────┐ ┐
//      │ 378k │  Utrecht         │ │ plate: a vermilion population badge, the name in IM Fell English SC on paper,
//      ├──────┴──────────────────┤ │        an ink rule (tier 1 adds a second, finer rule outside it: the double frame)
//  ●   │ ⚘ 0.2k ⚙ 18.5k ⛁ €73bn …│ │ yield row (closer zoom): the five yields in ink glyphs and EB Garamond figures;
//      └─────────────────────────┘ ┘                            a yield that is not published is left out
//  └ the city's dot on its anchor hex (10, 7 or 5 px by tier, vermilion with an ink ring and a paper halo)
//
// Tiers by rank: T1 ranks 1-4, T2 5-15, T3 16-40 (bigger type and badge for the higher tiers). Amsterdam carries a
// crown. Which banners show and where (NOTES §16):
//  * z = scale ÷ home-fit scale (phones: z × 0.75). Labels for the top 24 under z 1.25, the top 32 under z 1.8, all
//    40 from there; every city keeps its dot. The yield row: tiers 1-2 from z 2.4, all from z 3.4, the selected city
//    from z 1.6; at most one row per 140,000 px² of screen (about 9 on a laptop), highest ranks first.
//  * Greedy by rank over four sides of the dot (right, left, above, below; coastal cities try the sea side first),
//    then its four corners.
//    A label never covers a higher-ranked city's dot, nor any of the G4's; a lower-ranked city whose dot falls under
//    a label is hidden until zooming frees it. Phones show names only (no badges) below phone z 1.25. Labels keep clear of open panels (state.bannerBlockers) and stay inside the neatline.
//  * The selected city is placed first, wherever it ranks (still never over a higher-ranked dot).
// Hover (state.hoverCity) inks an underline in under the name; a newly selected banner inks its vermilion frame in.
// Each plate is painted once into an offscreen sprite (per city, tier, row, state and device scale) and blitted.
import { drawIcon } from "../icons.js";
import { isCapital } from "../world.js";
import { popK, yieldShort } from "../format.js";
import { artBox } from "./art/cityArt.js";

const SC = "'IM Fell English SC', Georgia, serif";
const BOOK = "'EB Garamond', Georgia, serif";
const INK = "#3b2b1c", TEXT = "#2d2014", VERM = "#a8432a", VERM_D = "#8d2f22", SEAL = "#f6ecd2";
const PAPER = "#f4ead0", ROW = "#efe3c4";
const TAU = Math.PI * 2;

// Tier dimensions (css px). h: plate height; yH: yield row height; dot: dot diameter.
const TIERS = {
  desk: {
    1: { n: 1, h: 27, name: 16.5, pop: 13.5, padX: 9, badgePad: 6, dot: 10, double: true, yH: 20, yIcon: 13, yFont: 12.5, yGap: 9 },
    2: { n: 2, h: 22, name: 14, pop: 12, padX: 7, badgePad: 5, dot: 7, double: false, yH: 18, yIcon: 12, yFont: 11.5, yGap: 8 },
    3: { n: 3, h: 18, name: 12, pop: 10.5, padX: 5, badgePad: 4, dot: 5, double: false, yH: 16, yIcon: 11, yFont: 10.5, yGap: 6 },
  },
  phone: {
    1: { n: 1, h: 22, name: 14, pop: 11.5, padX: 7, badgePad: 5, dot: 9, double: true, yH: 17, yIcon: 11, yFont: 11, yGap: 6 },
    2: { n: 2, h: 18, name: 12.5, pop: 10.5, padX: 5, badgePad: 4, dot: 6, double: false, yH: 16, yIcon: 10.5, yFont: 10.5, yGap: 5 },
    3: { n: 3, h: 15, name: 11, pop: 0, padX: 4, badgePad: 0, dot: 5, double: false, yH: 15, yIcon: 10, yFont: 10, yGap: 5 },
  },
};
// Phones at the overview (phone z under PHONE_BADGES): names only, as in the prototype, so the G4 all fit.
TIERS.phoneNames = Object.fromEntries(Object.entries(TIERS.phone).map(([k, T]) => [k, { ...T, pop: 0, badgePad: 0, names: true }]));
const PHONE_BADGES = 1.25;
export const tierOf = (rank) => (rank <= 4 ? 1 : rank <= 15 ? 2 : 3);

// Zoom rules (z = scale ÷ home-fit scale; phones use z × PHONE_Z)
const PHONE_Z = 0.75;
const capFor = (z) => (z < 1.25 ? 24 : z < 1.8 ? 32 : 40);
const Z_YIELDS = 2.4; // tier 1 and 2 banners get the yield row from here...
const Z_YIELDS_ALL = 3.4; // ...every banner from here...
const Z_YIELDS_SEL = 1.6; // ...and the selected one from here
const ROW_AREA = 140000; // at most one yield row per this many square px of screen (a laptop gets about 9)
// Coastal cities try the sea side first (NOTES §6); Amsterdam swings right once zoomed in, so Haarlem gets its place.
const PREFER = { GM0363: "ltrb", GM0518: "ltbr", GM0392: "ltbr", GM0546: "lbtr", GM0361: "ltbr", GM1783: "lbtr" };
const PREFER_ZOOMED = { GM0363: "rtlb" };
const Z_SWING = 1.6;
const PAD_X = 3, PAD_Y = 2; // collision margin around each label
const PAD = 9; // sprite margin for the shadow and the outer rule
const HOVER_MS = 380, SELECT_MS = 420;

const reduced = (() => {
  try { return matchMedia("(prefers-reduced-motion: reduce)"); } catch { return { matches: false }; }
})();
const still = () => reduced.matches || (typeof document !== "undefined" && !!document.body?.classList.contains("still"));

// --- measuring ------------------------------------------------------------------------------------------------------

const metrics = new Map(); // `${id}|${tier}|${phone}` → layout (fonts are fixed, so measure once)

/** Forget measured layouts and sprites (call after the web fonts arrive). */
export function resetBanners() {
  metrics.clear();
  sprites.clear();
}

function measure(ctx, city, T, phone, yields) {
  const key = `${city.id}|${T.n}|${phone ? 1 : 0}|${T.names ? 1 : 0}`;
  let m = metrics.get(key);
  if (m && m.yields === yields && m.ref === city) return m;
  ctx.save();
  ctx.font = `${T.name}px ${SC}`;
  const nameW = Math.ceil(ctx.measureText(city.name).width);
  const pop = T.pop && Number.isFinite(city.population) ? popK(city.population) : "";
  ctx.font = `500 ${T.pop}px ${BOOK}`;
  const popW = pop ? Math.ceil(ctx.measureText(pop).width) : 0;
  ctx.font = `500 ${T.yFont}px ${BOOK}`;
  const items = [];
  for (const yd of yields || []) {
    const v = city.yields?.[yd.key];
    if (!Number.isFinite(v)) continue; // not published: left out
    const text = yieldShort(yd, v);
    items.push({ yd, text, w: Math.ceil(ctx.measureText(text).width) });
  }
  ctx.restore();
  const badgeW = pop ? popW + 2 * T.badgePad : 0;
  const crown = isCapital(city) ? Math.round(T.name * 0.85) + 4 : 0;
  const plateW = badgeW + T.padX + crown + nameW + T.padX;
  const name = city.name;
  const itemsW = items.reduce((a, it) => a + T.yIcon + 3 + it.w, 0) + Math.max(0, items.length - 1) * T.yGap;
  const stripW = items.length ? itemsW + 2 * T.padX : 0;
  m = { ref: city, yields, name, nameW, pop, popW, badgeW, crown, plateW, items, itemsW, stripW };
  metrics.set(key, m);
  return m;
}

// --- painting -------------------------------------------------------------------------------------------------------

/** x of the name (after the crown) from the banner's left edge: centred in the plate right of the badge. */
const nameOffset = (m, W) => Math.round(m.badgeW + (W - m.badgeW - m.crown - m.nameW) / 2) + m.crown;

function crownPath(c, cx, cy, s) {
  // a small open crown: three points with pearls on a band
  const w = s, h = s * 0.72, x0 = cx - w / 2, yb = cy + h / 2, yt = cy - h / 2;
  c.beginPath();
  c.moveTo(x0, yb);
  c.lineTo(x0, yt + h * 0.28);
  c.lineTo(x0 + w * 0.27, yt + h * 0.58);
  c.lineTo(cx, yt);
  c.lineTo(x0 + w * 0.73, yt + h * 0.58);
  c.lineTo(x0 + w, yt + h * 0.28);
  c.lineTo(x0 + w, yb);
  c.closePath();
  c.fill();
  for (const [px, py] of [[x0, yt + h * 0.28], [cx, yt], [x0 + w, yt + h * 0.28]]) {
    c.beginPath();
    c.arc(px, py - 0.6, Math.max(0.9, s * 0.1), 0, TAU);
    c.fill();
  }
}

/** Paint one banner with its top-left corner at (ox, oy): W wide, the plate T.h high plus the yield row if `row`. */
function paintBanner(c, ox, oy, W, m, T, { selected, row }) {
  const H = T.h, Ht = H + (row ? T.yH : 0);
  // paper with a soft drop shadow
  c.save();
  c.shadowColor = "rgba(60,40,10,0.34)";
  c.shadowBlur = 7;
  c.shadowOffsetY = 3;
  c.fillStyle = PAPER;
  c.fillRect(ox, oy, W, Ht);
  c.restore();
  c.fillStyle = PAPER;
  c.fillRect(ox, oy, W, Ht);
  if (row) {
    c.fillStyle = ROW;
    c.fillRect(ox, oy + H, W, T.yH);
  }
  // population badge
  if (m.badgeW) {
    c.fillStyle = selected ? VERM_D : VERM;
    c.fillRect(ox, oy, m.badgeW, H);
    c.font = `500 ${T.pop}px ${BOOK}`;
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    c.fillStyle = SEAL;
    c.fillText(m.pop, ox + m.badgeW / 2, oy + H / 2 + T.pop * 0.33);
  }
  // crown and name, centred in the rest of the plate
  const tx = ox + nameOffset(m, W);
  const base = oy + H / 2 + T.name * 0.3;
  if (m.crown) {
    c.fillStyle = selected ? VERM_D : VERM;
    const s = Math.round(T.name * 0.85);
    crownPath(c, tx - m.crown + s / 2, oy + H / 2 - 0.5, s);
  }
  c.font = `${T.name}px ${SC}`;
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.fillStyle = selected ? VERM_D : TEXT;
  c.fillText(m.name, tx, base);
  // yield row
  if (row) {
    const cy = oy + H + T.yH / 2;
    let x = ox + (W - m.itemsW) / 2;
    c.font = `500 ${T.yFont}px ${BOOK}`;
    c.textBaseline = "alphabetic";
    for (const it of m.items) {
      drawIcon(c, it.yd.icon || `y-${it.yd.key}`, x + T.yIcon / 2, cy, T.yIcon, { medallion: false, shadow: false, color: it.yd.color || INK });
      x += T.yIcon + 3;
      c.fillStyle = TEXT;
      c.fillText(it.text, x, cy + T.yFont * 0.34);
      x += it.w + T.yGap;
    }
  }
  // rules: badge | name, plate / row, the frame (tier 1: a second, finer rule 1.5 px outside)
  const col = selected ? VERM : INK;
  c.strokeStyle = col;
  c.lineWidth = 1;
  c.beginPath();
  if (m.badgeW) {
    c.moveTo(ox + m.badgeW + 0.5, oy);
    c.lineTo(ox + m.badgeW + 0.5, oy + H);
  }
  if (row) {
    c.moveTo(ox, oy + H + 0.5);
    c.lineTo(ox + W, oy + H + 0.5);
  }
  c.stroke();
  c.lineWidth = T.n === 3 ? 0.9 : 1.1;
  c.strokeRect(ox + 0.5, oy + 0.5, W - 1, Ht - 1);
  if (T.double) {
    c.lineWidth = 0.75;
    c.strokeRect(ox - 1.9, oy - 1.9, W + 3.8, Ht + 3.8);
  }
}

// --- sprite cache ---------------------------------------------------------------------------------------------------

const SPRITE_MAX = 400;
const sprites = new Map(); // key -> {canvas, cssW, cssH}

function newCanvas(w, h) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  if (typeof document === "undefined") return null;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  return cv;
}

function sprite(key, m, T, W, Ht, scale, flags) {
  let sp = sprites.get(key);
  if (sp && sp.m === m) {
    sprites.delete(key);
    sprites.set(key, sp);
    return sp;
  }
  const cssW = W + 2 * PAD, cssH = Ht + 2 * PAD;
  const canvas = newCanvas(Math.ceil(cssW * scale), Math.ceil(cssH * scale));
  const c = canvas && canvas.getContext("2d");
  if (!c) return null;
  c.scale(scale, scale);
  paintBanner(c, PAD, PAD, W, m, T, flags);
  sp = { m, canvas, cssW, cssH };
  sprites.set(key, sp);
  if (sprites.size > SPRITE_MAX) sprites.delete(sprites.keys().next().value);
  return sp;
}

function drawDot(ctx, x, y, T, { selected, hovered }) {
  const r = T.dot / 2;
  ctx.beginPath();
  ctx.arc(x, y, r + 2.4, 0, TAU);
  ctx.fillStyle = "rgba(244,234,208,0.88)";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, r + 1, 0, TAU);
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = VERM;
  ctx.fill();
  if (T.n === 1) {
    ctx.beginPath();
    ctx.arc(x, y, 1.6, 0, TAU);
    ctx.fillStyle = SEAL;
    ctx.fill();
  }
  if (selected || hovered) {
    ctx.beginPath();
    ctx.arc(x, y, r + 3.6, 0, TAU);
    ctx.lineWidth = selected ? 1.3 : 0.9;
    ctx.strokeStyle = selected ? VERM : INK;
    ctx.stroke();
  }
}

// --- placement ------------------------------------------------------------------------------------------------------

const hitAny = (b, list) => {
  for (const p of list) if (b[0] < p[2] && p[0] < b[2] && b[1] < p[3] && p[1] < b[3]) return true;
  return false;
};

function boxFor(side, sx, sy, W, Ht, T) {
  const g = T.dot / 2 + 5;
  const d = g * 0.6; // the corners: diagonal to the dot
  if (side === "R") return [sx + d, sy - d - Ht, sx + d + W, sy - d]; // above right
  if (side === "L") return [sx - d - W, sy - d - Ht, sx - d, sy - d]; // above left
  if (side === "B") return [sx + d, sy + d, sx + d + W, sy + d + Ht]; // below right
  if (side === "D") return [sx - d - W, sy + d, sx - d, sy + d + Ht]; // below left
  if (side === "r") return [sx + g, sy - T.h / 2, sx + g + W, sy - T.h / 2 + Ht];
  if (side === "l") return [sx - g - W, sy - T.h / 2, sx - g, sy - T.h / 2 + Ht];
  if (side === "t") return [sx - W / 2, sy - g - Ht, sx + W / 2, sy - g];
  return [sx - W / 2, sy + g, sx + W / 2, sy + g + Ht];
}

/** A plate of W × Ht beside a city drawing's box a (css px): above, below, right, left, then the four corners. */
function boxBeside(side, a, W, Ht) {
  const g = 4, cx = (a[0] + a[2]) / 2, cy = (a[1] + a[3]) / 2;
  if (side === "t") return [cx - W / 2, a[1] - g - Ht, cx + W / 2, a[1] - g];
  if (side === "b") return [cx - W / 2, a[3] + g, cx + W / 2, a[3] + g + Ht];
  if (side === "r") return [a[2] + g, cy - Ht / 2, a[2] + g + W, cy + Ht / 2];
  if (side === "l") return [a[0] - g - W, cy - Ht / 2, a[0] - g, cy + Ht / 2];
  if (side === "R") return [a[2] - W * 0.3, a[1] - g - Ht, a[2] + W * 0.7, a[1] - g];
  if (side === "L") return [a[0] - W * 0.7, a[1] - g - Ht, a[0] + W * 0.3, a[1] - g];
  if (side === "B") return [a[2] - W * 0.3, a[3] + g, a[2] + W * 0.7, a[3] + g + Ht];
  return [a[0] - W * 0.7, a[3] + g, a[0] + W * 0.3, a[3] + g + Ht];
}

let hoverAnim = { id: null, t0: 0 };
let selAnim = { id: null, t0: 0 };

/**
 * Draw the banners and return the hit list [{x, y, w, h, city}] (css px; plates first, then dots). The array also
 * carries `animating` (true while a hover or selection ink-in runs) and `placed` (the label boxes).
 * state: cities (sorted by population), selectedCity, hoverCity, bannerBlockers ([[x0, y0, x1, y1]] css px),
 * bannerBounds ({x0, x1}), fitScale (for cameras without one). `yields` = nation.yields (icon, color added by main).
 */
export function drawBanners(ctx, cam, w, state, yields, _nation = null, now = performance.now()) {
  const { grid } = w;
  const phone = cam.w <= 700;
  const fit = cam.fitScale || state.fitScale || cam.scale;
  const z = (cam.scale / fit) * (phone ? PHONE_Z : 1);
  const cap = capFor(z);
  const tiers = phone ? (z < PHONE_BADGES ? TIERS.phoneNames : TIERS.phone) : TIERS.desk;
  const prefer = z >= Z_SWING ? { ...PREFER, ...PREFER_ZOOMED } : PREFER;
  const t = typeof ctx.getTransform === "function" ? ctx.getTransform() : null;
  const scale = t ? Math.max(0.5, Math.round(Math.hypot(t.a, t.b) * 4) / 4) : 1;
  const sel = state.selectedCity || null;
  const hov = state.hoverCity || null;
  const cities = state.cities || [];
  const frameTop = phone ? 46 : 54;
  const bx0 = Math.max(phone ? 8 : 16, state.bannerBounds?.x0 ?? 0), bx1 = Math.min(cam.w - (phone ? 8 : 16), state.bannerBounds?.x1 ?? cam.w);
  const by0 = frameTop + 4, by1 = cam.h - (phone ? 8 : 16);
  const blockers = (state.bannerBlockers || []).slice();
  const placed = blockers.slice(); // labels, dots and panels: nothing may cover these
  const labelBoxes = []; // a dot under one of these is hidden
  const rankOf = (c, k) => c.ranks?.population ?? k + 1;

  // Screen positions of every city near the view, by rank.
  const list = [];
  cities.forEach((c, k) => {
    if (c.cell == null) return;
    const [sx, sy] = cam.toScreen(grid.cx(c.cell), grid.cy(c.cell));
    if (sx < -260 || sy < -120 || sx > cam.w + 260 || sy > cam.h + 120) return;
    // at high zoom the city is drawn on the map (NOTES §20): no dot, and the plate stands beside the drawing
    list.push({ c, sx, sy, rank: rankOf(c, k), art: artBox(w, c, cam, state.lens) });
  });
  list.sort((a, b) => a.rank - b.rank);
  const selItem = sel ? list.find((it) => it.c === sel) : null;
  if (selItem) {
    list.splice(list.indexOf(selItem), 1);
    list.unshift(selItem);
  }

  // The G4 (tier 1) dots are reserved from the start: no other city's label may cover them. Nor any city drawing,
  // where one can help it.
  const reserved = list.filter((it) => tierOf(it.rank) === 1 && !it.art).map((it) => {
    const rr = tiers[1].dot / 2 + 2.5;
    return { c: it.c, b: [it.sx - rr, it.sy - rr, it.sx + rr, it.sy + rr] };
  });
  const drawings = list.filter((it) => it.art).map((it) => ({ c: it.c, b: it.art }));
  const rowMax = Math.max(3, Math.min(12, Math.round((cam.w * cam.h) / ROW_AREA)));
  let rows = 0;
  const out = [];
  for (const it of list) {
    const { c, sx, sy, rank } = it;
    const pinned = it === selItem;
    const T = tiers[tierOf(rank)];
    const r = T.dot / 2 + 2.5;
    const dot = it.art || [sx - r, sy - r, sx + r, sy + r];
    if (!pinned && !it.art && hitAny(dot, labelBoxes)) continue; // under a higher-ranked label: hidden until zoom frees it
    let label = null;
    if (pinned || rank <= cap) {
      const m = measure(ctx, c, T, phone, yields);
      const wantRow = m.items.length > 0 && (pinned ? z >= Z_YIELDS_SEL
        : rows < rowMax && (z >= Z_YIELDS_ALL || (z >= Z_YIELDS && T.n <= 2)));
      const avoid = pinned ? list.filter((o) => o.rank < rank).map((o) => {
        const rr = tiers[tierOf(o.rank)].dot / 2 + 2.5;
        return [o.sx - rr, o.sy - rr, o.sx + rr, o.sy + rr];
      }) : null;
      const sides = it.art ? "tbrlRLBD" : (prefer[c.id] || "rltb") + "RLBD"; // the four sides first, then the four corners
      // beside a drawing: first clear of every drawing, then only of its own
      for (const strict of it.art ? [true, false] : [true]) {
        for (const row of wantRow ? [true, false] : [false]) {
          const W = Math.ceil(row ? Math.max(m.plateW, m.stripW) : m.plateW);
          const Ht = T.h + (row ? T.yH : 0);
          for (const side of sides) {
            const b = it.art ? boxBeside(side, it.art, W, Ht) : boxFor(side, sx, sy, W, Ht, T);
            if (b[0] < bx0 || b[2] > bx1 || b[1] < by0 || b[3] > by1) continue;
            const pb = [b[0] - PAD_X, b[1] - PAD_Y, b[2] + PAD_X, b[3] + PAD_Y];
            if (hitAny(pb, placed) || (avoid && hitAny(pb, avoid))) continue;
            if (reserved.some((r) => r.c !== c && hitAny(pb, [r.b]))) continue;
            if (it.art && hitAny(pb, [it.art])) continue;
            if (strict && drawings.some((r) => r.c !== c && hitAny(pb, [r.b]))) continue;
            label = { x: Math.round(b[0]), y: Math.round(b[1]), W, Ht, row, m, pb };
            break;
          }
          if (label) break;
        }
        if (label) break;
      }
    }
    placed.push(dot);
    if (label) {
      placed.push(label.pb);
      labelBoxes.push(label.pb);
      if (label.row && !pinned && label.x < cam.w && label.x + label.W > 0 && label.y < cam.h && label.y + label.Ht > 0) rows++;
    }
    out.push({ c, sx, sy, T, label, rank, art: it.art });
  }

  // Animations: the hover underline and the selected frame ink in.
  if (hov?.id !== hoverAnim.id) hoverAnim = { id: hov?.id ?? null, t0: now };
  if (sel?.id !== selAnim.id) selAnim = { id: sel?.id ?? null, t0: now };
  const calm = still();
  const pHover = calm ? 1 : Math.min(1, (now - hoverAnim.t0) / HOVER_MS);
  const pSel = calm ? 1 : Math.min(1, (now - selAnim.t0) / SELECT_MS);
  let animating = false;

  // Dots first, then the plates (lowest rank first, so a higher rank is never under a lower one's shadow).
  const hits = [];
  for (const o of out) {
    if (o.art) continue; // the drawing stands for the dot
    const dim = w.dim && w.dim[o.c.cell] && o.c !== sel;
    if (dim) ctx.globalAlpha = 0.5;
    drawDot(ctx, o.sx, o.sy, o.T, { selected: o.c === sel, hovered: o.c === hov });
    ctx.globalAlpha = 1;
  }
  const dotHits = [];
  for (let k = out.length - 1; k >= 0; k--) {
    const o = out[k];
    const r = Math.max(7, o.T.dot / 2 + 4);
    dotHits.push({ x: o.sx - r, y: o.sy - r, w: 2 * r, h: 2 * r, city: o.c, dot: true });
    const L = o.label;
    if (!L) continue;
    const selected = o.c === sel;
    const inking = selected && pSel < 1;
    const flags = { selected: selected && !inking, row: L.row };
    const key = `${o.c.id}|${o.T.n}|${phone ? 1 : 0}|${o.T.names ? 1 : 0}|${L.row ? 1 : 0}|${flags.selected ? 1 : 0}|${scale}|${L.W}`;
    const sp = sprite(key, L.m, o.T, L.W, L.Ht, scale, flags);
    const dim = w.dim && w.dim[o.c.cell] && !selected;
    if (dim) ctx.globalAlpha = 0.5;
    if (sp) {
      let dx = L.x - PAD, dy = L.y - PAD;
      if (t && t.b === 0 && t.c === 0 && t.a > 0 && t.d > 0) {
        dx = (Math.round(t.a * dx + t.e) - t.e) / t.a;
        dy = (Math.round(t.d * dy + t.f) - t.f) / t.d;
      }
      ctx.drawImage(sp.canvas, dx, dy, sp.cssW, sp.cssH);
    } else {
      ctx.save();
      paintBanner(ctx, L.x, L.y, L.W, L.m, o.T, flags);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    if (inking) {
      // the vermilion frame draws itself round the plate
      const per = 2 * (L.W + L.Ht);
      const e = 1 - Math.pow(1 - pSel, 3);
      ctx.save();
      ctx.strokeStyle = VERM;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([per * e, per]);
      ctx.strokeRect(L.x + 0.5, L.y + 0.5, L.W - 1, L.Ht - 1);
      ctx.restore();
      animating = true;
    }
    if (o.c === hov) {
      const e = 1 - Math.pow(1 - pHover, 3);
      const y = L.y + o.T.h / 2 + o.T.name * 0.3 + 2.5, nx = L.x + nameOffset(L.m, L.W);
      ctx.beginPath();
      ctx.moveTo(nx, y);
      ctx.lineTo(nx + L.m.nameW * e, y);
      ctx.lineWidth = 1;
      ctx.strokeStyle = selected ? VERM : INK;
      ctx.stroke();
      if (pHover < 1) animating = true;
    }
    hits.push({ x: L.x, y: L.y, w: L.W, h: L.Ht, city: o.c });
  }
  hits.reverse(); // the topmost plate first
  const all = hits.concat(dotHits);
  all.animating = animating;
  all.placed = labelBoxes;
  return all;
}
