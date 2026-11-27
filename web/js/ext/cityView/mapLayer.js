// City View map layer. The city's own hexes are already outlined in vermilion by the selection (render/map.js) and the
// rest of the country steps back under the parchment veil (the highlight's dimOthers); this layer adds:
//   * the district plaques: the city's real districts (districts.json) as engraved hexagonal cartouches on hexes of
//     the gemeente near its centre (schematic positions, see model.js placeDistricts), named when zoomed in;
//   * a vermilion ring on the hex of a site hovered in the city screen.
// usaciv's glowing, marching border, its "≈ residents per hex" pills (an estimate) and its land-use pills are gone.
import { drawIcon, hasIcon } from "../../icons.js";

const FELL = '"IM Fell English SC", Georgia, serif';
const BOOK = '"EB Garamond", Georgia, serif';
const INK = "#3b2b1c";
const PAPER = "#f4ead0";
const VERM = "#a8432a";

function hexScreen(ctx, sx, sy, r) {
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = ((60 * k - 30) * Math.PI) / 180;
    const x = sx + r * Math.cos(a), y = sy + r * Math.sin(a);
    if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.closePath();
}

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function hexRgb(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const mixPaper = (hex, t) => {
  const p = [244, 234, 208], c = hexRgb(hex);
  return `rgb(${p.map((v, i) => Math.round(v + (c[i] - v) * t)).join(",")})`;
};

/**
 * createMapLayer(app) registers the overlays; set(model) shows a city (null: none); focus(cell) rings a hex.
 * Returns {set, focus(cell), dispose()}.
 */
export function createMapLayer(app) {
  let view = null; // {model}
  let focusCell = -1;

  function set(model) {
    view = model ? { model } : null;
    app.requestDraw();
  }

  const focusRing = {
    id: "cityview-focus", z: 6, space: "world", snapshot: true,
    draw(ctx, cam) {
      if (!view || focusCell < 0) return;
      const g = app.w.grid, s = cam.scale;
      const x = g.cx(focusCell), y = g.cy(focusCell);
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const px = x + g.corners[k][0] * 0.9, py = y + g.corners[k][1] * 0.9;
        if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = "rgba(168,67,42,.12)";
      ctx.fill();
      ctx.lineJoin = "round";
      ctx.strokeStyle = "rgba(244,234,208,.95)";
      ctx.lineWidth = 4.5 / s;
      ctx.stroke();
      ctx.strokeStyle = VERM;
      ctx.lineWidth = 2 / s;
      ctx.stroke();
    },
  };

  // The plaques, laid out in screen space: they keep clear of the city banners (where they stood last frame).
  function drawPlaques(ctx, cam) {
    if (!view) return;
    const m = view.model;
    const g = app.w.grid;
    const Rpx = g.R * cam.scale;
    if (Rpx < 9) return;
    const live = cam === app.cam;
    const blockers = live ? (app.bannerBoxes?.() || []).map(([x0, y0, x1, y1]) => ({ x: x0 - 3, y: y0 - 3, w: x1 - x0 + 6, h: y1 - y0 + 6 })) : [];
    const own = live ? app.bannerRect?.(m.city) : null;
    if (own) blockers.push({ x: own.x - 4, y: own.y - 4, w: own.w + 8, h: own.h + 8 });
    const onScreen = (sx, sy, pad) => sx > -pad && sy > -pad && sx < cam.w + pad && sy < cam.h + pad;
    const r = Math.max(9, Math.min(26, Rpx * 0.46));
    const named = Rpx >= 30;
    // Each district, strongest first, takes the nearest free hex of the gemeente (model.js m.free, nearest first)
    // whose plaque, and its name when zoomed in, is clear of every banner plate and of the plaques already placed.
    // The banners move as the map does, so this is decided per frame.
    const taken = [];
    const clear = (b) => !blockers.some((o) => overlaps(o, b)) && !taken.some((o) => overlaps(o, b));
    const used = new Set();
    const left = [];
    const cells = [...m.free, ...(m.ring || [])]; // the gemeente's own hexes first, then the land just outside it
    for (const d of m.districts) {
      let done = false;
      for (const cell of cells) {
        if (used.has(cell)) continue;
        const [sx, sy] = cam.toScreen(g.cx(cell), g.cy(cell));
        if (!onScreen(sx, sy, -r)) continue;
        const box = { x: sx - r, y: sy - r, w: 2 * r, h: 2 * r };
        if (!clear(box)) continue;
        const lab = named ? labelBox(ctx, d, sx, sy + r + 2) : null;
        if (lab && !clear(lab)) continue;
        used.add(cell);
        taken.push(box);
        plaque(ctx, d, sx, sy, r);
        if (lab) { taken.push(lab); label(ctx, d, lab); }
        done = true;
        break;
      }
      if (!done) left.push(d);
    }
    if (left.length && m.city.cell != null && Rpx >= 22) {
      // No clear hex left: the remaining districts in a row across the lower part of the city's own hex.
      const [cx, cy] = cam.toScreen(g.cx(m.city.cell), g.cy(m.city.cell));
      const n = left.length;
      const rMax = Math.max(8, Math.min(14, Rpx * 0.17));
      const step = Math.min(rMax * 2.3, (Rpx * 1.6) / Math.max(1, n));
      const rr = Math.max(6, Math.min(rMax, step / 2.15));
      left.forEach((d, k) => {
        const sx = cx + (k - (n - 1) / 2) * step, sy = cy + Rpx * 0.6;
        const box = { x: sx - rr, y: sy - rr, w: 2 * rr, h: 2 * rr };
        if (!clear(box)) return;
        taken.push(box);
        plaque(ctx, d, sx, sy, rr);
      });
    }
  }

  function plaque(ctx, d, sx, sy, r) {
    // paper hexagon, the district's wash pooling at the rim (the province-wash recipe), a ruled ink edge, glyph in ink
    hexScreen(ctx, sx, sy, r);
    const grd = ctx.createRadialGradient(sx, sy, r * 0.25, sx, sy, r);
    grd.addColorStop(0, mixPaper(d.tint, 0.22));
    grd.addColorStop(0.75, mixPaper(d.tint, 0.42));
    grd.addColorStop(1, mixPaper(d.tint, 0.62));
    ctx.fillStyle = grd;
    ctx.fill();
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(1, r * 0.075);
    ctx.strokeStyle = INK;
    ctx.stroke();
    if (r >= 12) {
      hexScreen(ctx, sx, sy, r - Math.max(2.4, r * 0.16));
      ctx.lineWidth = 0.6;
      ctx.strokeStyle = "rgba(59,43,28,.5)";
      ctx.stroke();
    }
    const size = r * 1.02;
    if (!(d.icon && hasIcon(d.icon) && drawIcon(ctx, d.icon, sx, sy, size, { medallion: false, color: INK, shadow: false }))) {
      ctx.fillStyle = INK;
      ctx.font = `${Math.round(r)}px ${FELL}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText((d.short || "?")[0], sx, sy + 1);
    }
  }

  const labelText = (d) => [d.short || d.name || "", d.lq != null ? `×${d.lq.toFixed(1)}` : ""];
  function labelBox(ctx, d, cx, top) {
    const [name, q] = labelText(d);
    ctx.font = `13px ${FELL}`;
    const wn = ctx.measureText(name).width;
    ctx.font = `italic 12px ${BOOK}`;
    const wq = q ? ctx.measureText(q).width + 5 : 0;
    const w = wn + wq + 12;
    return { x: cx - w / 2, y: top, w, h: 17, wn };
  }
  function label(ctx, d, b) {
    const [name, q] = labelText(d);
    ctx.fillStyle = "rgba(244,234,208,.96)";
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.lineWidth = 1;
    ctx.strokeStyle = INK;
    ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillStyle = INK;
    ctx.font = `13px ${FELL}`;
    ctx.fillText(name, b.x + 6, b.y + b.h / 2 + 0.5);
    if (q) {
      ctx.font = `italic 12px ${BOOK}`;
      ctx.fillStyle = VERM;
      ctx.fillText(q, b.x + 6 + b.wn + 5, b.y + b.h / 2 + 0.5);
    }
  }

  // Over the faded map but under the banners' own canvas (render/banners.js draws on #map-banners above the map).
  const marks = { id: "cityview-plaques", z: 120, space: "screen", snapshot: true, draw: (ctx, cam) => drawPlaques(ctx, cam) };

  const offs = [app.registerOverlay(focusRing), app.registerOverlay(marks)];
  return {
    set,
    focus(cell) {
      if (cell === focusCell) return;
      focusCell = cell ?? -1;
      app.requestDraw();
    },
    dispose() { offs.forEach((f) => f()); },
    get model() { return view?.model || null; },
  };
}

export { PAPER };
