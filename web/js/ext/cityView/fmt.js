// Number formatting for the City View, on web/js/format.js (euros, a true minus sign, thousands with commas).
import { compact as baseCompact, euros, popShort as basePopShort, short } from "../../format.js";

const UNITS = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "k"]];

/** Rounds n up to the next unit when its compact form would print 1000 of the current one ("1.0M", not "1000k"). */
function rollover(n, fmt) {
  if (n == null || Number.isNaN(n)) return fmt(n);
  const s = fmt(n);
  const m = /^-?1000(?:\.0+)?([kMB])$/.exec(s);
  if (!m) return s;
  const i = UNITS.findIndex(([, u]) => u === m[1]);
  return fmt(Math.sign(n) * UNITS[i - 1][0]);
}

export const compact = (n) => rollover(n, baseCompact);
export const money = (n) => (n == null ? "–" : euros(n));
export const popShort = (n) => rollover(n, basePopShort);
export { short };
