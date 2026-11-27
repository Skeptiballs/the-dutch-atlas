// City View "Districts": the city's real industry specialisation (districts.json, CBS employee jobs by industry) as
// strategy-game districts, each a plaque with its rule on hover, plus the city-type badge.
//
//   cityDistricts(ddata, id) → [district]   the city's districts, strongest first, with what the plaques need
//   badgeOf(ddata, id) → {label, text, tint, icon, district} | null | undefined   the city-type badge
//   districtsHtml(m, ddata) → HTML          the section body
//   badgeHtml(m, ddata) → HTML              the header badge
//   ruleFor(cat, rule) → text               the plain rule a district passes (its plaque's tooltip)
import { esc, int, pct } from "../../format.js";
import { compact } from "./fmt.js";
import { icon, badge } from "../../ui/icon.js";
import { hasIcon } from "../../icons.js";

// The catalog names d-* icons; the set has usaciv's spellings for some and none for the Dutch additions, so a near
// glyph stands in. Tints are the atlas washes (NOTES §1, §18), not the catalog's bright colours.
const ICON = {
  campus: "d-campus", harbour: "d-harbor", industrial_zone: "d-industrial-zone", commercial_hub: "d-commercial-hub",
  government_plaza: "d-government-plaza", theatre_square: "d-theater-square", aerodrome: "d-aerodrome",
  logistics_hub: "i-transportation", market_garden: "y-food", care_quarter: "i-health", tech_media: "i-information",
};
export const TINT = {
  campus: "#8fa9b8", harbour: "#86a8a3", industrial_zone: "#b5874c", commercial_hub: "#d9b45a", government_plaza: "#9cb98a",
  theatre_square: "#b392a8", aerodrome: "#a9bccb", logistics_hub: "#c2a77a", market_garden: "#8fae7a", care_quarter: "#d48b85",
  tech_media: "#7f97a6",
};
const SHORT = {
  campus: "Campus", harbour: "Harbour", industrial_zone: "Industry", commercial_hub: "Commerce", government_plaza: "Government",
  theatre_square: "Theatre", aerodrome: "Aerodrome", logistics_hub: "Logistics", market_garden: "Market garden",
  care_quarter: "Care", tech_media: "Tech & media",
};

const catCache = new WeakMap();
function catalog(ddata) {
  let m = catCache.get(ddata);
  if (!m) catCache.set(ddata, (m = new Map((ddata?.catalog || []).map((c) => [c.id, c]))));
  return m;
}

export function iconFor(id, cat) {
  const want = ICON[id] || cat?.icon;
  return want && hasIcon(want) ? want : null;
}

/** The plain rule a district passes, from the catalog and the file's thresholds (its plaque's tooltip). */
export function ruleFor(cat, rule = {}, ddata = null) {
  if (!cat) return "";
  const lq = rule.min_lq ?? 1.25, jobs = rule.min_jobs ?? 1000;
  const inds = (cat.sbi || []).map((s) => ddata?.industries?.[s]?.title?.toLowerCase()).filter(Boolean).join(" and ");
  const base = `jobs in ${inds || "its industries"} (SBI ${cat.measure || (cat.sbi || []).join(" + ")}) at least ${lq}× the national share and at least ${int(jobs)} of them`;
  let s;
  switch (cat.needs) {
    case "sea_port": s = `Appears with ${base}, in a city that holds a CBS sea port.`; break;
    case "airport": s = "Appears for any city with one of the five national airports; its transport and storage jobs count here only when the city has no sea port."; break;
    case "university": s = `Appears with ${base}, or for any city with a university.`; break;
    case "no_port_no_airport": s = `Appears with ${base}, in a city with neither a sea port nor an airport.`; break;
    default: s = `Appears with ${base}.`;
  }
  return `${s}${cat.caveat ? ` ${cat.caveat}` : ""}`;
}

