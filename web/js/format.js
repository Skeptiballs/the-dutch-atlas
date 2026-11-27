// Number formatting for the English UI with Dutch data: euros, thousands with commas, a true minus sign.
const MINUS = "−";
const sign = (n) => (n < 0 ? MINUS : "");

export function compact(n) {
  if (n == null || Number.isNaN(n)) return "–";
  const a = Math.abs(n);
  if (a >= 1e12) return (n / 1e12).toFixed(a >= 1e13 ? 1 : 2) + "T";
  if (a >= 1e9) return (n / 1e9).toFixed(a >= 1e11 ? 0 : 1) + "B";
  if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e8 ? 0 : 1) + "M";
  if (a >= 1e3) return (n / 1e3).toFixed(a >= 1e5 ? 0 : 1).replace(/\.0$/, "") + "k";
  return String(Math.round(n));
}

/** Euros, short: €840m, €8.4bn, €123bn, €1,122bn. */
export function euros(n) {
  if (n == null || !Number.isFinite(n)) return "–";
  const a = Math.abs(n);
  if (a >= 1e10) return `${sign(n)}€${Math.round(a / 1e9).toLocaleString("en-GB")}bn`;
  if (a >= 1e9) return `${sign(n)}€${(a / 1e9).toFixed(1)}bn`;
  if (a >= 1e6) return `${sign(n)}€${Math.round(a / 1e6).toLocaleString("en-GB")}m`;
  return `${sign(n)}€${Math.round(a).toLocaleString("en-GB")}`;
}

export const money = euros;
export const dollars = (n) => (n == null ? "–" : `${sign(n)}€${Math.round(Math.abs(n)).toLocaleString("en-GB")}`);
export const eur = dollars; // €38,500
export const int = (n) => (n == null ? "–" : `${sign(n)}${Math.round(Math.abs(n)).toLocaleString("en-GB")}`);
export const pct = (x, d = 1) => (x == null ? "–" : `${sign(x)}${Math.abs(x * 100).toFixed(d)}%`);
export const signedPct = (x, d = 1) => (x == null || !Number.isFinite(x) ? "–" : `${x >= 0 ? "+" : MINUS}${Math.abs(x * 100).toFixed(d)}%`);

/** A count, short and lower-case: 312, 7.2k, 37.5k, 161k, 1.31M. */
export function short(n) {
  if (n == null || !Number.isFinite(n)) return "–";
  const a = Math.abs(n);
  if (a >= 1e6) return `${sign(n)}${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M`;
  if (a >= 1e5) return `${sign(n)}${Math.round(a / 1e3)}k`;
  if (a >= 1e3) return `${sign(n)}${(a / 1e3).toFixed(1).replace(/\.0$/, "")}k`;
  return `${sign(n)}${Math.round(a)}`;
}

/** A yield value: euros for Gold (unit "eur"), a short count for the job-based yields. */
export function yieldValue(y, v) {
  return y.unit === "eur" || y.unit === "usd" ? euros(v) : short(v);
}
export const yieldShort = yieldValue;

/** Population for a badge: 942k, 1.02M. */
export function popK(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(2) + "M";
  return Math.round(n / 1e3) + "k";
}
export const popShort = (n) => (n >= 1e7 ? Math.round(n / 1e6) + "M" : n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : Math.round(n / 1e3) + "k");

/** Height against NAP for the tile read-out: "−4 m, below sea level", "12 m above sea level". */
export function nap(m) {
  if (!Number.isFinite(m)) return "";
  const v = Math.round(m);
  if (v < 0) return `${MINUS}${-v} m, below sea level`;
  if (v === 0) return "about sea level";
  return `${v} m above sea level`;
}

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
