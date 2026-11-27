// Shared building blocks for the city card and the province panel (both render into #city-panel), in the atlas
// dress of the prototype's card (docs/design/NOTES.md §16). A figure that is not published (null) is left out:
// never a zero, never a dash.
import { esc, int, yieldValue } from "../format.js";
import { icon, glyph } from "./icon.js";

// Industry glyph fallbacks (kept for the yield report's breakdown rows).
export const DISTRICT_ICON = {
  agriculture: "🌾", mining: "⛏️", construction: "🏗️", manufacturing: "🏭", wholesale: "📦", retail: "🛍️",
  transportation: "🚢", utilities: "⚡", information: "📡", finance: "🏦", real_estate: "🏘️", professional: "🔬",
  management: "🏢", admin: "🗂️", education: "🎓", health: "🏥", arts: "🎭", accommodation: "🍽️", other: "🔧",
  public_admin: "🏛️",
};

const panelEl = () => document.getElementById("city-panel");
const fin = Number.isFinite;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-01-01" → "1 January 2026" (anything else is returned as is). */
export function longDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  return m ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : String(iso || "");
}

/**
 * Yield tiles for the yields that have a value: glyph, figure, label and (with `ranks`) "#3 of 40".
 * opts: {ranks, of, extra: {key: html}} — `extra` stands in a tile for a yield without a figure (e.g. Gold that a
 * bigger city carries).
 */
export function yieldTiles(nation, yields, { ranks = null, of = 0, extra = {} } = {}) {
  const tiles = (nation.yields || []).map((y) => {
    const v = yields?.[y.key];
    const r = ranks?.[y.key];
    const tip = `${y.label}${y.key === "gold" ? " (GDP)" : ""}: ${y.description || ""}`;
    if (!fin(v)) {
      if (!extra[y.key]) return "";
      return `<div class="yield-tile note" title="${esc(tip)}"><div class="ico" style="color:${esc(y.color)}">${glyph(y, 20)}</div>
        <div class="val-note">${extra[y.key]}</div><div class="lbl">${esc(y.label)}</div></div>`;
    }
    return `<div class="yield-tile" title="${esc(tip)}">
      <div class="ico" style="color:${esc(y.color)}">${glyph(y, 20)}</div>
      <div class="val">${yieldValue(y, v)}</div>
      <div class="lbl">${esc(y.label)}</div>
      ${fin(r) ? `<div class="rank" title="Rank among the ${of} (1 = most)">#${r} of ${of}</div>` : ""}</div>`;
  }).join("");
  return tiles ? `<div class="yield-grid">${tiles}</div>` : "";
}

/** One figure row; empty when the value is missing. */
export function figRow(label, v, fmt, note = "") {
  if (v == null || (typeof v === "number" && !fin(v))) return "";
  return `<div class="fig-row"><span class="fl">${esc(label)}</span><span class="fv">${fmt(v)}${note ? `<span class="fn">${note}</span>` : ""}</span></div>`;
}

/** The big inhabitants line: "Inhabitants, 1 January 2026 ··· 378,121". */
export const popLine = (o, date) =>
  fin(o.population) ? `<div class="cp-pop"><span class="pl">Inhabitants${date ? `, ${esc(longDate(date))}` : ""}</span><b>${int(o.population)}</b></div>` : "";

/**
 * Fill and show the panel.
 * spec: {kind: "city"|"state", kicker, stripe, title, titleHtml, sub, headExtra, sections: [{title, html}], foot,
 *        onClose, onPedia, wire(panel)}
 */
export function showPanel(spec) {
  const panel = panelEl();
  panel.dataset.kind = spec.kind;
  panel.setAttribute("aria-label", `${{ state: "Province", wonder: "Wonder" }[spec.kind] || "City"}: ${spec.title}`);
  panel.innerHTML = `
    <div class="sheet-grip" aria-hidden="true"></div>
    <div class="cp-head">
      <div class="stripe" style="background:${spec.stripe}"></div>
      <button class="icon-btn cp-close" aria-label="Close panel (Esc)" title="Close (Esc)">${icon("close", "✕", { size: 13 })}</button>
      <div class="cp-kind">${spec.kicker ?? (spec.kind === "state" ? "Province" : "City")}</div>
      <h2 class="cp-name">${spec.titleHtml ?? esc(spec.title)}</h2>
      ${spec.sub ? `<div class="cp-full">${spec.sub}</div>` : ""}
    </div>
    ${spec.headExtra ? `<div class="cp-headx">${spec.headExtra}</div>` : ""}
    ${spec.sections.filter((s) => s && s.html).map((s) => `<section class="cp-section"><h3>${s.title}</h3>${s.html}</section>`).join("")}
    <div class="cp-foot">${spec.foot || ""} <a href="#" data-pedia>Almanac ›</a></div>`;
  panel.hidden = false;
  panel.scrollTop = 0;
  panel.classList.remove("dragging-sheet");
  panel.style.transform = "";
  document.body.classList.add("panel-open");
  panel.querySelector(".cp-close").onclick = spec.onClose;
  panel.querySelector("[data-pedia]").onclick = (e) => {
    e.preventDefault();
    spec.onPedia?.();
  };
  spec.wire?.(panel);
}

export function hidePanel() {
  const panel = panelEl();
  panel.hidden = true;
  panel.innerHTML = "";
  delete panel.dataset.kind;
  document.body.classList.remove("panel-open");
}

// Bottom-sheet swipe-down to close (mobile). Installed once.
export function installSheetSwipe(onClose) {
  const panel = panelEl();
  let start = null;
  panel.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" || !matchMedia("(max-width: 700px)").matches) return;
    // Only from the grip/head, or anywhere while the sheet is scrolled to the top.
    const fromHead = e.target.closest(".sheet-grip, .cp-head");
    if (!fromHead && panel.scrollTop > 0) return;
    if (e.target.closest("button, a, input")) return;
    start = { y: e.clientY, id: e.pointerId, dy: 0, head: !!fromHead };
  });
  panel.addEventListener("pointermove", (e) => {
    if (!start || e.pointerId !== start.id) return;
    start.dy = Math.max(0, e.clientY - start.y);
    if (start.dy > 6 && (start.head || panel.scrollTop <= 0)) {
      panel.classList.add("dragging-sheet");
      panel.style.transform = `translateY(${start.dy}px)`;
    }
  });
  const end = (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dy = start.dy;
    start = null;
    panel.classList.remove("dragging-sheet");
    panel.style.transform = "";
    if (dy > 80) onClose();
  };
  panel.addEventListener("pointerup", end);
  panel.addEventListener("pointercancel", end);
}
