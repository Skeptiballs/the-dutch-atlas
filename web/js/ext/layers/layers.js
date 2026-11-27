// The Dutch phase 4 static layers (NOTES §18) on usaciv's layer API: each is drawn into the cached map (nothing
// animates; an idle map draws no frames), switched in the "Map" menu (or, for the wind parks, by Resources) and
// hit-tested for the tooltip and clicks.
//
//   makeLayers(model, on, {tips, app, onWonder}) → [layer, …]   on = {rail, hubs, wonders} (booleans, read live)
//
// z slots (render/map.js Z): railways 45 (inside the atlas base, under the rivers), stations 52, offshore wind parks
// 55, wonders 64, ports and airports 66, then the resource badges (80) keep clear of what these placed, and the
// canvas names (90) of their names. Hit items keep usaciv's shape {kind, data}.
import { drawRail, drawStations, drawParks, parkAt, placeName, FONT_IT } from "../../render/art/infra.js";
import { drawIcon } from "../../icons.js";
import { P, clamp } from "../../render/art/paper.js";
import { rimSpots, offTokens } from "../../render/art/cityArt.js";

// What a layer drew in its last on-screen render: [{item, x, y (km), r (css px at render scale s), s}]. Share images
// (o.snapshot) do not overwrite it.
function hitList() {
  let list = [];
  return {
    set(o, l) { if (!o.snapshot) list = l; },
    find(x, y, Rpx, R) {
      const s = Rpx / R;
      let best = null, bd = Infinity;
      for (const h of list) {
        const d = Math.hypot(x - h.x, y - h.y) * s, r = (h.r * s) / h.s + 2;
        if (d <= r && d < bd) { best = h; bd = d; }
      }
      return best;
    },
  };
}

