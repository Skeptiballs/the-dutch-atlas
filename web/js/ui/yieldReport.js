// Top-bar reports: click a national stat (inhabitants or a yield) for a dropdown with its definition, the national
// total and leaderboards of the 12 provinces and the 40 cities (NOTES §16).
//
// The first half is pure data (statDefs, buildReport): plain objects from nation.json, states.json and cities.json,
// no DOM, so it is easy to check from the console (`window.__app.reports`). The second half renders.
// A value that is not published (null) is left out of every list: a city whose Gold a bigger city carries is not
// ranked on Gold.
import { esc, euros, int, pct, short, signedPct as sp } from "../format.js";
import { hasIcon } from "../icons.js";
import { icon, glyph } from "./icon.js";
import { DISTRICT_ICON } from "./infoPanel.js";

const TOP = 10; // rows before "Show all"
// A related map lens for some reports (shown only when lenses.json has it).
const LENS_FOR = { population: "density", gold: "income" };
const ADVISOR_FOR = {};
const advisorApp = () => (typeof window !== "undefined" && window.__app?.hasMode?.("advisor") ? window.__app : null);

const fin = Number.isFinite;
const ratio = (a, b) => (fin(a) && fin(b) && b > 0 ? a / b : null);
export const signedPct = sp;

// Counts to three significant figures (leaderboards: 1.12M vs 1.11M rather than 1.1M twice).
export function count3(n) {
  if (!fin(n)) return "–";
  const a = Math.abs(n);
  const sig = (d, unit) => (n / d).toFixed(a / d >= 100 ? 0 : a / d >= 10 ? 1 : 2) + unit;
  if (a >= 1e6) return sig(1e6, "M");
  if (a >= 1e4) return sig(1e3, "k");
  return int(n);
}

// Formats a value of a stat ("eur" → €, "rate" → %, anything else → a short count); `full` spells it out.
export function fmtStat(def, v, full = false) {
  if (!fin(v)) return "–";
  if (def.unit === "eur" || def.unit === "usd") return full ? `€${Math.round(v / 1e9).toLocaleString("en-GB")} billion` : euros(v);
  if (def.unit === "rate") return pct(v);
  return full ? int(v) : short(v);
}

// Every top-bar stat in display order: inhabitants, then the yields from nation.json.
export function statDefs(nation) {
  const n = nation?.nation || {};
  const yields = (nation?.yields || []).map((y) => ({
    key: y.key,
    label: y.label,
    name: y.key === "gold" ? `${y.label} (GDP)` : y.label,
    color: y.color,
    yield: y,
    unit: y.unit,
    description: y.description || "",
    source: y.key === "gold" ? nation.gdp_vintage || nation.vintage || "" : nation.vintage || "",
    value: n.yields?.[y.key] ?? null,
  }));
  return [
    {
      key: "population", label: "Inhabitants", name: "Inhabitants", color: "#3b2b1c", iconId: "pop", emoji: "👥", unit: "people",
      description: nation?.year ? `Registered inhabitants of the Netherlands on 1 January ${nation.year}.` : "Registered inhabitants of the Netherlands.",
      source: nation?.vintage || "", value: n.population ?? null,
    },
    ...yields,
  ];
}

const industryLabel = (nation, k) => {
  const full = nation.industries?.[k] || k;
  return { label: full.replace(/\s*\(.*\)\s*$/, ""), full };
};
const industryIcon = (k) => (hasIcon(`i-${k}`) ? `i-${k}` : null);

// Areas the leaderboards rank: provinces (index into states.json = world.json states) and the 40 cities.
function areas(states, cities) {
  const st = (Array.isArray(states) ? states : [])
    .map((o, i) => (o ? { kind: "state", ref: i, name: o.name || o.abbr || "?", sub: "", o } : null))
    .filter(Boolean);
  const abbr = (i) => (Array.isArray(states) && states[i]?.abbr) || "";
  const metros = (Array.isArray(cities) ? cities : [])
    .map((c) => ({ kind: "city", ref: c.id, name: c.name, sub: abbr(c.province), o: c }));
  return { st, metros };
}

