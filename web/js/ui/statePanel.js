// The province panel (NOTES §16): name, inhabitants with rank and growth, the five yields with their rank among
// the 12 provinces, land cover as one small bar, and the province's cities (clickable).
// Opens for province `idx` (index into world.json `states` = states.json, the 12 provinces; `owner` indexes them).
import { css } from "../color.js";
import { esc, int, popK, signedPct } from "../format.js";
import { lensScale } from "../world.js";
import { RESOURCE_TINT } from "../render/map.js";
import { badge } from "./icon.js";
import { yieldTiles, popLine, showPanel } from "./infoPanel.js";
import { formatLensValue, rampCss } from "./lenses.js";

const fin = Number.isFinite;
// Land-cover shares (states.json `land`) in the atlas's terrain tints, in a fixed order: nature, farmland, built-up.
const LAND = [
  ["woods", "Woods", "#6f8c55"], ["heath", "Heath", "#9a7591"], ["dunes", "Dunes", "#d8b968"], ["wetland", "Wetland", "#7f9c8f"],
  ["grassland", "Grassland", "#b3c07f"], ["arable", "Arable", "#dcc47c"], ["glasshouses", "Glasshouses", "#a6bcbc"], ["urban", "Urban", "#b65a42"],
];

function landHtml(land) {
  if (!land || typeof land !== "object") return "";
  const parts = LAND.map(([k, label, color]) => ({ k, label, color, v: land[k] })).filter((p) => fin(p.v) && p.v > 0);
  const tot = parts.reduce((a, p) => a + p.v, 0);
  if (!(tot > 0)) return "";
  const bar = parts.map((p) => `<i style="width:${((p.v / tot) * 100).toFixed(2)}%;background:${p.color}" title="${esc(p.label)} ${Math.round(p.v * 100)}%"></i>`).join("");
  const keys = parts.filter((p) => p.v >= 0.01).sort((a, b) => b.v - a.v)
    .map((p) => `<span class="lk"><i style="background:${p.color}"></i>${esc(p.label)} ${Math.round(p.v * 100)}%</span>`).join("");
  return `<div class="land-bar" role="img" aria-label="Land cover">${bar}</div><div class="land-keys">${keys}</div>`;
}

// Energy (states.json `energy`, NOTES §18): megawatts of the power stations and onshore wind hexes mapped as resources,
// by type, with the data's own note that this is not the province's generating capacity.
const ENERGY = [
  ["nuclear", "Nuclear", "r-nuclear"], ["coal_plant", "Coal", "r-coal_plant"], ["gas_plant", "Gas", "r-gas_plant"],
  ["power_plant", "Fuel not recorded", "r-power_plant"], ["wind_onshore", "Onshore wind", "r-wind_onshore"],
];
function energyHtml(e, name) {
  if (!e || typeof e !== "object" || !e.by_type) return "";
  const parts = ENERGY.map(([k, label, ic]) => ({ k, label, ic, mw: e.by_type[k], n: e.sites?.[k] })).filter((p) => fin(p.mw) && p.mw > 0);
  const note = e.note ? `<p class="cp-caption en-note">${esc(e.note)}</p>` : "";
  if (!parts.length) {
    return `<p class="cp-caption">No power station of 500 MW or more and no onshore wind hex of 50 MW or more is mapped in ${esc(name)}.</p>${note}`;
  }
  const tot = fin(e.total) && e.total > 0 ? e.total : parts.reduce((a, p) => a + p.mw, 0);
  const bar = parts.map((p) => `<i style="width:${((p.mw / tot) * 100).toFixed(2)}%;background:${RESOURCE_TINT[p.k]}" title="${esc(p.label)} ${int(p.mw)} MW"></i>`).join("");
  const rows = parts.map((p) => `<div class="en-row">${badge(p.ic, RESOURCE_TINT[p.k], { size: 22 })}<span class="en-l">${esc(p.label)}${fin(p.n) ? `<span class="en-n">${p.n} ${p.n === 1 ? "site" : "sites"}</span>` : ""}</span><b class="en-v">${int(p.mw)} MW</b></div>`).join("");
  return `<div class="land-bar en-bar" role="img" aria-label="Mapped megawatts by type">${bar}</div>${rows}
    <div class="en-row en-tot"><span class="en-l">Mapped total</span><b class="en-v">${int(tot)} ${esc(e.unit || "MW")}</b></div>${note}`;
}

/**
 * In lens mode, where the province sits on the lens (NOTES §17): the middle value of its hexes and their range, marked
 * on the lens ramp. Each hex carries its gemeente's figure, so this is a picture of the province, not an official
 * provincial figure. Empty without a lens or without values. main.js refreshes it in place when the lens changes.
 */
