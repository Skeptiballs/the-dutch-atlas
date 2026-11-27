// Housing & Prosperity advisor (the Steward of the Hearth): income per inhabitant against what a home is worth, the
// share on a low income, and who owns their home. CBS key figures per gemeente (85984NED income and poverty, 2024;
// 70072ned WOZ value 2026 and owner-occupied homes 2025). No national average is shown: CBS's gemeente figures do not
// add up to one, and none is estimated here.
import { esc, fin, colorScale, RAMPS } from "../core/util.js";
import { money, dollars, pct, int, count3, fmtShort } from "../core/fmt.js";
import { barList, histogram, rampLegend } from "../core/charts.js";
import { createTable } from "../core/table.js";
import { createScatter } from "../core/scatter.js";
import { section, tiles, segmented, mapPicker, sourcesHtml, topBy, frameBtn } from "../core/view.js";
import { rowsHighlight } from "../core/data.js";

export function mount(ctx) {
  const { app, data, el, link } = ctx;
  const { cities, gemeenten } = data.levels;
  const G = gemeenten || cities;
  const top1 = (k) => topBy(G.rows, (r) => r.v[k], { n: 1 })[0];

  const ti = top1("income"), th = top1("home_value"), to = top1("homeowners");
  el.insertAdjacentHTML("beforeend", tiles([
    { label: "Highest income", value: ti ? fmtShort("eur", ti.v) : "–", sub: ti ? `${ti.r.name}, per inhabitant` : "" },
    { label: "Dearest homes", value: th ? money(th.v) : "–", sub: th ? `${th.r.name}, average WOZ` : "" },
    { label: "Most homeowners", value: to ? pct(to.v, 0) : "–", sub: to ? `${to.r.name}, of homes` : "" },
  ]));

  // --- the map: income per inhabitant first ------------------------------------------------------------------------
  const mapRow = document.createElement("div");
  mapRow.className = "adv-sec adv-mapsec";
  el.appendChild(mapRow);
  const lensOpt = (value, label) => ({ value, label, lens: () => value });
  const picker = mapPicker(ctx, mapRow, {
    value: "income",
    options: [lensOpt("income", "Income"), lensOpt("home_value", "Home value"), lensOpt("low_income", "Low income"), lensOpt("homeowners", "Owners"), { value: "terrain", label: "Terrain", lens: () => null }],
  });
  const mapBtn = (host, v, label) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "adv-mini";
    b.textContent = label;
    b.addEventListener("click", () => picker.set(v));
    host.appendChild(b);
  };

  // --- income against home value --------------------------------------------------------------------------------------
  const aBody = section(el, { title: "What a home is worth", note: "Average WOZ value of homes against average income per inhabitant. The dashed lines mark 8, 12 and 16 years of that income: above them a home is worth more years of income. Drag a rectangle to select places; hover the map to find one here." });
  const aCtl = document.createElement("div");
  aCtl.className = "adv-row";
  aBody.appendChild(aCtl);
  let level = gemeenten ? "gemeenten" : "cities";
  segmented(aCtl, { label: "Places", value: level, options: [...(gemeenten ? [{ value: "gemeenten", label: "Gemeenten" }] : []), { value: "cities", label: "Cities" }], onChange: (v) => { level = v; drawAfford(); } });
  mapBtn(aCtl, "home_value", "Colour the map by home value");
  const ratioDomain = [7, 18];
  const ratioColor = colorScale({ type: "seq", domain: ratioDomain, ramp: RAMPS.seq });
  const lv = () => data.levels[level];
  const ratioOf = (r) => (fin(r.v.home_value) && fin(r.v.income) && r.v.income > 0 ? r.v.home_value / r.v.income : null);
  const scatter = createScatter(aBody, {
    height: 310, points: [],
    x: { label: "Income per inhabitant", fmt: (v) => fmtShort("eur", v) },
    y: { label: "Average home value (WOZ)", fmt: (v) => fmtShort("eur", v), log: true },
    size: { label: "Inhabitants", fmt: count3, max: 14, min: 1.6 },
    refLines: [{ k: 8, label: "8×" }, { k: 12, label: "12×" }, { k: 16, label: "16×" }],
    color: (c) => ratioColor(c), colorLabel: "Home ÷ income", colorFmt: (v) => `×${(+v).toFixed(1)}`,
    onHover: (p) => { link.hover(p ? rowsHighlight(lv(), [p.row]) : null); affTable.setHot(p ? p.key : null, false); },
    onClick: (p) => lv().focus(p.row),
    onBrush: (set) => {
      const sel = set ? lv().rows.filter((r) => set.has(r.key)) : [];
      link.base(sel.length ? rowsHighlight(lv(), sel, { dim: true }) : null, { frame: sel.length > 1 });
      affTable.setSelected(set);
      selInfo.innerHTML = sel.length ? `<b>${int(sel.length)}</b> ${esc(lv().label.toLowerCase())} selected · ${count3(sel.reduce((a, r) => a + (r.v.population || 0), 0))} people ${frameBtn()}<button type="button" class="adv-mini" data-clear>Clear</button>` : "";
    },
  });
  aBody.insertAdjacentHTML("beforeend", rampLegend({ ramp: RAMPS.seq, domain: ratioDomain, fmt: (v) => `×${v}`, label: "Home value ÷ income per inhabitant" }));
  const selInfo = document.createElement("div");
  selInfo.className = "adv-brushinfo";
  aBody.appendChild(selInfo);
  const clearSel = () => { scatter.setSelected(null); affTable.setSelected(null); link.base(null); selInfo.innerHTML = ""; };
  selInfo.addEventListener("click", (e) => { if (e.target.closest("[data-clear]")) clearSel(); });
  aBody.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Home value ÷ income</h4>`);
  const affTable = createTable(aBody, {
    caption: "Home value against income", rank: true, maxHeight: 260, rows: [], search: "Search places",
    columns: [
      { key: "name", label: "Place", align: "l", value: (r) => r.name, html: (r) => `${esc(r.name)} <span class="sub">${esc(r.sub)}</span>` },
      { key: "inc", label: "Income", value: (r) => r.v.income, text: (r) => fmtShort("eur", r.v.income) },
      { key: "home", label: "Home", value: (r) => r.v.home_value, text: (r) => fmtShort("eur", r.v.home_value) },
      { key: "ratio", label: "Ratio", value: (r) => ratioOf(r), html: (r) => (fin(ratioOf(r)) ? `<span class="dot" style="background:${ratioColor(ratioOf(r))}"></span>×${ratioOf(r).toFixed(1)}` : "–") },
    ],
    sort: { key: "ratio", dir: "desc" },
    onHover: (r) => { link.hover(r ? rowsHighlight(lv(), [r]) : null); scatter.setHot(r ? r.key : null); },
    onClick: (r) => lv().focus(r),
  });
  function drawAfford() {
    clearSel();
    const rows = lv().rows.filter((r) => fin(ratioOf(r)));
    scatter.update({
      points: rows.map((r) => ({ key: r.key, x: r.v.income, y: r.v.home_value, s: r.v.population, c: ratioOf(r), label: r.name, sub: r.sub, row: r })),
      labels: topBy(rows, (r) => r.v.population, { n: level === "cities" ? 8 : 6 }).map((x) => x.r.key),
    });
    affTable.setRows(rows);
  }
  drawAfford();

  // --- low income ---------------------------------------------------------------------------------------------------
  let lowHist = null;
  if (gemeenten) {
    const pBody = section(el, { title: "On a low income", note: "The share of people in households below the poverty line (CBS 85984NED, 2024), by gemeente. Hover a bar to outline those gemeenten; the table lists them all." });
    const pCtl = document.createElement("div");
    pCtl.className = "adv-row";
    pBody.appendChild(pCtl);
    mapBtn(pCtl, "low_income", "Colour the map by low income");
    const pHost = document.createElement("div");
    pBody.appendChild(pHost);
    lowHist = histogram(pHost, {
      values: gemeenten.rows.map((r) => ({ key: r.key, v: r.v.low_income, w: r.v.population })), bins: 24, domain: [0, 0.12], height: 120,
      fmt: (v) => fmtShort("pct", v), unitLabel: "gemeenten", label: "Histogram of the share on a low income by gemeente",
      colorOf: (_, t) => colorScale({ type: "seq", domain: [0, 1], ramp: RAMPS.seq })(t),
      onHover: (bin) => link.hover(bin ? rowsHighlight(gemeenten, bin.keys.map((k) => gemeenten.byKey.get(k)), { dim: true }) : null),
    });
    const povTable = createTable(pBody, {
      caption: "Share on a low income", rank: true, maxHeight: 240, rows: gemeenten.rows.filter((r) => fin(r.v.low_income)), search: "Search gemeenten",
      columns: [
        { key: "name", label: "Gemeente", align: "l", value: (r) => r.name, html: (r) => `${esc(r.name)} <span class="sub">${esc(r.sub)}</span>` },
        { key: "population", label: "People", value: (r) => r.v.population, text: (r) => count3(r.v.population) },
        { key: "low", label: "Low income", value: (r) => r.v.low_income, text: (r) => pct(r.v.low_income), bar: { max: 0.12, color: "rgba(168,67,42,.3)" } },
        { key: "income", label: "Income", value: (r) => r.v.income, text: (r) => fmtShort("eur", r.v.income) },
      ],
      sort: { key: "low", dir: "desc" },
      onHover: (r) => link.hover(r ? rowsHighlight(gemeenten, [r]) : null),
      onClick: (r) => gemeenten.focus(r),
    });
    ctx.cleanup(() => povTable.destroy());
  }

  // --- owners and renters -----------------------------------------------------------------------------------------------
  const oBody = section(el, { title: "Owners and renters", note: "The share of homes that are owner-occupied (CBS 70072ned, 2025), for the 40 cities. CBS counts second homes as owner-occupied." });
  const oCtl = document.createElement("div");
  oCtl.className = "adv-row";
  oBody.appendChild(oCtl);
  mapBtn(oCtl, "homeowners", "Colour the map by owners");
  const hi = topBy(cities.rows, (r) => r.v.homeowners, { n: 8 });
  const lo = topBy(cities.rows, (r) => r.v.homeowners, { n: 6, asc: true });
  const mk = (list) => list.map((x) => ({ key: x.r.key, label: x.r.name, sub: x.r.sub, value: x.v, text: pct(x.v, 0), row: x.r, color: "#c98a6a" }));
  const oOpts = { max: 1, onHover: (r) => link.hover(r ? rowsHighlight(cities, [r.row]) : null), onClick: (r) => cities.focus(r.row) };
  oBody.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Most owners</h4>`);
  barList(oBody, { ...oOpts, rows: mk(hi), ariaLabel: "Most owner-occupied homes" });
  oBody.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Most renters</h4>`);
  barList(oBody, { ...oOpts, rows: mk(lo), ariaLabel: "Fewest owner-occupied homes" });

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, ["cbs_inkomen", "cbs_kerncijfers"], [
    "Income is the average personal income per inhabitant, children included, not a household's income; CBS does not publish it for gemeenten under 2,500 people (Schiermonnikoog, Vlieland, Rozendaal), which are left out.",
    "The WOZ value is the official valuation for property tax (valuation date 1 January 2025), not a sale price.",
    "Home value ÷ income compares two averages of different things: a rough guide to how far apart they are, not what a household can afford.",
    "Low income is the share of people in households below the poverty line, the closest poverty measure CBS publishes per gemeente.",
  ]));

  return {
    onMapHover(h) {
      const l = lv();
      const r = h.cell >= 0 ? l.rowAtCell(h.cell) : null;
      scatter.setHot(r ? r.key : null);
      affTable.setHot(r ? r.key : null);
      if (lowHist && gemeenten) {
        const g = h.cell >= 0 ? gemeenten.rowAtCell(h.cell) : null;
        lowHist.setHot(g ? lowHist.binOf(g.v.low_income)?.i ?? null : null);
      }
    },
    onEscape() {
      if (scatter.selected) { clearSel(); return true; }
      return false;
    },
  };
}