// Every row with a value, best first; nulls are skipped. opts: {asc, fmt, exact (full text for the tooltip), subOf}
function rank(list, valueOf, { asc = false, fmt = count3, exact = int, subOf = null } = {}) {
  return list
    .map((r) => ({ r, v: valueOf(r.o) }))
    .filter((x) => fin(x.v))
    .sort((a, b) => (asc ? a.v - b.v : b.v - a.v))
    .map(({ r, v }, i) => ({ rank: i + 1, kind: r.kind, ref: r.ref, name: r.name, sub: subOf ? subOf(r.o) : r.sub, value: v, text: fmt(v), exact: exact ? exact(v) : "" }));
}

// Sorted [{r, v}] of every area with a value (for extremes).
function sorted(list, valueOf) {
  return list.map((r) => ({ r, v: valueOf(r.o) })).filter((x) => fin(x.v)).sort((a, b) => b.v - a.v);
}

/**
 * The report for one stat, as plain data:
 * {key, def, total, totalText, context: [str], definition, source,
 *  breakdown: {title, note, groups: [{title, rows: [{label, value, text, sub, tone, strong}]}]} | null,
 *  boards: {modes: [{id, label, hint, states: [row], metros: [row]}]},   row: {rank, kind, ref, name, sub, value, text}
 *  lens: {id, name} | null}
 */
export function buildReport(key, { nation, states, cities, lenses, lensVintage } = {}) {
  const def = statDefs(nation).find((d) => d.key === key);
  if (!def) return null;
  const n = nation.nation || {};
  const { st, metros } = areas(states, cities);
  const fmt = (v) => fmtStat(def, v);
  const rep = {
    key, def, total: def.value, totalText: fmt(def.value), context: [], definition: def.description, source: def.source,
    breakdown: null, boards: { note: "", statesNote: "", modes: [] }, lens: null, scope: { label: "Provinces" },
  };
  const lensId = LENS_FOR[key];
  const lens = lensId && Array.isArray(lenses) ? lenses.find((l) => l.id === lensId) : null;
  if (lens) rep.lens = { id: lens.id, name: lens.name || lens.id, unit: lens.unit || "", vintage: typeof lensVintage === "string" ? lensVintage : "" };

  if (key === "population") reportPopulation(rep, n, st, metros);
  else if (def.unit === "eur" || def.unit === "usd") reportGold(rep, n, st, metros);
  else reportJobs(rep, def, nation, n, st, metros);
  return rep;
}

function reportPopulation(rep, n, st, metros) {
  const yrs = Array.isArray(n.growth_years) && n.growth_years.length === 2 ? n.growth_years : null;
  const since = yrs ? ` since ${yrs[0]}` : "";
  if (fin(n.growth)) rep.context.push(`${sp(n.growth)}${since}`);
  const inCities = metros.reduce((a, r) => a + (fin(r.o.population) ? r.o.population : 0), 0);
  if (inCities && fin(n.population)) rep.context.push(`${pct(inCities / n.population, 0)} live in the ${metros.length} cities on the map`);

  const g = (o) => o.growth;
  const row = (x) => ({ label: x.r.name, sub: x.r.kind === "city" ? x.r.sub : "", value: x.v, text: sp(x.v), tone: x.v >= 0 ? "good" : "bad" });
  const groups = [];
  if (fin(n.growth)) groups.push({ rows: [{ label: "The Netherlands", value: n.growth, text: sp(n.growth), tone: n.growth >= 0 ? "good" : "bad", strong: true }] });
  const extremes = (list, what) => {
    if (list.length < 2) return;
    const k = Math.min(3, Math.floor(list.length / 2));
    groups.push({ title: `Fastest-growing ${what}`, rows: list.slice(0, k).map(row) });
    groups.push({ title: list.slice(-k).every((x) => x.v < 0) ? `Shrinking ${what}` : `Slowest-growing ${what}`, rows: list.slice(-k).reverse().map(row) });
  };
  extremes(sorted(st, g), "provinces");
  extremes(sorted(metros, g), "cities");
  if (groups.length) rep.breakdown = { title: yrs ? `Population change ${yrs[0]}–${yrs[1]}` : "Population change", note: "", groups };

  rep.boards.modes = [
    { id: "abs", label: "Largest", states: rank(st, (o) => o.population), metros: rank(metros, (o) => o.population) },
    {
      id: "rel", label: "Fastest growing", hint: `Population change${since}. A city whose borders changed in that time (a merger) is not ranked.`,
      states: rank(st, g, { fmt: sp, exact: (v) => sp(v, 2) }), metros: rank(metros, g, { fmt: sp, exact: (v) => sp(v, 2) }),
    },
  ];
}

