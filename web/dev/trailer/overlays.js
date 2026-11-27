// Trailer overlays, drawn in output pixels (1920×1080) over the rendered map, in the atlas dress of the app
// (docs/design/NOTES.md §1-3): parchment cartouches with the double frame (a rule plus a fine outline 3 px outside it),
// iron-gall ink, vermilion for the seal and accents, IM Fell English SC for names and titles, IM Fell English italic
// for notes and sources, EB Garamond for figures and body text. Title and end cards, captions, chips, the lens
// legend and the City View panel. Canvas 2D only, with the app's own icon and citizen-figure painters.
import { drawIcon, hasIcon } from "../../js/icons.js";
import { pat } from "../../js/render/art/paper.js";
import { figureCanvas } from "../../js/ext/cityView/figures.js";
import { lensColorAt } from "../../js/world.js";

export const SC = "'IM Fell English SC', Georgia, serif";
export const IT = "'IM Fell English', Georgia, serif";
export const BOOK = "'EB Garamond', Georgia, serif";
export const C = {
  paper: "#efe3c3", panel: "#f4ead0", ink: "#3b2b1c", text: "#2d2014", muted: "#6b5638",
  verm: "#a8432a", vermDeep: "#8d2f22", seal: "#f6ecd2",
};
const K = 1.5; // output px per css px of the app's type scale (the trailer frame is the app at 1280×720, dpr 1.5)

// --- timing helpers -----------------------------------------------------------------------------------------------
export const clamp01 = (t) => Math.max(0, Math.min(1, t));
export const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
export const easeInOut = (t) => { t = clamp01(t); return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2; };
export const easeOut = (t) => { t = clamp01(t); return 1 - (1 - t) ** 3; };
export const lerp = (a, b, t) => a + (b - a) * t;
/** 0 before `a`, eased up to 1 over `fin` s, held, eased down to 0 over `fout` s ending at `b`. */
export function win(t, a, b, fin = 0.35, fout = 0.35) {
  if (t < a || t > b) return 0;
  return Math.min(fin > 0 ? smooth((t - a) / fin) : 1, fout > 0 ? smooth((b - t) / fout) : 1);
}

