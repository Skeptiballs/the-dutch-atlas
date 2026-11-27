// People advisor (the Keeper of the Census): inhabitants, which towns grow, how crowded, how old and where they were
// born. CBS 70072ned (inhabitants 1 January 2026, ages, country of birth, density) and the citizens.json mix.
import { esc, fin, colorScale, robustDomain, RAMPS } from "../core/util.js";
import { pct, int, signedPct, count3, fmtShort, fmtValue } from "../core/fmt.js";
import { barList, histogram, rampLegend, shareBar } from "../core/charts.js";
import { createScatter } from "../core/scatter.js";
import { section, tiles, segmented, mapPicker, frameBtn, sourcesHtml, topBy } from "../core/view.js";
import { rowsHighlight, extendData } from "../core/data.js";
import { growthLens } from "../core/lenses.js";
import { swatchOf } from "../../cityView/figures.js";

export async function mount(ctx) {
  const { data, el, link } = ctx;
  const n = data.nat;
  const { provinces, cities, gemeenten } = data.levels;
  const yrs = n.growth_years || [2021, 2026];
  const files = await extendData(data, ["citizens"]);
  const cz = files.citizens;

  el.insertAdjacentHTML("beforeend", tiles([
    { label: "Inhabitants", value: count3(n.population), sub: "1 January 2026" },
    { label: `Growth since ${yrs[0]}`, value: signedPct(n.growth, 2), sub: `${yrs.join("–")}, CBS` },
    { label: "Gemeenten", value: int(gemeenten?.rows.length ?? 342), sub: `in 12 provinces; the 40 largest are the cities` },
  ]));

  // --- the map: growth first, so the map tells the same story as the first chart --------------------------------
  let gLevel = "cities";
  const mapRow = document.createElement("div");
  mapRow.className = "adv-sec adv-mapsec";
  el.appendChild(mapRow);
  const lensOpt = (value, label, id) => ({ value, label, lens: () => id });
  const picker = mapPicker(ctx, mapRow, {
    value: "density",
    options: [
      { value: "growth", label: "Growth", lens: () => growthLens(data, gLevel) },
      lensOpt("density", "Density", "density"), lensOpt("aged65", "Aged 65+", "aged65"), lensOpt("born_abroad", "Born abroad", "born_abroad"),
      { value: "terrain", label: "Terrain", lens: () => null },
    ],
  });

  // --- growth ---------------------------------------------------------------------------------------------------
  const gBody = section(el, { title: "Who is growing", note: `Population change ${yrs.join("–")}, like for like: a gemeente whose borders changed in those years has no figure (Amsterdam, Purmerend, Land van Cuijk).` });
  const gHost = document.createElement("div");
  segmented(gBody, { label: "Areas", value: gLevel, options: [{ value: "cities", label: "Cities" }, { value: "provinces", label: "Provinces" }], onChange: (v) => { gLevel = v; drawGrowth(); if (picker.value === "growth") picker.refresh(); } });
  gBody.appendChild(gHost);
  function drawGrowth() {
    gHost.innerHTML = "";
    const lv = gLevel === "cities" ? cities : provinces;
    const fast = topBy(lv.rows, (r) => r.v.growth, { n: gLevel === "cities" ? 8 : 6 });
    const slow = topBy(lv.rows, (r) => r.v.growth, { n: gLevel === "cities" ? 6 : 6, asc: true });
    const max = Math.max(...[...fast, ...slow].map((x) => Math.abs(x.v)));
    const mk = (list) => list.map((x) => ({ key: x.r.key, label: x.r.name, sub: gLevel === "cities" ? x.r.sub : "", value: x.v, text: signedPct(x.v), tone: x.v >= n.growth ? "good" : "bad", row: x.r }));
    const opts = { diverging: true, max, onHover: (r) => link.hover(r ? rowsHighlight(lv, [r.row]) : null), onClick: (r) => lv.focus(r.row) };
    gHost.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Fastest growing</h4>`);
    barList(gHost, { ...opts, rows: mk(fast), ariaLabel: "Fastest growing" });
    gHost.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">${slow.some((x) => x.v < 0) ? "Slowest, or shrinking" : "Slowest growing"}</h4>`);
    barList(gHost, { ...opts, rows: mk(slow), ariaLabel: "Slowest growing" });
    gHost.insertAdjacentHTML("beforeend", `<p class="adv-note">The Netherlands: <b>${signedPct(n.growth)}</b>. Faster is in green, slower in vermilion.</p>`);
  }
  drawGrowth();

  // --- the country's mix (citizens.json national rows) -------------------------------------------------------------
  if (cz?.national) {
    const mBody = section(el, { title: "The country's mix", note: "The Netherlands by age, by country of birth and by household. Hover a part to outline the eight cities where it is the largest share." });
    for (const rid of ["age", "origin", "households"]) {
      const rd = (cz.rows || []).find((r) => r.id === rid);
      const row = cz.national[rid];
      if (!rd || !row) continue;
      mBody.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">${esc(rd.title)} <span class="sub">${esc(rd.sub)}, ${esc(rd.period)}</span></h4>`);
      const gs = cz.groups?.[rid] || [];
      const share = (r, k) => cz.cities?.[r.key]?.[rid]?.shares?.[k] ?? null;
      shareBar(mBody, {
        parts: gs.map((g) => ({ key: g.key, label: g.short || g.label, value: row.counts[g.key], color: swatchOf(rid, g.key), text: count3(row.counts[g.key]) })),
        onHover: (p) => {
          if (!p) return link.hover(null);
          const top = cities.rows.filter((r) => fin(share(r, p.key))).sort((a, b) => share(b, p.key) - share(a, p.key)).slice(0, 8);
          link.hover(rowsHighlight(cities, top, { dim: true, label: `Most ${p.label.toLowerCase()}` }));
        },
      });
    }
  }

  if (!gemeenten) {
    el.insertAdjacentHTML("beforeend", `<p class="adv-empty pad">counties.json did not load, so the gemeente charts are missing.</p>`);
    el.insertAdjacentHTML("beforeend", sourcesHtml(data, ["cbs_kerncijfers", "cbs_bevolking"], []));
    return {};
  }

  // --- density --------------------------------------------------------------------------------------------------
  const dBody = section(el, { title: "How crowded", note: "The 342 gemeenten by inhabitants per km² of land (log scale). Switch to <i>people</i> to weight each gemeente by its inhabitants. Hover a bar to outline those gemeenten; click to keep them." });
  const dCtl = document.createElement("div");
  dCtl.className = "adv-row";
  dBody.appendChild(dCtl);
  let weighted = false, pinnedBin = null;
  segmented(dCtl, { label: "Count", value: "gm", options: [{ value: "gm", label: "Gemeenten" }, { value: "people", label: "People" }], onChange: (v) => { weighted = v === "people"; drawHist(); } });
  const dLens = document.createElement("button");
  dLens.type = "button";
  dLens.className = "adv-mini";
  dLens.textContent = "Colour the map by density";
  dLens.addEventListener("click", () => picker.set("density"));
  dCtl.appendChild(dLens);
  const histHost = document.createElement("div");
  dBody.appendChild(histHost);
  const binInfo = document.createElement("div");
  binInfo.className = "adv-brushinfo";
  dBody.appendChild(binInfo);
  let hist = null;
  const nlDensity = provinces.rows.reduce((a, r) => a + (r.v.population || 0), 0) / provinces.rows.reduce((a, r) => a + (fin(r.v.density) && r.v.density > 0 ? r.v.population / r.v.density : 0), 0);
  const gByKey = gemeenten.byKey;
  function drawHist() {
    histHost.innerHTML = "";
    hist = histogram(histHost, {
      values: gemeenten.rows.map((r) => ({ key: r.key, v: r.v.density, w: r.v.population })), log: true, bins: 26, domain: [15, 7000], weighted, height: 130,
      fmt: (v) => fmtShort("float", v), unitLabel: "gemeenten", weightFmt: (w) => `${count3(w)} people`,
      label: "Histogram of gemeente population density",
      colorOf: (_, t) => colorScale({ type: "seq", domain: [0, 1], ramp: RAMPS.heat })(t),
      markers: fin(nlDensity) ? [{ v: nlDensity, label: `Netherlands ${int(nlDensity)}` }] : [],
      onHover: (bin) => link.hover(bin ? rowsHighlight(gemeenten, bin.keys.map((k) => gByKey.get(k)), { dim: true }) : null),
      onClick: (bin) => {
        pinnedBin = pinnedBin === bin.i ? null : bin.i;
        const rows = pinnedBin != null ? bin.keys.map((k) => gByKey.get(k)) : [];
        link.base(rows.length ? rowsHighlight(gemeenten, rows, { dim: true }) : null, { frame: rows.length > 1 });
        binInfo.innerHTML = rows.length ? `<b>${int(rows.length)}</b> gemeenten of ${fmtShort("float", bin.x0)}–${fmtShort("float", bin.x1)} people per km² · ${count3(rows.reduce((a, r) => a + (r.v.population || 0), 0))} people ${frameBtn()}<button type="button" class="adv-mini" data-clear>Clear</button>` : "";
      },
    });
  }
  binInfo.addEventListener("click", (e) => { if (e.target.closest("[data-clear]")) { pinnedBin = null; link.base(null); binInfo.innerHTML = ""; } });
  drawHist();

  // --- age and birthplace -----------------------------------------------------------------------------------------
  const aBody = section(el, { title: "Age and birthplace", note: "Each dot is a gemeente: the share aged 65 and over across, the share born abroad up, size = inhabitants, colour = density. Drag a rectangle to select gemeenten; they light up on the map. Hover the map to find one here." });
  const aCtl = document.createElement("div");
  aCtl.className = "adv-row";
  aBody.appendChild(aCtl);
  aCtl.innerHTML = `<span class="adv-note">Colour the map by</span><button type="button" class="adv-mini" data-map="aged65">aged 65+</button><button type="button" class="adv-mini" data-map="born_abroad">born abroad</button>`;
  aCtl.addEventListener("click", (e) => { const v = e.target.closest("[data-map]")?.dataset.map; if (v) picker.set(v); });
  const dDom = robustDomain(gemeenten.rows.map((r) => r.v.density), 0.02, true) || [50, 3000];
  const dColor = colorScale({ type: "seq", domain: dDom, log: true, ramp: RAMPS.heat });
  const big = topBy(gemeenten.rows, (r) => r.v.population, { n: 6 }).map((x) => x.r.key);
  const nl65 = cz?.national?.aged65, nlAbroad = cz?.national?.born_abroad;
  const scatter = createScatter(aBody, {
    height: 310,
    points: gemeenten.rows.map((r) => ({ key: r.key, x: r.v.aged65, y: r.v.born_abroad, s: r.v.population, c: r.v.density, label: r.name, sub: r.sub, row: r })),
    x: { label: "Aged 65 and over", fmt: (v) => fmtShort("pct", v) },
    y: { label: "Born abroad", fmt: (v) => fmtShort("pct", v) },
    size: { label: "Inhabitants", fmt: count3, max: 14, min: 1.6 },
    color: (c) => dColor(c), colorLabel: "Density", colorFmt: (v) => `${fmtValue("int", v)} per km²`,
    labels: big,
    refX: fin(nl65) ? [{ v: nl65, label: `NL ${pct(nl65, 0)}` }] : [],
    refY: fin(nlAbroad) ? [{ v: nlAbroad, label: `NL ${pct(nlAbroad, 0)}` }] : [],
    onHover: (p) => link.hover(p ? rowsHighlight(gemeenten, [p.row]) : null),
    onClick: (p) => gemeenten.focus(p.row),
    onBrush: (set) => {
      const sel = set ? gemeenten.rows.filter((r) => set.has(r.key)) : [];
      link.base(sel.length ? rowsHighlight(gemeenten, sel, { dim: true }) : null, { frame: sel.length > 1 });
      selInfo.innerHTML = sel.length ? selSummary(sel) : "";
    },
  });
  aBody.insertAdjacentHTML("beforeend", rampLegend({ ramp: RAMPS.heat, domain: dDom, log: true, fmt: (v) => fmtShort("float", v), label: "Inhabitants per km²" }));
  const selInfo = document.createElement("div");
  selInfo.className = "adv-brushinfo";
  aBody.appendChild(selInfo);
  function selSummary(sel) {
    const pop = sel.reduce((a, r) => a + (r.v.population || 0), 0);
    const top = [...sel].sort((a, b) => (b.v.population || 0) - (a.v.population || 0)).slice(0, 5);
    return `<b>${int(sel.length)}</b> gemeenten · ${count3(pop)} people (${pct(pop / n.population)} of the country)<br><span class="sub">Largest: ${top.map((r) => esc(r.name)).join(" · ")}</span> ${frameBtn()}<button type="button" class="adv-mini" data-clear>Clear</button>`;
  }
  selInfo.addEventListener("click", (e) => { if (e.target.closest("[data-clear]")) { scatter.setSelected(null); link.base(null); selInfo.innerHTML = ""; } });

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, ["cbs_kerncijfers", "cbs_bevolking"], [
    "The growth map colours the 40 cities by their own change; other gemeenten are blank, not zero. Switch to Provinces to colour every hex by its province.",
    "Born abroad is the country of birth, not the parents' origin: children born here to parents from elsewhere count as born in the Netherlands.",
    "Density is per km² of land, so a gemeente with much water (a lake, the Wadden) is not counted as emptier for it.",
    ...(data.offMap ? [`${int(data.offMap)} gemeenten are smaller than one hex: they are in the charts but cannot be outlined on the map.`] : []),
  ]));

  return {
    onMapHover(h) {
      const r = h.cell >= 0 ? gemeenten.rowAtCell(h.cell) : null;
      scatter.setHot(r ? r.key : null);
      hist?.setHot(r ? hist.binOf(r.v.density)?.i ?? null : null);
    },
    onEscape() {
      if (scatter.selected || pinnedBin != null) {
        scatter.setSelected(null); pinnedBin = null; link.base(null); selInfo.innerHTML = ""; binInfo.innerHTML = "";
        return true;
      }
      return false;
    },
  };
}
