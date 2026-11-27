// The tile read-out (NOTES §16): a small atlas tooltip for the hex under the pointer. Land: its cover, its height
// against NAP, its gemeente and province, and what a click opens. Water: its kind and depth. Banners get a one-line
// cue instead. In lens mode (NOTES §17) the lens value and the gemeente it belongs to come first.
import { esc, int, nap } from "../format.js";
import { formatLensValue } from "./lenses.js";
import { FOREIGN } from "../world.js";

// The lens line: "Income per inhabitant" over "€31.2k per inhabitant", or "no data". A unit the value does not already
// carry (a share's "of 15–75s", a euro figure's "per inhabitant") follows it in italic.
function lensLines(lens, v, gemeente) {
  const val = formatLensValue(lens, v);
  const has = Number.isFinite(v);
  let rest = "";
  if (has && lens.unit && (lens.format === "eur" || lens.format === "pct" || lens.format === "usd" || /^\s*€/.test(lens.unit))) {
    rest = lens.unit.replace(/^\s*(€|%|\$|share|percent(age)?)\s*/i, "").trim();
  }
  return `<div class="tt-lens"><span class="tt-ln">${esc(lens.name)}</span>
    <span class="tt-lv">${has ? `<b>${esc(val)}</b>${rest ? ` <i>${esc(rest)}</i>` : ""}` : `<i class="tt-nd">no data</i>`}</span>
    ${gemeente ? `<span class="tt-gm">${esc(gemeente)}</span>` : ""}</div>`;
}

const el = () => document.getElementById("tooltip");

// The cue under a city ("Click for the city card"). An extension that changes what a click on a city does (the City
// View) sets its own words with setCityCue(fn(city) → text | "" for none).
let cityCue = () => "Click for the city card";
export function setCityCue(fn) { cityCue = typeof fn === "function" ? fn : () => "Click for the city card"; }
const cueLine = (city) => { const t = cityCue(city); return t ? `<span class="tt-cue">${esc(t)}</span>` : ""; };

const nameOf = (table, id) => table.find((t) => t.id === id)?.name;
// Plainer names for the water classes of world.json tables.water.
const WATER_NAME = { 1: "Open sea", 2: "Coastal water", 3: "Lake", 4: "Tidal water" };

export function showCellTooltip(mx, my, w, i, lens, showResources = true) {
  const raw = w.raw;
  const lines = [];
  const city = w.cityByCell.get(i);
  const o = raw.owner[i];
  const wt = w.water[i];
  if (wt) {
    lines.push(`<b>${esc(WATER_NAME[wt] || nameOf(w.tables.water, wt) || "Water")}</b>`);
    if (raw.elev[i] < 0) lines.push(`<span class="muted">About ${int(-raw.elev[i])} m deep</span>`);
  } else if (o >= 0) {
    const gm = raw.county[i] >= 0 ? raw.counties[raw.county[i]]?.name : null;
    if (lens && lens.values) lines.push(lensLines(lens, lens.values[i], gm ? `${gm}, ${raw.states[o].name}` : raw.states[o].name));
    if (city) lines.push(`<b>${esc(city.name)}</b> <span class="muted">· ${int(city.population)} inhabitants</span>`);
    const cover = w.cover[i] > 0 ? nameOf(w.tables.cover, w.cover[i]) : null;
    const relief = w.relief[i] > 0 ? nameOf(w.tables.relief, w.relief[i]) : null;
    const polder = raw.reclaimed?.[i] === 1 ? "reclaimed polder" : null;
    const kind = [cover || "Land", relief && relief.toLowerCase(), polder].filter(Boolean).join(" · ");
    lines.push(city ? esc(kind) : `<b>${esc(kind)}</b>`);
    const hi = w.relief[i] > 0 && raw.elev_max?.[i] > raw.elev[i] + 5 ? `, rising to ${int(raw.elev_max[i])} m` : "";
    if (lens?.id !== "height") lines.push(`<span class="tt-nap">${esc(nap(raw.elev[i]))}${hi}</span>`); // the Height lens already says it
    if (!lens) lines.push(`${gm ? `${esc(gm)}, ` : ""}${esc(raw.states[o].name)}`);
  } else if (o === FOREIGN) {
    lines.push(`<b>Abroad</b>`, `<span class="muted">Beyond the border, not mapped</span>`);
  } else {
    return hideTooltip();
  }
  const res = showResources && w.resources?.byCell.get(i);
  if (res) {
    for (const it of res.slice(0, 4)) {
      const t = w.resources.typeById.get(it.type);
      const v = resourceValue(t, it);
      lines.push(`<span class="tt-also">${esc(it.name || t.name)}${v ? ` · ${v}` : ""}</span>`);
    }
  }
  if (city) { const c = cueLine(city); if (c) lines.push(c); }
  else if (o >= 0) lines.push(`<span class="tt-cue">Click to open ${esc(raw.states[o].name)}</span>`);
  show(mx, my, lines.join("<br>").replace(/<\/div><br>/g, "</div>"));
}

