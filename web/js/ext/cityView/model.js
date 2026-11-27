// City View data model: everything the city screen and its map layer show for one of the 40 cities, derived from
// cities.json, nation.json, world.json, resources.json and wonders.json. Pure functions over app.data / app.w (no DOM).
// citizens.json and districts.json arrive later (lazy) and are read by citizens.js and districts.js.

/**
 * Everything the City View shows for one city (a gemeente). Its hexes are cities.json `footprint`; the plaques of its
 * districts stand on the footprint hexes nearest the city's own hex (schematic positions, see placeDistricts).
 */
export function buildModel(app, city) {
  const { w } = app;
  const { nation, cities, resources } = app.data;
  const grid = w.grid;
  const prov = Number.isInteger(city.province) ? city.province : city.cell != null ? w.raw.owner[city.cell] : -1;
  const stateRGB = w.stateColor[prov] || [201, 164, 92];

  const footprint = (Array.isArray(city.footprint) && city.footprint.length ? city.footprint : [city.cell])
    .filter((c) => c != null && c >= 0);
  const mask = new Set(footprint);

  // The gemeente's mapped resource sites (resources.json items whose `city` is this one), largest first per type.
  const typeById = new Map((resources?.types || []).map((t) => [t.id, t]));
  const typeRank = new Map((resources?.types || []).map((t, k) => [t.id, k]));
  const sites = [];
  (resources?.items || []).forEach((it, index) => {
    if (it.city === city.id) sites.push({ kind: "resource", item: it, index, type: typeById.get(it.type) || null });
  });
  sites.sort((a, b) => (typeRank.get(a.item.type) ?? 99) - (typeRank.get(b.item.type) ?? 99) || (b.item.value ?? 0) - (a.item.value ?? 0));
  // Its wonders (wonders.json, eager): the port, a UNESCO property, a university …
  const wonders = (app.data.wonders?.wonders || []).filter((x) => x.city === city.id).map((x) => ({ kind: "wonder", item: x }));
  const siteCells = new Map(); // cell -> [site]
  for (const s of [...wonders, ...sites]) {
    const c = s.item.cell;
    if (c == null || !mask.has(c)) continue;
    if (!siteCells.has(c)) siteCells.set(c, []);
    siteCells.get(c).push(s);
  }

  // District plaques go on footprint hexes near the city that hold no site and no other city; the city's banner
  // stands over the hexes just north of its own, so those come last.
  const cx = grid.cx(city.cell), cy = grid.cy(city.cell);
  const R = grid.R;
  const cost = (c) => {
    const dx = grid.cx(c) - cx, dy = grid.cy(c) - cy;
    return Math.hypot(dx, dy) + (dy < -0.5 * R && dy > -3.2 * R && Math.abs(dx) < 3 * R ? 3 * R : 0);
  };
  const free = footprint
    .filter((c) => c !== city.cell && !siteCells.has(c) && !w.cityByCell.has(c))
    .sort((a, b) => cost(a) - cost(b) || a - b);
  // A small gemeente under a big banner may have no clear hex left: then a plaque stands on the land just outside its
  // border (the hexes touching it that belong to no other of the 40 and hold no city), nearest the city first.
  const others = new Set();
  for (const c of cities) if (c !== city) for (const h of c.footprint || []) others.add(h);
  const ring = [];
  const seen = new Set(footprint);
  for (const c of footprint) {
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbour(c, d);
      if (j < 0 || seen.has(j)) continue;
      seen.add(j);
      if (w.raw.owner[j] >= 0 && !others.has(j) && !w.cityByCell.has(j)) ring.push(j);
    }
  }
  ring.sort((a, b) => cost(a) - cost(b) || a - b);

  // Bounding box of the footprint (km).
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of footprint) {
    const x = grid.cx(c), y = grid.cy(c);
    x0 = Math.min(x0, x - R); x1 = Math.max(x1, x + R);
    y0 = Math.min(y0, y - R); y1 = Math.max(y1, y + R);
  }

  const byId = app.cityById;
  const peers = (city.peers || []).map((id) => byId.get(id)).filter(Boolean);
  const gold = city.gold_region || null;
  const carrier = gold?.carried_by && gold.carried_by !== city.id ? byId.get(gold.carried_by) || null : null;
  return {
    city, cityList: cities, N: cities.length, nation, prov,
    province: prov >= 0 ? { index: prov, name: city.province_name || w.raw.states[prov]?.name || "" } : null,
    stateRGB, footprint, mask, sites, wonders, siteCells, free, ring, districts: [], placed: [], inCity: [],
    bbox: Number.isFinite(x0) ? { x0, y0, x1, y1 } : null,
    peers, gold, carrier,
    jobsRank: rankBy(cities, city, (c) => c.jobs_total),
  };
}

/** Rank (1 = highest) of `city` among `cities` by f(c); null when its value is null. Ties: the larger population first. */
export function rankBy(cities, city, f) {
  const v = f(city);
  if (!Number.isFinite(v)) return null;
  const list = cities.filter((c) => Number.isFinite(f(c))).sort((a, b) => f(b) - f(a) || b.population - a.population);
  return { rank: list.indexOf(city) + 1, of: list.length };
}

/** The middle value of f over the cities (for "the middle of the 40" ticks), or null. */
export function middleOf(cities, f) {
  const s = cities.map(f).filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const k = s.length >> 1;
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
}

/** How many cities have a non-null rank for this key (the "of N"). */
export function rankCount(cities, key) {
  let n = 0;
  for (const c of cities) if (c.ranks?.[key] != null) n++;
  return n;
}

/**
 * Put the city's districts on the map (schematic positions): the first ones on the free footprint hexes nearest the
 * city, the rest in a row inside the city's own hex. list = districts.js cityDistricts(). The map layer reads m.placed
 * and m.inCity on its next frame.
 */
export function placeDistricts(m, list) {
  m.districts = list || [];
  m.placed = [];
  m.inCity = [];
  m.districts.forEach((d, k) => {
    if (k < m.free.length) m.placed.push({ ...d, cell: m.free[k] });
    else m.inCity.push(d);
  });
}

/** A resource value with its unit, short ("2.4 GW", "56 turbines", "21 mills"). */
export function resourceValue(item, type, compact) {
  const v = item.value;
  if (!Number.isFinite(v)) return "";
  const u = type?.unit || "";
  if (u === "MW") return v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)} GW` : `${Math.round(v)} MW`;
  if (/km²/.test(u)) return `${compact(v)} km²`;
  if (/^kt/.test(u)) return `${compact(v)} kt`;
  return `${compact(v)} ${u}`.trim();
}
