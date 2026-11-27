// The trailer's storyboard: shots, camera moves, the words on screen and the sound cues. Every number shown comes from
// web/data at render time (gatherFacts below); nothing here is hard-coded data.
//
// To re-render with another name or a link, edit CONFIG and press Render again.
export const CONFIG = {
  title: "The Dutch Atlas",
  subtitle: "The Netherlands as a strategy game, built from real public data",
  url: "github.com/Skeptiballs/the-dutch-atlas", // shown on the end card ("" shows the cta line instead)
  cta: "Open source · link below", // shown on the end card while url is empty ("" hides the line)
  credit: "Built on usaciv by Andrej Karpathy (MIT)",
};

import {
  titleCard, endCard, caption, chip, lensLegend, cityPanel, win, smooth, lerp, clamp01,
} from "./overlays.js";
import { badgeOf, cityDistricts } from "../../js/ext/cityView/districts.js";
import { WONDER_KINDS, wonderName } from "../../js/ext/layers/model.js";
import { lensScale, lensTickStops } from "../../js/world.js";
import { popK } from "../../js/format.js";

export const FPS = 30;
export const W = 1920, H = 1080;
const FADE = 0.6; // crossfade between shots, s

// --- number formatting ------------------------------------------------------------------------------------------
const int = (v) => Math.round(v).toLocaleString("en-GB");
const euroBn = (v) => `€${(v / 1e9).toFixed(1)} billion`;
const euroShort = (v) => (v >= 1e9 ? `€${Math.round(v / 1e9)}bn` : `€${Math.round(v / 1e6)}m`);
const lower1 = (s) => s.charAt(0).toLowerCase() + s.slice(1);
function oneIn(share) {
  if (!(share > 0)) return "none";
  if (share >= 0.3) return `${Math.round(share * 10)} in 10`;
  return `1 in ${Math.round(1 / share)}`;
}
/** Short names for publishers in sources.json (the full names are in the app's Almanac). Unknown publishers keep
 *  the text before their first comma or bracket. */
