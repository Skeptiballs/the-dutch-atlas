// Land advisor (the Dike Reeve): water, height against NAP and what covers the land, from the map's own hexes
// (world.json: water classes, mean AHN height, NBBG land-cover shares, reclaimed land) and states.json `land`.
import { esc, fin, clamp } from "../core/util.js";
import { pct, int } from "../core/fmt.js";
import { shareBar, barList, histogram } from "../core/charts.js";
import { createTable } from "../core/table.js";
import { section, tiles, segmented, mapPicker, sourcesHtml, frameBtn } from "../core/view.js";
import { LAND_KEYS, LAND_LABEL, LAND_COLOR, rowsHighlight } from "../core/data.js";

const LENS_OF = { woods: "woods", grassland: "farmland", arable: "farmland", urban: "built_up" };
// The app's Height ramp (NOTES §17): two water blues below NAP, straw at 0, the earth tones above.
const H_STOPS = [-4, -2, -1, 0, 20, 40, 60];
const H_RAMP = ["#3f6f78", "#6d969a", "#9dbcb8", "#ddd5a0", "#d3b66e", "#b5874c", "#7a5232"];
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function heightColor(v) {
  if (!fin(v)) return "#c9bea4";
  if (v <= H_STOPS[0]) return H_RAMP[0];
  for (let k = 1; k < H_STOPS.length; k++) {
    if (v <= H_STOPS[k]) {
      const t = (v - H_STOPS[k - 1]) / (H_STOPS[k] - H_STOPS[k - 1]);
      const a = hexRgb(H_RAMP[k - 1]), b = hexRgb(H_RAMP[k]);
      return `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * t)).join(",")})`;
    }
  }
  return H_RAMP.at(-1);
}
const WATER = [
  { id: 3, key: "lake", label: "Lakes", note: "IJsselmeer, Markermeer, the Randmeren, Grevelingen and others", color: "#86a8a3" },
  { id: 4, key: "tidal", label: "Tidal waters", note: "the Wadden, the Eems and Dollard, the Zeeland estuaries", color: "#9db5a3" },
  { id: 2, key: "coast", label: "Coastal sea", note: "sea hexes beside the land or under 20 m deep", color: "#b5cbc4" },
];

