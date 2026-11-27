// The city card (NOTES §16): the prototype's card, not usaciv's deep City View (a later phase). Name, province and
// rank; inhabitants with their date; the five yields with a unit caption (Gold names its region, or the city whose
// region carries it); the figures; peers; sources. A figure that is not published is left out.
import { css } from "../color.js";
import { esc, eur, pct, signedPct } from "../format.js";
import { isCapital } from "../world.js";
import { yieldTiles, figRow, popLine, showPanel, hidePanel } from "./infoPanel.js";

const fin = Number.isFinite;
const CROWN = `<svg class="crown" width="17" height="13" viewBox="0 0 17 13" aria-hidden="true"><path d="M1.5 11.5V4.2l3.6 3.6L8.5 1.4l3.4 6.4 3.6-3.6v7.3Z" fill="currentColor"/><circle cx="1.5" cy="3.4" r="1.2" fill="currentColor"/><circle cx="8.5" cy="1.2" r="1.2" fill="currentColor"/><circle cx="15.5" cy="3.4" r="1.2" fill="currentColor"/></svg>`;

/** A GDP region's name as CBS publishes it, a little tidied ("Aggl.'s-Gravenhage" → "Agglomeratie 's-Gravenhage"). */
export const regionName = (n) => String(n || "").replace(/^Aggl\.\s*/, "Agglomeratie ");

/**
 * ctx: {w, nation, states, cities, onClose, onPedia, onState(index), onCity(city)}
 */
export function openCityPanel(city, ctx) {
  const { w, nation, cities = [] } = ctx;
  const byId = new Map(cities.map((c) => [c.id, c]));
  const prov = Number.isInteger(city.province) ? city.province : city.cell != null ? w.raw.owner[city.cell] : -1;
  const provName = city.province_name || w.raw.states[prov]?.name || "";
  const col = css(w.stateColor[prov] || [190, 190, 190]);
  const rank = city.ranks?.population;
  const n = cities.length || 40;

  const role = isCapital(city) ? "capital of the Netherlands" : city.seat_of_government ? "seat of government" : "";
  const provLink = prov >= 0 && ctx.onState
    ? `<button class="link" data-state="${prov}" title="Open the province ${esc(provName)}">${esc(provName)}</button>` : esc(provName);
  // A city shown under a display name (main.js DISPLAY_NAME) gives its official CBS name as a small subtitle.
  const official = city.official_name ? `<span class="cp-official">Gemeente ${esc(city.official_name)}</span>` : "";
  const sub = official + [provLink, role ? esc(role) : ""].filter(Boolean).join(" · ");

  // Yields and their caption
  const g = city.gold_region || null;
  const carrier = g?.carried_by && g.carried_by !== city.id ? byId.get(g.carried_by) : null;
  const goldYear = g ? `${g.year ?? ""}${g.provisional ? " (provisional)" : ""}`.trim() : "";
  const extra = {};
  if (!fin(city.yields?.gold) && carrier) extra.gold = `with <button class="link" data-city="${esc(carrier.id)}">${esc(carrier.name)}</button>`;
  const tiles = yieldTiles(nation, city.yields, { ranks: city.ranks, of: n, extra });
  const hasJobs = (nation.yields || []).some((y) => y.unit === "jobs" && fin(city.yields?.[y.key]));
  const caption = [];
  if (hasJobs) caption.push(`<b>Food, Production, Science, Culture:</b> employee jobs where people work${city.jobs_period ? `, ${esc(city.jobs_period)}` : ""}.`);
  if (fin(city.yields?.gold) && g) caption.push(`<b>Gold:</b> GDP of the ${esc(regionName(g.name))} region${goldYear ? `, ${esc(goldYear)}` : ""}.`);
  else if (carrier) caption.push(`<b>Gold:</b> counted with ${esc(carrier.name)}’s region (${esc(regionName(g.name))}${goldYear ? `, ${esc(goldYear)}` : ""}).`);
  const missing = (nation.yields || []).filter((y) => !fin(city.yields?.[y.key]) && !(y.key === "gold" && carrier)).map((y) => y.label);
  if (missing.length) caption.push(`${esc(missing.join(" and "))}: not published for ${esc(city.name)}.`);
  const yieldsHtml = tiles ? `${tiles}<p class="cp-caption">${caption.join(" ")}</p>` : "";

  // Figures; the busiest station (infrastructure.json, NOTES §11) once it has loaded, and only with a 2024 figure
  const station = (ctx.infra?.stations || []).find((s) => s.city === city.id && s.busiest && fin(s.boardings)) || null;
  const since = Array.isArray(city.growth_years) ? city.growth_years[0] : null;
  const figures = [
    figRow("Employee jobs", city.jobs_total, (v) => Math.round(v).toLocaleString("en-GB")),
    figRow("Income per inhabitant", city.income_per_inhabitant, eur),
    figRow("Average home value", city.woz, eur),
    figRow("Aged 65 and over", city.share_65plus, (v) => pct(v)),
    figRow("Higher education", city.higher_education, (v) => pct(v)),
    figRow(since ? `Growth since ${since}` : "Population growth", city.growth, (v) => signedPct(v)),
  ].join("") + stationRow(station);

  // Peers
  const peers = (city.peers || []).map((id) => byId.get(id)).filter(Boolean);
  const peersHtml = peers.length
    ? `<div class="chips">${peers.map((p) => `<button class="chip" data-city="${esc(p.id)}" title="Open ${esc(p.name)}">${esc(p.name)}</button>`).join("")}</div>` : "";

  const kicker = fin(rank) ? `No. ${rank} of the ${n} largest gemeenten` : "One of the largest gemeenten";
  showPanel({
    kind: "city",
    kicker,
    stripe: col,
    title: city.name,
    titleHtml: `${isCapital(city) ? `<span class="cap" title="Capital">${CROWN}</span>` : ""}${esc(city.name)}`,
    sub,
    headExtra: popLine(city, city.population_date),
    sections: [
      { title: "Yields", html: yieldsHtml },
      { title: "Figures", html: figures },
      { title: "Peers", html: peersHtml },
    ],
    foot: `Sources: ${esc(nation.vintage || "CBS StatLine")}${nation.gdp_vintage ? `; GDP ${esc(nation.gdp_vintage)}` : ""}; income, home value
      and education CBS StatLine (all CC BY 4.0).${station ? " Station figure: NS, via Provincie Zuid-Holland (CC0)." : ""}`,
    onClose: ctx.onClose,
    onPedia: ctx.onPedia,
    wire(panel) {
      panel.querySelectorAll("[data-state]").forEach((b) => (b.onclick = () => ctx.onState(+b.dataset.state)));
      panel.querySelectorAll("[data-city]").forEach((b) => {
        const c = byId.get(b.dataset.city);
        if (c && ctx.onCity) b.onclick = () => ctx.onCity(c);
      });
    },
  });
}

export const closeCityPanel = hidePanel;

// "Busiest station": the name, and under it the figure in italic; no row without a figure (never estimated).
function stationRow(s) {
  if (!s) return "";
  return `<div class="fig-row fig-station"><span class="fl">Busiest station</span><span class="fv">${esc(s.name)}
    <span class="fs">${Math.round(s.boardings).toLocaleString("en-GB")} boardings and alightings per workday (2024)</span></span></div>`;
}
