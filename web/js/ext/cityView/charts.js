// Small HTML charts for the city screen, in ink and paper (no libraries). All return HTML strings.

/**
 * A comparison meter: the city's value as a hatched bar on a 0..max scale, with an ink tick at a reference (the middle
 * of the 40 cities, or the national value). better: "high" | "low" | null tints the bar against the reference.
 */
export function meter(v, ref, max, better = null, refTitle = "") {
  if (v == null || !(max > 0)) return "";
  const f = Math.max(0, Math.min(1, v / max));
  const u = ref != null ? Math.max(0, Math.min(1, ref / max)) : null;
  let cls = "";
  if (better && ref != null && Math.abs(v / ref - 1) >= 0.03) cls = (better === "high" ? v > ref : v < ref) ? "good" : "bad";
  return `<div class="cv-meter ${cls}"><i style="width:${(f * 100).toFixed(1)}%"></i>${
    u != null ? `<b class="ref" style="left:${(u * 100).toFixed(1)}%" title="${refTitle}"></b>` : ""}</div>`;
}

/** A thin horizontal bar (0..1) in a colour; optional tick (0..1) for a reference such as the national share. */
export function bar(frac, color, tick = null, tickTitle = "The Netherlands") {
  const f = Math.max(0, Math.min(1, frac || 0));
  return `<div class="cv-bar"><i style="width:${(f * 100).toFixed(1)}%;background:${color}"></i>${
    tick != null ? `<b style="left:${(Math.max(0, Math.min(1, tick)) * 100).toFixed(1)}%" title="${tickTitle}"></b>` : ""}</div>`;
}
