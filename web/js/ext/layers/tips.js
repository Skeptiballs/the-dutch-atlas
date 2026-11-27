// Hover tooltips for the phase 4 layers (HTML strings; every data value is escaped): the name, then the value with
// its unit and year, then where it comes from when that matters. Same paper tooltip as the tile read-out.
import { esc, int } from "../../format.js";
import { WONDER_KINDS, portName, airportName } from "./model.js";

const muted = (s) => `<span class="muted">${s}</span>`;
const cue = (s) => `<span class="tt-cue">${s}</span>`;
const fin = Number.isFinite;

/** 68770805 → "68.8 million"; 443674 (thousands) handled by the caller. */
export function bigNum(n) {
  if (!fin(n)) return "";
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(a >= 1e10 ? 0 : 1)} billion`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e8 ? 0 : 1)} million`;
  return int(n);
}
const STATUS = { operational: "operational", under_construction: "under construction", planned: "planned" };

export const tips = {
  station(s) {
    const lines = [`<b>${esc(s.name)}</b> ${muted("station")}`];
    if (fin(s.boardings)) lines.push(`${int(s.boardings)} ${muted("boardings and alightings per workday (2024)")}`);
    else lines.push(muted("No 2024 passenger figure (another operator)"));
    if (s.busiest) lines.push(muted("The busiest station of its city"));
    return lines.join("<br>");
  },
  port(p, m) {
    const n = m.hubs.filter((h) => h.kind === "port").length;
    return [
      `<b>${esc(portName(p))}</b> ${muted(esc(p.name !== portName(p) ? p.name : "sea port"))}`,
      `${bigNum(p.tonnes_k * 1000)} tonnes ${muted(`of goods handled in ${esc(p.year)}`)}`,
      muted(`No. ${esc(p.rank)} of the ${n} sea ports CBS publishes`),
    ].join("<br>");
  },
  airport(a, m) {
    const n = m.hubs.filter((h) => h.kind === "airport").length;
    const lines = [`<b>${esc(airportName(a))}</b> ${muted("airport")}`, `${bigNum(a.passengers)} passengers ${muted(`in ${esc(a.year)}`)}`];
    if (a.freight_tonnes > 0) lines.push(`${bigNum(a.freight_tonnes)} tonnes ${muted("of freight")}`);
    lines.push(muted(`No. ${esc(a.rank)} of the ${n} airports of national importance`));
    return lines.join("<br>");
  },
  park(it) {
    const st = STATUS[it.status] || it.status || "";
    const lines = [`<b>${esc(it.name)}</b> ${muted("offshore wind park")}`];
    if (it.turbines > 0) lines.push(`${int(it.turbines)} turbines ${muted(st)}`);
    else lines.push(`<i>${esc(st)}</i> ${muted("no turbines yet")}`);
    if (fin(it.area_km2)) lines.push(muted(`${int(it.area_km2)} km² · Rijkswaterstaat`));
    return lines.join("<br>");
  },
  wonder(x, m, minor = false) {
    const k = WONDER_KINDS[x.kind]?.name || "Wonder";
    const mt = x.metrics || {};
    let val = "";
    if (x.kind === "heritage" && mt.year) val = `${muted("inscribed")} ${esc(mt.year)}${fin(mt.area_km2) && mt.area_km2 >= 0.1 ? ` ${muted(`· ${int(mt.area_km2)} km²`)}` : ""}`;
    else if (x.kind === "nature" && fin(mt.hectares)) val = `${int(mt.hectares)} ha${mt.designated ? ` ${muted(`· since ${esc(String(mt.designated).slice(0, 4))}`)}` : ""}`;
    else if (x.kind === "university") val = fin(mt.enrolment) ? `${int(mt.enrolment)} ${muted(`students (${esc(mt.enrolment_year)})`)}` : muted("no enrolment figure");
    else if (fin(mt.tonnes_k)) val = `${bigNum(mt.tonnes_k * 1000)} tonnes ${muted(`handled in ${esc(mt.year)}`)}`;
    else if (fin(mt.passengers)) val = `${bigNum(mt.passengers)} passengers ${muted(`in ${esc(mt.year)}`)}`;
    else if (fin(mt.mills_in_hex)) val = `${int(mt.mills_in_hex)} ${muted("windmills in its hex")}`;
    const lines = [`<b>${esc(x.name)}</b>`, `${muted(esc(minor ? `${k} · not a wonder` : k))}`];
    if (val) lines.push(val);
    lines.push(cue(minor ? "Click for its card" : "Click for the wonder card"));
    return lines.join("<br>");
  },
};