function spacing(ctx, px) {
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${px}px`;
}
function font(ctx, f, track = 0) {
  ctx.font = f;
  spacing(ctx, track);
}
function textW(ctx, s, f, track = 0) {
  font(ctx, f, track);
  return ctx.measureText(s).width;
}

// --- paper and frames ---------------------------------------------------------------------------------------------

/** The app's parchment (paper.js fibre tile) over the whole frame, with faint foxing towards the edges. */
export function parchment(ctx, W, H, alpha = 1) {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.setTransform(K, 0, 0, K, 0, 0);
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, W / K, H / K);
  ctx.fillStyle = pat(ctx, "paper", K, 0, 0);
  ctx.fillRect(0, 0, W / K, H / K);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const g = ctx.createRadialGradient(W / 2, H * 0.46, H * 0.35, W / 2, H / 2, H * 1.02);
  g.addColorStop(0, "rgba(120,84,40,0)");
  g.addColorStop(1, "rgba(120,84,40,.22)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

/** The double frame of every panel: a rule plus a fine outline outside it (NOTES §3). */
function doubleFrame(ctx, x, y, w, h, { rule = 1.5 * K, gap = 3 * K, color = C.ink } = {}) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = rule;
  ctx.strokeRect(x + rule / 2, y + rule / 2, w - rule, h - rule);
  ctx.lineWidth = 1 * K * 0.8;
  ctx.strokeRect(x - gap, y - gap, w + 2 * gap, h + 2 * gap);
  ctx.restore();
}

/** A parchment cartouche (panel paper at 97%, a soft ink shadow, the double frame). */
function panel(ctx, x, y, w, h) {
  ctx.save();
  ctx.shadowColor = "rgba(59,43,28,.28)";
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = "rgba(244,234,208,.97)";
  ctx.fillRect(x, y, w, h);
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.globalAlpha *= 0.55;
  ctx.setTransform(K, 0, 0, K, 0, 0);
  ctx.fillStyle = pat(ctx, "paper", K, 0, 0);
  ctx.fillRect(x / K, y / K, w / K, h / K);
  ctx.restore();
  doubleFrame(ctx, x, y, w, h);
}

/** An engraved rule: two ink hairlines meeting a vermilion lozenge. */
function rule(ctx, cx, y, half, alpha = 1, k = 1) {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  const h = half * easeOut(k);
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx - 22, y); ctx.lineTo(cx - 22 - h, y);
  ctx.moveTo(cx + 22, y); ctx.lineTo(cx + 22 + h, y);
  ctx.stroke();
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(cx - 22, y + 5); ctx.lineTo(cx - 22 - h * 0.72, y + 5);
  ctx.moveTo(cx + 22, y + 5); ctx.lineTo(cx + 22 + h * 0.72, y + 5);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx, y - 10); ctx.lineTo(cx + 12, y + 2.5); ctx.lineTo(cx, y + 15); ctx.lineTo(cx - 12, y + 2.5); ctx.closePath();
  ctx.fillStyle = C.verm;
  ctx.fill();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function text(ctx, s, x, y, f, color, { align = "left", track = 0, maxW } = {}) {
  font(ctx, f, track);
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = color;
  if (maxW) ctx.fillText(s, x, y, maxW); else ctx.fillText(s, x, y);
}

/** The page frame of the cards: a double rule inset from the edge. */
function pageFrame(ctx, W, H, alpha) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  doubleFrame(ctx, 54, 54, W - 108, H - 108, { rule: 2.2, gap: 6 });
  ctx.restore();
}

// --- title and end cards ------------------------------------------------------------------------------------------

/** The title page: parchment over the (faint) map, the name in Fell small caps, the rule, the subtitle in italic.
 *  veil: the parchment's opacity; alpha: the type; k: 0..1 reveal (the rule draws itself out). */
export function titleCard(ctx, W, H, cfg, veil, alpha, k = 1) {
  parchment(ctx, W, H, veil);
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  pageFrame(ctx, W, H, 1);
  const cy = H * 0.47;
  text(ctx, cfg.title, W / 2, cy, `150px ${SC}`, C.text, { align: "center", track: 6 });
  rule(ctx, W / 2, cy + 52, 330, 1, k);
  if (cfg.subtitle) {
    ctx.globalAlpha = alpha * smooth(k * 2 - 0.4);
    text(ctx, cfg.subtitle, W / 2, cy + 142, `italic 50px ${IT}`, C.muted, { align: "center", track: 0.5 });
  }
  ctx.restore();
}

/** The end page: name, subtitle, the publishers line, the call to action and the credit, each rising in turn. */
export function endCard(ctx, W, H, cfg, lines, veil, alpha, k = 1) {
  parchment(ctx, W, H, veil);
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  pageFrame(ctx, W, H, 1);
  const cy = H * 0.34;
  text(ctx, cfg.title, W / 2, cy, `124px ${SC}`, C.text, { align: "center", track: 5 });
  rule(ctx, W / 2, cy + 44, 290, 1, 1);
  if (cfg.subtitle) text(ctx, cfg.subtitle, W / 2, cy + 120, `italic 42px ${IT}`, C.muted, { align: "center", track: 0.4 });
  const step = (a, b) => alpha * smooth((k - a) / b);
  ctx.globalAlpha = step(0.12, 0.45);
  text(ctx, lines.sourcesHead, W / 2, cy + 236, `30px ${SC}`, C.verm, { align: "center", track: 4 });
  text(ctx, lines.publishers, W / 2, cy + 290, `500 36px ${BOOK}`, C.text, { align: "center", track: 0.5, maxW: W - 260 });
  const cta = cfg.url || lines.fallback;
  if (cta) {
    ctx.globalAlpha = step(0.25, 0.45);
    text(ctx, cta, W / 2, cy + 410, cfg.url ? `500 54px ${BOOK}` : `40px ${SC}`, cfg.url ? C.verm : C.text, { align: "center", track: cfg.url ? 1 : 4 });
  }
  if (lines.credit) {
    ctx.globalAlpha = step(0.33, 0.45);
    text(ctx, lines.credit, W / 2, H - 104, `italic 30px ${IT}`, C.muted, { align: "center", track: 0.4 });
  }
  ctx.restore();
}

// --- captions -----------------------------------------------------------------------------------------------------

/**
 * A caption cartouche: {kicker (vermilion small caps), title (Fell small caps), sub (Garamond), source (italic)}.
 * at = {x, y, align: "left" | "right"}: the cartouche's outer corner (top-left, or top-right with align right).
 * p = reveal progress (it settles 14 px upward as it fades in).
 */
export function caption(ctx, W, H, c, alpha, p = 1, at = { x: 96, y: 96 }) {
  if (alpha <= 0) return;
  const F = {
    kicker: `27px ${SC}`, title: `60px ${SC}`, sub: `500 34px ${BOOK}`, source: `italic 25px ${IT}`,
  };
  const pad = 36;
  const subs = c.sub ? [].concat(c.sub) : [];
  const widths = [
    c.kicker ? textW(ctx, c.kicker, F.kicker, 4) + 54 : 0,
    c.title ? textW(ctx, c.title, F.title, 1.5) : 0,
    ...subs.map((s) => textW(ctx, s, F.sub, 0.2)),
    c.source ? textW(ctx, c.source, F.source, 0.3) : 0,
  ];
  const w = Math.min(W - 2 * 60, Math.max(...widths) + 2 * pad);
  const h = pad + (c.kicker ? 40 : 0) + (c.title ? 66 : 0) + (subs.length ? 52 + 44 * (subs.length - 1) : 0) + (c.source ? 44 : 0) + pad - 14;
  const x = at.align === "right" ? at.x - w : at.x;
  const y = (at.valign === "bottom" ? at.y - h : at.y) + (1 - easeOut(p)) * 14;
  ctx.save();
  ctx.globalAlpha = alpha;
  panel(ctx, x, y, w, h);
  let ty = y + pad;
  const tx = x + pad;
  if (c.kicker) {
    ty += 26;
    ctx.fillStyle = C.verm;
    ctx.fillRect(tx, ty - 9, 38, 2.2);
    text(ctx, c.kicker, tx + 54, ty, F.kicker, C.verm, { track: 4 });
    ty += 14;
  }
  if (c.title) { ty += 56; text(ctx, c.title, tx, ty, F.title, C.text, { track: 1.5, maxW: w - 2 * pad }); ty += 10; }
  subs.forEach((s, i) => { ty += i ? 44 : 46; text(ctx, s, tx, ty, F.sub, C.text, { track: 0.2, maxW: w - 2 * pad }); });
  if (subs.length) ty += 6;
  if (c.source) { ty += 40; text(ctx, c.source, tx, ty, F.source, C.muted, { track: 0.3, maxW: w - 2 * pad }); }
  ctx.restore();
}

/** A notice in the game's manner: a parchment plate with an icon medallion, {icon, label, sub}. (x, y) = top-left. */
export function chip(ctx, x, y, c, alpha) {
  if (alpha <= 0) return 0;
  const h = 104, ic = 64, pad = 26;
  const lw = textW(ctx, c.label, `42px ${SC}`, 1.2), sw = c.sub ? textW(ctx, c.sub, `500 28px ${BOOK}`, 0.2) : 0;
  const w = h + Math.max(lw, sw) + pad + 8;
  ctx.save();
  ctx.globalAlpha = alpha;
  panel(ctx, x, y, w, h);
  // the medallion: a paper disc with an ink ring and a vermilion inner ring, the glyph in it
  const mx = x + h / 2 + 4, my = y + h / 2;
  ctx.beginPath(); ctx.arc(mx, my, ic / 2 + 6, 0, Math.PI * 2);
  ctx.fillStyle = C.seal; ctx.fill();
  ctx.lineWidth = 1.8; ctx.strokeStyle = C.ink; ctx.stroke();
  ctx.beginPath(); ctx.arc(mx, my, ic / 2 + 1, 0, Math.PI * 2);
  ctx.lineWidth = 1.2; ctx.strokeStyle = C.verm; ctx.stroke();
  if (c.icon && hasIcon(c.icon)) drawIcon(ctx, c.icon, mx, my, ic * 0.78, { shadow: false });
  const tx = x + h + 8;
  text(ctx, c.label, tx, y + (c.sub ? 50 : 64), `42px ${SC}`, C.text, { track: 1.2 });
  if (c.sub) text(ctx, c.sub, tx, y + 86, `500 28px ${BOOK}`, C.muted, { track: 0.2 });
  ctx.restore();
  return h;
}

// --- the lens legend ------------------------------------------------------------------------------------------------

/**
 * The lens legend, top right, as the app's lens dock draws it: name, unit, a histogram of the land hexes over the
 * ramp, the ticks and the source. L = {name, unit, icon, ramp lens, ticks: [{at, label}], hist: [0..1 per bin], source}.
 * During a change from A to B (k 0..1) the box stays put and the content crossfades.
 */
export function lensLegend(ctx, W, H, A, alpha, B = null, k = 0) {
  if (alpha <= 0) return;
  const w = 560, h = 300, x = W - w - 84, y = 84;
  ctx.save();
  ctx.globalAlpha = alpha;
  panel(ctx, x, y, w, h);
  const body = (L, a) => {
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha * a;
    const px = x + 34;
    text(ctx, L.name, px, y + 68, `46px ${SC}`, C.text, { track: 1.5, maxW: w - 68 });
    text(ctx, L.unit, px, y + 112, `italic 27px ${IT}`, C.muted, { track: 0.3, maxW: w - 68 });
    const rx = px, rw = w - 68, ry = y + 202, rh = 20;
    // histogram: one bar per bin, in the ramp's colour at that point
    const n = L.hist.length, bw = rw / n;
    L.hist.forEach((v, i) => {
      if (!(v > 0)) return;
      const bh = Math.max(2, v * 64);
      const [r, g, b] = lensColorAt(L.lens, (i + 0.5) / n);
      ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
      ctx.fillRect(rx + i * bw + 1, ry - 6 - bh, bw - 2, bh);
    });
    ctx.fillStyle = "rgba(59,43,28,.5)";
    ctx.fillRect(rx, ry - 6, rw, 1);
    const grad = ctx.createLinearGradient(rx, 0, rx + rw, 0);
    L.lens.ramp.forEach((c, i) => grad.addColorStop(i / (L.lens.ramp.length - 1), c));
    ctx.fillStyle = grad;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(rx, ry, rw, rh);
    for (const tk of L.ticks) {
      const tx = rx + tk.at * rw;
      ctx.fillStyle = C.ink;
      ctx.fillRect(tx - 0.6, ry + rh, 1.2, 7);
      text(ctx, tk.label, tx, ry + rh + 34, `500 25px ${BOOK}`, tk.hi ? C.verm : C.text, { align: tk.at < 0.02 ? "left" : tk.at > 0.98 ? "right" : "center" });
    }
    if (L.source) text(ctx, L.source, rx, y + h - 22, `italic 22px ${IT}`, C.muted, { track: 0.3, maxW: rw });
    ctx.restore();
  };
  if (B && k > 0) {
    body(A, 1 - smooth(k / 0.6));
    body(B, smooth((k - 0.4) / 0.6));
  } else body(A, 1);
  ctx.restore();
}

// --- City View panel ----------------------------------------------------------------------------------------------

function hexPath(ctx, cx, cy, r) {
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = ((60 * k - 90) * Math.PI) / 180;
    if (k) ctx.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a)); else ctx.moveTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  ctx.closePath();
}

/**
 * The city screen, after the app's City View dock: P = {name, province, popShort, badge: {label, tint, icon},
 * stats: [{label, icon, value, note}], row: {row, title, head, groups: [{key, n}], natGroups, hi, line} (the citizens
 * row that stands out), districts: [{icon, tint, name, line}], source}. slide 0..1 (in from the right); tt = seconds
 * since the panel started coming in. Everything is in by tt ≈ 1.1 s.
 */
export function cityPanel(ctx, W, H, P, alpha, slide, tt) {
  if (alpha <= 0) return;
  const pw = 760, x = W - pw - 70 + (1 - easeOut(slide)) * (pw + 120), y = 64, h = H - 128;
  ctx.save();
  ctx.globalAlpha = alpha;
  panel(ctx, x, y, pw, h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, pw, h);
  ctx.clip();
  const px = x + 46, inner = pw - 92;
  const fade = (t0, d = 0.3) => alpha * smooth((tt - t0) / d);
  const rule = (yy) => { ctx.fillStyle = "rgba(59,43,28,.45)"; ctx.fillRect(px, yy, inner, 1.2); };
  // header: the vermilion hex with the population, the name, the province, the city-type badge
  let cy = y + 46;
  const hx = px + 60, hy = cy + 76;
  hexPath(ctx, hx, hy, 62);
  ctx.fillStyle = C.verm; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = C.vermDeep; ctx.stroke();
  hexPath(ctx, hx, hy, 54);
  ctx.lineWidth = 1.2; ctx.strokeStyle = "rgba(246,236,210,.8)"; ctx.stroke();
  text(ctx, P.popShort, hx, hy + 12, `600 36px ${BOOK}`, C.seal, { align: "center" });
  const nx = px + 148;
  text(ctx, "City View", nx, cy + 10, `italic 25px ${IT}`, C.verm, { track: 0.4 });
  text(ctx, P.name, nx, cy + 76, `76px ${SC}`, C.text, { track: 2 });
  text(ctx, P.province, nx, cy + 134, `italic 29px ${IT}`, C.muted, { track: 0.3 });
  if (P.badge) {
    const bl = P.badge.label, f = `29px ${SC}`, bw = textW(ctx, bl, f, 2) + 76, bh = 48;
    const bx = nx + textW(ctx, P.province, `italic 29px ${IT}`, 0.3) + 26, by = cy + 100;
    ctx.save();
    ctx.globalAlpha = alpha * 0.55;
    ctx.fillStyle = P.badge.tint;
    ctx.fillRect(bx, by, bw, bh);
    ctx.restore();
    doubleFrame(ctx, bx, by, bw, bh, { rule: 1.6, gap: 3.5 });
    if (P.badge.icon && hasIcon(P.badge.icon)) drawIcon(ctx, P.badge.icon, bx + 27, by + bh / 2, 30, { shadow: false });
    text(ctx, bl, bx + 52, by + 33, f, C.text, { track: 2 });
  }
  // two stat boxes
  cy += 184;
  const bw2 = (inner - 24) / 2;
  P.stats.forEach((s, i) => {
    const a = fade(0.15 + i * 0.1);
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha = a;
    const bx = px + i * (bw2 + 24);
    ctx.strokeStyle = "rgba(59,43,28,.55)";
    ctx.lineWidth = 1.2;
    ctx.strokeRect(bx, cy, bw2, 132);
    if (s.icon && hasIcon(s.icon)) drawIcon(ctx, s.icon, bx + 34, cy + 36, 30, { shadow: false });
    text(ctx, s.label, bx + 60, cy + 45, `italic 28px ${IT}`, C.muted, { track: 0.3 });
    text(ctx, s.value, bx + 24, cy + 96, `500 54px ${BOOK}`, C.text);
    text(ctx, s.note, bx + 24, cy + 122, `italic 22px ${IT}`, C.muted, { track: 0.2, maxW: bw2 - 40 });
    ctx.restore();
  });
  // the citizens row that stands out: one figure per tenth (twentieth for work), the standout group in full colour
  cy += 132 + 34;
  if (P.row) {
    rule(cy);
    cy += 52;
    text(ctx, P.row.title, px, cy, `34px ${SC}`, C.text, { track: 3 });
    text(ctx, P.row.head, px + textW(ctx, P.row.title, `34px ${SC}`, 3) + 16, cy, `italic 25px ${IT}`, C.muted, { track: 0.3 });
    const figs = (groups) => groups.flatMap((g) => Array(g.n).fill(g.key));
    [[P.name, figs(P.row.groups)], ["Netherlands", figs(P.row.natGroups)]].forEach(([lab, list], ri) => {
      const fy = cy + 18 + ri * 86;
      text(ctx, lab, px, fy + 50, `28px ${SC}`, ri ? C.muted : C.text, { track: 1 });
      const fx0 = px + 206, gap = Math.min(44, (inner - 206) / Math.max(1, list.length));
      list.forEach((key, i) => {
        const a = fade(0.3 + ri * 0.12 + i * 0.03, 0.2);
        if (a <= 0) return;
        const fh = 72, cv = figureCanvas(P.row.row, key, fh, 2);
        ctx.save();
        ctx.globalAlpha = a * (key === P.row.hi ? 1 : 0.38);
        ctx.drawImage(cv, fx0 + i * gap, fy + 6 - (1 - a / alpha) * 6, fh * (2 / 3), fh);
        ctx.restore();
      });
    });
    cy += 18 + 2 * 86 + 30;
    ctx.save();
    ctx.globalAlpha = fade(0.75);
    text(ctx, P.row.line, px, cy, `500 30px ${BOOK}`, C.vermDeep, { maxW: inner });
    ctx.restore();
    cy += 34;
  }
  // districts
  rule(cy);
  cy += 52;
  text(ctx, "Districts", px, cy, `34px ${SC}`, C.text, { track: 3 });
  P.districts.forEach((d, i) => {
    const a = fade(0.85 + i * 0.12);
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha = a;
    const dy = cy + 20 + i * 70, hcx = px + 28, hcy = dy + 30;
    hexPath(ctx, hcx, hcy, 28);
    ctx.save();
    ctx.globalAlpha = a * 0.6;
    ctx.fillStyle = d.tint;
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 1.4; ctx.strokeStyle = C.ink; ctx.stroke();
    if (d.icon && hasIcon(d.icon)) drawIcon(ctx, d.icon, hcx, hcy, 30, { shadow: false });
    text(ctx, d.name, px + 72, dy + 24, `32px ${SC}`, C.text, { track: 1 });
    text(ctx, d.line, px + 72, dy + 54, `italic 24px ${IT}`, C.muted, { track: 0.2, maxW: inner - 84 });
    ctx.restore();
  });
  text(ctx, P.source, px, y + h - 28, `italic 21px ${IT}`, C.muted, { track: 0.2, maxW: inner });
  ctx.restore();
  ctx.restore();
}
