// The advisors' data model: three "levels" of rows with typed fields, plus the links between rows and the hex map
// (row → highlight, cell → row). Built once from app.data (counties.json, the gemeente table, is loaded first).
//
//   provinces  the 12 provinces (states.json): their own CBS figures, land cover, mapped power, and three shares
//              summed exactly from their gemeenten (density, aged 65+, born abroad)
//   cities     the 40 largest gemeenten (cities.json) with the gemeente columns of counties.json for the same gemeente
//   gemeenten  all 342 (counties.json), plus their hexes' mean height and land cover (world.json) where they own hexes
//
//   level = {id, label, noun, rows: [row], fields: [field], field(key), value(row, key), highlight(rows) → highlight,
//            rowAtCell(cell) → row | null, focus(row), cellsOf(row), byKey: Map, addFields(list)}
//   row   = {key, name, sub, level, ref, v: {fieldKey: value}}
//   field = {key, label, format, unit, higher_is, source, description, lens?, group, derived?}
// Nothing is estimated: a value CBS does not publish is null and stays out of every chart and total.
import { fin, ratio } from "./util.js";
import { frameBox } from "./frame.js";

// world.json pct keys (land cover, NBBG 2022), their names and the atlas tints of the terrain (NOTES §1, §16).
export const LAND_KEYS = ["woods", "heath", "dunes", "grassland", "arable", "glasshouses", "wetland", "urban"];
export const LAND_LABEL = {
  woods: "Woods", heath: "Heath", dunes: "Dunes", grassland: "Grassland", arable: "Arable land", glasshouses: "Glasshouses",
  wetland: "Wetland", urban: "Built-up",
};
export const LAND_COLOR = {
  woods: "#7f9f66", heath: "#b392a8", dunes: "#e0c46a", grassland: "#c4d29a", arable: "#e3cc80", glasshouses: "#a9c3c9",
  wetland: "#86a8a3", urban: "#c98276",
};
// gemeente columns of counties.json that are map lenses (same id)
const GM_LENS = new Set(["density", "aged65", "born_abroad", "income", "home_value", "low_income", "homeowners", "degrees", "wellbeing", "gp_distance", "solar"]);
const GROUP = {
  population: "People", density: "People", aged65: "People", born_abroad: "People", growth: "People",
  income: "Prosperity", home_value: "Prosperity", low_income: "Prosperity", homeowners: "Prosperity",
  degrees: "Knowledge", wellbeing: "Daily life", gp_distance: "Daily life", solar: "Energy",
};