/** The city's districts (districts.json, strongest first), with what the plaques and cards need. */
export function cityDistricts(ddata, id) {
  const cat = catalog(ddata);
  const row = ddata?.cities?.[id] || null;
  return (row?.districts || []).map((d) => {
    const c = cat.get(d.id) || {};
    return {
      ...d, cat: c, name: c.name || d.id, short: SHORT[d.id] || c.name || d.id,
      tint: TINT[d.id] || "#d9c9a0", icon: iconFor(d.id, c), rule: ruleFor(c, ddata.rule, ddata),
    };
  });
}

/** The city-type badge; undefined while districts.json is loading, null when there is none. */
export function badgeOf(ddata, id) {
  if (!ddata) return ddata;
  const row = ddata.cities?.[id];
  if (!row) return null;
  const b = row.badge || { label: "Diversified", district: null, basis: "none" };
  const c = b.district ? catalog(ddata).get(b.district) : null;
  const text = b.basis === "none" ? "No district passes the rule: no industry stands out from the national mix."
    : b.basis === "status" ? `${b.label} by status; its strongest district is the ${(c?.name || b.district || "").toLowerCase()}.`
      : String(b.text || "").replace(/�/g, "×");
  return { ...b, text, tint: b.district ? TINT[b.district] || "#d9c9a0" : "#e4d9bc", icon: b.district ? iconFor(b.district, c) : null };
}

export function badgeHtml(m, ddata) {
  const b = badgeOf(ddata, m.city.id);
  if (!b) return "";
  const cap = b.basis === "status";
  return `<span class="cv-type${b.district ? "" : " plain"}${cap ? " status" : ""}" style="--tc:${esc(b.tint)}" title="City type: ${esc(b.text)}">
    ${b.icon ? badge(b.icon, b.tint, { size: 22 }) : `<span class="cv-type-dot" aria-hidden="true"></span>`}<span>${esc(b.label)}</span></span>`;
}

const ge = (lb) => (lb ? "≥ " : "");

function lqTag(lq, lb, tip) {
  if (lq == null) return "";
  const cls = lq >= 1.25 ? "hi" : lq <= 0.75 ? "lo" : "mid";
  return `<span class="cv-lq ${cls}" title="${esc(tip || `Location quotient: ${lq.toFixed(2)}× the national share of jobs`)}">×${ge(lb)}${lq.toFixed(1)}</span>`;
}

