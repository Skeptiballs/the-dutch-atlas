// The city screen: a docked dashboard (a bottom sheet on phones) in ink and paper. The header (crest, name, province,
// city-type badge, inhabitants, Gold with its region, rank medals), then Citizens (figure rows, citizens.json),
// Districts (plaques, districts.json), Work (the sector breakdown, yields, income and homes), Sites (the gemeente's
// wonders and mapped resources, when it has any) and Peers. usaciv's GDP by industry, commute, workforce by residence,
// member counties and population series are gone (no Dutch data, or out of the product). A figure CBS does not publish
// is left out, never shown as 0. Plain HTML strings; render(el, model, handlers) fills `el`.
import { esc, int, pct, signedPct, eur } from "../../format.js";
import { compact, money, popShort } from "./fmt.js";
import { icon, glyph, badge } from "../../ui/icon.js";
import { css } from "../../color.js";
import { isCapital } from "../../world.js";
import { meter, bar } from "./charts.js";
import { rankCount, rankBy, middleOf, resourceValue } from "./model.js";
import { citizensHtml, mountCitizens } from "./citizens.js";
import { badgeHtml, cityDistricts, districtsHtml } from "./districts.js";
import { swatchOf } from "./figures.js";

const CROWN = `<svg class="crown" width="19" height="14" viewBox="0 0 17 13" aria-hidden="true"><path d="M1.5 11.5V4.2l3.6 3.6L8.5 1.4l3.4 6.4 3.6-3.6v7.3Z" fill="currentColor"/><circle cx="1.5" cy="3.4" r="1.2" fill="currentColor"/><circle cx="8.5" cy="1.2" r="1.2" fill="currentColor"/><circle cx="15.5" cy="3.4" r="1.2" fill="currentColor"/></svg>`;
const fin = Number.isFinite;
// A small published share keeps its digits, so 200 jobs never reads as 0% or ×0.0 (that would look like a zero).
const pctS = (s) => pct(s, s < 0.001 ? 2 : s < 0.01 ? 1 : 0);
const lqS = (q) => q.toFixed(q < 0.1 ? 2 : 1);
const regionName = (n) => String(n || "").replace(/^Aggl\.\s*/, "Agglomeratie ");

const TABS = [
  ["citizens", "Citizens", "pop"],
  ["districts", "Districts", "l-developed"],
  ["work", "Work", "y-production"],
  ["sites", "Sites", "w-heritage"],
  ["peers", "Peers", "layers"],
];

const rankCache = new WeakMap();
function countOf(cities, key) {
  let m = rankCache.get(cities);
  if (!m) rankCache.set(cities, (m = new Map()));
  if (!m.has(key)) m.set(key, rankCount(cities, key));
  return m.get(key);
}

// A rank medal: the top three are vermilion seals (as in the leaderboards), the top ten an ink double ring.
function medal(rank, of, label, tip) {
  if (rank == null) return "";
  const tier = rank <= 3 ? "seal" : rank <= 10 ? "ring" : "plain";
  return `<div class="cv-rank ${tier}" title="${esc(tip || `${label}: No. ${rank} of ${of}`)}">
    <span class="cv-medal"><small>No.</small>${rank}</span><span class="cv-rank-l">${esc(label)}<small> of ${of}</small></span></div>`;
}

