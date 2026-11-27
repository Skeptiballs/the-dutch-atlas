// Economy advisor (the Treasurer): the nation's jobs by sector, Gold (GDP) by province on the map, the leaderboards,
// which of the 40 cities specialise in which sector, and jobs against growth. CBS figures only: employee jobs where
// the work is done (83582NED), GDP of provinces and regions (85924NED), inhabitants (70072ned).
import { esc, fin, ratio, colorScale, robustDomain, RAMPS } from "../core/util.js";
import { money, dollars, pct, int, signedPct, count3, fmtShort } from "../core/fmt.js";
import { barList, rampLegend, sizeLegend } from "../core/charts.js";
import { createTable } from "../core/table.js";
import { createScatter } from "../core/scatter.js";
import { section, tiles, segmented, selectBox, sourcesHtml, frameBtn } from "../core/view.js";
import { rowsHighlight, extendData } from "../core/data.js";
import { swatchOf } from "../../cityView/figures.js";

export async function mount(ctx) {
  const { app, data, el, link, params } = ctx;
  const nation = app.data.nation;
  const n = nation.nation || {};
  const { provinces, cities } = data.levels;
  const files = await extendData(data, ["citizens"]);
  const cz = files.citizens;
  const groups = cz?.groups?.work || [];
  const natW = cz?.national?.work;
  const czCity = (r) => cz?.cities?.[r.key]?.work || null;
  const nat100 = n.jobs_total && n.population ? (n.jobs_total / n.population) * 100 : null;

  // --- headline -------------------------------------------------------------------------------------------------
  el.insertAdjacentHTML("beforeend", tiles([
    { label: "Gold (GDP)", value: money(n.yields?.gold), sub: (nation.gdp_vintage || "").replace(/^CBS \S+,\s*/, "") },
    { label: "Employee jobs", value: count3(n.jobs_total), sub: "December 2025, where the work is done" },
    { label: "Gold per inhabitant", value: dollars(ratio(n.yields?.gold, n.population)), sub: "2024 GDP ÷ 2026 inhabitants" },
  ]));

  // --- jobs by sector -----------------------------------------------------------------------------------------------
  const share = (r, k) => czCity(r)?.shares?.[k] ?? null;
  const lq = (r, k) => (fin(share(r, k)) && natW?.shares?.[k] > 0 ? share(r, k) / natW.shares[k] : null);
  let secBars = null;
  if (groups.length && natW) {
    const sBody = section(el, { title: "Where the jobs are", kicker: "The Netherlands", note: "Employee jobs by sector, counted where the work is done (no self-employed). Hover a sector to outline the eight cities where it is the largest share of jobs; click it to rank all forty." });
    secBars = barList(sBody, {
      rows: groups.map((g) => ({ key: g.key, label: g.label, sub: g.lines, value: natW.counts[g.key], text: `${count3(natW.counts[g.key])} · ${pct(natW.shares[g.key], 0)}`, color: swatchOf("work", g.key) })),
      ariaLabel: "Employee jobs by sector",
      onHover: (row) => {
        if (!row) return link.hover(null);
        const top = cities.rows.filter((r) => fin(share(r, row.key))).sort((a, b) => share(b, row.key) - share(a, row.key)).slice(0, 8);
        link.hover(rowsHighlight(cities, top, { dim: true, label: `Most ${row.label.toLowerCase()}` }));
      },
      onClick: (row) => { setSector(row.key); specBody.scrollIntoView({ behavior: "smooth", block: "start" }); },
    });
  }

  // --- Gold on the map ------------------------------------------------------------------------------------------------
  const mBody = section(el, { title: "Gold on the map", note: "Each circle is a province: its area is the province's GDP, its colour the GDP per inhabitant. Hover a circle for its figures; click to open the province." });
  const pRows = provinces.rows;
  const ppDom = robustDomain(pRows.map((r) => r.v.gdp_pc), 0, true) || [40000, 80000];
  const ppColor = colorScale({ type: "seq", domain: ppDom, ramp: RAMPS.gold });
  const gMax = Math.max(...pRows.map((r) => r.v.gold || 0));
  const centre = (idx) => {
    const cells = data.stateCells.get(idx) || [];
    let x = 0, y = 0;
    for (const c of cells) { x += app.w.grid.cx(c); y += app.w.grid.cy(c); }
    return cells.length ? [x / cells.length, y / cells.length] : [0, 0];
  };
  const bubbles = ctx.bubbles("gold", {
    rMax: 34, minR: 4, alpha: 0.72,
    tip: (b) => `<b>${esc(b.row.name)}</b><br>Gold <b>${money(b.row.v.gold)}</b> · <b>${dollars(b.row.v.gdp_pc)}</b> per inhabitant<br>${count3(b.row.v.jobs)} employee jobs`,
    onHover: (b) => { table.setHot(b ? b.key : null); link.hover(b ? rowsHighlight(provinces, [b.row]) : null); },
    onClick: (b) => provinces.focus(b.row),
  });
  const bItems = pRows.filter((r) => fin(r.v.gold)).map((r) => { const [x, y] = centre(r.ref); return { key: r.key, x, y, value: r.v.gold, color: ppColor(r.v.gdp_pc), row: r }; });
  bubbles.set(bItems, { vMax: gMax });
  const show = document.createElement("label");
  show.className = "adv-check";
  show.innerHTML = `<input type="checkbox" checked> Show the Gold circles`;
  show.querySelector("input").addEventListener("change", (e) => bubbles.set(e.target.checked ? bItems : [], { vMax: gMax }));
  mBody.appendChild(show);
  mBody.insertAdjacentHTML("beforeend", rampLegend({ ramp: RAMPS.gold, domain: ppDom, fmt: (v) => fmtShort("eur", v), label: "GDP per inhabitant" })
    + sizeLegend([1e10, 5e10, 2e11].filter((v) => v <= gMax), (v) => 34 * Math.sqrt(v / gMax), money, "Circle area = GDP (at the home zoom)"));

  // --- leaderboards ---------------------------------------------------------------------------------------------------
  const lBody = section(el, { title: "Leaderboards", note: "Provinces have their own GDP. A city's Gold is its region's GDP, carried by the region's largest city, so cities are ranked on jobs and growth, never on Gold per inhabitant." });
  let lLevel = "provinces";
  const colsFor = (lv) => lv === "provinces" ? [
    { key: "name", label: "Province", align: "l", value: (r) => r.name, text: (r) => r.name },
    { key: "gold", label: "Gold", value: (r) => r.v.gold, text: (r) => money(r.v.gold), bar: { max: gMax, color: "rgba(217,180,90,.45)" } },
    { key: "gdp_pc", label: "Per inhab.", value: (r) => r.v.gdp_pc, text: (r) => fmtShort("eur", r.v.gdp_pc) },
    { key: "jobs", label: "Jobs", value: (r) => r.v.jobs, text: (r) => count3(r.v.jobs) },
    { key: "growth", label: "Growth", value: (r) => r.v.growth, text: (r) => signedPct(r.v.growth) },
  ] : [
    { key: "name", label: "City", align: "l", value: (r) => r.name, html: (r) => `${esc(r.name)} <span class="sub">${esc(r.sub)}</span>` },
    { key: "jobs", label: "Jobs", value: (r) => r.v.jobs, text: (r) => count3(r.v.jobs), bar: { max: Math.max(...cities.rows.map((r) => r.v.jobs || 0)), color: "rgba(217,180,90,.45)" } },
    { key: "jobs_per100", label: "Per 100 inhab.", value: (r) => r.v.jobs_per100, text: (r) => (fin(r.v.jobs_per100) ? Math.round(r.v.jobs_per100) : "n/p") },
    { key: "gold", label: "Gold (region)", value: (r) => r.v.gold, text: (r) => (fin(r.v.gold) ? money(r.v.gold) : "carried"), tip: (r) => (r.v.gold_region ? `Region: ${r.v.gold_region}` : "") },
    { key: "growth", label: "Growth", value: (r) => r.v.growth, text: (r) => (fin(r.v.growth) ? signedPct(r.v.growth) : "n/p") },
  ];
  segmented(lBody, {
    label: "Level", value: lLevel, options: [{ value: "provinces", label: "Provinces" }, { value: "cities", label: "Cities" }],
    onChange: (v) => { lLevel = v; table.setColumns(colsFor(v), { key: v === "provinces" ? "gold" : "jobs", dir: "desc" }); table.setRows(data.levels[v].rows); },
  });
  const table = createTable(lBody, {
    caption: "Leaderboard", columns: colsFor(lLevel), rows: pRows, sort: { key: "gold", dir: "desc" }, rank: true, maxHeight: 300,
    onHover: (r) => { link.hover(r ? rowsHighlight(data.levels[lLevel], [r]) : null); bubbles.setHot(r && lLevel === "provinces" ? r.key : null); scatter.setHot(r && lLevel === "cities" ? r.key : null); },
    onClick: (r) => data.levels[lLevel].focus(r),
  });

  // --- specialisation -------------------------------------------------------------------------------------------------
  const specBody = section(el, { title: "Who specialises in what", note: "The share of a city's employee jobs in a sector against the national share: ×2 is twice as concentrated as the country. The ten most specialised are outlined on the map. A share CBS withholds is left out." });
  let sector = params.sector && groups.some((g) => g.key === params.sector) ? params.sector : "industry";
  const secSel = groups.length ? selectBox(specBody, {
    label: "Sector", value: sector, options: groups.map((g) => ({ value: g.key, label: g.label })),
    onChange: (v) => setSector(v),
  }) : null;
  const specInfo = document.createElement("p");
  specInfo.className = "adv-note";
  specBody.appendChild(specInfo);
  const specCols = () => [
    { key: "name", label: "City", align: "l", value: (r) => r.name, html: (r) => `${esc(r.name)} <span class="sub">${esc(r.sub)}</span>` },
    { key: "share", label: "Share of jobs", value: (r) => share(r, sector), text: (r) => (fin(share(r, sector)) ? pct(share(r, sector)) : "withheld") },
    { key: "lq", label: "× NL", value: (r) => lq(r, sector), text: (r) => (fin(lq(r, sector)) ? `×${lq(r, sector).toFixed(2)}` : "–"), bar: { max: Math.max(1.5, ...cities.rows.map((r) => lq(r, sector) || 0)), color: "rgba(168,67,42,.3)" } },
    { key: "jobs", label: "Jobs", value: (r) => czCity(r)?.counts?.[sector], text: (r) => (fin(czCity(r)?.counts?.[sector]) ? count3(czCity(r).counts[sector]) : "–") },
  ];
  const specTable = createTable(specBody, {
    caption: "Most specialised cities", rank: true, maxHeight: 260, rows: [], columns: specCols(), sort: { key: "lq", dir: "desc" },
    onHover: (r) => { link.hover(r ? rowsHighlight(cities, [r]) : null); scatter.setHot(r ? r.key : null); },
    onClick: (r) => cities.focus(r),
  });

  // --- jobs against growth ------------------------------------------------------------------------------------------
  const scBody = section(el, { title: "Jobs and growth", note: "Each dot is a city: employee jobs per 100 inhabitants across, population growth since 2021 up, size = inhabitants, colour = its specialisation in the chosen sector. Drag a rectangle to select cities and outline them on the map." });
  const legendEl = document.createElement("div");
  const scatter = createScatter(scBody, {
    points: [], height: 300,
    x: { label: "Employee jobs per 100 inhabitants", fmt: (v) => String(Math.round(v)) },
    y: { label: "Growth 2021–2026", fmt: (v) => fmtShort("signed", v) },
    size: { label: "Inhabitants", fmt: count3, max: 15, min: 3 },
    refY: fin(n.growth) ? [{ v: n.growth, label: `Netherlands ${signedPct(n.growth)}` }] : [],
    refX: fin(nat100) ? [{ v: nat100, label: `NL ${Math.round(nat100)}` }] : [],
    onHover: (p) => { link.hover(p ? rowsHighlight(cities, [p.row]) : null); specTable.setHot(p ? p.key : null, false); },
    onClick: (p) => cities.focus(p.row),
    onBrush: (set) => {
      const sel = set ? cities.rows.filter((r) => set.has(r.key)) : [];
      link.base(sel.length ? rowsHighlight(cities, sel, { dim: true }) : specHighlight(), { frame: sel.length > 1 });
      brushInfo.innerHTML = sel.length ? `<b>${sel.length}</b> cities · ${count3(sel.reduce((a, r) => a + (r.v.population || 0), 0))} inhabitants · ${count3(sel.reduce((a, r) => a + (r.v.jobs || 0), 0))} jobs ${frameBtn()}<button type="button" class="adv-mini" data-clear>Clear</button>` : "";
    },
  });
  scBody.appendChild(legendEl);
  const brushInfo = document.createElement("div");
  brushInfo.className = "adv-brushinfo";
  scBody.appendChild(brushInfo);
  brushInfo.addEventListener("click", (e) => { if (e.target.closest("[data-clear]")) { scatter.setSelected(null); link.base(specHighlight()); brushInfo.innerHTML = ""; } });

  function drawScatter() {
    const rows = cities.rows.filter((r) => fin(r.v.jobs_per100) && fin(r.v.growth));
    const dom = robustDomain(rows.map((r) => lq(r, sector)), 0, true) || [0.5, 2];
    const spec = { type: "seq", domain: [Math.min(0.5, dom[0]), Math.max(2, dom[1])], log: true, ramp: RAMPS.seq };
    const cs = colorScale(spec);
    const g = groups.find((x) => x.key === sector);
    scatter.update({
      points: rows.map((r) => ({ key: r.key, x: r.v.jobs_per100, y: r.v.growth, s: r.v.population, c: lq(r, sector), label: r.name, sub: r.sub, row: r })),
      color: (c) => cs(c), colorLabel: g ? `× NL in ${g.short || g.label}` : "", colorFmt: (v) => (fin(v) ? `×${(+v).toFixed(2)}` : "withheld"),
      labels: [...rows].sort((a, b) => (b.v.population || 0) - (a.v.population || 0)).slice(0, 8).map((r) => r.key),
    });
    legendEl.innerHTML = rampLegend({ ramp: spec.ramp, domain: spec.domain, log: true, fmt: (v) => `×${(+v).toFixed(1)}`, label: g ? `Specialisation in ${g.label.toLowerCase()}` : "" });
  }

  let specTop = [];
  const specHighlight = () => (specTop.length ? rowsHighlight(cities, specTop, { dim: false }) : null);
  function setSector(k) {
    sector = k;
    secSel?.set(k);
    specTable.setColumns(specCols(), { key: "lq", dir: "desc" });
    specTable.setRows(cities.rows);
    specTop = cities.rows.filter((r) => fin(lq(r, k))).sort((a, b) => lq(b, k) - lq(a, k)).slice(0, 10);
    const g = groups.find((x) => x.key === k);
    const withheld = cities.rows.filter((r) => czCity(r) && !fin(share(r, k))).map((r) => r.name);
    specInfo.innerHTML = g && natW ? `Nationally <b>${pct(natW.shares[k])}</b> of employee jobs (${count3(natW.counts[k])}) are in ${esc(g.label.toLowerCase())} (${esc(g.lines)}).${withheld.length ? ` CBS withholds the figure for ${esc(withheld.join(" and "))}.` : ""}` : "";
    if (!scatter.selected) link.base(specHighlight());
    secBars?.setSelected(k);
    drawScatter();
  }
  if (groups.length) setSector(sector);
  else specBody.insertAdjacentHTML("beforeend", `<p class="adv-empty">citizens.json did not load, so the sectors are missing.</p>`);

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, ["cbs_banen", "cbs_banen_sbi", "cbs_bbp_regio", "cbs_kerncijfers"], [
    "Jobs are employee jobs where the work is done, so a city with offices and hospitals counts the people who travel in; the self-employed are not in them.",
    `Gold is ${esc(nation.gdp_vintage || "CBS 85924NED, 2024 (provisional)")}; inhabitants are of 1 January 2026, so per-inhabitant figures divide numbers two years apart.`,
    "CBS publishes GDP for provinces and regions, not for gemeenten: a city's Gold is its region's, carried by the region's largest city.",
  ]));

  return {
    onMapHover(h) {
      const r = h.cell >= 0 ? cities.rowAtCell(h.cell) : null;
      scatter.setHot(r ? r.key : null);
      specTable.setHot(r ? r.key : null);
      const p = h.cell >= 0 ? provinces.rowAtCell(h.cell) : null;
      if (lLevel === "provinces") table.setHot(p ? p.key : null);
    },
    onEscape() {
      if (scatter.selected) { scatter.setSelected(null); link.base(specHighlight()); brushInfo.innerHTML = ""; return true; }
      return false;
    },
  };
}
