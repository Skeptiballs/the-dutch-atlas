// The trailer's "stage": the app's real data and renderer, loaded headlessly (no app shell, no DOM UI). Every frame is
// drawn the way main.js composes the live map, in the same order:
//   static atlas (render/map.js drawStatic, with the registered static layers: the city tokens of render/art/cityArt.js
//   and the rail, wind parks, ports and wonders of ext/layers) → selection and highlight → overlays (the City View's
//   plaques, ext/cityView/mapLayer.js) → the breathing shorelines (render/motion.js, mirrored below so they follow
//   trailer time) → the city banners (render/banners.js) → the neatline (render/frame.js).
//
//   loadStage(dataUrl) → stage
//   stage.render(canvas, view, t)   view = {x, y (world km), rpx (hex radius in css px), lens (id | null),
//                                   layers: {rail, hubs, wonders} (default all on, as in the app),
//                                   banners = true, resources = true, labels = true (canvas names), frame = true
//                                   (neatline), city (id: City View on that city) = null}
//                                   t = trailer seconds (the shoreline swell's clock)
//   The canvas is laid out at canvas.width / dpr css px (view.dpr, default stage.dpr): it sets how big type reads.
import { Camera } from "../../js/camera.js";
import { prepareWorld, applyLens } from "../../js/world.js";
import { drawStatic, drawOverlay, OCEAN_BG } from "../../js/render/map.js";
import { drawBanners } from "../../js/render/banners.js";
import { drawHighlight, drawOverlays } from "../../js/render/overlays.js";
import { strokeRings, RING, ANIM_RINGS, DELTA_KEEP } from "../../js/render/art/base.js";
import { atlasModel } from "../../js/render/art/model.js";
import { P as PAPER } from "../../js/render/art/paper.js";
import { installCityArt } from "../../js/render/art/cityArt.js";
import { createFrame } from "../../js/render/frame.js";
import { parseHex } from "../../js/color.js";
import { createModel } from "../../js/ext/layers/model.js";
import { makeLayers } from "../../js/ext/layers/layers.js";
import { buildModel, placeDistricts } from "../../js/ext/cityView/model.js";
import { cityDistricts } from "../../js/ext/cityView/districts.js";
import { createMapLayer } from "../../js/ext/cityView/mapLayer.js";
import { styleLenses } from "../../js/ui/lensStyle.js";
import { formatLensTick } from "../../js/ui/lenses.js";

const LAYER_KEYS = ["rail", "hubs", "wonders"];
// As main.js: the yield glyph tints (NOTES §16) and the map's name for 's-Gravenhage (NOTES §6).
const YIELD_TINT = { food: "#5d7a35", production: "#87572c", gold: "#a8432a", science: "#36697a", culture: "#6e4a6e" };
const DISPLAY_NAME = { GM0518: "Den Haag" };

async function json(base, name) {
  const r = await fetch(`${base}${name}.json`);
  if (!r.ok) throw new Error(`${name}.json: HTTP ${r.status}`);
  return r.json();
}

const mk = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