// --- header --------------------------------------------------------------------------------------------------------
function header(m) {
  const c = m.city, cities = m.cityList;
  const r = c.ranks || {};
  const N = (k) => countOf(cities, k);
  const role = isCapital(c) ? "capital of the Netherlands" : c.seat_of_government ? "seat of government" : "";
  const prov = m.province ? `<button type="button" class="link" data-state="${m.province.index}" title="Open the province ${esc(m.province.name)}">${esc(m.province.name)}</button>` : "";
  const official = c.official_name ? `<span class="cv-official">Gemeente ${esc(c.official_name)}</span>` : "";
  const g = fin(c.growth) ? c.growth : null;
  const yrs = Array.isArray(c.growth_years) ? c.growth_years : null;
  const popSub = [c.population_date ? longDate(c.population_date) : "", g != null ? `<span class="${g >= 0 ? "good" : "bad"}">${signedPct(g)}</span> since ${yrs?.[0] ?? ""}` : ""].filter(Boolean).join(" · ");

  // Gold: the city's region GDP when it carries it; otherwise "with" the city whose region it counts in.
  const gr = m.gold;
  const gy = gr ? `${gr.year ?? ""}${gr.provisional ? " (provisional)" : ""}`.trim() : "";
  const goldY = (m.nation.yields || []).find((y) => y.key === "gold");
  let gold = "";
  if (fin(c.yields?.gold) && gr) {
    gold = `<div class="cv-big gold" title="${esc(goldY?.description || "GDP")}"><span class="lbl">${glyph(goldY, 14)} Gold</span><b>${money(c.yields.gold)}</b>
      <span class="cv-sub">GDP of the ${esc(regionName(gr.name))} region, ${esc(gy)}</span></div>`;
  } else if (m.carrier && gr) {
    gold = `<div class="cv-big gold" title="${esc(goldY?.description || "GDP")}"><span class="lbl">${glyph(goldY, 14)} Gold</span><b class="with">with <button type="button" class="link" data-peer="${esc(m.carrier.id)}">${esc(m.carrier.name)}</button></b>
      <span class="cv-sub">Counted with ${esc(m.carrier.name)}’s region (${esc(regionName(gr.name))}), ${esc(gy)}</span></div>`;
  }
  const jr = m.jobsRank;
  return `
  <div class="sheet-grip cv-grip" aria-hidden="true"></div>
  <header class="cv-head" style="--sc:${css(m.stateRGB)}">
    <button class="icon-btn cv-close" data-close aria-label="Close the City View (Esc)" title="Back to the map (Esc)">${icon("close", "✕", { size: 13 })}</button>
    <div class="cv-kind">City View · No. ${r.population ?? "–"} of the ${m.N} largest gemeenten</div>
    <div class="cv-title">
      <div class="cv-crest" aria-hidden="true"><span>${esc(popShort(c.population))}</span></div>
      <div class="cv-tt">
        <h2 class="cv-name" tabindex="-1">${isCapital(c) ? `<span class="cv-cap" title="Capital">${CROWN}</span>` : ""}${esc(c.name)}</h2>
        <div class="cv-full">${official}${[prov, role ? esc(role) : ""].filter(Boolean).join(" · ")}</div>
        <div class="cv-typeslot" data-ctype></div>
      </div>
    </div>
    <div class="cv-headline${gold ? "" : " one"}">
      <div class="cv-big"><span class="lbl">${icon("pop", "👥", { size: 14 })} Inhabitants</span><b>${int(c.population)}</b>${popSub ? `<span class="cv-sub">${popSub}</span>` : ""}</div>
      ${gold}
    </div>
    <div class="cv-ranks" aria-label="Ranks among the ${m.N} cities">
      ${medal(r.population, N("population"), "Inhabitants")}
      ${medal(r.gold, N("gold"), "Gold", r.gold != null ? `Gold: No. ${r.gold} of the ${N("gold")} cities that carry their region's GDP` : "")}
      ${jr ? medal(jr.rank, jr.of, "Jobs", `Employee jobs: No. ${jr.rank} of ${jr.of}`) : ""}
      ${medal(r.growth, N("growth"), "Growth", r.growth != null ? `Growth since ${yrs?.[0] ?? ""}: No. ${r.growth} of the ${N("growth")} cities with like-for-like borders (1 = fastest)` : "")}
    </div>
  </header>
  <nav class="cv-tabs" aria-label="City View sections">
    ${TABS.filter(([id]) => id !== "sites" || m.sites.length || m.wonders.length).map(([id, label, ic]) => `<button type="button" data-tab="${id}">${icon(ic, "•", { size: 14 })}<span>${label}</span></button>`).join("")}
  </nav>`;
}

function longDate(iso) {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(+d) ? iso : d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

// --- sections ------------------------------------------------------------------------------------------------------
const sec = (id, title, ic, body) => `
  <section class="cv-sec" id="cv-${id}" data-sec="${id}" aria-labelledby="cv-h-${id}">
    <h3 id="cv-h-${id}">${icon(ic, "•", { size: 16 })}<span>${esc(title)}</span></h3>
    ${body}
  </section>`;

function citizens(m) {
  return sec("citizens", "Citizens", "pop", `<div class="cv-citizens" data-citizens>${citizensHtml(m, undefined)}</div>`);
}

function districts(_m) {
  return sec("districts", "Districts", "l-developed", `<div data-districts><p class="cv-note">Surveying the districts…</p></div>`);
}

/** Jobs by the seven sector groups of citizens.json, with the national share as a tick and the quotient. */
export function sectorsHtml(m, data) {
  if (data === undefined) return `<p class="cv-note">Counting the jobs…</p>`;
  const row = data?.cities?.[m.city.id]?.work, nat = data?.national?.work;
  const gs = data?.groups?.work || [];
  if (!row || !gs.length) return "";
  const max = Math.max(...gs.map((g) => Math.max(row.shares?.[g.key] ?? 0, nat?.shares?.[g.key] ?? 0)), 0.05);
  const rows = gs.map((g) => {
    const sh = row.shares?.[g.key], ns = nat?.shares?.[g.key];
    const lq = sh != null && ns > 0 ? sh / ns : null;
    const cls = lq == null ? "" : lq >= 1.25 ? "hi" : lq <= 0.75 ? "lo" : "mid";
    if (sh == null) {
      return `<div class="cv-ind und" title="${esc(g.label)} (${esc(g.lines)}): CBS withholds this figure for ${esc(m.city.name)}">
        <i class="cv-ind-sw" style="background:${esc(swatchOf("work", g.key))}"></i><span class="cv-ind-n">${esc(g.short || g.label)}</span>
        <span class="cv-ind-v"><em>withheld by CBS</em></span></div>`;
    }
    return `<div class="cv-ind" title="${esc(g.label)} (${esc(g.lines)}): ${int(row.counts?.[g.key])} jobs, ${pct(sh, 1)} of the city's${ns != null ? `; ${pct(ns, 1)} nationally` : ""}">
      <i class="cv-ind-sw" style="background:${esc(swatchOf("work", g.key))}"></i>
      <span class="cv-ind-n">${esc(g.short || g.label)}${lq != null ? `<span class="cv-lq ${cls}">×${lqS(lq)}</span>` : ""}</span>
      <span class="cv-ind-v">${int(row.counts?.[g.key])} <small>${pctS(sh)}</small></span>
      ${bar(sh / max, swatchOf("work", g.key), ns != null ? ns / max : null, `The Netherlands: ${ns != null ? pct(ns, 1) : ""}`)}
    </div>`;
  }).join("");
  const wh = (row.withheld || []).length;
  return `<div class="cv-inds">${rows}</div>
    <p class="cv-note">Employee jobs where the work is done, ${esc(data.rows?.find((r) => r.id === "work")?.period || "")} (CBS 83582NED). The tick marks
      the national share; ×N is the city's share against it.${wh ? " A withheld figure is left out, so the published groups do not add up to the total." : ""}</p>`;
}