const PUBLISHER = [
  [/^Centraal Bureau voor de Statistiek/, "CBS"], [/^Kadaster/, "Kadaster"], [/^Rijkswaterstaat/, "Rijkswaterstaat"],
  [/\(RCE\)/, "RCE"], [/^RIVM|\(RIVM\)/, "RIVM"], [/\(KNMI\)/, "KNMI"], [/^TNO/, "TNO"], [/\(RVO\)/, "RVO"],
  [/\(DUO\)/, "DUO"], [/^EMODnet/, "EMODnet"], [/^ProRail/, "ProRail"], [/^Wikidata/, "Wikidata"],
  [/^Natural Earth/, "Natural Earth"], [/^Provincie Zuid-Holland/, "Provincie Zuid-Holland"],
];
const shortPublisher = (p) => (PUBLISHER.find(([re]) => re.test(p))?.[1]) ?? String(p).split(/[,(]/)[0].trim();

// --- camera -----------------------------------------------------------------------------------------------------
/** Interpolate two camera keys: position linearly, zoom geometrically (so a zoom feels even). */
function camAt(a, b, k) {
  return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), rpx: Math.exp(lerp(Math.log(a.rpx), Math.log(b.rpx), k)) };
}
/** A zoom that keeps the ground under the moving point steady (no swing): the position follows 1/zoom, not time. */
function camZoom(a, b, k) {
  const rpx = Math.exp(lerp(Math.log(a.rpx), Math.log(b.rpx), k));
  const u = Math.abs(1 / b.rpx - 1 / a.rpx) < 1e-9 ? k : (1 / rpx - 1 / a.rpx) / (1 / b.rpx - 1 / a.rpx);
  return { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), rpx };
}
/** A flight between two far keys: it rises (zooms out by up to 1 + h) mid-way, so the ground never streaks. */
function camFly(a, b, k, h = 1) {
  const c = camZoom(a, b, k);
  return { ...c, rpx: c.rpx / (1 + h * Math.sin(Math.PI * k)) };
}
/** A smooth path through timed keys (cubic Hermite, Catmull-Rom tangents, at rest at both ends; zoom in log space). */
function spline(keys) {
  const P = keys.map((k) => ({ t: k.t, v: [k.x, k.y, Math.log(k.rpx)] }));
  const n = P.length - 1;
  const m = P.map((p, i) => (i === 0 || i === n ? [0, 0, 0] : p.v.map((_, d) => (P[i + 1].v[d] - P[i - 1].v[d]) / (P[i + 1].t - P[i - 1].t))));
  return (t) => {
    t = Math.max(P[0].t, Math.min(P[n].t, t));
    let i = 0;
    while (i < n - 1 && t > P[i + 1].t) i++;
    const h = P[i + 1].t - P[i].t, u = (t - P[i].t) / h, u2 = u * u, u3 = u2 * u;
    const v = P[i].v.map((p0, d) => (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * h * m[i][d] + (-2 * u3 + 3 * u2) * P[i + 1].v[d] + (u3 - u2) * h * m[i + 1][d]);
    return { x: v[0], y: v[1], rpx: Math.exp(v[2]) };
  };
}
/** Quintic smootherstep: an even softer start and stop than smooth(). */
const smoother = (k) => { k = clamp01(k); return k * k * k * (k * (6 * k - 15) + 10); };
/** Gentle start, peak speed early, then a long settle to rest (quartic ease-out of k^1.3). */
const easeOutQ = (k) => 1 - (1 - clamp01(k) ** 1.3) ** 4;

/** Everything the storyboard reads from the data, gathered once (so the words are checkable in one place). */
function gatherFacts(stage) {
  const { data, land, R } = stage;
  const world = data.world;
  let landHexes = 0, below = 0;
  for (let i = 0; i < world.owner.length; i++) {
    if (!(world.owner[i] >= 0)) continue;
    landHexes++;
    if (world.elev[i] < 0) below++;
  }
  const css = stage.CSS;
  // the whole country in the frame, the neatline's margin and a little air around it
  const homeRpx = Math.min((css.w * 0.9) / (land.x1 - land.x0), (css.h * 0.9) / (land.y1 - land.y0)) * R;
  const src = new Map(data.sources.map((s) => [s.id, s]));
  const byPub = new Map();
  for (const s of data.sources) {
    const p = shortPublisher(s.publisher || "");
    if (p) byPub.set(p, (byPub.get(p) || 0) + 1);
  }
  const publishers = [...byPub.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([p]) => p);
  const city = (id) => stage.cityById.get(id);
  const byName = (name) => data.cities.find((c) => c.name === name);
  const wonder = (id) => data.wonders.wonders.find((x) => x.id === id);
  return {
    landHexes, below, belowShare: below / landHexes, homeRpx, src, publishers, city, byName, wonder,
    hexKm: R * Math.sqrt(3), provinces: data.states.length, gemeenten: world.counties.length,
  };
}

/** The lens legend's content: name, unit, ticks at the value stops (or five even ticks), a histogram of the land
 *  hexes along the ramp, the source. */
function legendOf(stage, F, lens) {
  const pos = lensScale(lens), stops = lensTickStops(lens), N = 40;
  const hist = new Array(N).fill(0);
  const own = stage.data.world.owner;
  for (let i = 0; i < own.length; i++) {
    const v = lens.values?.[i];
    if (!(own[i] >= 0) || v == null || !Number.isFinite(v)) continue;
    hist[Math.max(0, Math.min(N - 1, Math.floor(pos(v) * N)))]++;
  }
  const top = Math.max(...hist);
  const n = stops ? stops.length : 5;
  const ticks = Array.from({ length: n }, (_, k) => {
    const at = k / (n - 1);
    return { at, label: stage.formatLensTick(lens, at, k, n - 1).replace(/ m$/, ""), hi: stops ? stops[k] === 0 : false };
  });
  const s = F.src.get(lens.source);
  const pub = s ? shortPublisher(s.publisher) : "";
  return {
    lens, name: lens.name, unit: lens.unit, icon: lens.icon, ticks, hist: hist.map((v) => Math.sqrt(v / top)),
    source: `${pub}${pub ? " · " : ""}${lens.table || ""}${lens.period && lens.period !== "current" ? `, ${lens.period}` : ""}`,
  };
}

/**
 * Build the shot list. Each shot: {id, t0, t1, trans, render(sec) → [{view, alpha}] (map layers to blend, in order),
 * overlay(ctx, sec, frame)} where sec is the shot's local time. Also returns the cue list for the sound design.
 */
export function buildStoryboard(stage, cfg = CONFIG) {
  const { data, land } = stage;
  const F = gatherFacts(stage);
  const home = F.homeRpx;
  const shots = [];
  const shot = (s) => { shots.push(s); return s; };
  const cues = [];
  // cue(t, kind, what, sound, prompt, dur): one line of the cue sheet (absolute seconds)
  const cue = (t, kind, what, sound, prompt, dur = null) => cues.push({ t, kind, what, sound, prompt, dur });

  // Transitions (`trans` on the incoming shot): undefined = crossfade (FADE s), "cut" = the camera carries on from the
  // previous shot's last frame (one continuous move across the boundary; overlays that run across it are carried).
  const T = { title: 0, open: 3.0, height: 7.0, cities: 11.2, port: 16.0, city: 20.3, lens: 23.9, end: 26.75, out: 30 };

  // --- camera 1: the national overview, a slow push, then a drift over Holland (one continuous path, 0 → cities) -----
  // The country stands right of centre, so the captions sit over the North Sea.
  const H1 = { x: land.cx - 33, y: land.cy + 10, rpx: home * 1.55 };
  const openCam = spline([
    { t: T.title, x: land.cx - 44, y: land.cy, rpx: home * 0.9 },
    { t: T.height, x: land.cx - 38, y: land.cy + 2, rpx: home * 1.02 },
    { t: T.cities, ...H1 },
  ]);
  const TOPLEFT = { x: 96, y: 96 };

  // 1. Title page: parchment over the map, the name rising. -------------------------------------------------------
  const TITLE_T = T.open - T.title;
  const titleOverlay = (ctx, t) => {
    // the parchment lifts off the map in the second around the cut, as the type leaves (overlapping a little, so
    // no frame is bare paper)
    const lift = smooth((t - TITLE_T + 0.4) / 1.0);
    titleCard(ctx, W, H, cfg, 0.9 * (1 - lift), smooth((t + 0.3) / 1.0) * (1 - smooth((t - TITLE_T + 0.5) / 0.55)), clamp01((t - 0.1) / 0.9));
  };
  shot({
    id: "title", label: "Title page", t0: T.title, t1: T.open,
    render: (t) => [{ view: openCam(T.title + t) }],
    overlay: (ctx, t) => titleOverlay(ctx, t),
  });
  cue(0, "shot", `Title page: "${cfg.title}" in Fell small caps on parchment`,
    "Paper and room tone; a soft swell as the name settles", "soft parchment page turning, quiet room tone, a faint airy swell, 3 seconds");
  cue(0.3, "caption", `Ornamental rule draws out under the title; subtitle: "${cfg.subtitle}"`,
    "A single quill stroke", "a single quill pen stroke on thick paper, close and dry, 1 second");

  // 2. Overview: the parchment lifts, the whole country with its breathing shorelines, a slow push. ---------------
  const OPEN_T = T.height - T.open;
  const openCap = {
    kicker: "The map",
    title: "Hex by hex",
    sub: [`${int(F.landHexes)} land hexes, each ${F.hexKm.toFixed(1)} km across`, `${F.provinces} provinces · ${F.gemeenten} gemeenten`],
    source: "CBS · Kadaster · AHN height · NBBG land cover",
  };
  const OPEN_CAP = [1.0, OPEN_T - 0.1];
  shot({
    id: "open", label: "National overview", t0: T.open, trans: "cut", t1: T.height,
    render: (t) => [{ view: openCam(T.open + t) }],
    overlay(ctx, t) {
      titleOverlay(ctx, t + TITLE_T);
      caption(ctx, W, H, openCap, win(t, OPEN_CAP[0], OPEN_CAP[1], 0.5, 0.4), clamp01((t - OPEN_CAP[0]) / 0.6), TOPLEFT);
    },
  });
  cue(T.open - 0.4, "transition", "The title fades and the parchment lifts off the map: the national overview", "Paper lifting away, air opening up",
    "a large sheet of old paper lifted slowly off a table, soft whoosh of air, 1.5 seconds", 1.0);
  cue(T.open, "camera", "Slow push in on the whole country; the shorelines breathe (one swell every 7 s)",
    "Sea at a distance, very slow swell", "distant calm North Sea surf, slow gentle waves breathing in and out, no gulls, 5 seconds", OPEN_T);
  cue(T.open + OPEN_CAP[0], "caption", `Caption: "${openCap.title}" (${openCap.sub.join("; ")})`, "Soft paper slide",
    "soft paper card sliding onto a wooden desk, subtle, 1 second", OPEN_CAP[1] - OPEN_CAP[0]);

  // 3. Height: the Height lens washes in; below sea level goes blue. ------------------------------------------------
  const HEIGHT_T = T.cities - T.height;
  const height = stage.lensById.get("height");
  const hLeg = legendOf(stage, F, height);
  const pct = Math.round(F.belowShare * 100);
  const ahn = F.src.get(height.source);
  const heightCap = {
    kicker: "Below the sea",
    title: `${pct}% of the land hexes`,
    sub: `lie below sea level: ${int(F.below)} of ${int(F.landHexes)}`,
    source: `Mean height of each hex against NAP · ${ahn ? /\((AHN\d?)\)/.exec(ahn.title)?.[1] || "AHN" : "AHN"}`,
  };
  const LENS_IN = 1.1, HEIGHT_CAP = [0.7, HEIGHT_T - 0.1];
  shot({
    id: "height", label: "Height lens", t0: T.height, trans: "cut", t1: T.cities,
    render(t) {
      const cam = openCam(T.height + t);
      const a = smooth(t / LENS_IN);
      if (a >= 1) return [{ view: { ...cam, lens: "height" } }];
      return [{ view: cam }, { view: { ...cam, lens: "height" }, alpha: a }];
    },
    overlay(ctx, t) {
      lensLegend(ctx, W, H, hLeg, win(t, 0.3, HEIGHT_T + 0.45, 0.45, 0.4));
      caption(ctx, W, H, heightCap, win(t, HEIGHT_CAP[0], HEIGHT_CAP[1], 0.5, 0.4), clamp01((t - HEIGHT_CAP[0]) / 0.6), TOPLEFT);
    },
  });
  cue(T.height, "lens", "Lens switch: Terrain → Height, washing in; land below NAP turns blue", "Water seeping into paper",
    "watercolour wash spreading on wet paper, a slow liquid bloom, low water rumble underneath, 2 seconds", LENS_IN);
  cue(T.height + 0.3, "caption", "Height legend comes up (top right): histogram of the land hexes, 0 m NAP in vermilion", "Light tick",
    "a soft wooden tick, like a brass instrument dial clicking once, 0.5 seconds", HEIGHT_T + 0.15);
  cue(T.height + HEIGHT_CAP[0], "caption", `Caption: "${heightCap.title} ${heightCap.sub}"`, "Low tidal swell under the line",
    "deep slow tidal water swell against a dike, low and calm, 3 seconds", HEIGHT_CAP[1] - HEIGHT_CAP[0]);

  // 4. The Randstad: dive from the lens to the banners and their yields, then down into Amsterdam's token. -----------
  const CITIES_T = T.port - T.cities;
  const ams = F.city("GM0363"), dh = F.city("GM0518"), utr = F.city("GM0344"), rtm = F.city("GM0599");
  // the Randstad at mid zoom: Den Haag and Utrecht in frame, the sea on the left for the caption
  const RAND = { x: (dh.x + utr.x) / 2 - 15, y: (ams.y + rtm.y) / 2 - 1, rpx: 21 };
  const RAND2 = { ...RAND, x: RAND.x + 1.5, rpx: 23 };
  const AMS = { x: ams.x - 0.4, y: ams.y + 0.9, rpx: 104 };
  const DIVE = 2.8, PUSH = 2.0;
  const diveCam = (t) => {
    if (t < DIVE) return camZoom(H1, RAND2, easeOutQ(t / DIVE));
    const c = camZoom(RAND2, AMS, smoother((t - DIVE) / PUSH));
    return { ...c, rpx: c.rpx * (1 + 0.03 * Math.max(0, t - DIVE - PUSH)) }; // a slow creep once there
  };
  const goldAms = ams.gold_region?.gdp ?? ams.yields.gold;
  const citiesCap = {
    kicker: `The ${data.cities.length} largest gemeenten`,
    title: `${data.cities.length} cities, ${data.nation.yields.length} yields`,
    sub: ["Gold is regional GDP:", `${ams.gold_region?.name || ams.name}, ${euroBn(goldAms)}`],
    source: `Gold: ${data.nation.gdp_vintage}`,
  };
  const CITIES_CAP = [1.2, 4.3];
  shot({
    id: "cities", label: "The Randstad and Amsterdam", t0: T.cities, trans: "cut", t1: T.port,
    render(t) {
      const cam = diveCam(t);
      const a = 1 - smooth(t / 0.8);
      if (a <= 0) return [{ view: cam }];
      return [{ view: cam }, { view: { ...cam, lens: "height" }, alpha: a }];
    },
    overlay(ctx, t) {
      lensLegend(ctx, W, H, hLeg, win(t + HEIGHT_T, 0.3, HEIGHT_T + 0.45, 0.45, 0.4)); // the legend fades as the dive starts
      caption(ctx, W, H, citiesCap, win(t, CITIES_CAP[0], CITIES_CAP[1], 0.5, 0.4), clamp01((t - CITIES_CAP[0]) / 0.6), TOPLEFT);
    },
  });
  cue(T.cities, "camera", "Dive from the Height lens into the Randstad (the lens washes off; the banners show their five yields)",
    "Airy descent into a soft landing", "smooth airy whoosh descending, like a bird gliding down, soft landing, 2.5 seconds", DIVE);
  cue(T.cities + CITIES_CAP[0], "caption", `Caption: "${citiesCap.title}" (${citiesCap.sub.join(" ")})`, "Distant city bells",
    "distant Dutch carillon bells from a church tower, a few soft notes, airy, 3 seconds", CITIES_CAP[1] - CITIES_CAP[0]);
  cue(T.cities + DIVE, "camera", `Push in to ${ams.name}'s city token: the canal ring`, "Gentle forward push, a little closer air",
    "gentle close whoosh moving forward, soft and short, with faint canal water lapping, 2 seconds", PUSH);

  // 5. Port and wonders: dissolve to Rotterdam's towers by the Maas, pull back over the port; two notices. ----------
  const PORT_T = T.city - T.port;
  const RTM = { x: rtm.x + 0.6, y: rtm.y - 0.8, rpx: 66 };
  const PORT = { x: rtm.x - 8, y: rtm.y + 4.5, rpx: 46 };
  const portCam = (t) => camZoom(RTM, PORT, smoother(t / (PORT_T + 0.6)));
  const port = F.wonder("econ-port-rotterdam"), kd = F.wonder("unesco-818");
  const CHIPS = [
    port && { at: 1.0, icon: "h-port", label: wonderName(port),
      sub: `${(port.metrics.tonnes_k / 1000).toFixed(1)} million tonnes of cargo in ${port.metrics.year} · CBS` },
    kd && { at: 1.4, icon: WONDER_KINDS[kd.kind]?.icon || "w-heritage", label: wonderName(kd),
      sub: `Its mills: UNESCO World Heritage since ${kd.metrics.year} · RCE` },
  ].filter(Boolean);
  const CHIP_END = PORT_T - 0.05;
  shot({
    id: "port", label: "Rotterdam: port and wonders", t0: T.port, t1: T.city,
    render: (t) => [{ view: portCam(t) }],
    overlay(ctx, t) {
      let y = H - 96 - 104 - (CHIPS.length - 1) * 132; // stacked up from the bottom left, over the delta
      for (const c of CHIPS) {
        const a = win(t, c.at, CHIP_END, 0.4, 0.35);
        if (a > 0) chip(ctx, 96 - (1 - smooth((t - c.at) / 0.45)) * 24, y, c, a);
        y += 132;
      }
    },
  });
  cue(T.port, "transition", `Dissolve from Amsterdam to ${rtm.name}'s towers by the Maas`, "Soft cross-whoosh",
    "soft cinematic transition whoosh, airy and short, 1 second", FADE);
  cue(T.port, "camera", `Slow pull back over ${rtm.name} and its port, from the city token to the delta`, "Harbour ambience",
    "busy distant harbour ambience, cranes and container clanks far away, water lapping, calm, 4 seconds", PORT_T);
  CHIPS.forEach((c) => cue(T.port + c.at, "caption", `Notice: "${c.label}" (${c.sub})`,
    c.icon === "h-port" ? "Ship's horn, far off" : "Wooden windmill sails creaking",
    c.icon === "h-port" ? "a deep ship horn far away across a harbour, one long low note with soft echo, 3 seconds"
      : "old wooden windmill sails turning slowly, creaking wood and gentle wind, 3 seconds", CHIP_END - c.at));

  // 6. City View: Utrecht, with its Dom, its districts and the citizens row that stands out most. --------------------
  const CITY_T = T.lens - T.city;
  const cvCity = utr;
  const cit = data.citizens.cities[cvCity.id];
  const nat = data.citizens.national;
  // the citizens row and group that stand out most against the national mix (citizens.json `specialists`)
  const spec = (cit.specialists || []).find((s) => s.ratio > 1 && data.citizens.groups[s.row]);
  const rowDef = data.citizens.rows.find((r) => r.id === spec?.row);
  const groups = spec ? data.citizens.groups[spec.row] : [];
  const g = groups.find((x) => x.key === spec?.key);
  const figsOf = (row) => groups.map((x) => ({ key: x.key, n: row?.[spec.row]?.figures?.[x.key] || 0 }));
  const badge = badgeOf(data.districts, cvCity.id);
  const dists = cityDistricts(data.districts, cvCity.id).slice(0, 2);
  const distLine = (d) => {
    if (d.lq != null) return `${d.lower_bound ? "≥ " : ""}${d.lq.toFixed(1)}× the national share of jobs`;
    if (d.airport) return `${d.airport}${d.passengers ? ` · ${(d.passengers / 1e6).toFixed(1)} million passengers` : ""}`;
    return d.universities?.join(", ") || "";
  };
  const gold = cvCity.gold_region;
  const pc = (v) => `${Math.round(v * 100)}%`;
  const panel = {
    name: cvCity.name, province: cvCity.province_name, popShort: popK(cvCity.population),
    badge: badge && badge.district ? { label: badge.label, tint: badge.tint, icon: badge.icon } : null,
    stats: [
      { label: "Inhabitants", icon: "g-people", value: int(cvCity.population), note: `1 January ${String(cvCity.population_date).slice(0, 4)}` },
      { label: "Gold", icon: "y-gold", value: euroShort(gold?.gdp ?? cvCity.yields.gold), note: gold ? `GDP of ${gold.name}, ${gold.year}` : "GDP" },
    ],
    row: spec ? {
      row: spec.row, title: rowDef?.title || spec.row, head: `${rowDef?.sub || ""}, one figure per tenth`.replace(/^, /, ""),
      groups: figsOf(cit), natGroups: figsOf(nat), hi: spec.key, per: rowDef?.figures || 10,
      line: `${pc(spec.share)} ${g?.phrase?.[1] || `are ${lower1(g?.label || spec.key)}`}; nationally ${pc(spec.national)}`,
    } : null,
    districts: dists.map((d) => ({ icon: d.icon, tint: d.tint, name: d.name, line: distLine(d) })),
    source: `CBS ${rowDef ? `${rowDef.table}, ${rowDef.period}` : data.citizens.vintage} · districts: ${data.districts.vintage.split(",")[0]}`,
  };
  // frame: the city in the open map on the left (the panel covers the right ~43%), close enough for its token
  const mapMid = (W - 830) / 2; // output px: the middle of the open map left of the panel
  const cvCam = (rpx) => ({ x: cvCity.x + ((W / 2 - mapMid) / stage.dpr) / (rpx / stage.R), y: cvCity.y + 0.6, rpx });
  const cityCam = (t) => cvCam(58 * (1 + 0.035 * t)); // a slow push the whole time the panel reads
  const panelAt = (t) => ({ a: win(t, 0.3, CITY_T + 0.6, 0.35, 0.45), slide: clamp01((t - 0.3) / 0.6) });
  shot({
    id: "city", label: `City View: ${cvCity.name}`, t0: T.city, t1: T.lens,
    render: (t) => [{ view: { ...cityCam(t), city: cvCity.id } }],
    overlay(ctx, t) {
      const p = panelAt(t);
      cityPanel(ctx, W, H, panel, p.a, p.slide, t - 0.3);
    },
  });
  cue(T.city, "transition", `Dissolve into the City View of ${cvCity.name}: its gemeente outlined in vermilion, the rest under a veil, district plaques`,
    "Heavy ledger opening", "a heavy leather-bound ledger opening on a desk, thick paper, 1.5 seconds", FADE);
  cue(T.city + 0.3, "caption", `City panel slides in: ${cvCity.name}, ${badge?.label || ""}, ${panel.stats.map((s) => `${s.label} ${s.value}`).join(", ")}; ${panel.row?.line || ""}`,
    "Paper panel sliding, then small figures settling", "a stiff paper panel sliding in from the side, followed by soft quick wooden taps, 2 seconds", CITY_T + 0.3);

  // 7. A second lens: lift off the City View as Income washes over the whole country. -----------------------------------
  const LENS_T = T.end - T.lens;
  const income = stage.lensById.get("income");
  const iLeg = legendOf(stage, F, income);
  const END = { x: land.cx + 2, y: land.cy, rpx: home * 0.97 };
  const CVend = cityCam(CITY_T);
  const PULL = 4.2; // s from Utrecht to the whole country; it settles under the end page
  const pullCam = (T0) => {
    const c = camZoom(CVend, END, smoother((T0 - T.lens) / PULL));
    return { ...c, rpx: c.rpx * (1 + 0.035 * smooth((T0 - T.end) / (T.out - T.end))) };
  };
  const named = ["income", "degrees", "height", "earthquakes"].map((id) => stage.lensById.get(id)?.name).filter(Boolean).map(lower1);
  const lensCap = {
    kicker: "Lenses",
    title: `${data.lenses.lenses.length} lenses on every hex`,
    sub: `${named.join(", ").replace(/^./, (c) => c.toUpperCase())} and more`,
    source: `Income: ${iLeg.source}`,
  };
  const LENS_DIS = 0.9; // done before the camera drops under the city tokens' zoom (they would pop out)
  const LENS_CAP = [0.55, LENS_T + 0.25];
  const lensOverlay = (ctx, t) => {
    if (t < 0.6) cityPanel(ctx, W, H, panel, 1, 1 - smooth(t / 0.55), t + CITY_T - 0.3); // the panel slides back out
    lensLegend(ctx, W, H, iLeg, win(t, LENS_CAP[0], LENS_T + 0.6, 0.45, 0.4));
    caption(ctx, W, H, lensCap, win(t, LENS_CAP[0], LENS_CAP[1], 0.45, 0.35), clamp01((t - LENS_CAP[0]) / 0.6), { x: 96, y: H - 96, valign: "bottom" });
  };
  shot({
    id: "lens", label: "Income lens", t0: T.lens, trans: "cut", t1: T.end,
    render(t) {
      const cam = pullCam(T.lens + t);
      // the lens washes in without banners (the City View's banners stand over the tokens, the lens's beside the
      // dots: crossfading both would ghost), then the banners ink back in at their new places
      const a = smooth(t / LENS_DIS), b = smooth((t - LENS_DIS) / 0.5);
      if (a < 1) return [{ view: { ...cam, city: cvCity.id } }, { view: { ...cam, lens: "income", banners: false }, alpha: a }];
      if (b < 1) return [{ view: { ...cam, lens: "income", banners: false } }, { view: { ...cam, lens: "income" }, alpha: b }];
      return [{ view: { ...cam, lens: "income" } }];
    },
    overlay: lensOverlay,
  });
  cue(T.lens, "lens", `Lens switch: City View → Income (washes in over ${LENS_DIS} s) as the camera lifts off ${cvCity.name} to the whole country`,
    "Ink bloom and a rising airy lift", "ink drop blooming in water, then a gentle upward air swell, 3 seconds", PULL);
  cue(T.lens, "caption", "City panel slides back out", "Paper panel sliding away", "a stiff paper panel sliding away, soft, 0.5 seconds", 0.55);
  cue(T.lens + LENS_CAP[0], "caption", `Income legend and caption: "${lensCap.title}" (${lensCap.sub})`, "Soft paper slide",
    "soft paper card sliding onto a wooden desk, subtle, 1 second", LENS_CAP[1] - LENS_CAP[0]);

  // 8. End page: the parchment comes back down over the map; name, sources, link, credit. ---------------------------
  const END_T = T.out - T.end;
  const endLines = {
    sourcesHead: `Built from ${data.sources.length} open data sources`,
    publishers: F.publishers.slice(0, 10).join(" · ") + (F.publishers.length > 10 ? " …" : ""),
    fallback: cfg.cta, credit: cfg.credit,
  };
  shot({
    id: "end", label: "End page", t0: T.end, trans: "cut", t1: T.out,
    render: (t) => [{ view: { ...pullCam(T.end + t), lens: "income" } }],
    overlay(ctx, t) {
      lensOverlay(ctx, t + LENS_T);
      // the parchment comes down, the type rising in as it settles
      endCard(ctx, W, H, cfg, endLines, 0.95 * smooth(t / 0.6), smooth((t - 0.2) / 0.45), clamp01((t - 0.2) / 0.75));
    },
  });
  cue(T.end, "transition", "The parchment comes down over the map; the lens legend and caption go under it", "Paper settling, music resolves",
    "a sheet of thick paper laid down gently on a desk, soft settle, 1.5 seconds", 0.6);
  cue(T.end + 0.2, "caption", `End page: "${cfg.title}", subtitle, "${endLines.sourcesHead}": ${endLines.publishers}`,
    "Final chord rings out", "a single warm low bell tone ringing out slowly, cathedral reverb, 3 seconds");
  cue(T.end + 0.4, "caption", `Call to action: "${cfg.url || cfg.cta}" · credit: "${cfg.credit}"`, "Nothing new: let the bell decay", "", null);
  cue(T.out, "shot", "End (last frame)", "Silence", "", null);

  // shot starts (the sheet lists every shot once)
  for (const s of shots) if (s.t0 > 0) cue(s.t0, "shot", `Shot: ${s.label} (${s.trans === "cut" ? "continuous camera" : `in on a ${FADE} s dissolve`})`, "", "", s.t1 - s.t0);
  cues.sort((a, b) => a.t - b.t || (a.kind === "shot" ? -1 : b.kind === "shot" ? 1 : 0));

  const duration = T.out;
  return { shots, duration, fps: FPS, frames: Math.round(duration * FPS), fade: FADE, cfg, facts: F, panel, cues, times: T };
}

/** Shots visible at absolute time T, each with its transition progress `alpha` (0..1 over the incoming shot's fade).
 * A shot stays on screen until the next one is fully in (whatever its own t1 says), and everything under a fully
 * opaque shot is dropped. Transitions (`trans` on the incoming shot): undefined = crossfade (FADE s); "cut" = none
 * (the camera carries on). */
export const fadeOf = (sb, s) => s.fade ?? ({ cut: 0 }[s.trans] ?? sb.fade);
export function activeShots(sb, T) {
  const out = [];
  sb.shots.forEach((s, i) => {
    const next = sb.shots[i + 1];
    const end = next ? Math.max(s.t1, next.t0 + fadeOf(sb, next)) : s.t1;
    if (T < s.t0 || T >= end) return;
    const f = fadeOf(sb, s);
    const alpha = i === 0 || f <= 0 ? 1 : clamp01((T - s.t0) / f);
    out.push({ shot: s, alpha: s.trans ? alpha : smooth(alpha), sec: T - s.t0 });
  });
  let k = out.length - 1;
  while (k > 0 && out[k].alpha < 1) k--;
  return out.slice(k);
}