export function provinceLensHtml(w, idx, lens) {
  if (!lens || lens.format === "category" || !Array.isArray(lens.values)) return "";
  const own = w.raw.owner, vals = [];
  for (let i = 0; i < own.length; i++) if (own[i] === idx && Number.isFinite(lens.values[i])) vals.push(lens.values[i]);
  if (!vals.length) return `<div class="pl-lens"><span class="pl-name">${esc(lens.name)}</span> <span class="pl-none">no data</span></div>`;
  vals.sort((a, b) => a - b);
  const q = (p) => vals[Math.min(vals.length - 1, Math.max(0, Math.round(p * (vals.length - 1))))];
  const mid = q(0.5), lo = q(0.05), hi = q(0.95);
  const t = lensScale(lens), at = (v) => (Math.max(0, Math.min(1, t(v))) * 100).toFixed(1);
  return `<div class="pl-lens">
      <div class="pl-row"><span class="pl-name">${esc(lens.name)}</span><b class="pl-val">${esc(formatLensValue(lens, mid))}</b></div>
      <div class="pl-ramp" style="background:linear-gradient(90deg, ${rampCss(lens)})" role="img"
        aria-label="Most of its hexes lie between ${esc(formatLensValue(lens, lo))} and ${esc(formatLensValue(lens, hi))}">
        <i class="pl-range" style="left:${at(lo)}%;width:${Math.max(0.8, at(hi) - at(lo))}%"></i><i class="pl-mark" style="left:${at(mid)}%"></i></div>
      <div class="pl-note">middle value of its hexes; most lie between ${esc(formatLensValue(lens, lo))} and ${esc(formatLensValue(lens, hi))}</div>
    </div>`;
}

/**
 * ctx: {w, nation, states, cities, lens, onClose, onPedia, onCity(city)}
 */
export function openStatePanel(idx, ctx) {
  const { w, nation } = ctx;
  const geo = w.raw.states[idx] || {};
  const st = ctx.states?.[idx] || null;
  const n = ctx.states?.length || 12;
  const name = st?.name || geo.name || "Province";
  const byId = new Map((ctx.cities || []).map((c) => [c.id, c]));
  const rank = st?.ranks?.population;
  const since = Array.isArray(st?.growth_years) ? st.growth_years[0] : Array.isArray(nation?.nation?.growth_years) ? nation.nation.growth_years[0] : null;
  const stand = [
    fin(rank) ? `No. ${rank} of ${n} by inhabitants` : "",
    fin(st?.growth) ? `${signedPct(st.growth)}${since ? ` since ${since}` : ""}` : "",
  ].filter(Boolean).join(" · ");

  const tiles = st ? yieldTiles(nation, st.yields, { ranks: st.ranks, of: n }) : "";
  // The vintages are those of the city figures (cities.json jobs_period and gold_region year).
  const any = (ctx.cities || []).find((c) => c.jobs_period || c.gold_region) || {};
  const gr = any.gold_region;
  const goldYear = gr ? `${gr.year ?? ""}${gr.provisional ? " (provisional)" : ""}`.trim() : "";
  const caption = tiles ? `<p class="cp-caption"><b>Food, Production, Science, Culture:</b> employee jobs where people work${any.jobs_period ? `, ${esc(any.jobs_period)}` : ""}.
    <b>Gold:</b> the province's GDP${goldYear ? `, ${esc(goldYear)}` : ""}. Ranks among the ${n} provinces.</p>` : "";

  const cities = (st?.cities || []).map((id) => byId.get(id)).filter(Boolean).sort((a, b) => b.population - a.population);
  const cityRows = cities.length
    ? `<div class="city-list">${cities.map((c) => `<button class="city-row" data-city="${esc(c.id)}" title="Open ${esc(c.name)}">
        <span class="cr-rank">${fin(c.ranks?.population) ? c.ranks.population : ""}</span><span class="cr-name">${esc(c.name)}</span>
        <span class="cr-pop">${popK(c.population)}</span><span class="cr-go" aria-hidden="true">›</span></button>`).join("")}</div>
      <p class="cp-caption">${cities.length === 1 ? "The province's only city" : `${cities.length} of the 40 cities`} on the map; number = rank by inhabitants.</p>`
    : `<p class="cp-caption">None of the 40 largest gemeenten lies in ${esc(name)}.</p>`;

  showPanel({
    kind: "state",
    kicker: `Province${fin(st?.gemeenten) ? ` · ${st.gemeenten} gemeenten` : ""}`,
    stripe: css(w.stateColor[idx] || [190, 190, 190]),
    title: name,
    sub: stand ? esc(stand) : esc(geo.abbr || ""),
    headExtra: (st ? popLine(st, nation.year ? `${nation.year}-01-01` : null) : "") + `<div class="cp-lens-slot">${provinceLensHtml(w, idx, ctx.lens)}</div>`,
    sections: [
      { title: "Yields", html: tiles + caption },
      { title: "Land", html: landHtml(st?.land) },
      { title: "Energy", html: energyHtml(st?.energy, name) },
      { title: "Cities", html: st ? cityRows : "" },
      st ? null : { title: "Data", html: `<p class="cp-caption">Province figures are not in this data build.</p>` },
    ],
    foot: `Sources: ${esc(nation.vintage || "CBS StatLine")}${nation.gdp_vintage ? `; GDP ${esc(nation.gdp_vintage)}` : ""}; land cover CBS
      Bodemgebruik 2022 (all CC BY 4.0). Provinces: CBS area divisions 2026, via PDOK.${st?.energy ? " Energy: power stations from Wikidata (CC0), onshore wind from RIVM." : ""}`,
    onClose: ctx.onClose,
    onPedia: ctx.onPedia,
    wire(panel) {
      panel.querySelectorAll("[data-city]").forEach((b) => {
        const c = byId.get(b.dataset.city);
        if (c && ctx.onCity) b.onclick = () => ctx.onCity(c);
      });
    },
  });
}