export function buildData(app) {
  const { cities = [], states = [], nation = {}, counties, sources = [] } = app.data;
  const w = app.w;
  const grid = w.grid;
  const owner = w.raw.owner;
  const countyOf = w.raw.county || [];
  const n = grid.size;

  // --- cell indexes ---------------------------------------------------------------------------------------------
  const stateCells = new Map();
  const countyCells = new Map();
  for (let i = 0; i < n; i++) {
    const o = owner[i];
    if (!(o >= 0)) continue;
    if (!stateCells.has(o)) stateCells.set(o, []);
    stateCells.get(o).push(i);
    const c = countyOf[i];
    if (c >= 0) {
      if (!countyCells.has(c)) countyCells.set(c, []);
      countyCells.get(c).push(i);
    }
  }
  const srcTitle = new Map(sources.map((s) => [s.id, s]));
  const nat = nation.nation || {};
  const vintage = nation.vintage || "CBS StatLine";

  const F = (key, label, format, o = {}) => ({ key, label, format, unit: o.unit || null, higher_is: o.higher_is || "neutral", source: o.source || "", description: o.description || "", lens: o.lens || null, group: o.group || "Economy", derived: !!o.derived });
  const yieldsOf = (nation.yields || []).filter((y) => y.unit === "jobs");
  const jobFields = () => [
    F("jobs", "Employee jobs", "int", { unit: "jobs where the work is done", source: "cbs_banen", description: "All employee jobs (SBI A-U), December 2025 (provisional), counted where the work is done; no self-employed. CBS 83582NED." }),
    F("jobs_per100", "Jobs per 100 inhabitants", "float", { unit: "employee jobs per 100 inhabitants", source: "cbs_banen", derived: true, description: "Employee jobs ÷ inhabitants × 100." }),
    ...yieldsOf.map((y) => F(`y_${y.key}`, `${y.label} jobs`, "int", { unit: "employee jobs", source: "cbs_banen", group: "Yields", description: y.description })),
  ];
  const yieldValues = (o) => Object.fromEntries(yieldsOf.map((y) => [`y_${y.key}`, o.yields?.[y.key] ?? null]));
  const gmFields = (except = []) => (counties?.fields || []).filter((f) => GM_LENS.has(f.key) && !except.includes(f.key)).map((f) =>
    F(f.key, f.label, f.format, { unit: f.unit, higher_is: f.higher_is, source: f.source, group: GROUP[f.key] || "Other", lens: f.key, description: f.description }));

  // --- gemeente rows (counties.json) and their hexes ----------------------------------------------------------------
  const cRows = [];
  const gmByCode = new Map();
  if (counties) {
    const cols = counties.columns;
    counties.rows.forEach((r, i) => {
      const v = {};
      cols.forEach((k, j) => (v[k] = r[j]));
      cRows.push({ i, v });
      gmByCode.set(v.code, { i, v });
    });
  }
  // Mean height and land cover of a gemeente's hexes (world.json elev, pct): the map's own values, null with no hexes.
  const P = w.raw.pct || {};
  const hexMeans = (cells) => {
    if (!cells?.length) return { height: null, woods: null, farmland: null, built_up: null };
    let h = 0, nh = 0;
    const s = { woods: 0, farm: 0, urban: 0 };
    let nc = 0;
    for (const c of cells) {
      if (fin(w.raw.elev?.[c])) { h += w.raw.elev[c]; nh++; }
      const tot = LAND_KEYS.reduce((a, k) => a + (P[k]?.[c] || 0), 0);
      if (tot > 0) {
        nc++;
        s.woods += (P.woods?.[c] || 0) / 100;
        s.farm += ((P.grassland?.[c] || 0) + (P.arable?.[c] || 0)) / 100;
        s.urban += (P.urban?.[c] || 0) / 100;
      }
    }
    return {
      height: nh ? h / nh : null,
      woods: nc ? s.woods / nc : null, farmland: nc ? s.farm / nc : null, built_up: nc ? s.urban / nc : null,
    };
  };
  const hexFields = [
    F("height", "Height", "float", { unit: "m against NAP, mean of its hexes", source: "ahn", group: "Land", lens: "height", derived: true, description: "Mean AHN height of the gemeente's hexes against NAP (negative = below sea level). Empty for a gemeente too small to own a hex." }),
    F("woods", "Woods", "pct", { unit: "share of its hexes' land", source: "nbbg", group: "Land", lens: "woods", derived: true, description: "Mean woodland share of the gemeente's hexes (NBBG 2022). Empty for a gemeente too small to own a hex." }),
    F("farmland", "Farmland", "pct", { unit: "share of its hexes' land", source: "nbbg", group: "Land", lens: "farmland", derived: true, description: "Mean grassland plus arable share of the gemeente's hexes (NBBG 2022; grassland includes town parks)." }),
    F("built_up", "Built-up", "pct", { unit: "share of its hexes' land", source: "nbbg", group: "Land", lens: "built_up", derived: true, description: "Mean built-up share of the gemeente's hexes (NBBG 2022)." }),
  ];

  // --- provinces ----------------------------------------------------------------------------------------------------
  // Exact sums from the gemeenten: inhabitants, land (inhabitants ÷ density), people aged 65+ and born abroad.
  const roll = new Map();
  for (const { v } of cRows) {
    const p = v.province;
    if (!roll.has(p)) roll.set(p, { pop: 0, land: 0, old: 0, abroad: 0, ok: { land: true, old: true, abroad: true } });
    const a = roll.get(p);
    const pop = v.population;
    if (!fin(pop)) { a.ok.land = a.ok.old = a.ok.abroad = false; continue; }
    a.pop += pop;
    if (fin(v.density) && v.density > 0) a.land += pop / v.density; else a.ok.land = false;
    if (fin(v.aged65)) a.old += pop * v.aged65; else a.ok.old = false;
    if (fin(v.born_abroad)) a.abroad += pop * v.born_abroad; else a.ok.abroad = false;
  }
  const provRows = (Array.isArray(states) ? states : []).map((s, idx) => {
    const a = roll.get(idx);
    return {
      key: s.abbr, name: s.name, sub: "", level: "provinces", ref: idx,
      v: {
        name: s.name, population: s.population ?? null, growth: s.growth ?? null,
        gold: s.yields?.gold ?? null, gdp_pc: ratio(s.yields?.gold, s.population),
        jobs: s.jobs_total ?? null, jobs_per100: s.jobs_total && s.population ? (s.jobs_total / s.population) * 100 : null,
        ...yieldValues(s),
        density: a?.ok.land && a.land > 0 ? a.pop / a.land : null,
        aged65: a?.ok.old && a.pop ? a.old / a.pop : null,
        born_abroad: a?.ok.abroad && a.pop ? a.abroad / a.pop : null,
        gemeenten: s.gemeenten ?? null,
        ...Object.fromEntries(LAND_KEYS.map((k) => [`land_${k}`, s.land?.[k] ?? null])),
        energy_mw: s.energy ? s.energy.total : null,
      },
    };
  });
  const landFields = LAND_KEYS.map((k) => F(`land_${k}`, LAND_LABEL[k], "pct", { unit: "share of the land", source: "nbbg", group: "Land", description: `Share of the province's land in ${LAND_LABEL[k].toLowerCase()} (NBBG 2022, the mean over its hexes).` }));
  const provinces = makeLevel({
    id: "provinces", label: "Provinces", noun: "province",
    rows: provRows,
    fields: [
      F("name", "Province", "text", { group: "Name" }),
      F("population", "Inhabitants", "int", { unit: "people, 1 January 2026", source: "cbs_kerncijfers", group: "People", lens: "density", description: "Inhabitants on 1 January 2026 (CBS 70072ned)." }),
      F("growth", "Growth", "signed", { unit: "since 2021", source: "cbs_kerncijfers", group: "People", description: `Population change ${(nat.growth_years || [2021, 2026]).join("–")}, from CBS's own series for the province.` }),
      F("density", "Population density", "int", { unit: "people / km²", source: "cbs_kerncijfers", group: "People", lens: "density", derived: true, description: "Inhabitants ÷ land, both summed over the province's gemeenten (each gemeente's land = inhabitants ÷ density)." }),
      F("aged65", "Aged 65+", "pct", { unit: "share of residents", source: "cbs_kerncijfers", group: "People", lens: "aged65", derived: true, description: "People aged 65 or over ÷ inhabitants, both summed over the province's gemeenten (1 January 2026)." }),
      F("born_abroad", "Born abroad", "pct", { unit: "share of residents", source: "cbs_kerncijfers", group: "People", lens: "born_abroad", derived: true, description: "People born outside the Netherlands ÷ inhabitants, both summed over the province's gemeenten (1 January 2026)." }),
      F("gold", "Gold (GDP)", "money", { unit: "€ per year", source: "cbs_bbp_regio", description: `The province's own GDP, ${nation.gdp_vintage || "CBS 85924NED, 2024 (provisional)"}.` }),
      F("gdp_pc", "GDP per inhabitant", "eur", { unit: "€ per inhabitant", higher_is: "good", source: "cbs_bbp_regio", derived: true, description: "GDP (2024) ÷ inhabitants (1 January 2026): two years apart, so a guide." }),
      ...jobFields(),
      F("gemeenten", "Gemeenten", "int", { unit: "gemeenten", source: "cbs_indeling", group: "Name", description: "Gemeenten in the province (CBS 86247NED)." }),
      ...landFields,
      F("energy_mw", "Mapped power", "mw", { unit: "MW of mapped sites", source: "wikidata_centrales", group: "Energy", description: "Megawatts of the power stations and onshore wind hexes mapped as resources (above each type's threshold): not the province's generating capacity." }),
    ],
    highlight: (rows) => ({ states: new Set(rows.map((r) => r.ref)) }),
    rowAtCell: (cell) => (owner[cell] >= 0 ? provRows[owner[cell]] || null : null),
    focus: (row) => app.selectState(row.ref, { fly: true }),
    cellsOf: (row) => stateCells.get(row.ref) || [],
  });

  // --- the 40 cities --------------------------------------------------------------------------------------------------
  const cityRows = cities.map((c) => {
    const gm = gmByCode.get(c.id)?.v || {};
    return {
      key: c.id, name: c.name, sub: c.province_name || "", level: "cities", ref: c,
      v: {
        name: c.name, province: c.province_name || "",
        population: c.population ?? null, growth: c.growth ?? null,
        gold: c.yields?.gold ?? null, gold_region: c.gold_region?.name ? regionName(c.gold_region.name) : null,
        jobs: c.jobs_total ?? null, jobs_per100: c.jobs_total && c.population ? (c.jobs_total / c.population) * 100 : null,
        ...yieldValues(c),
        ...Object.fromEntries([...GM_LENS].map((k) => [k, gm[k] ?? null])),
        ...hexMeans(c.footprint),
      },
    };
  });
  const cityByGm = new Map(cityRows.map((r) => [r.key, r]));
  const gmIndexOfCity = new Map(cities.map((c) => [c.id, gmByCode.get(c.id)?.i]));
  const cityOfGm = new Map([...gmIndexOfCity].filter(([, i]) => i != null).map(([id, i]) => [i, cityByGm.get(id)]));
  const cities_ = makeLevel({
    id: "cities", label: "Cities", noun: "city",
    rows: cityRows,
    fields: [
      F("name", "City", "text", { group: "Name" }),
      F("province", "Province", "text", { group: "Name" }),
      F("population", "Inhabitants", "int", { unit: "people, 1 January 2026", source: "cbs_kerncijfers", group: "People", description: "Inhabitants of the whole gemeente on 1 January 2026 (CBS 70072ned)." }),
      F("growth", "Growth", "signed", { unit: "since 2021", source: "cbs_kerncijfers", group: "People", description: "Population change 2021–2026; empty where the gemeente's borders changed (Amsterdam, Purmerend, Land van Cuijk)." }),
      F("gold", "Gold (region GDP)", "money", { unit: "€ per year, the region's", source: "cbs_bbp_regio", description: "GDP of the smallest region around the city, carried by its largest city; empty for a city whose region another carries. Not the city's own GDP." }),
      F("gold_region", "Gold region", "text", { group: "Economy", description: "The COROP or COROP-plus region whose GDP the city's Gold is." }),
      ...jobFields(),
      ...gmFields(),
      ...hexFields,
    ],
    highlight: (rows) => {
      const cells = new Set();
      for (const r of rows) for (const c of r.ref.footprint || [r.ref.cell]) cells.add(c);
      return { cells, cities: rows.length <= 12 ? new Set(rows.map((r) => r.key)) : undefined };
    },
    rowAtCell: (cell) => (countyOf[cell] >= 0 ? cityOfGm.get(countyOf[cell]) || null : null),
    focus: (row) => app.selectCity(row.ref, { fly: true }),
    cellsOf: (row) => row.ref.footprint || [row.ref.cell],
  });

  // --- gemeenten ------------------------------------------------------------------------------------------------------
  let gemeenten = null;
  if (counties) {
    const provName = (i) => states[i]?.name || w.raw.states[i]?.name || "";
    // A gemeente that is one of the 40 goes by the city's name on the map ('s-Gravenhage is Den Haag).
    const shown = (i, v) => cityOfGm.get(i)?.name || v.name;
    const gmRows = cRows.map(({ i, v }) => ({
      key: v.code, name: shown(i, v), full: v.name, sub: provName(v.province), level: "gemeenten", ref: i,
      v: {
        name: shown(i, v), province: provName(v.province), city: cityOfGm.has(i) ? "Yes" : "No",
        population: v.population ?? null, hexes: v.cells ?? null,
        ...Object.fromEntries([...GM_LENS].map((k) => [k, v[k] ?? null])),
        ...hexMeans(countyCells.get(i)),
      },
    }));
    const rowByIdx = new Map(gmRows.map((r) => [r.ref, r]));
    gemeenten = makeLevel({
      id: "gemeenten", label: "Gemeenten", noun: "gemeente",
      rows: gmRows,
      fields: [
        F("name", "Gemeente", "text", { group: "Name" }),
        F("province", "Province", "text", { group: "Name" }),
        F("city", "One of the 40", "text", { group: "Name", description: "Whether the gemeente is one of the 40 largest, the cities on the map." }),
        F("population", "Inhabitants", "int", { unit: "people, 1 January 2026", source: "cbs_kerncijfers", group: "People", description: "Inhabitants on 1 January 2026 (CBS 70072ned)." }),
        F("hexes", "Hexes", "int", { unit: "hexes it owns", source: "world", group: "Land", description: "How many hexes of the map have this gemeente as their majority gemeente (0: too small to own one)." }),
        ...gmFields(),
        ...hexFields,
      ],
      highlight: (rows) => {
        const cells = new Set();
        for (const r of rows) for (const c of countyCells.get(r.ref) || []) cells.add(c);
        return { cells };
      },
      rowAtCell: (cell) => (countyOf[cell] >= 0 ? rowByIdx.get(countyOf[cell]) || null : null),
      focus: (row) => {
        const city = cityOfGm.get(row.ref);
        if (city) return app.selectCity(city.ref, { fly: true });
        const cells = countyCells.get(row.ref) || [];
        // A gemeente too small to own a hex: open its province instead.
        if (!cells.length) return app.selectState(gmByCode.get(row.key)?.v.province, { fly: true });
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const c of cells) {
          const x = grid.cx(c), y = grid.cy(c);
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
        const R = grid.R * 5;
        frameBox(app, { x0: x0 - R, y0: y0 - R, x1: x1 + R, y1: y1 + R }, { pad: 24, maxScale: 3.2 * (app.cam.fitScale || 1) });
      },
      cellsOf: (row) => countyCells.get(row.ref) || [],
    });
  }

  const offMap = gemeenten ? gemeenten.rows.filter((r) => !gemeenten.cellsOf(r).length).length : 0;
  return {
    app, nation, nat, vintage, offMap,
    levels: { provinces, cities: cities_, gemeenten },
    stateCells, countyCells, gmByCode, cityOfGm,
    source: (id) => srcTitle.get(id) || null,
  };
}