function work(m) {
  const c = m.city, nat = m.nation;
  const r = c.ranks || {};
  const yields = (nat.yields || []).filter((y) => y.key !== "gold").map((y) => {
    const v = c.yields?.[y.key];
    if (!fin(v)) return "";
    const rk = r[y.key];
    return `<div class="cv-yield" style="--yc:${esc(y.color)}" title="${esc(y.label)}: ${esc(y.description || "")}">
      <div class="ico">${glyph(y, 20)}</div><div class="val">${compact(v)}</div><div class="lbl">${esc(y.label)}</div>
      ${rk != null ? `<div class="rk">No. ${rk} <small>of ${countOf(m.cityList, y.key)}</small></div>` : ""}</div>`;
  }).join("");
  const missing = (nat.yields || []).filter((y) => y.key !== "gold" && !fin(c.yields?.[y.key])).map((y) => y.label);
  const per100 = fin(c.jobs_total) && c.population > 0 ? (c.jobs_total / c.population) * 100 : null;
  const nn = nat.nation || {};
  const nat100 = fin(nn.jobs_total) && nn.population > 0 ? (nn.jobs_total / nn.population) * 100 : null;
  const lead = fin(c.jobs_total)
    ? `<p class="cv-lead"><b>${int(c.jobs_total)}</b> employee jobs${c.jobs_period ? `, ${esc(c.jobs_period)}` : ""}, counted where the work is done${
      per100 != null ? `: ${Math.round(per100)} for every 100 inhabitants${nat100 != null ? ` (the Netherlands: ${Math.round(nat100)})` : ""}` : ""}.</p>` : "";

  // Income and homes: the city against the middle of the 40, with its rank.
  const cities = m.cityList;
  const stat = (label, key, f, fmt, better, tip) => {
    const v = f(c);
    if (!fin(v)) return "";
    const mid = middleOf(cities, f);
    const max = Math.max(...cities.map(f).filter(fin)) * 1.04;
    const rk = rankBy(cities, c, f);
    return `<div class="cv-stat" title="${esc(tip)}">
      <div class="cv-stat-top"><span class="sl">${esc(label)}</span><span class="sv"><b>${fmt(v)}</b>${rk ? `<small>No. ${rk.rank} of ${rk.of}</small>` : ""}</span></div>
      ${meter(v, mid, max, better, `Middle of the ${cities.length} cities: ${mid != null ? fmt(mid) : ""}`)}
    </div>`;
  };
  const stats = [
    stat("Income per inhabitant", "income", (x) => x.income_per_inhabitant, eur, null, "Average personal income per inhabitant, CBS key figures 2024 (85984NED)"),
    stat("Average home value", "woz", (x) => x.woz, eur, null, "Average WOZ value of homes, valuation date 1 January 2025 (CBS 70072ned)"),
    stat("Aged 65 and over", "aged65", (x) => x.share_65plus, (v) => pct(v), null, "Share of inhabitants aged 65 or over, 1 January 2026"),
    stat("Hbo or university", "degrees", (x) => x.higher_education, (v) => pct(v), null, "Share of people aged 15 to 75 with hbo or wo, 2024 (CBS 86232NED)"),
  ].join("");
  return sec("work", "Work", "y-production", `
    ${lead}
    <h4 class="cv-h4">Jobs by sector</h4>
    <div data-work>${sectorsHtml(m, undefined)}</div>
    ${yields ? `<h4 class="cv-h4">Yields <span>employee jobs, rank among the ${m.N}</span></h4><div class="cv-yields">${yields}</div>` : ""}
    ${missing.length ? `<p class="cv-note">${esc(missing.join(" and "))}: not published for ${esc(c.name)}.</p>` : ""}
    ${stats ? `<h4 class="cv-h4">Income and homes <span>tick = the middle of the ${m.N}</span></h4><div class="cv-stats">${stats}</div>` : ""}`);
}