// A resource's value with its unit, in words a reader would use (resources.json `unit` is terse).
const RES_VALUE = {
  gas_field: (v) => `${int(v)} km² <i>field area</i>`,
  salt: (v) => `${int(v)} kt <i>of salt produced to date</i>`,
  windmill: (v) => `${int(v)} <i>existing windmills</i>`,
};
export function resourceValue(t, it) {
  if (it.value == null || !Number.isFinite(it.value)) return "";
  if (RES_VALUE[t.id]) return RES_VALUE[t.id](it.value);
  return `${int(it.value)}${t.unit ? ` ${esc(t.unit)}` : ""}${it.turbines ? ` <i>· ${int(it.turbines)} turbines</i>` : ""}`;
}

/** The resource badge under the pointer (NOTES §18): its name, kind and value with its unit, then the hex's others. */
export function showResourceTooltip(mx, my, w, it, cell = -1) {
  const R = w.resources;
  const t = R?.typeById.get(it.type);
  if (!t) return hideTooltip();
  const closed = it.status === "closed";
  const lines = [
    `<b>${esc(it.name || t.name)}</b>`,
    `<span class="muted">${esc(t.name)}${closed ? " · closed" : ""}</span>`,
  ];
  const v = resourceValue(t, it);
  if (v) lines.push(`<span class="tt-val">${v}</span>`);
  if (closed && it.type === "gas_field") lines.push(`<span class="muted">Production ended by law on 19 April 2024</span>`);
  const others = (R.byCell.get(cell >= 0 ? cell : it.cell) || []).filter((x) => x !== it);
  for (const o of others.slice(0, 3)) {
    const ot = R.typeById.get(o.type);
    const ov = resourceValue(ot, o);
    lines.push(`<span class="tt-also">${esc(o.name || ot.name)}${ov ? ` · ${ov}` : ""}</span>`);
  }
  show(mx, my, lines.join("<br>"));
}

/** A note on the neatline: what lies beyond the frame, and that a click flies there. */
export function showNoteTooltip(mx, my, note) {
  show(mx, my, `<b>${esc(note.id)}</b> <span class="muted">offshore wind park, beyond the frame</span><br><span class="tt-cue">Click to fly there</span>`);
}

/**
 * A tooltip with ready-made content: a string is HTML (escape any data yourself with format.js esc), {text} is
 * plain text. Used for registered static layers' tooltip(item).
 */
export function showHtmlTooltip(mx, my, content) {
  if (content == null || content === "") return hideTooltip();
  const html = typeof content === "string" ? content : esc(content.text ?? "");
  show(mx, my, html);
}

export function showCityTooltip(mx, my, city) {
  const cue = cueLine(city);
  show(mx, my, `<b>${esc(city.name)}</b> <span class="muted">· ${int(city.population)} inhabitants</span>${cue ? `<br>${cue}` : ""}`);
}

function show(mx, my, html) {
  const t = el();
  t.innerHTML = html;
  t.hidden = false;
  const r = t.getBoundingClientRect();
  t.style.left = Math.max(4, Math.min(window.innerWidth - r.width - 8, mx + 16)) + "px";
  t.style.top = Math.max(4, Math.min(window.innerHeight - r.height - 8, my + 18)) + "px";
}

export function hideTooltip() {
  el().hidden = true;
}