const regionName = (n) => String(n || "").replace(/^Aggl\.\s*/, "Agglomeratie ");

function makeLevel(def) {
  const fieldByKey = new Map(def.fields.map((f) => [f.key, f]));
  const byKey = new Map(def.rows.map((r) => [r.key, r]));
  return {
    ...def,
    byKey,
    field: (k) => fieldByKey.get(k) || null,
    value: (row, k) => row.v[k] ?? null,
    numericFields: () => def.fields.filter((f) => f.format !== "text"),
    /** Add fields after the fact (files that load on demand); a key already present is skipped. */
    addFields(list) {
      for (const f of list) {
        if (fieldByKey.has(f.key)) continue;
        def.fields.push(f);
        fieldByKey.set(f.key, f);
      }
    },
  };
}

// --- columns from the files that load on demand ---------------------------------------------------------------------
// extendData(data, names) loads districts.json and citizens.json through app.loadData and adds their columns to the
// cities once per data model. A missing file adds nothing. Returns the loaded files by name.
export async function extendData(data, names) {
  const app = data.app;
  const files = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await app.loadData(n).catch(() => null)])));
  data.extended ??= new Set();
  for (const n of names) {
    if (data.extended.has(n) || !files[n]) continue;
    data.extended.add(n);
    try {
      if (n === "districts") extendDistricts(data, files[n]);
      if (n === "citizens") extendCitizens(data, files[n]);
    } catch (err) {
      console.error(`advisors: could not add the ${n} columns`, err);
    }
  }
  return files;
}