const WONDER_KIND = {
  heritage: ["w-heritage", "#d38c80", "UNESCO World Heritage"], nature: ["w-nature", "#8fae7a", "National park"],
  university: ["w-book", "#8fa9b8", "University"], engineering: ["w-works", "#86a8a3", "Water works"],
  economic: ["h-port", "#d9b45a", "Port or airport"], landmark: ["w-mill", "#e0c46a", "Landmark"],
};
const RES_TINT = {
  nuclear: "#d9b45a", coal_plant: "#9a8a76", gas_plant: "#d4917c", power_plant: "#c2b08e", gas_field: "#8fb3b9",
  salt: "#bfc8c9", wind_onshore: "#9cb98a", wind_offshore: "#9cb98a", windmill: "#e0c46a",
};

function sites(m) {
  const list = [...m.wonders, ...m.sites];
  if (!list.length) return "";
  const rows = list.map((s, k) => {
    const it = s.item;
    if (s.kind === "wonder") {
      const [ic, tint, kind] = WONDER_KIND[it.kind] || ["w-landmark", "#d9b45a", "Wonder"];
      return `<button type="button" class="cv-site" data-site="${k}" title="Fly to ${esc(it.name)}">
        ${badge(ic, tint, { size: 30, star: true })}
        <span class="cv-site-t"><b>${esc(it.name)}</b><small>Wonder · ${esc(kind)}</small>${it.description ? `<small class="cv-site-d">${esc(it.description)}</small>` : ""}</span>
        <span class="cv-site-v"><i aria-hidden="true">›</i></span></button>`;
    }
    const t = s.type;
    return `<button type="button" class="cv-site" data-site="${k}" title="Fly to ${esc(it.name)}">
      ${badge(t?.icon || "resources", RES_TINT[it.type] || "#d9c9a0", { size: 30, muted: it.status === "closed" })}
      <span class="cv-site-t"><b>${esc(it.name)}</b><small>${esc(t?.name || it.type)}</small>${it.detail ? `<small class="cv-site-d">${esc(it.detail)}</small>` : ""}</span>
      <span class="cv-site-v">${esc(resourceValue(it, t, compact))}<i aria-hidden="true">›</i></span></button>`;
  }).join("");
  return sec("sites", "Sites", "w-heritage", `
    <p class="cv-lead">The gemeente's ${m.wonders.length ? `${m.wonders.length} wonder${m.wonders.length === 1 ? "" : "s"}` : ""}${m.wonders.length && m.sites.length ? " and " : ""}${
      m.sites.length ? `${m.sites.length} mapped resource site${m.sites.length === 1 ? "" : "s"}` : ""}. Hover to light the hex; click to fly there.</p>
    <div class="cv-sites">${rows}</div>
    <p class="cv-note">Only sites that pass their type's threshold are mapped (see the Almanac): this is not the gemeente's full capacity.</p>`);
}