function districtCard(d, row) {
  const lb = !!d.lower_bound;
  const facts = [];
  if (d.emp != null) facts.push(`<div><span>Jobs</span><b>${ge(lb)}${int(d.emp)}</b><small>${d.share != null ? `${pct(d.share, 1)} of the city's` : ""}</small></div>`);
  if (d.strength != null && d.strength > 0) facts.push(`<div title="Jobs above the national norm: jobs − jobs ÷ the quotient (how districts are ranked)"><span>Above the norm</span><b>${ge(lb)}${int(d.strength)}</b><small>jobs</small></div>`);
  if (d.via === "airport" && d.passengers != null) facts.push(`<div><span>Passengers</span><b>${compact(d.passengers)}</b><small>in 2025</small></div>`);
  const why = [];
  if (d.port) why.push(`Port: <b>${esc(d.port)}</b>.`);
  if (d.via === "university" && d.universities?.length) {
    why.push(`Here through <b>${esc(d.universities.join(", "))}</b>${d.lq != null && d.lq < 1.25 ? ` (education jobs ${d.lq.toFixed(2)}×, under the threshold)` : ""}.`);
  } else if (d.universities?.length) why.push(`University: <b>${esc(d.universities.join(", "))}</b>.`);
  if (d.airport) why.push(`Airport: <b>${esc(d.airport)}</b>${d.lq == null ? "; the city's transport jobs count for its harbour" : ""}.`);
  if (lb) why.push(`CBS withholds part of these jobs, so the figures are a lower bound.`);
  return `<div class="cv-dc" style="--dc:${esc(d.tint)}" title="${esc(d.rule)}">
    <div class="cv-dc-h"><span class="cv-dc-hex">${d.icon ? icon(d.icon, "◆", { size: 18 }) : "◆"}</span>
      <div class="cv-dc-t"><b>${esc(d.name)}</b><small>${esc(d.cat?.description || "")}</small></div>
      ${lqTag(d.lq, lb, d.lq != null ? `Location quotient: the city's share of jobs in these industries is ${d.lq.toFixed(2)}× the national share` : "")}</div>
    ${facts.length ? `<div class="cv-dc-f">${facts.join("")}</div>` : ""}
    ${why.length ? `<p class="cv-dc-sub">${why.join(" ")}</p>` : ""}
    <p class="cv-dc-rule"><span>Rule</span> ${esc(d.rule)}</p>
  </div>`;
}

function topTable(row, ddata) {
  const top = (row?.top || []).filter((t) => t.lq != null);
  if (!top.length) return "";
  const max = Math.max(...top.map((t) => t.lq), 1.5);
  return `<h4 class="cv-h4">Most specialised industries <span>by location quotient</span></h4>
  <div class="cv-top" role="table" aria-label="Most specialised industries">
    <div class="cv-top-r cv-top-hd" role="row"><span role="columnheader">Industry</span><span role="columnheader">Jobs</span><span role="columnheader">× NL</span></div>
    ${top.map((t) => {
      const title = ddata.industries?.[t.sbi]?.title || `SBI ${t.sbi}`;
      return `<div class="cv-top-r${t.lq >= 1.25 ? " hi" : ""}" role="row" title="${esc(title)} (SBI ${esc(t.sbi)}): ${int(t.emp)} employee jobs, ${t.lq.toFixed(2)}× the national share">
        <span role="cell" class="cv-top-n">${esc(title)} <small>${esc(t.sbi)}</small><i style="width:${((t.lq / max) * 100).toFixed(1)}%"></i><u style="left:${((1 / max) * 100).toFixed(1)}%"></u></span>
        <span role="cell">${int(t.emp)}</span>
        <span role="cell"><b>${t.lq.toFixed(2)}</b></span></div>`;
    }).join("")}
  </div>`;
}

/** The Districts section body. ddata: districts.json (undefined while loading, null when missing). */
export function districtsHtml(m, ddata) {
  if (ddata === undefined) return `<p class="cv-note">Surveying the districts…</p>`;
  if (!ddata) return `<p class="cv-note">The district data is not available.</p>`;
  const id = m.city.id;
  const row = ddata.cities?.[id] || null;
  if (!row) return `<p class="cv-note">CBS publishes no jobs by industry for ${esc(m.city.name)}.</p>`;
  const list = cityDistricts(ddata, id);
  const b = badgeOf(ddata, id);
  const cat = catalog(ddata);
  const txt = b ? String(b.text || "").replace(/\s*$/, "") : "";
  const lead = `<p class="cv-lead">${b ? `<b class="cv-type-l">${esc(b.label)}</b>. ${esc(txt)}${/[.!?]$/.test(txt) ? "" : "."} ` : ""}Measured on ${int(row.emp)} employee jobs (December ${esc(String(ddata.year || ""))}).</p>`;
  const cards = list.length
    ? `<div class="cv-dcs">${list.map((d) => districtCard(d, row)).join("")}</div>`
    : b?.basis === "none" ? "" : `<p class="cv-note">No district passes the rule here: the city's jobs are spread much like the nation's.</p>`;
  const unm = (row.unmeasured || []).map((k) => cat.get(k)?.name || k);
  return `${lead}
    ${cards}
    ${unm.length ? `<p class="cv-note">Not measurable here: ${esc(unm.join(", "))}. CBS withholds those jobs for ${esc(m.city.name)}, so the test cannot be run (it is not counted as zero).</p>` : ""}
    ${topTable(row, ddata)}
    <p class="cv-schematic"><b>On the map</b> each district stands as a hexagonal plaque on one of the gemeente's hexes near the
      centre. The districts are real; their places are schematic: they show what the city specialises in, not where the jobs are.</p>
    <details class="cv-more cv-rule"><summary>How districts are chosen</summary><p>${esc(ddata.rule?.text || "")}</p></details>
    <p class="cv-note">${esc(String(ddata.vintage || "CBS 83582NED").replace(/;.*$/, ""))}; ports, airports and universities from CBS, DUO and Wikidata.
      ×N = location quotient, the city's share of jobs against the nation's.</p>`;
}