const F2 = (key, label, format, o = {}) => ({ key, label, format, unit: o.unit || null, higher_is: o.higher_is || "neutral", source: o.source || "", description: o.description || "", lens: null, group: o.group || "Other", derived: !!o.derived });

function extendDistricts(data, d) {
  const { cities } = data.levels;
  const cat = new Map((d.catalog || []).map((c) => [c.id, c]));
  cities.addFields([
    F2("city_type", "City type", "text", { source: "cbs_banen_sbi", group: "Districts", description: "The city's badge: named after its strongest district (Amsterdam and Den Haag by status); Diversified when no district passes the rule." }),
    F2("districts", "Districts", "text", { source: "cbs_banen_sbi", group: "Districts", description: `The districts the city qualifies for, strongest first. ${d.rule?.text || ""}` }),
    F2("n_districts", "Number of districts", "int", { source: "cbs_banen_sbi", group: "Districts", description: "How many districts pass the rule (up to 5)." }),
    F2("top_lq", "Strongest specialisation", "lq", { unit: "× the national share of jobs", source: "cbs_banen_sbi", group: "Districts", description: "The highest location quotient among the city's industry letters with at least 1,000 jobs." }),
  ]);
  for (const r of cities.rows) {
    const c = d.cities?.[r.key];
    Object.assign(r.v, {
      city_type: c?.badge?.label ?? (c ? "Diversified" : null),
      districts: c ? (c.districts || []).map((x) => cat.get(x.id)?.name || x.id).join(", ") || null : null,
      n_districts: c ? (c.districts || []).length : null,
      top_lq: c?.top?.[0]?.lq ?? null,
    });
  }
}