// --- peers ---------------------------------------------------------------------------------------------------------
const COMPARE = {
  size: [
    ["Inhabitants", (c) => c.population, (v) => popShort(v)],
    ["Growth", (c) => (fin(c.growth) ? c.growth : null), (v) => signedPct(v)],
    ["Jobs", (c) => c.jobs_total, (v) => compact(v)],
    ["Jobs / 100", (c) => (fin(c.jobs_total) && c.population ? (c.jobs_total / c.population) * 100 : null), (v) => String(Math.round(v))],
  ],
  wealth: [
    ["Income", (c) => c.income_per_inhabitant, (v) => money(v)],
    ["Home", (c) => c.woz, (v) => money(v)],
    ["65+", (c) => c.share_65plus, (v) => pct(v, 0)],
    ["Hbo / wo", (c) => c.higher_education, (v) => pct(v, 0)],
  ],
};

export function compareTable(m, set = "size") {
  const rows = [m.city, ...m.peers];
  const cols = COMPARE[set] || COMPARE.size;
  const max = cols.map(([, f]) => Math.max(...rows.map((c) => Math.abs(f(c) ?? 0))) || 1);
  return `<div class="cv-cmp" role="table" aria-label="${esc(m.city.name)} and its peers">
    <div class="cv-cmp-r cv-cmp-h" role="row"><span role="columnheader">City</span>${cols.map(([l]) => `<span role="columnheader">${esc(l)}</span>`).join("")}</div>
    ${rows.map((c, k) => `<div class="cv-cmp-r${k === 0 ? " me" : ""}" role="row">
      <span role="cell">${k === 0 ? `<b class="cv-cmp-n">${esc(c.name)}</b>` : `<button type="button" class="cv-cmp-n" data-peer="${esc(c.id)}" title="Open ${esc(c.name)} in the City View">${esc(c.name)}</button>`}<small>${esc(c.province_name || "")}</small></span>
      ${cols.map(([, f, fmt], j) => {
        const v = f(c);
        if (v == null) return `<span role="cell" title="Not published"><em class="np">n/p</em></span>`;
        const col = v < 0 ? "#a8432a" : k === 0 ? "#a8432a" : "#8a7454";
        return `<span role="cell"><em>${esc(fmt(v))}</em>${bar(Math.abs(v) / max[j], col)}</span>`;
      }).join("")}
    </div>`).join("")}
  </div>`;
}

function peers(m) {
  return sec("peers", "Peers", "layers", `
    <p class="cv-lead">The ${m.peers.length} cities nearest to ${esc(m.city.name)} in inhabitants. Click one to open it.</p>
    <div class="cv-seg" role="group" aria-label="Figures">
      <button type="button" data-set="size" aria-pressed="true">Size and jobs</button>
      <button type="button" data-set="wealth" aria-pressed="false">Wealth and people</button>
    </div>
    <div data-compare>${compareTable(m, "size")}</div>
    <p class="cv-note">n/p = not published by CBS for that city (left out, never estimated).</p>`);
}

function footer(m) {
  const nat = m.nation;
  return `<div class="cv-foot">Sources: ${esc(nat.vintage || "CBS StatLine")}${nat.gdp_vintage ? `; Gold ${esc(nat.gdp_vintage)}` : ""}; citizens and districts
    CBS StatLine (70072ned, 83582NED, 86232NED; CC BY 4.0). Ranks are among the ${m.N} largest gemeenten. <a href="#" data-pedia>Almanac ›</a></div>`;
}

/**
 * Scrolls the dock to a section (its tab id, e.g. "districts"). Citizens and districts arrive later and change the
 * heights above, so the section is re-aligned as they do, for up to 4 s or until the user scrolls themselves.
 */
export function goToSection(el, id) {
  const s = el?.querySelector(`[data-sec="${id}"]`);
  if (!s) return false;
  const align = () => {
    const nav = el.querySelector(".cv-tabs");
    el.scrollTop = Math.max(0, s.offsetTop - (nav?.offsetHeight || 0) - 4);
    el.onscroll?.();
  };
  align();
  let ro = null;
  const stop = () => {
    ro?.disconnect();
    ro = null;
    for (const t of ["wheel", "touchstart", "keydown", "pointerdown"]) el.removeEventListener(t, stop);
  };
  for (const t of ["wheel", "touchstart", "keydown", "pointerdown"]) el.addEventListener(t, stop, { passive: true });
  if (typeof ResizeObserver === "function") {
    ro = new ResizeObserver(() => { if (s.isConnected) align(); else stop(); });
    for (const c of el.children) ro.observe(c);
  }
  setTimeout(stop, 4000);
  return true;
}

