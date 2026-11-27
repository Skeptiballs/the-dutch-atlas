// The map-art model for the Dutch phase 4 layers (NOTES §18): turns infrastructure.json, wonders.json and the
// offshore parks of resources.json into what the layers draw, once per data arrival.
//
//   createModel(w, resources) → model; model.setData(name, data); model.version (bumps on change)
//   model fields: rail (prepared lines), stations, hubs (ports and airports), wonders, minor, parks
//   each site item: {kind: "port"|"airport"|"wonder"|"minor", data (the json row), cell, minZ, prio, icon, tint, star, label}
//
// Sites stand on their hex (NOTES §15, "the hex is the truth"); the layers move a badge off a city dot or another
// badge in screen space only, and the tooltip always describes the true site.
import { prepareRail, prepareParks } from "../../render/art/infra.js";

/** Wonder kinds (wonders.json `kind`): the name on the card, the glyph and the hand-coloured tint of the medallion. */
export const WONDER_KINDS = {
  heritage: { name: "UNESCO World Heritage", icon: "w-heritage", tint: "#d38c80" },
  nature: { name: "National park", icon: "w-nature", tint: "#8fae7a" },
  university: { name: "University", icon: "w-book", tint: "#8fa9b8" },
  engineering: { name: "Water works", icon: "w-works", tint: "#86a8a3" },
  economic: { name: "Economic wonder", icon: "h-port", tint: "#d9b45a" },
  landmark: { name: "Windmills", icon: "w-mill", tint: "#e0c46a" },
};

// Shorter names for the map (the card and tooltip keep the full name).
const SHORT = {
  "unesco-818": "Kinderdijk", "unesco-867": "Woudagemaal", "unesco-899": "De Beemster", "unesco-965": "Rietveld Schröderhuis",
  "unesco-1349": "Grachtengordel", "unesco-1441": "Van Nelle", "unesco-759": "Hollandse Waterlinies", "unesco-1555": "Koloniën van Weldadigheid",
  "unesco-1631": "Limes", "unesco-1683": "Eisinga Planetarium", "np-grenspark-de-zoom-kalmthoutse-heide": "De Zoom", "np-utrechtse-heuvelrug": "Utrechtse Heuvelrug",
  "uni-uva": "University of Amsterdam", "uni-vu": "VU Amsterdam", "works-oosterschelde": "Oosterscheldekering",
};
const PORT_NAME = { "Havengebied Rotterdam": "Port of Rotterdam", "Havengebied Amsterdam": "Port of Amsterdam", "Havengebied Zeeland": "North Sea Port" };
const AIRPORT_NAME = {
  "Amsterdam Airport Schiphol": "Schiphol", "Rotterdam The Hague Airport": "Rotterdam The Hague", "Maastricht Aachen Airport": "Maastricht Aachen",
  "Groningen Airport Eelde": "Groningen Eelde",
};
export const portName = (p) => PORT_NAME[p?.name] || p?.name || "";
export const airportName = (a) => AIRPORT_NAME[a?.name] || a?.name || "";
export const wonderName = (x) => SHORT[x?.id] || x?.name || "";

// Zoom (× the home fit) from which a wonder shows, and its placing priority (lower first). The overview carries only
// headliners (see headliners()); the other UNESCO properties, the larger parks and Zaanse Schans join from z 1.3, the other water
// works from 1.8, the universities and the smaller parks from 2. Screen-space spacing thins whatever collides.
function wonderRule(x, headline) {
  const r = Number.isFinite(x.rank) ? x.rank : 50;
  const minZ = (z) => (headline ? 0 : z);
  switch (x.rule) {
    case "economic": return { minZ: 0, prio: 0 };
    case "delta_works": return { minZ: minZ(1.8), prio: headline ? 100 : 600 };
    case "unesco": return { minZ: minZ(1.3), prio: (headline ? 150 : 200) + r };
    case "windmill": return { minZ: 1.3, prio: 300 };
    case "research_university": return { minZ: 2, prio: 400 + r };
    case "national_park": return { minZ: minZ(r <= 8 ? 1.3 : 2), prio: (headline ? 160 : 500) + r };
    default: return { minZ: 2, prio: 700 + r };
  }
}

/**
 * The overview's wonders, so the whole country shows a few strong medallions rather than a crowd (NOTES §18): the
 * two economic wonders, the Afsluitdijk and the Oosterscheldekering, and one per province: its largest UNESCO
 * property by area, else its largest national park.
 */
function headliners(list) {
  const out = new Set(list.filter((x) => x.rule === "economic" || x.id === "works-afsluitdijk" || x.id === "works-oosterschelde").map((x) => x.id));
  const byProv = new Map();
  const area = (x) => (x.rule === "unesco" ? 1e6 + (x.metrics?.area_km2 || 0) : x.rule === "national_park" ? x.metrics?.hectares || 0 : -1);
  for (const x of list) {
    if (!x.province || area(x) < 0) continue;
    const cur = byProv.get(x.province);
    if (!cur || area(x) > area(cur)) byProv.set(x.province, x);
  }
  // ... unless one of the four above already stands within 25 km (Zeeland: the Oosterscheldekering, not the park)
  const fixed = list.filter((x) => out.has(x.id));
  for (const x of byProv.values()) if (!fixed.some((f) => Math.hypot(f.x - x.x, f.y - x.y) < 25)) out.add(x.id);
  return out;
}

export function createModel(w, resources = null) {
  const m = {
    w, version: 0, data: {},
    rail: [], stations: [], hubs: [], wonders: [], minor: [], parks: prepareParks(resources),
  };
  const okCell = (x) => x && Number.isInteger(x.cell) && x.cell >= 0 && x.cell < w.grid.size;
  m.setData = (name, data) => {
    m.data[name] = data || null;
    if (name === "infrastructure") {
      m.rail = prepareRail(data);
      m.stations = (data?.stations || []).filter((s) => Number.isFinite(s.x) && Number.isFinite(s.y));
      const ports = (data?.ports || []).filter(okCell).map((p) => ({
        kind: "port", data: p, cell: p.cell, minZ: p.rank <= 2 ? 0 : 1.25, prio: p.rank, icon: "h-port", label: portName(p),
      }));
      const airports = (data?.airports || []).filter(okCell).map((a) => ({
        kind: "airport", data: a, cell: a.cell, minZ: a.rank <= 1 ? 0 : a.rank <= 3 ? 1.25 : 1.6, prio: 10 + a.rank, icon: "h-airport", label: airportName(a),
      }));
      m.hubs = [...ports, ...airports].sort((a, b) => a.prio - b.prio);
    } else if (name === "wonders") {
      const list = (data?.wonders || []).filter(okCell);
      const head = headliners(list);
      m.wonders = list.map((x) => {
        const k = WONDER_KINDS[x.kind] || WONDER_KINDS.landmark;
        const icon = x.kind === "economic" ? (x.metrics?.passengers != null ? "h-airport" : "h-port") : k.icon;
        return { kind: "wonder", data: x, cell: x.cell, ...wonderRule(x, head.has(x.id)), headline: head.has(x.id), icon, tint: k.tint, star: true, label: wonderName(x) };
      }).sort((a, b) => a.prio - b.prio);
      m.minor = (data?.minor_sites || []).filter(okCell).map((x) => ({
        kind: "minor", data: x, cell: x.cell, minZ: 3, prio: 900 + (x.rank || 0), icon: WONDER_KINDS[x.kind]?.icon || "w-book",
        tint: WONDER_KINDS[x.kind]?.tint, star: false, label: wonderName(x),
      }));
    }
    m.version++;
  };
  return m;
}
