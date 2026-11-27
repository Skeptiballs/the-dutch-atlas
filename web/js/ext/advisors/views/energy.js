// Energy & Resources advisor (the Master of the Mills): the sites mapped as resources (resources.json): power stations,
// wind at sea and on land, gas fields and salt, and the historic windmills; the mix, the sites, the provinces' mapped
// power, and the gas fields' earthquakes. Only sites above each type's threshold are mapped, so nothing here is a
// national or provincial capacity, and the ledger says so.
import { esc, fin } from "../core/util.js";
import { fmtValue, mw, int, count3 } from "../core/fmt.js";
import { barList, shareBar, stackedBars, sizeLegend } from "../core/charts.js";
import { createTable } from "../core/table.js";
import { section, tiles, chips, mapPicker, sourcesHtml } from "../core/view.js";
import { frameBox, focusPoint } from "../core/frame.js";
import { badge } from "../../../ui/icon.js";
import { RESOURCE_TINT } from "../../../render/map.js";

const GROUPS = [
  { id: "power", label: "Power stations", types: ["nuclear", "coal_plant", "gas_plant", "power_plant"] },
  { id: "wind", label: "Wind", types: ["wind_offshore", "wind_onshore"] },
  { id: "under", label: "Underground", types: ["gas_field", "salt"] },
  { id: "mills", label: "Heritage", types: ["windmill"] },
];
// The map's badge tints, with offshore wind a shade apart from onshore so the two read separately in the charts.
const TINT = { ...RESOURCE_TINT, wind_offshore: "#7fa08f", coal_plant: "#8a7a66" };