export function mount(ctx) {
  const { app, data, el, link } = ctx;
  const w = app.w;
  const P = w.raw.pct;
  const owner = w.raw.owner, elev = w.raw.elev, water = w.raw.water, reclaimed = w.raw.reclaimed || [];
  const { provinces } = data.levels;
  if (!P) {
    el.innerHTML = `<p class="adv-empty pad">world.json has no land-cover shares.</p>`;
    return {};
  }

  // --- the land hexes: cover shares, dominant cover, height ----------------------------------------------------------
  const sums = Object.fromEntries(LAND_KEYS.map((k) => [k, 0]));
  const dominant = new Map(LAND_KEYS.map((k) => [k, []]));
  const landCells = [];
  let covered = 0, below = 0, hiCell = -1, loCell = -1;
  const recl = [];
  const provBelow = new Map(), provLand = new Map();
  for (let i = 0; i < w.grid.size; i++) {
    if (!(owner[i] >= 0)) continue;
    landCells.push(i);
    provLand.set(owner[i], (provLand.get(owner[i]) || 0) + 1);
    if (fin(elev[i])) {
      if (elev[i] < 0) { below++; provBelow.set(owner[i], (provBelow.get(owner[i]) || 0) + 1); }
      if (hiCell < 0 || elev[i] > elev[hiCell]) hiCell = i;
      if (loCell < 0 || elev[i] < elev[loCell]) loCell = i;
    }
    if (reclaimed[i] === 1) recl.push(i);
    let tot = 0, best = null, bv = 0;
    for (const k of LAND_KEYS) {
      const v = P[k]?.[i] || 0;
      tot += v;
      if (v > bv) { bv = v; best = k; }
    }
    if (tot <= 0) continue;
    covered++;
    for (const k of LAND_KEYS) sums[k] += P[k]?.[i] || 0;
    dominant.get(best).push(i);
  }
  const share = Object.fromEntries(LAND_KEYS.map((k) => [k, covered ? sums[k] / (covered * 100) : 0]));
  const peak = landCells.reduce((m, c) => (fin(w.raw.elev_max?.[c]) && w.raw.elev_max[c] > m ? w.raw.elev_max[c] : m), -Infinity);
  const gmName = (c) => w.raw.counties?.[w.raw.county?.[c]]?.name || "";

  el.insertAdjacentHTML("beforeend", tiles([
    { label: "Below sea level", value: pct(below / landCells.length, 0), sub: `of the land hexes, by their mean height` },
    { label: "Highest hex", value: hiCell >= 0 ? `${int(elev[hiCell])} m` : "–", sub: hiCell >= 0 ? `mean of a hex in ${gmName(hiCell)}` : "" },
    { label: "Lowest hex", value: loCell >= 0 ? `−${int(-elev[loCell])} m` : "–", sub: loCell >= 0 ? `below NAP, in ${gmName(loCell)}` : "" },
  ]));

  // --- the map: height against NAP first ----------------------------------------------------------------------------
  const mapRow = document.createElement("div");
  mapRow.className = "adv-sec adv-mapsec";
  el.appendChild(mapRow);
  const lensOpt = (value, label) => ({ value, label, lens: () => value });
  const picker = mapPicker(ctx, mapRow, {
    value: "height",
    options: [lensOpt("height", "Height"), lensOpt("woods", "Woods"), lensOpt("farmland", "Farmland"), lensOpt("built_up", "Built-up"), { value: "terrain", label: "Terrain", lens: () => null }],
  });

  // --- height -------------------------------------------------------------------------------------------------------
  const hBody = section(el, { title: "Height against NAP", kicker: "Normaal Amsterdams Peil", note: "Every land hex by its mean height (AHN), in two-metre steps; higher ground is gathered in the last bar. Below 0, the land lies under the sea's level and is kept dry by dikes and pumps. Hover a bar to outline those hexes; click to keep them." });
  const HD = [-6, 40];
  let pinned = null;
  const hHist = histogram(hBody, {
    values: landCells.filter((c) => fin(elev[c])).map((c) => ({ key: c, v: clamp(elev[c], HD[0], HD[1] - 0.01) })), bins: 23, domain: HD, height: 130,
    fmt: (v) => `${Math.round(v)} m`, unitLabel: "hexes", label: "Land hexes by height",
    colorOf: (mid) => heightColor(mid),
    markers: [{ v: 0, label: "NAP" }],
    onHover: (bin) => link.hover(bin ? { cells: new Set(bin.keys), dimOthers: true, label: `${Math.round(bin.x0)} to ${Math.round(bin.x1)} m${bin.x1 >= HD[1] - 0.1 ? " and up" : ""}` } : null),
    onClick: (bin) => pin(pinned?.bin === bin.i ? null : { bin: bin.i, cells: bin.keys, text: `<b>${int(bin.keys.length)}</b> hexes from ${Math.round(bin.x0)} to ${Math.round(bin.x1)} m${bin.x1 >= HD[1] - 0.1 ? " and up" : ""}` }),
  });
  const belowBtn = document.createElement("div");
  belowBtn.className = "adv-row";
  belowBtn.innerHTML = `<button type="button" class="adv-mini" data-below>Outline all land below NAP (${int(below)} hexes)</button>${recl.length ? `<button type="button" class="adv-mini" data-recl>Outline reclaimed land (${int(recl.length)} hexes)</button>` : ""}`;
  hBody.appendChild(belowBtn);
  belowBtn.addEventListener("click", (e) => {
    if (e.target.closest("[data-below]")) pin({ key: "below", cells: landCells.filter((c) => elev[c] < 0), text: `<b>${int(below)}</b> land hexes lie below NAP (${pct(below / landCells.length, 0)})` });
    if (e.target.closest("[data-recl]")) pin({ key: "recl", cells: recl, text: `<b>${int(recl.length)}</b> hexes of reclaimed land: ${esc(w.raw.tables?.reclaimed?.rule || "drained lakes and the Zuiderzee polders")}` });
  });
  const pinInfo = document.createElement("div");
  pinInfo.className = "adv-brushinfo";
  hBody.appendChild(pinInfo);

  // --- land cover -----------------------------------------------------------------------------------------------------
  const cBody = section(el, { title: "What covers the land", note: "The share of the land in each cover (NBBG 2022, the mean over every land hex). Hover a cover to light the hexes where it is the largest; click to keep them lit." });
  const parts = LAND_KEYS.map((k) => ({ key: k, label: LAND_LABEL[k], value: share[k], color: LAND_COLOR[k], text: pct(share[k]) })).sort((a, b) => b.value - a.value);
  const sb = shareBar(cBody, {
    parts,
    onHover: (p) => link.hover(p ? { cells: new Set(dominant.get(p.key)), dimOthers: true, label: `${p.label} the largest` } : null),
    onClick: (p) => pin(pinned?.cover === p.key ? null : { cover: p.key, cells: dominant.get(p.key), text: `<b>${esc(LAND_LABEL[p.key])}</b> is the largest cover on <b>${int(dominant.get(p.key).length)}</b> hexes and covers ${pct(share[p.key])} of the land` }),
  });

  function pin(p) {
    pinned = p;
    sb.setSelected(p?.cover || null);
    link.base(p ? { cells: new Set(p.cells), dimOthers: true } : null, { frame: !!p });
    if (!p) { pinInfo.innerHTML = ""; cInfo.innerHTML = ""; return; }
    const lens = p.cover && LENS_OF[p.cover] ? app.lensById.get(LENS_OF[p.cover]) : null;
    const html = `${p.text}. ${lens ? `<button type="button" class="adv-mini" data-lens="${lens.id}">Colour the map by ${esc(lens.name.toLowerCase())}</button>` : ""}${frameBtn()}<button type="button" class="adv-mini" data-clear>Clear</button>`;
    pinInfo.innerHTML = p.cover ? "" : html;
    cInfo.innerHTML = p.cover ? html : "";
  }
  const cInfo = document.createElement("div");
  cInfo.className = "adv-brushinfo";
  cBody.appendChild(cInfo);
  for (const box of [pinInfo, cInfo]) {
    box.addEventListener("click", (e) => {
      if (e.target.closest("[data-clear]")) pin(null);
      const l = e.target.closest("[data-lens]")?.dataset.lens;
      if (l) picker.set(l);
    });
  }

  // --- water ------------------------------------------------------------------------------------------------------------
  const wBody = section(el, { title: "Water", note: "The map's water hexes by kind (Top10NL and EMODnet). Hover one to light those hexes. The open sea beyond is left out: it is the frame, not the country." });
  const wCells = new Map(WATER.map((x) => [x.id, []]));
  for (let i = 0; i < w.grid.size; i++) if (wCells.has(water[i])) wCells.get(water[i]).push(i);
  barList(wBody, {
    rows: WATER.map((x) => ({ key: x.key, label: x.label, sub: x.note, value: wCells.get(x.id).length, text: `${int(wCells.get(x.id).length)} hexes`, color: x.color, id: x.id })),
    onHover: (r) => link.hover(r ? { cells: new Set(wCells.get(r.id)), dimOthers: true, label: r.label } : null),
    ariaLabel: "Water hexes by kind",
  });

  // --- the provinces' make-up -----------------------------------------------------------------------------------------
  const sBody = section(el, { title: "The provinces' make-up", note: "Each province's land by cover (NBBG 2022) and the share of its hexes below NAP. Sort by any cover; hover a province to outline it, click to open it." });
  const stRows = provinces.rows.filter((r) => LAND_KEYS.some((k) => fin(r.v[`land_${k}`])));
  for (const r of stRows) r.v.below = provLand.get(r.ref) ? (provBelow.get(r.ref) || 0) / provLand.get(r.ref) : null;
  const comp = (r) => `<span class="adv-minibar">${LAND_KEYS.map((k) => {
    const v = r.v[`land_${k}`];
    return fin(v) && v > 0 ? `<i style="width:${(v * 100).toFixed(2)}%;background:${LAND_COLOR[k]}" title="${esc(`${LAND_LABEL[k]} ${pct(v)}`)}"></i>` : "";
  }).join("")}</span>`;
  let sortKey = "urban";
  const colsFor = (k) => [
    { key: "name", label: "Province", align: "l", width: "minmax(0,1.15fr)", value: (r) => r.name, text: (r) => r.name },
    { key: "comp", label: "Land", align: "l", width: "minmax(0,1.6fr)", value: (r) => r.v[`land_${k}`], html: comp, title: `Sort by ${LAND_LABEL[k].toLowerCase()}` },
    { key: "share", label: LAND_LABEL[k], value: (r) => r.v[`land_${k}`], html: (r) => `<span class="dot" style="background:${LAND_COLOR[k]}"></span>${pct(r.v[`land_${k}`], 0)}` },
    { key: "below", label: "Below NAP", value: (r) => r.v.below, text: (r) => pct(r.v.below, 0) },
  ];
  const sortSeg = document.createElement("div");
  sortSeg.className = "adv-row";
  sBody.appendChild(sortSeg);
  segmented(sortSeg, {
    label: "Sort by", value: sortKey,
    options: ["urban", "grassland", "arable", "woods", "glasshouses", "dunes"].map((k) => ({ value: k, label: LAND_LABEL[k].replace(" land", "") })),
    onChange: (k) => { sortKey = k; table.setColumns(colsFor(k), { key: "share", dir: "desc" }); },
  });
  const table = createTable(sBody, {
    caption: "Land by province", rank: true, maxHeight: 360, rows: stRows, columns: colsFor(sortKey), sort: { key: "share", dir: "desc" },
    onHover: (r) => link.hover(r ? rowsHighlight(provinces, [r]) : null),
    onClick: (r) => provinces.focus(r),
  });

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, ["ahn", "nbbg", "top10nl_water", "emodnet_bathymetry", "rce_droogmakerijen"], [
    `Each hex carries one mean height (AHN4), so a dune ridge or a dike averages away into its hex${fin(peak) ? `; the highest ground inside a hex rises to ${int(peak)} m` : ""}.`,
    "Land cover is NBBG 2022 sampled per hex: grassland includes town parks and sports fields, and built-up excludes them.",
    "Water and land are decided per hex, as in a strategy game, so coasts and narrow waters are simplified on purpose.",
  ]));

  return {
    onMapHover(h) {
      const r = h.cell >= 0 ? provinces.rowAtCell(h.cell) : null;
      table.setHot(r ? r.key : null);
      if (h.cell >= 0 && owner[h.cell] >= 0) {
        let best = null, bv = 0;
        for (const k of LAND_KEYS) { const v = P[k]?.[h.cell] || 0; if (v > bv) { bv = v; best = k; } }
        sb.setHot(best);
        hHist.setHot(fin(elev[h.cell]) ? hHist.binOf(clamp(elev[h.cell], HD[0], HD[1] - 0.01))?.i ?? null : null);
      } else { sb.setHot(null); hHist.setHot(null); }
    },
    onEscape() {
      if (pinned) { pin(null); return true; }
      return false;
    },
  };
}