export function makeLayers(model, on, { tips = {}, app = null, onWonder = null } = {}) {
  const m = model;
  const ver = () => `v${m.version}`;
  const R = () => m.w.grid.R;
  const showRes = () => !!app?.state?.showResources;

  // City dots in view (css px), which a badge keeps clear of; the banner plates above them are left to win.
  function cityDots(o, vp) {
    const g = m.w.grid, out = [];
    for (const [cell] of m.w.cityByCell) {
      const [x, y] = o.toScreen(g.cx(cell), g.cy(cell));
      if (x > -30 && y > -30 && x < o.cssW + 30 && y < o.cssH + 30) out.push([x, y, 5.5]);
    }
    return out;
  }
  const discFree = (list, x, y, r, pad) => list.every(([px, py, pr]) => (px - x) ** 2 + (py - y) ** 2 > (pr + r + pad) ** 2);
  const boxFree = (boxes, x, y, r) => boxes.every((b) => x + r < b[0] || x - r > b[2] || y + r < b[1] || y - r > b[3]);

  /**
   * Place badges for `list` (sorted by prio) on their hexes: the hex centre, or beside it when that is a city hex or
   * taken; never on another badge, a city dot or a name. On a hex with a city token (the city art, NOTES §20) the
   * badge stands on the token's rim instead, below and beside the buildings, and its name keeps clear of the tokens.
   * Then their names, from z `nameZ`. Returns the hit list.
   */
  function placeSites(ctx, vp, o, list, { size, nameZ, nameFont, skip = () => false }) {
    o.screen();
    const g = m.w.grid, dots = cityDots(o, vp), placed = [], tokens = o.tokens || new Map();
    const tokenBoxes = [...tokens.values()].flat();
    const gapPad = o.z < 1.6 ? 5 : 2; // zoomed out, badges keep a little more air between them
    for (const it of list) {
      if (o.z < it.minZ || skip(it)) continue;
      const [cx, cy] = o.toScreen(g.cx(it.cell), g.cy(it.cell));
      if (cx < -30 || cy < -30 || cx > o.cssW + 30 || cy > o.cssH + 30) continue;
      const r = size(it) / 2;
      const city = m.w.cityByCell.has(it.cell), tok = tokens.has(it.cell);
      const d = Math.max(r + 7, 0.62 * o.Rpx);
      const cands = tok ? rimSpots(o.Rpx, r) : (city ? [] : [[0, 0]]).concat([90, 135, 45, 180, 0, 270].map((a) => [d * Math.cos((a * Math.PI) / 180), d * Math.sin((a * Math.PI) / 180)]));
      for (const [dx, dy] of cands) {
        const x = cx + dx, y = cy + dy;
        if (!discFree(o.occupied, x, y, r, gapPad) || !discFree(dots, x, y, r, 1) || !boxFree(o.boxes, x, y, r) || !boxFree(o.plates, x, y, r)) continue;
        if (tok && !offTokens(tokens, x, y, r, it.cell)) continue;
        const disc = [x, y, r];
        o.occupied.push(disc);
        placed.push({ it, x, y, r, disc, tok, lean: tok ? Math.sign(Math.round(dx)) : 0 });
        break;
      }
    }
    for (const p of placed) {
      if (o.lens) ctx.globalAlpha = 0.85;
      drawIcon(ctx, p.it.icon, p.x, p.y, p.r * 2, { atlas: p.it.star ? "star" : "round", bg: p.it.tint || "#efe3c3" });
      ctx.globalAlpha = 1;
    }
    if (o.z >= nameZ) {
      for (const p of placed) {
        if (o.z < (p.it.nameZ ?? nameZ)) continue;
        placeName(ctx, p.it.label, p.x, p.y, p.r, o, { font: nameFont, ls: 0.3, skipSelf: p.disc, color: P.inkA(0.78), avoid: p.tok ? tokenBoxes : null, lean: p.lean });
      }
    }
    o.world();
    return placed.map((p) => ({ item: p.it, x: vp.x0 + p.x / vp.s, y: vp.y0 + p.y / vp.s, r: p.r, s: vp.s }));
  }

  // --- railways and stations ----------------------------------------------------------------------------------------
  const rail = {
    id: "rail", z: 45,
    visible: () => !!on.rail && m.rail.length > 0,
    sig: ver,
    draw(ctx, vp, w, o) {
      o.clipLand(); // inside the land; a line over a wide water passes under it like a bridge out of view
      drawRail(ctx, m.rail, vp, o);
    },
  };
  const stationHits = hitList();
  const stations = {
    id: "stations", z: 52,
    visible: () => !!on.rail && m.stations.length > 0,
    sig: ver,
    draw(ctx, vp, w, o) {
      o.screen();
      stationHits.set(o, drawStations(ctx, m.stations, vp, o).map((h) => ({ ...h, s: vp.s })));
    },
    hit: (x, y, Rpx) => {
      const h = stationHits.find(x, y, Rpx, R());
      return h ? { kind: "station", data: h.item } : null;
    },
    tooltip: (it) => tips.station?.(it.data, m) ?? null,
  };

  // --- offshore wind parks (with the resources) ---------------------------------------------------------------------
  const parks = {
    id: "windparks", z: 55,
    visible: () => showRes() && m.parks.length > 0,
    sig: () => "p1",
    draw(ctx, vp, w, o) {
      o.screen();
      drawParks(ctx, m.parks, vp, o);
    },
    hit: (x, y) => {
      const p = parkAt(m.parks, x, y);
      return p ? { kind: "park", data: p.item } : null;
    },
    tooltip: (it) => tips.park?.(it.data, m) ?? null,
  };

  // --- wonders ------------------------------------------------------------------------------------------------------
  const wonderHits = hitList();
  const econCells = () => new Set(on.wonders ? m.wonders.filter((x) => x.data.kind === "economic").map((x) => x.cell) : []);
  const wonders = {
    id: "wonders", z: 64,
    visible: () => !!on.wonders && m.wonders.length > 0,
    sig: ver,
    draw(ctx, vp, w, o) {
      const size = () => clamp(12 + o.Rpx * 0.6, 20, 30);
      const list = [...m.wonders, ...m.minor].sort((a, b) => a.prio - b.prio);
      wonderHits.set(o, placeSites(ctx, vp, o, list, {
        size: (it) => (it.kind === "minor" ? size() * 0.72 : size()), nameZ: 2.8, nameFont: `italic 12px ${FONT_IT}`,
      }));
    },
    hit: (x, y, Rpx) => {
      const h = wonderHits.find(x, y, Rpx, R());
      return h ? { kind: "wonder", data: h.item.data, minor: h.item.kind === "minor" } : null;
    },
    tooltip: (it) => tips.wonder?.(it.data, m, it.minor) ?? null,
    click(it) {
      if (!onWonder) return false;
      onWonder(it.data, it.minor);
      return true;
    },
  };

  // --- ports and airports -------------------------------------------------------------------------------------------
  const hubHits = hitList();
  const hubs = {
    id: "hubs", z: 66,
    visible: () => !!on.hubs && m.hubs.length > 0,
    sig: () => `${ver()}|${on.wonders ? 1 : 0}`,
    draw(ctx, vp, w, o) {
      const ec = econCells(); // with the wonders on, Port of Rotterdam and Schiphol are their wonder medallions
      hubHits.set(o, placeSites(ctx, vp, o, m.hubs, {
        size: () => clamp(9 + o.Rpx * 0.36, 13, 20), nameZ: 2.8, nameFont: `italic 11.5px ${FONT_IT}`, skip: (it) => ec.has(it.cell),
      }));
    },
    hit: (x, y, Rpx) => {
      const h = hubHits.find(x, y, Rpx, R());
      return h ? { kind: h.item.kind, data: h.item.data } : null;
    },
    tooltip: (it) => (it.kind === "port" ? tips.port?.(it.data, m) : tips.airport?.(it.data, m)) ?? null,
  };

  return [rail, stations, parks, wonders, hubs];
}