function reportGold(rep, n, st, metros) {
  const gdp = (o) => o.yields?.gold ?? null;
  const pp = ratio(rep.total, n.population);
  if (pp != null) rep.context.push(`€${Math.round(pp).toLocaleString("en-GB")} per inhabitant`);
  const carried = metros.filter((r) => !fin(gdp(r.o)) && r.o.gold_region?.carried_by).length;
  const perPerson = (o) => ratio(gdp(o), o.population);
  const eurInt = (v) => `€${int(v)}`;
  rep.boards.modes = [
    {
      id: "abs", label: "Largest GDP",
      hint: `A city shows the GDP of the smallest region CBS publishes around it.${carried ? ` ${carried} cities share their region with a bigger city, which carries its Gold, and are not ranked.` : ""}`,
      states: rank(st, gdp, { fmt: euros, exact: eurInt }), metros: rank(metros, gdp, { fmt: euros, exact: eurInt }),
    },
    {
      id: "rel", label: "Per inhabitant", hint: "The province's GDP ÷ its inhabitants. Cities are not ranked here: a city's Gold is its whole region's GDP.",
      states: rank(st, perPerson, { fmt: (v) => `€${(v / 1000).toFixed(1)}k`, exact: eurInt }), metros: [],
    },
  ];
}

function reportJobs(rep, def, nation, n, st, metros) {
  const key = def.key;
  const nShare = ratio(rep.total, n.jobs_total);
  if (nShare != null) rep.context.push(`${pct(nShare)} of all ${short(n.jobs_total)} employee jobs`);
  const per1k = ratio(rep.total, n.population);
  if (per1k != null) rep.context.push(`${Math.round(per1k * 1000)} per 1,000 inhabitants`);

  const inds = Array.isArray(def.yield?.industries) ? def.yield.industries : [];
  const rows = inds
    .map((k) => {
      const v = n.jobs?.[k];
      if (!fin(v)) return null;
      const { label, full } = industryLabel(nation, k);
      return { label, full, iconId: industryIcon(k), emoji: DISTRICT_ICON[k] || "•", value: v, text: short(v), sub: "" };
    })
    .filter(Boolean)
    .sort((a, b) => b.value - a.value);
  if (rows.length) rep.breakdown = { title: "Jobs by industry", note: "", groups: [{ rows }] };

  const y = (o) => o.yields?.[key];
  const lq = (o) => (nShare ? ratio(ratio(y(o), o.jobs_total), nShare) : null);
  const shareSub = (o) => {
    const s = ratio(y(o), o.jobs_total);
    return s != null ? `${pct(s)} of its jobs` : "";
  };
  const fmtLq = (v) => `×${v.toFixed(2)}`;
  const exactLq = (v) => `×${v.toFixed(3)}`;
  rep.boards.modes = [
    { id: "abs", label: "Most jobs", hint: "Employee jobs where people work. A city whose figure CBS does not publish is not ranked.", states: rank(st, y, { fmt: short }), metros: rank(metros, y, { fmt: short }) },
    {
      id: "rel", label: "Specialisation",
      hint: `The area's share of its employee jobs in ${def.label.toLowerCase()} ÷ the national share (${pct(nShare)}).`,
      states: rank(st, lq, { fmt: fmtLq, exact: exactLq, subOf: shareSub }), metros: rank(metros, lq, { fmt: fmtLq, exact: exactLq, subOf: shareSub }),
    },
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// DOM

const defIcon = (def, size) => (def.yield ? glyph(def.yield, size) : icon(def.iconId, def.emoji, { size }));

function barsHtml(bd, expanded) {
  const all = bd.groups.flatMap((g) => g.rows);
  const max = Math.max(0, ...all.map((r) => Math.abs(r.value)));
  let shown = 0;
  const limit = bd.collapseAfter && !expanded ? bd.collapseAfter : Infinity;
  const groups = bd.groups
    .map((g) => {
      const rows = g.rows
        .filter(() => shown++ < limit)
        .map((r) => {
          const w = max > 0 ? (Math.abs(r.value) / max) * 100 : 0;
          const ic = r.iconId || r.emoji ? `<span class="yr-bic" aria-hidden="true">${icon(r.iconId, r.emoji, { size: 15 })}</span>` : "";
          const tip = [r.full || r.label, r.sub, r.text].filter(Boolean).join(" · ");
          return `<div class="yr-bar${r.strong ? " strong" : ""}${ic ? "" : " noic"}" title="${esc(tip)}">
            ${ic}<span class="yr-bl">${esc(r.label)}${r.sub ? ` <span class="muted">${esc(r.sub)}</span>` : ""}</span>
            <span class="yr-bv${r.tone ? " " + r.tone : ""}">${esc(r.text)}</span>
            <span class="yr-track"><i class="${r.tone || ""}" style="width:${w.toFixed(1)}%"></i></span></div>`;
        })
        .join("");
      if (!rows) return "";
      return `${g.title ? `<h4>${esc(g.title)}</h4>` : ""}${rows}`;
    })
    .join("");
  const more = bd.collapseAfter && all.length > bd.collapseAfter
    ? `<button class="yr-more" data-more aria-expanded="${expanded}">${expanded ? "Show fewer" : `Show all ${all.length}`}</button>` : "";
  return groups + more;
}

// The leaderboard: the first TOP rows, all of them once `all` is set; `empty` explains an empty list.
function boardHtml(rows, all = false, empty = "Not ranked.") {
  if (!rows?.length) return `<p class="yr-note yr-empty">${esc(empty)}</p>`;
  const max = Math.max(0, ...rows.map((r) => Math.abs(r.value)));
  const shown = all ? rows : rows.slice(0, TOP);
  const more = rows.length > TOP
    ? `<button class="yr-more" data-board-all aria-expanded="${all}">${all ? "Show the top " + TOP : `Show all ${rows.length}`}</button>` : "";
  return `<ol class="yr-list">${shown
    .map((r) => {
      const w = max > 0 ? (Math.abs(r.value) / max) * 100 : 0;
      const tip = `Open ${r.name}${r.exact && r.exact !== r.text ? ` (${r.exact})` : ""}`;
      return `<li><button class="yr-row" data-kind="${r.kind}" data-ref="${esc(r.ref)}" title="${esc(tip)}">
        <span class="yr-rk">${r.rank}</span>
        <span class="yr-nm">${esc(r.name)}${r.sub ? ` <span class="muted">${esc(r.sub)}</span>` : ""}</span>
        <span class="yr-v">${esc(r.text)}</span>
        <span class="yr-track"><i style="width:${w.toFixed(1)}%"></i></span></button></li>`;
    })
    .join("")}</ol>${more}`;
}

/**
 * Wire the top-bar buttons (rendered by topbar.js with data-report="<key>") to the dropdown #yield-report.
 * opts: {nation, states, cities, lenses (array), lensVintage, onState(index), onCity(city), onLens(lensId)}
 */
export function initYieldReports(opts) {
  const bar = document.getElementById("yields");
  const pop = document.getElementById("yield-report");
  const none = { open() {}, close() {}, toggle() {}, get isOpen() { return false; }, build: () => null };
  if (!bar || !pop) return none;
  const data = { nation: opts.nation, states: opts.states, cities: opts.cities, lenses: opts.lenses, lensVintage: opts.lensVintage };
  const cityById = new Map((opts.cities || []).map((c) => [String(c.id), c]));
  const cache = new Map();
  const build = (key) => {
    if (!cache.has(key)) cache.set(key, buildReport(key, data));
    return cache.get(key);
  };
  let current = null; // {key, btn, rep}
  let tab = "metros"; // the 40 cities first; remembered across reports
  let mode = "abs";
  let expanded = false;
  let boardAll = false;

  const buttons = () => [...bar.querySelectorAll("[data-report]")];
  const isMobile = () => matchMedia("(max-width: 700px)").matches;

  function position() {
    if (!current) return;
    const top = document.getElementById("topbar")?.getBoundingClientRect().bottom ?? 40;
    pop.style.top = Math.round(top) + (isMobile() ? 0 : 6) + "px";
    if (isMobile()) {
      pop.style.left = "";
      return;
    }
    const r = current.btn.getBoundingClientRect();
    const w = pop.offsetWidth || 440;
    const left = Math.max(8, Math.min(innerWidth - w - 8, r.left - 14));
    pop.style.left = Math.round(left) + "px";
  }

  function render() {
    const { rep } = current;
    const def = rep.def;
    const modes = rep.boards.modes;
    if (!modes.some((m) => m.id === mode)) mode = modes[0]?.id || "abs";
    const m = modes.find((x) => x.id === mode);
    const hasStates = modes.some((x) => x.states.length), hasMetros = modes.some((x) => x.metros.length);
    if (tab === "states" && !hasStates && hasMetros) tab = "metros";
    if (tab === "metros" && !hasMetros && hasStates) tab = "states";
    pop.style.setProperty("--yc", def.color || "var(--gold-bright)");
    pop.innerHTML = `
      <div class="yr-head">
        <span class="yr-ic" style="color:${esc(def.color)}">${defIcon(def, 26)}</span>
        <div class="yr-titles"><div class="yr-kind">The Netherlands</div><h2 id="yr-title">${esc(def.name)}</h2></div>
        <button class="icon-btn yr-close" aria-label="Close report (Esc)" title="Close (Esc)">${icon("close", "✕", { size: 12 })}</button>
      </div>
      <div class="yr-total"><b style="color:${esc(def.color)}">${esc(rep.totalText)}</b>
        ${rep.context.length ? `<ul class="yr-ctx">${rep.context.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : ""}</div>
      ${rep.definition ? `<p class="yr-def">${esc(rep.definition)}</p>` : ""}
      ${rep.source ? `<div class="yr-src">Source: ${esc(rep.source)}</div>` : ""}
      ${rep.breakdown ? `<section class="yr-sec"><h3>${esc(rep.breakdown.title)}</h3>
        ${rep.breakdown.note ? `<p class="yr-note">${esc(rep.breakdown.note)}</p>` : ""}
        <div class="yr-bars">${barsHtml(rep.breakdown, expanded)}</div></section>` : ""}
      ${modes.length ? `<section class="yr-sec"><h3>Leaderboards</h3>
        <div class="yr-controls">
          <div class="yr-tabs" role="tablist" aria-label="Areas">
            <button role="tab" id="yr-tab-metros" data-tab="metros" aria-controls="yr-board" aria-selected="${tab === "metros"}" tabindex="${tab === "metros" ? 0 : -1}" ${hasMetros ? "" : "disabled"}>Cities</button>
            <button role="tab" id="yr-tab-states" data-tab="states" aria-controls="yr-board" aria-selected="${tab === "states"}" tabindex="${tab === "states" ? 0 : -1}" ${hasStates ? "" : "disabled"}>Provinces</button>
          </div>
          ${modes.length > 1 ? `<div class="yr-modes" role="group" aria-label="Ranking">${modes
            .map((x) => `<button data-mode="${x.id}" aria-pressed="${x.id === mode}">${esc(x.label)}</button>`).join("")}</div>` : ""}
        </div>
        <p class="yr-note yr-hint">${esc(hintText(m))}</p>
        <div id="yr-board" role="tabpanel" aria-labelledby="yr-tab-${tab}">${boardHtml(m?.[tab], boardAll, emptyText())}</div></section>` : ""}
      ${rep.lens ? `<div class="yr-foot"><p class="yr-note yr-lens-note">Related measure, not this total: ${esc(rep.lens.unit || rep.lens.name)}${rep.lens.vintage ? ` (${esc(rep.lens.vintage)})` : ""}.</p>
        <button class="btn yr-lens" data-lens="${esc(rep.lens.id)}">${icon("layers", "🗺️", { size: 14 })}Related map: ${esc(rep.lens.name)} lens</button></div>` : ""}
      ${advisorButtons(rep.key)}`;
  }

  // "Open advisor" buttons (ext/advisors): a full dashboard on the report's subject.
  function advisorButtons(key) {
    const list = advisorApp() ? ADVISOR_FOR[key] || [] : [];
    if (!list.length) return "";
    return `<div class="yr-foot yr-adv">${list.map((a) => `<button class="btn yr-advisor" data-advisor="${esc(a.id)}"${a.industry ? ` data-industry="${esc(a.industry)}"` : ""}
      title="Open the ${esc(a.label.replace(/ \(.*\)$/, ""))} advisor: charts, tables and the map linked together">${icon("g-people", "👥", { size: 14 })}Open advisor: ${esc(a.label)}</button>`).join("")}</div>`;
  }

  const emptyText = () => (tab === "metros" ? "Cities are not ranked on this measure." : "Provinces are not ranked on this measure.");

  // The ranking's hint, plus (on the Provinces tab) which provinces are ranked.
  function hintText(m) {
    const parts = [m?.hint || ""];
    if (tab === "states" && current.rep.boards.statesNote) parts.push(current.rep.boards.statesNote);
    return parts.filter(Boolean).join(" ");
  }

  // Re-render the leaderboard only (keeps focus on the control that changed it).
  function renderBoard() {
    const m = current.rep.boards.modes.find((x) => x.id === mode);
    pop.querySelectorAll("[data-tab]").forEach((b) => {
      const on = b.dataset.tab === tab;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
    });
    pop.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
    const hint = pop.querySelector(".yr-hint");
    if (hint) hint.textContent = hintText(m);
    const board = pop.querySelector("#yr-board");
    if (board) {
      board.setAttribute("aria-labelledby", `yr-tab-${tab}`);
      board.innerHTML = boardHtml(m?.[tab], boardAll, emptyText());
    }
  }

  function open(key, btn) {
    const rep = build(key);
    if (!rep) return;
    if (current && current.btn !== btn) current.btn.setAttribute("aria-expanded", "false");
    if (!current || current.key !== key) {
      expanded = false;
      mode = "abs"; // each report opens on its main ranking; the Cities / Provinces tab is remembered
      boardAll = false;
    }
    current = { key, btn, rep };
    for (const b of buttons()) b.classList.toggle("open", b === btn);
    btn.setAttribute("aria-expanded", "true");
    pop.setAttribute("aria-labelledby", "yr-title");
    render();
    pop.hidden = false;
    pop.scrollTop = 0;
    position();
    // Keep the anchor visible when the bar has scrolled (narrow screens).
    btn.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    pop.focus({ preventScroll: true });
  }

  function close(restoreFocus = true) {
    if (!current) return;
    const { btn } = current;
    btn.setAttribute("aria-expanded", "false");
    btn.classList.remove("open");
    current = null;
    pop.hidden = true;
    pop.innerHTML = "";
    if (restoreFocus && document.contains(btn)) btn.focus();
  }

  bar.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-report]");
    if (!btn) return;
    if (current?.btn === btn) close();
    else open(btn.dataset.report, btn);
  });

  pop.addEventListener("click", (e) => {
    const t = e.target.closest("button");
    if (!t || !current) return;
    if (t.classList.contains("yr-close")) return close();
    if (t.dataset.tab) {
      tab = t.dataset.tab;
      boardAll = false;
      return renderBoard();
    }
    if (t.hasAttribute("data-board-all")) {
      boardAll = !boardAll;
      renderBoard();
      return pop.querySelector("[data-board-all]")?.focus();
    }
    if (t.dataset.mode) {
      mode = t.dataset.mode;
      return renderBoard();
    }
    if (t.hasAttribute("data-more")) {
      expanded = !expanded;
      const bars = pop.querySelector(".yr-bars");
      if (bars) bars.innerHTML = barsHtml(current.rep.breakdown, expanded);
      pop.querySelector("[data-more]")?.focus();
      return;
    }
    if (t.dataset.advisor) {
      const app = advisorApp();
      const params = { id: t.dataset.advisor, ...(t.dataset.industry ? { industry: t.dataset.industry } : {}) };
      close(false);
      return app?.setMode("advisor", params);
    }
    if (t.dataset.lens) {
      const id = t.dataset.lens;
      close();
      return opts.onLens?.(id);
    }
    if (t.dataset.kind === "state") {
      close(false);
      return opts.onState?.(Number(t.dataset.ref));
    }
    if (t.dataset.kind === "city") {
      const city = cityById.get(t.dataset.ref);
      if (!city) return close();
      close(false);
      return opts.onCity?.(city);
    }
  });

  // The report is a non-modal popover that logically follows its stat button: Shift+Tab from its first control
  // goes back to the button, Tab past its last control closes it and moves on to whatever follows the button.
  const FOCUSABLE = "button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";
  const visible = (el) => el.getClientRects().length > 0 && !el.closest("[hidden]");
  pop.addEventListener("keydown", (e) => {
    if (e.key !== "Tab" || e.altKey || e.ctrlKey || e.metaKey || !current) return;
    const inside = [...pop.querySelectorAll(FOCUSABLE)].filter(visible);
    const first = inside[0], last = inside.at(-1);
    if (e.shiftKey && (e.target === pop || e.target === first)) {
      e.preventDefault();
      current.btn.focus();
    } else if (!e.shiftKey && (e.target === last || !inside.length)) {
      const all = [...document.querySelectorAll(FOCUSABLE)].filter((el) => visible(el) && !pop.contains(el));
      const next = all[all.indexOf(current.btn) + 1];
      e.preventDefault();
      close(!next);
      next?.focus();
    }
  });
  // From the button, Tab goes into the open report rather than to the next stat.
  bar.addEventListener("keydown", (e) => {
    if (e.key !== "Tab" || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || !current || e.target !== current.btn) return;
    const first = [...pop.querySelectorAll(FOCUSABLE)].find(visible);
    if (!first) return;
    e.preventDefault();
    first.focus();
  });
  // Focus moving anywhere else (search via "/" or Cmd+K, the share button, Tab elsewhere) closes the report, so
  // only one popover is ever open.
  document.addEventListener("focusin", (e) => {
    if (current && !pop.contains(e.target) && e.target !== current.btn) close(false);
  });

  // Tabs: arrow keys move between them (WAI-ARIA tabs pattern).
  pop.addEventListener("keydown", (e) => {
    const t = e.target.closest?.("[role=tab]");
    if (!t || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const tabs = [...pop.querySelectorAll("[role=tab]:not([disabled])")];
    let i = tabs.indexOf(t);
    if (i < 0 || tabs.length < 2) return;
    i = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    e.preventDefault();
    tab = tabs[i].dataset.tab;
    renderBoard();
    tabs[i].focus();
  });

  document.addEventListener("pointerdown", (e) => {
    if (current && !pop.contains(e.target) && !e.target.closest?.("[data-report]")) close(false);
  });
  window.addEventListener("resize", position);
  bar.addEventListener("scroll", position, { passive: true });
  document.getElementById("topbar")?.addEventListener("scroll", position, { passive: true });

  return {
    open(key) {
      const btn = buttons().find((b) => b.dataset.report === key);
      if (btn) open(key, btn);
    },
    close,
    toggle(key) {
      if (current?.key === key) close();
      else this.open(key);
    },
    build,
    get isOpen() { return !!current; },
    get key() { return current?.key ?? null; },
  };
}