export async function loadStage(base = "../data/") {
  const names = ["world", "cities", "nation", "lenses", "sources", "resources", "states", "infrastructure", "wonders",
    "districts", "citizens"];
  const vals = await Promise.all(names.map((n) => json(base, n)));
  const data = Object.fromEntries(names.map((n, i) => [n, vals[i]]));
  styleLenses(data.lenses);
  data.nation.yields = (data.nation.yields || []).map((y) => ({ ...y, icon: y.icon || `y-${y.key}`, color: YIELD_TINT[y.key] || "#3b2b1c" }));
  for (const c of data.cities) {
    if (DISPLAY_NAME[c.id] && c.name !== DISPLAY_NAME[c.id]) { c.official_name = c.name; c.name = DISPLAY_NAME[c.id]; }
  }
  const w = prepareWorld(data.world, data.cities, { resources: data.resources });
  w.stateColor = w.raw.states.map((_, i) => parseHex(PAPER.wash[i % PAPER.wash.length]));
  const atlas = atlasModel(w);
  const cityById = new Map(data.cities.map((c) => [c.id, c]));
  const lensById = new Map(data.lenses.lenses.map((l) => [l.id, l]));
  const R = w.grid.R;

  // The land's box, as main.js frames the home view.
  const g = w.grid;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < g.size; i++) {
    if (!(w.raw.owner[i] >= 0)) continue;
    const x = g.cx(i), y = g.cy(i);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const land = { x0: x0 - R, y0: y0 - R, x1: x1 + R, y1: y1 + R };
  land.cx = (land.x0 + land.x1) / 2;
  land.cy = (land.y0 + land.y1) / 2;
  // The app's home-fit scale for a 1280×720 window (main.js fitIn: 92 px each side, the 40 px top bar, 26 px top and
  // bottom). Zoom thresholds (names, banner rows, LOD) are relative to it, so a trailer frame at a given scale shows
  // what the app shows at that scale.
  const CSS = { w: 1280, h: 720 };
  const fitScale = Math.min((CSS.w - 2 * 92) / (land.x1 - land.x0), (CSS.h - 40 - 2 * 26) / (land.y1 - land.y0));

  const cam = new Camera(data.world.width, data.world.height);
  cam.minScale = 1e-4;
  cam.maxScale = Infinity;
  cam.fitScale = fitScale;
  const state = {
    cities: data.cities, lens: null, band: null, hoverCell: -1, selectedCity: null, selectedState: null,
    showResources: !!w.resources, highlight: null, resourceFilter: null, bannerBlockers: [], bannerBounds: null,
    hoverCity: null, hoverState: null, fitScale,
  };

  // Banner plates of recent renders, in world km, so the site badges keep clear of them as in the app (map.js reads
  // app.bannerBoxes() in css px of app.cam). Kept per scale: a crossfade draws two views a frame.
  let recentPlates = [];
  const staticLayers = [];
  const overlays = [];
  const app = {
    data: { ...data, counties: null }, w, cam, state, cityById, lensById,
    registerStaticLayer(l) { staticLayers.push(l); staticLayers.sort((a, b) => (a.z ?? 0) - (b.z ?? 0)); return () => {}; },
    registerOverlay(o) { overlays.push(o); overlays.sort((a, b) => (a.z ?? 0) - (b.z ?? 0)); return () => {}; },
    requestDraw() {}, invalidate() {},
    staticLayers: () => [...staticLayers],
    bannerBoxes() {
      const out = [];
      for (const e of recentPlates) {
        if (Math.abs(e.s / cam.scale - 1) > 0.12) continue;
        for (const b of e.boxes) {
          const [ax, ay] = cam.toScreen(b[0], b[1]), [bx, by] = cam.toScreen(b[2], b[3]);
          out.push([ax, ay, bx, by]);
        }
      }
      return out;
    },
    bannerRect: () => null,
  };

  // The city tokens (NOTES §20) and the map-art layers, registered exactly as the app registers them.
  await installCityArt(app);
  const model = createModel(w, data.resources);
  model.setData("infrastructure", data.infrastructure);
  model.setData("wonders", data.wonders);
  const on = Object.fromEntries(LAYER_KEYS.map((k) => [k, true]));
  for (const l of makeLayers(model, on, { app })) app.registerStaticLayer(l);

  // The City View's map layer (its district plaques), and one model per city shown.
  const cvLayer = createMapLayer(app);
  const cityViews = new Map();
  function cityView(id) {
    if (cityViews.has(id)) return cityViews.get(id);
    const city = cityById.get(id);
    if (!city) throw new Error(`no city ${id}`);
    const m = buildModel(app, city);
    placeDistricts(m, cityDistricts(data.districts, id));
    const v = { city, model: m, highlight: { cells: new Set(m.footprint), dimOthers: true, color: PAPER.verm } };
    cityViews.set(id, v);
    return v;
  }

  // The neatline (render/frame.js) on its own canvas, as in the app, without the top bar.
  const frameCv = mk(2, 2);
  const neat = createFrame(frameCv, cam, atlas.geo, { topbarH: 0 });
  let frameDpr = 0, frameW = 0, frameH = 0;
  const ringCv = mk(2, 2);

  /** The breathing water-lines, as render/motion.js draw() paints them at time t (s), into ringCv. */
  function breathe(base, t, lensOn, dpr) {
    if (ringCv.width !== Math.round(base.vp.cssW * dpr) || ringCv.height !== Math.round(base.vp.cssH * dpr)) {
      ringCv.width = Math.round(base.vp.cssW * dpr);
      ringCv.height = Math.round(base.vp.cssH * dpr);
    }
    const c = ringCv.getContext("2d");
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, ringCv.width, ringCv.height);
    const G = base.G, v = base.v;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); // the static was drawn for exactly this view: no offset, no scale
    c.lineJoin = "round";
    c.lineCap = "round";
    const om = (2 * Math.PI) / 7, AMP = [1.4, 1.0, 0.62, 0.28];
    const ph = (k) => 0.5 * (1 - Math.cos(om * t - (k - 1) * 0.75));
    const rad = (k) => k * RING.sp + AMP[k - 1] * ph(k), am = lensOn ? 0.55 : 1;
    const pulse = (k) => 1 - 0.22 * ph(k) * (1 - (k - 1) / 4);
    strokeRings(c, G.shore, DELTA_KEEP + 1, ANIM_RINGS, rad, am, pulse);
    c.globalCompositeOperation = "destination-out";
    c.fillStyle = "#000";
    c.fill(G.delta, "evenodd");
    strokeRings(c, G.shore, 1, DELTA_KEEP, rad, am, pulse);
    c.globalCompositeOperation = "destination-in";
    c.drawImage(G.waterMask, 0, 0, v.w, v.h);
    c.globalCompositeOperation = "source-over";
    return ringCv;
  }

  let curLens; // undefined: no colours applied yet
  const stage = {
    data, w, cityById, lensById, model, app, atlas, land, fitScale, formatLensTick, dpr: 1.5, R, CSS,
    cityView,
    render(canvas, view, t = 0) {
      const lens = view.lens ? lensById.get(view.lens) : null;
      if (view.lens && !lens) throw new Error(`no lens ${view.lens}`);
      if (lens !== curLens) {
        applyLens(w, lens, null);
        curLens = lens;
      }
      for (const k of LAYER_KEYS) on[k] = view.layers?.[k] !== false;
      const cv = view.city ? cityView(view.city) : null;
      cvLayer.set(cv ? cv.model : null);
      const dpr = view.dpr ?? stage.dpr;
      const cssW = canvas.width / dpr, cssH = canvas.height / dpr;
      cam.resize(cssW, cssH);
      cam.scale = view.rpx / R;
      cam.x = view.x;
      cam.y = view.y;
      Object.assign(state, {
        lens, showResources: view.resources !== false && !!w.resources,
        highlight: cv ? cv.highlight : null, selectedCity: cv ? cv.city : null,
      });
      const ctx = canvas.getContext("2d");
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = OCEAN_BG;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const v = cam.view();
      const vp = { ...v, s: cam.scale, dpr, cssW, cssH };
      const out = {};
      drawStatic(ctx, vp, w, {
        lens, showResources: state.showResources, resourceFilter: null, selectedCity: state.selectedCity, hits: {},
        layers: staticLayers, app, fitScale, out, labels: view.labels !== false, key: "trailer",
      });
      const s = cam.scale;
      ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (cssW / 2 - cam.x * s), dpr * (cssH / 2 - cam.y * s));
      drawOverlay(ctx, cam, w, state, 0);
      if (state.highlight) drawHighlight(ctx, cam, w, state, { items: data.resources?.items, cityById });
      if (cv) {
        drawOverlays(ctx, cam, overlays, app, { dpr, zMax: 100 });
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawOverlays(ctx, cam, overlays, app, { dpr, zMin: 100 });
      }
      // the shorelines breathe on their own layer over the map, under the banners
      if (out.atlas && view.breathe !== false) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(breathe(out.atlas, t, !!lens, dpr), 0, 0);
      }
      if (view.banners !== false) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const hits = drawBanners(ctx, cam, w, state, data.nation.yields, data.nation, 1e12);
        const boxes = hits.filter((h) => h.w > 12 && !h.dot).map((h) => {
          const [ax, ay] = cam.toWorld(h.x, h.y), [bx, by] = cam.toWorld(h.x + h.w, h.y + h.h);
          return [ax, ay, bx, by];
        });
        recentPlates = [{ s: cam.scale, boxes }, ...recentPlates.filter((e) => Math.abs(e.s / cam.scale - 1) > 0.02)].slice(0, 3);
      }
      if (view.frame !== false) {
        if (frameDpr !== dpr || frameW !== cssW || frameH !== cssH) {
          neat.resize(cssW, cssH, dpr);
          frameDpr = dpr; frameW = cssW; frameH = cssH;
        }
        neat.draw(true);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(frameCv, 0, 0);
      }
      ctx.restore();
      return { x: cam.x, y: cam.y, scale: cam.scale, w: cssW, h: cssH };
    },
  };
  return stage;
}