export function mount(ctx) {
  const { app, data, el, link } = ctx;
  const res = app.data.resources;
  if (!res) {
    el.innerHTML = `<p class="adv-empty pad">resources.json is not built, so there is nothing to show here.</p>`;
    return {};
  }
  const types = res.types;
  const typeById = new Map(types.map((t) => [t.id, t]));
  const items = res.items.map((it, i) => ({ ...it, idx: i, key: String(i) }));
  const nat = res.summary?.national || {};
  const isMW = (t) => typeById.get(t)?.unit === "MW";
  const mwTypes = types.filter((t) => t.unit === "MW");
  const states = app.data.states || [];
  const stateIdx = new Map(states.map((s, i) => [s.abbr, i]));
  const provName = (abbr) => states[stateIdx.get(abbr)]?.name || abbr || "at sea";
  const listed = new Set(GROUPS.flatMap((g) => g.types));
  const groups = GROUPS.map((g) => ({ ...g, types: g.types.filter((t) => typeById.has(t)) })).filter((g) => g.types.length);
  const extra = types.filter((t) => !listed.has(t.id)).map((t) => t.id);
  if (extra.length) groups.push({ id: "other", label: "Other", types: extra });
  const glyphOf = (t, size) => badge(typeById.get(t)?.icon || "resources", TINT[t] || "#d9c9a0", { size });

  const st = { on: new Set(types.map((t) => t.id)), min: 0, prov: null };
  ctx.setShowResources(true);

  // --- headline -------------------------------------------------------------------------------------------------
  const totalMW = mwTypes.reduce((a, t) => a + (nat[t.id]?.value || 0), 0);
  const sites = mwTypes.reduce((a, t) => a + (nat[t.id]?.count || 0), 0);
  const top = el.appendChild(document.createElement("div"));
  top.innerHTML = tiles([
    { label: "Mapped power", value: mw(totalMW), sub: `${int(sites)} stations and wind hexes` },
    { label: "Turbines at sea", value: int(nat.wind_offshore?.value || 0), sub: `in ${int(nat.wind_offshore?.count || 0)} parks, built or planned` },
    { label: "Gas fields", value: int(nat.gas_field?.count || 0), sub: "mapped; Groningen closed in 2024" },
  ]) + `<p class="adv-callout">${esc(res.summary?.note || "Totals of the mapped sites only, not the country's capacity.")}</p>`;

  // --- the mix ------------------------------------------------------------------------------------------------------
  const mixBody = section(el, { title: "The mapped power", kicker: "Sites above their thresholds", note: "Megawatts of the power sites on the map, by type. Small plants and solar are not mapped, so this is <b>not</b> the country's generating capacity: it shows where the large sites are and what they run on. Hover a type to light its sites; click it to show only that type." });
  const mixParts = mwTypes.map((t) => ({ key: t.id, label: t.name, value: nat[t.id]?.value || 0, color: TINT[t.id], text: mw(nat[t.id]?.value), icon: glyphOf(t.id, 18) })).sort((a, b) => b.value - a.value);
  const mixHover = (p) => {
    if (!p) { link.hover(null); bubbles.setSelected(null); return; }
    const set = new Set(visible().filter((it) => it.type === p.key).map((it) => it.idx));
    link.hover({ resources: set, dimOthers: true, label: p.label });
    bubbles.setSelected(new Set(visible().filter((it) => it.type === p.key).map((it) => it.key)));
  };
  const solo = (typeId) => {
    const only = st.on.size === 1 && st.on.has(typeId);
    st.on = only ? new Set(types.map((t) => t.id)) : new Set([typeId]);
    typeChips.set(st.on);
    apply();
  };
  shareBar(mixBody, { parts: mixParts, legend: false, onHover: mixHover, onClick: (p) => solo(p.key) });
  const mixBars = barList(mixBody, {
    rows: mixParts.map((p) => ({ ...p, sub: `${int(nat[p.key]?.count || 0)} site${nat[p.key]?.count === 1 ? "" : "s"}` })),
    onHover: mixHover, onClick: (p) => solo(p.key), ariaLabel: "Mapped capacity by type",
  });

  // --- filters ------------------------------------------------------------------------------------------------------
  const fBody = section(el, { title: "Filter the map", note: "Toggle types (Alt-click to show only one). The terrain steps back and each power site is a circle sized by its megawatts." });
  const typeChips = chips(fBody, {
    label: "Resource types",
    items: groups.flatMap((g) => g.types.map((t) => {
      const ty = typeById.get(t);
      return { key: t, label: ty.name.replace(/ \(fuel not recorded\)/, ""), color: TINT[t], icon: glyphOf(t, 16), count: nat[t]?.count ?? null };
    })),
    onChange: (on) => { st.on = on; apply(); },
  });
  const quick = document.createElement("div");
  quick.className = "adv-row";
  quick.innerHTML = groups.map((g) => `<button type="button" class="adv-mini" data-g="${g.id}">${esc(g.label)}</button>`).join("") +
    `<button type="button" class="adv-mini" data-g="all">All</button><button type="button" class="adv-mini" data-g="none">None</button>`;
  fBody.appendChild(quick);
  quick.addEventListener("click", (e) => {
    const g = e.target.closest("[data-g]")?.dataset.g;
    if (!g) return;
    st.on = g === "all" ? new Set(types.map((t) => t.id)) : g === "none" ? new Set() : new Set(groups.find((x) => x.id === g).types);
    typeChips.set(st.on);
    apply();
  });
  const slider = document.createElement("div");
  slider.className = "adv-slider";
  slider.innerHTML = `<label><span>Smallest</span><input type="range" min="0" max="2500" step="100" value="0" aria-label="Smallest power site in MW"><b>any size</b></label>
    <p class="adv-note adv-min-note" hidden>Gas fields, salt, offshore parks and mills are hidden while a minimum is set: they are not measured in megawatts.</p>`;
  fBody.appendChild(slider);
  const range = slider.querySelector("input");
  range.addEventListener("input", () => {
    st.min = +range.value;
    slider.querySelector("b").textContent = st.min ? `≥ ${int(st.min)} MW` : "any size";
    slider.querySelector(".adv-min-note").hidden = !st.min;
    apply();
  });
  const provChip = document.createElement("div");
  provChip.className = "adv-row adv-filterbar";
  fBody.appendChild(provChip);
  provChip.addEventListener("click", (e) => { if (e.target.closest("[data-clear-prov]")) setProv(null); });
  const legendBox = document.createElement("div");
  fBody.appendChild(legendBox);

  // --- the sites ----------------------------------------------------------------------------------------------------
  const tBody = section(el, { title: "The sites", note: "Every mapped site that passes the filters. Hover to find it on the map; click to fly there." });
  const sizeSort = (r) => (isMW(r.type) && fin(r.value) ? r.value : null);
  const table = createTable(tBody, {
    caption: "Mapped resource sites",
    search: "Search sites and provinces",
    searchText: (r) => `${r.name} ${provName(r.province)} ${r.detail || ""} ${typeById.get(r.type)?.name || ""}`,
    rank: true,
    columns: [
      { key: "name", label: "Site", align: "l", width: "minmax(0,1.7fr)", value: (r) => r.name, html: (r) => `<span class="ic">${glyphOf(r.type, 17)}</span>${esc(r.name)}` },
      { key: "type", label: "Type", align: "l", width: "minmax(0,1fr)", value: (r) => typeById.get(r.type)?.name, text: (r) => (typeById.get(r.type)?.name || r.type).replace(/ \(fuel not recorded\)/, "") },
      { key: "prov", label: "Province", align: "l", width: "minmax(0,.8fr)", hideBelow: 400, value: (r) => r.province || "", text: (r) => (r.province ? provName(r.province) : "at sea") },
      { key: "value", label: "Size", width: "minmax(0,.8fr)", value: sizeSort, text: (r) => sizeText(r), title: "Sort by megawatts (other units sort last)" },
    ],
    rows: [],
    sort: { key: "value", dir: "desc" },
    maxHeight: 300,
    onHover: (r) => {
      link.hover(r ? { resources: new Set([r.idx]), dimOthers: true, label: r.name } : null);
      bubbles.setHot(r ? r.key : null);
    },
    onClick: (r) => flyTo(r),
  });
  function sizeText(r) {
    const t = typeById.get(r.type);
    if (!fin(r.value)) return "–";
    if (t?.unit === "MW") return mw(r.value);
    if (/km²/.test(t?.unit || "")) return `${count3(r.value)} km²`;
    if (/^kt/.test(t?.unit || "")) return `${count3(r.value)} kt`;
    return `${fmtValue("int", r.value)} ${t?.unit || ""}`.trim();
  }
  function flyTo(r) {
    focusPoint(app, r.x, r.y, Math.min(app.cam.maxScale, Math.max(app.cam.scale, (app.cam.fitScale || 1) * 3.2)));
  }

  // --- per province ---------------------------------------------------------------------------------------------------
  const sBody = section(el, { title: "Mapped power by province", note: "The megawatts of each province's mapped sites, by type. Click a province to filter everything to it; click again to clear." });
  const provRows = states
    .map((s) => ({ key: s.abbr, label: s.name, idx: stateIdx.get(s.abbr), parts: s.energy?.by_type || {}, total: s.energy?.total || 0, text: mw(s.energy?.total) }))
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total);
  const stacks = stackedBars(sBody, {
    rows: provRows, keys: mwTypes.map((t) => ({ key: t.id, label: t.name, color: TINT[t.id] })), fmt: (v) => mw(v),
    ariaLabel: "Mapped power by province",
    onHover: (x) => {
      if (!x) return link.hover(null);
      const set = x.part ? new Set(items.filter((it) => it.province === x.row.key && it.type === x.part).map((it) => it.idx)) : undefined;
      link.hover({ states: new Set([x.row.idx]), resources: set, dimOthers: true, label: x.part ? `${x.row.label}: ${typeById.get(x.part)?.name || x.part}` : x.row.label });
    },
    onClick: (x) => setProv(st.prov === x.row.key ? null : x.row.key, true),
  });
  const none = states.filter((s) => !(s.energy?.total > 0)).map((s) => s.name);
  if (none.length) sBody.insertAdjacentHTML("beforeend", `<p class="adv-note">No mapped power site: ${esc(none.join(", "))}.</p>`);

  // --- gas and the ground ---------------------------------------------------------------------------------------------
  const qBody = section(el, { title: "Gas and the ground", note: "Gas taken from under Groningen made the ground shake: KNMI counts every induced quake of magnitude 1.5 or more since 1986. Production there ended on 19 April 2024. Show the quakes, or the solar panels that now spread over roofs and fields, as a lens." });
  const qRow = document.createElement("div");
  qRow.className = "adv-row";
  qBody.appendChild(qRow);
  const lensOpt = (value, label) => ({ value, label, lens: () => value });
  mapPicker(ctx, qRow, { label: "Map", value: "terrain", options: [{ value: "terrain", label: "Terrain", lens: () => null }, lensOpt("earthquakes", "Earthquakes"), lensOpt("solar", "Solar power")] });

  // --- explainer ----------------------------------------------------------------------------------------------------
  const eBody = section(el, { title: "What the badges mean", note: "Each type, the rule a site must pass to be mapped, and where the data comes from." });
  eBody.innerHTML = groups.map((g) => `<h4 class="adv-h4">${esc(g.label)}</h4>${g.types.map((t) => {
    const ty = typeById.get(t);
    const s = nat[t] || {};
    const src = data.source(ty.source);
    const total = fin(s.value) ? (ty.unit === "MW" ? mw(s.value) : `${count3(s.value)} ${ty.unit}`) : "";
    return `<div class="adv-explain">${glyphOf(t, 30)}<div>
      <b>${esc(ty.name)}</b> <span class="sub">${int(s.count || 0)} mapped${total ? ` · ${esc(total)}` : ""}</span>
      <p>${esc(ty.threshold ? `${ty.threshold}. ` : "")}${esc(ty.description || "")}</p><span class="src">Source: ${esc(src ? `${src.title}${src.vintage ? ` (${src.vintage})` : ""}` : ty.source)}</span></div></div>`;
  }).join("")}`).join("");

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, res.sources || ["wikidata_centrales", "tno_gasvelden", "tno_zout", "rws_windparken", "rivm_windturbines", "rce_molens"], [
    "Only sites above each type's threshold are mapped (power stations of 500 MW or more and Borssele; onshore wind hexes of 50 MW or more), so totals are <b>not</b> provincial or national capacity.",
    "Capacity is what a site can deliver, not what it produces: a megawatt of wind gives far less in a year than a megawatt of gas.",
    "Power stations come from Wikidata, a community register: a closure it does not record yet can leave a closed unit on the list.",
    "Gas fields are sized by their outline's area, salt by what it has produced to date, offshore parks by their turbines: none of these adds up with megawatts.",
  ]));

  // --- map ------------------------------------------------------------------------------------------------------
  const bubbles = ctx.bubbles("sites", {
    rMax: 26, alpha: 0.55,
    tip: (b) => {
      const it = b.it, t = typeById.get(it.type);
      return `<b>${esc(it.name)}</b><br>${esc(t.name)} · <b>${esc(mw(it.value))}</b>${it.province ? ` · ${esc(provName(it.province))}` : ""}${it.detail ? `<br><span class="sub">${esc(it.detail)}</span>` : ""}`;
    },
    onHover: (b) => table.setHot(b ? b.key : null),
    onClick: (b) => { table.setHot(b.key); flyTo(b.it); },
  });

  function visible() {
    return items.filter((it) => st.on.has(it.type) && (!st.min || (isMW(it.type) && fin(it.value) && it.value >= st.min)) && (!st.prov || it.province === st.prov));
  }
  function setProv(abbr, fly = false) {
    st.prov = abbr;
    stacks.setSelected(abbr);
    apply();
    if (abbr && fly) {
      const b = app.highlightBounds({ states: new Set([stateIdx.get(abbr)]) });
      if (b) frameBox(app, b, { pad: 30, maxScale: 2.6 * (app.cam.fitScale || 1) });
    }
  }
  function apply() {
    const typesOn = st.min ? new Set([...st.on].filter(isMW)) : st.on;
    const all = typesOn.size === types.length && !st.min;
    ctx.setResourceFilter(all ? null : { types: new Set(typesOn), minValue: st.min || undefined });
    const vis = visible();
    table.setRows(vis);
    const mwVis = vis.filter((it) => isMW(it.type) && fin(it.value));
    const vMax = Math.max(1, ...items.filter((it) => isMW(it.type) && fin(it.value)).map((it) => it.value));
    bubbles.set(mwVis.map((it) => ({ key: it.key, x: it.x, y: it.y, value: it.value, color: TINT[it.type] || "#d9c9a0", it })), { vMax });
    const sIdx = st.prov ? stateIdx.get(st.prov) : null;
    link.base({ dimOthers: true, states: sIdx != null ? new Set([sIdx]) : undefined });
    provChip.innerHTML = st.prov
      ? `<span class="adv-fchip">Province: <b>${esc(provName(st.prov))}</b> · ${int(vis.length)} sites<button type="button" data-clear-prov aria-label="Clear the province filter">✕</button></span>`
      : "";
    const r = (v) => 26 * Math.sqrt(v / vMax);
    legendBox.innerHTML = sizeLegend([250, 1000, 2500].filter((v) => v <= vMax * 1.2), r, (v) => `${int(v)} MW`, "Circle area = megawatts");
    mixBars.setSelected(st.on.size === 1 ? [...st.on][0] : null);
  }
  apply();

  return {
    onMapHover(h) {
      if (h.resource) {
        const it = items[res.items.indexOf(h.resource)];
        if (it) table.setHot(it.key);
      }
    },
    onEscape() {
      if (st.prov) { setProv(null); return true; }
      return false;
    },
  };
}
