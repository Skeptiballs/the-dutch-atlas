// How the lenses look on the atlas (docs/design/NOTES.md §1, §7, §17). lenses.json owns the values, domains, units,
// ramps and sources; this small map, keyed by lens id, only owns the short names on the lens bar, which lenses get a
// button, and the few ramps the frontend overrides for legibility on the paper. Unknown ids pass through untouched.

/** The lenses with their own button on the lens bar (in this order, when present); the rest live in the menu. */
export const HEADLINE = ["height", "income", "density", "degrees"];

/** Short names for the lens bar and the phone (NOTES §8). A lens without one uses its own name. */
export const SHORT = {
  density: "Density", aged65: "65+", born_abroad: "Born abroad",
  income: "Income", home_value: "Home value", low_income: "Low income", homeowners: "Homeowners",
  degrees: "Degrees",
  wellbeing: "Wellbeing", gp_distance: "To the GP", solar: "Solar",
  height: "Height", woods: "Woods", farmland: "Farmland", built_up: "Built-up",
  earthquakes: "Earthquakes",
};

/**
 * Frontend overrides, merged over the lens (`ramp`, and `stops` with one value per ramp colour). Only where a data ramp
 * needs it for legibility on the paper.
 */
export const STYLE = {
  // Height (NOTES §7, §17): the data's stops (−4, −2, 0, 20, 40, 60 m) put −1 m, the commonest polder depth, halfway
  // between blue and the pale NAP colour, so it read grey-green; and that pale colour (#dfe1c6) was so close to the
  // paper that Zeeland and the Frisian coast (0–2 m) looked blank. An extra stop at −1 m makes every hex below NAP
  // water blue at a glance, and the colour at exactly 0 m is a light straw; above it the data's ochres and browns.
  height: {
    ramp: ["#3f6f78", "#6d969a", "#9dbcb8", "#ddd5a0", "#d3b66e", "#b5874c", "#7a5232"],
    stops: [-4, -2, -1, 0, 20, 40, 60],
  },
};

/** Apply SHORT and STYLE to every lens of a lenses.json (in place; returns it). */
export function styleLenses(file) {
  for (const l of file?.lenses || []) {
    if (!l || typeof l !== "object") continue;
    if (!l.short) l.short = SHORT[l.id] || l.name;
    const s = STYLE[l.id];
    if (s) Object.assign(l, s);
  }
  return file;
}