/**
 * Fill the dock. handlers: {onClose, onState(idx), onPeer(id), onSite(site), onSiteHover(site|null), onPedia,
 * loadData(name) → Promise<data|null>, onDistricts(list)} (the city's districts once districts.json is in, for the
 * map plaques).
 */
export function render(el, m, h) {
  el.classList.add("cv-dock");
  el.style.setProperty("--sc", css(m.stateRGB));
  el.innerHTML = header(m) + citizens(m) + districts(m) + work(m) + sites(m) + peers(m) + footer(m);
  el.scrollTop = 0;

  el.querySelector("[data-close]").onclick = () => h.onClose();
  el.querySelectorAll("[data-state]").forEach((b) => (b.onclick = () => h.onState(+b.dataset.state)));
  el.querySelector("[data-pedia]").onclick = (e) => { e.preventDefault(); h.onPedia(); };
  el.querySelectorAll(".cv-head [data-peer]").forEach((b) => (b.onclick = () => h.onPeer(b.dataset.peer)));

  // Sites: hover lights the hex on the map, click flies there.
  const siteList = [...m.wonders, ...m.sites];
  el.querySelectorAll("[data-site]").forEach((b) => {
    const s = siteList[+b.dataset.site];
    b.onclick = () => h.onSite(s);
    b.onmouseenter = b.onfocus = () => h.onSiteHover(s);
    b.onmouseleave = b.onblur = () => h.onSiteHover(null);
  });

  // Peers: the two sets of figures and the links (delegated: the table is re-rendered).
  const cmp = el.querySelector("[data-compare]");
  el.querySelectorAll("[data-set]").forEach((b) => (b.onclick = () => {
    el.querySelectorAll("[data-set]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    cmp.innerHTML = compareTable(m, b.dataset.set);
  }));
  cmp.addEventListener("click", (e) => {
    const b = e.target.closest("[data-peer]");
    if (b) h.onPeer(b.dataset.peer);
  });

  // Tabs scroll to their section; the active tab follows the scroll position.
  const nav = el.querySelector(".cv-tabs");
  const tabs = [...el.querySelectorAll("[data-tab]")];
  const secs = tabs.map((t) => el.querySelector(`[data-sec="${t.dataset.tab}"]`));
  tabs.forEach((t, k) => (t.onclick = () => {
    const top = secs[k].offsetTop - nav.offsetHeight - 4;
    el.scrollTo({ top, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches || document.body.classList.contains("still") ? "auto" : "smooth" });
  }));
  const spy = () => {
    const y = el.scrollTop + nav.offsetHeight + 24;
    let k = 0;
    secs.forEach((s, j) => { if (s && s.offsetTop <= y) k = j; });
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 4) k = secs.length - 1;
    tabs.forEach((t, j) => t.classList.toggle("on", j === k));
  };
  el.onscroll = spy;
  spy();

  // Citizens (and the sector breakdown, from the same file) and districts arrive with their files (loaded once).
  const czHost = el.querySelector("[data-citizens]");
  const wkHost = el.querySelector("[data-work]");
  Promise.resolve(h.loadData?.("citizens")).then((data) => {
    if (!czHost.isConnected) return;
    czHost.innerHTML = citizensHtml(m, data ?? null);
    mountCitizens(czHost, m, data);
    wkHost.innerHTML = sectorsHtml(m, data ?? null);
  }, () => {
    if (!czHost.isConnected) return;
    czHost.innerHTML = citizensHtml(m, null);
    wkHost.innerHTML = "";
  });
  const dHost = el.querySelector("[data-districts]");
  const typeSlot = el.querySelector("[data-ctype]");
  Promise.resolve(h.loadData?.("districts")).then((dd) => {
    if (!dHost.isConnected) return;
    dHost.innerHTML = districtsHtml(m, dd ?? null);
    typeSlot.innerHTML = badgeHtml(m, dd ?? null);
    h.onDistricts?.(dd ? cityDistricts(dd, m.city.id) : []);
  }, () => { if (dHost.isConnected) dHost.innerHTML = districtsHtml(m, null); });
}