function extendCitizens(data, cz) {
  const { cities } = data.levels;
  const rows = new Map((cz.rows || []).map((r) => [r.id, r]));
  const fields = [];
  const pairs = [];
  for (const [row, list] of Object.entries(cz.groups || {})) {
    const rd = rows.get(row);
    for (const g of list) {
      const key = `cz_${row}_${g.key}`;
      pairs.push([key, row, g.key]);
      fields.push(F2(key, g.label, "pct", {
        unit: `share of ${rd?.noun?.[1] || row}`, source: rd?.source || "", group: `Citizens: ${rd?.title?.toLowerCase() || row}`,
        description: `${g.label} (${g.lines}): share of the city's ${rd?.noun?.[1] || row}, ${rd?.period || ""}. Empty where CBS withholds it.`,
      }));
    }
  }
  fields.push(F2("standout", "Standout citizens", "text", { source: "cbs_bevolking", group: "Citizens", description: `The group most over-represented against the nation. ${cz.rule?.text || ""}` }));
  cities.addFields(fields);
  for (const r of cities.rows) {
    const c = cz.cities?.[r.key];
    for (const [key, row, g] of pairs) r.v[key] = c?.[row]?.shares?.[g] ?? null;
    r.v.standout = c?.standout ? `${c.standout.label} ×${c.standout.ratio.toFixed(1)}` : null;
  }
}

/** The highlight for a set of rows of one level, with defaults (vermilion outline, other land veiled when asked). */
export function rowsHighlight(level, rows, opts = {}) {
  if (!level || !rows || !rows.length) return null;
  const one = rows.length === 1 ? rows[0] : null;
  const label = opts.label ?? (one ? one.name : "");
  return { ...level.highlight(rows, opts), dimOthers: !!opts.dim, color: opts.color, label };
}
