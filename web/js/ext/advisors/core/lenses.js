// Map colourings the advisors add beside the built-in lenses (lenses.json has no growth lens). Each is an ordinary
// lens object ({id, name, ramp, domain, scale, format, values: per cell}) that app.setLens() accepts; they are built
// once per data model and cached, so the lens dock's histogram cache stays valid.
import { fin, quantile } from "./util.js";

// Diverging: shrinking (vermilion) ← no change (parchment) → growing (verdigris), the atlas's washes.
const GROWTH_RAMP = ["#8d2f22", "#c9714f", "#e9b99a", "#ece2c8", "#a9c2a6", "#6f9a86", "#2f5a52"];

const cache = new WeakMap();
function memo(data, key, make) {
  let m = cache.get(data);
  if (!m) cache.set(data, (m = new Map()));
  if (!m.has(key)) m.set(key, make());
  return m.get(key);
}

const symDomain = (vals, q = 0.03) => {
  const s = vals.filter(fin).map(Math.abs).sort((a, b) => a - b);
  const d = s.length ? quantile(s, 1 - q) : 0.05;
  const r = Math.max(0.005, Math.round(d * 200) / 200); // to half a percent
  return [-r, r];
};

/** Population growth 2021–2026 per hex: by city (the 40 gemeenten; other hexes have no data) or by province. */
export function growthLens(data, by = "cities") {
  return memo(data, `growth-${by}`, () => {
    const { app } = data;
    const n = app.w.grid.size, owner = app.w.raw.owner;
    const values = new Array(n).fill(null);
    const yrs = (data.nat.growth_years || [2021, 2026]).join("–");
    let vals;
    if (by === "provinces") {
      const rows = data.levels.provinces.rows;
      for (let i = 0; i < n; i++) if (owner[i] >= 0) values[i] = rows[owner[i]]?.v.growth ?? null;
      vals = rows.map((r) => r.v.growth);
    } else {
      for (const r of data.levels.cities.rows) {
        if (!fin(r.v.growth)) continue;
        for (const c of r.ref.footprint || []) if (owner[c] >= 0) values[c] = r.v.growth;
      }
      vals = data.levels.cities.rows.map((r) => r.v.growth);
    }
    return {
      id: `adv-growth-${by}`, group: "people", name: by === "provinces" ? "Growth by province" : "Growth of the 40 cities",
      icon: "pop", emoji: "📈", unit: `population change ${yrs}`, format: "pct", scale: "linear",
      domain: symDomain(vals), ramp: GROWTH_RAMP, higher_is: "neutral", source: "cbs_kerncijfers",
      description: by === "provinces"
        ? `Population change ${yrs} by province (CBS 70072ned).`
        : `Population change ${yrs} of the 40 largest gemeenten (CBS 70072ned). Other gemeenten are not computed: blank. Amsterdam, Purmerend and Land van Cuijk changed borders, so they have no figure.`,
      values,
    };
  });
}
