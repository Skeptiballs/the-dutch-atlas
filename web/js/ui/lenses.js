// Lens dock (NOTES §7, §17): the lens bar (Terrain + the headline lenses of ui/lensStyle.js + a "Lenses" menu with every
// lens by group), and a legend with a histogram of hex values whose ramp can be hovered or dragged to show only a band of
// values on the map. usaciv's dock, restyled in ink and paper; the brushing is unchanged.
import { compact, esc } from "../format.js";
import { lensScale, lensValueAt, lensColorAt, rampStops, lensTickStops } from "../world.js";
import { icon, glyph } from "./icon.js";
import { HEADLINE } from "./lensStyle.js";

export { glyph, lensValueAt };

const MINUS = "−";
const signed = (s) => s.replace(/^-/, MINUS);
// Whole numbers read as integers, but a real fractional value under 10 keeps 1–2 significant digits so a sparse
// cell (0.34 people/km²) never shows as "0".
const intish = (v) =>
  Number.isInteger(v) || Math.abs(v) >= 10 ? compact(v) : Math.abs(v) < 1 ? String(+v.toPrecision(1)) : v.toFixed(1);
// A unit after the number unless it is a long phrase (the legend prints it once instead) or names the currency.
const unitAfter = (lens) => (lens.unit && !/€|\$|%/.test(lens.unit) ? " " + lens.unit : "");

/** A lens value with its unit, for the tooltip and the panels: "€31.2k", "38%", "−2 m vs NAP", "no data". */
export function formatLensValue(lens, v) {
  if (v == null || !Number.isFinite(v)) return "no data";
  // a euro figure (format "eur", or a unit that starts with €: "€ per inhabitant per year") reads €31.2k
  if (lens.format === "eur" || (lens.format !== "pct" && /^\s*€/.test(lens.unit || ""))) return signed((v < 0 ? "-" : "") + "€" + compact(Math.abs(v)));
  switch (lens.format) {
    case "category": return lens.categories?.[Math.round(v)]?.name ?? "no data";
    case "usd": return "$" + compact(v);
    case "pct": return (v * 100).toFixed(Math.abs(v) < 0.1 ? 1 : 0) + "%";
    case "int": return signed(intish(v)) + (lens.unit?.startsWith("people") ? " /km²" : unitAfter(lens));
    case "minutes": return v.toFixed(0) + " min";
    case "years": return v.toFixed(1) + " yrs";
    case "km": return (v < 10 ? v.toFixed(1) : compact(v)) + " km";
    case "float": return signed(Math.abs(v) < 10 ? v.toFixed(1) : compact(v)) + unitAfter(lens);
  }
  if (lens.unit?.includes("$")) return "$" + compact(v);
  if (lens.unit?.includes("€")) return "€" + compact(v);
  return signed(Math.abs(v) < 10 ? v.toFixed(1) : compact(v)) + unitAfter(lens);
}

// A legend tick: the number alone (a long unit such as "adherents per 100 residents" is printed once on the legend's
// unit line instead, so five ticks never overprint), "0" rather than "≤ 0.0" when the scale starts at zero, and
// ≤ / ≥ on the ends because the ramp clamps values beyond its domain.
export function formatLensTick(lens, t, k = -1, last = 4) {
  const raw = lensValueAt(lens, t);
  const v = lens.format === "int" && Number.isFinite(raw) ? Math.round(raw) : raw; // a count never reads "4.5"
  const short = (lens.format === "int" || lens.format === "float") && lens.unit && lens.unit.length > 4
    && !(lens.format === "int" && lens.unit.startsWith("people")) && !/^\s*€/.test(lens.unit) ? { ...lens, unit: null } : lens;
  let s = formatLensValue(short, v);
  const zero = Number.isFinite(v) && Math.abs(v) < 1e-9;
  if (zero) s = s.replace(/^([€$]?)[−-]?0\.0+(?!\d)/, (_, d) => d + "0");
  if (k === 0 && !zero) s = "≤ " + s;
  else if (k === last) s = "≥ " + s;
  return s;
}

/** CSS gradient stops for a lens ramp: smooth, hard-edged blocks for a categorical lens, a hard edge where it splits. */
export function rampCss(l) {
  if (l.format === "category") return l.ramp.map((c, k, a) => `${esc(c)} ${(k / a.length) * 100}% ${((k + 1) / a.length) * 100}%`).join(",");
  return rampStops(l).map((s) => `${esc(s.c)} ${(s.at * 100).toFixed(2)}%`).join(",");
}

const TERRAIN = { id: null, icon: "terrain", emoji: "", name: "Terrain", short: "Terrain" };
const BINS = 40;
const HOVER_HALF = 0.08; // half-width of the hover band, in ramp units
const QUANT = 80; // band edges snap to 1/80 of the ramp so tiny mouse moves don't re-render the map
const shortName = (l) => l.short || l.name;

/**
 * opts: {lenses (lenses.json), sources (sources.json list), w (prepared world), onPick(lens|null), onBand(band|null)}
 */
export function initLensDock(opts) {
  const { lenses: lensFile, w } = opts;
  const lenses = lensFile?.lenses || [];
  const sources = opts.sources || [];
  const byId = new Map(lenses.map((l) => [l.id, l]));
  const quick = document.getElementById("lens-quick");
  const moreBtn = document.getElementById("btn-lenses");
  const picker = document.getElementById("lens-picker");
  const legend = document.getElementById("legend");
  let active = null;
  let band = null;
  // The headline lenses have their own buttons (ui/lensStyle.js); if some are missing from the data, the first other
  // lenses fill up to four.
  const headline = HEADLINE.filter((id) => byId.has(id));
  for (const l of lenses) if (headline.length < Math.min(4, HEADLINE.length) && !headline.includes(l.id)) headline.push(l.id);
  let restoreFocus = null;
  const histCache = new Map();

  // ---- lens bar + menu ------------------------------------------------------------------------------------------
  const isActive = (l) => (l.id ?? null) === (active?.id ?? null);
  const quickBtn = (l) =>
    `<button class="lens-btn ${isActive(l) ? "active" : ""}" data-id="${esc(l.id ?? "")}" aria-pressed="${isActive(l)}"
      title="${esc(l.id ? `${l.name} lens` : "Terrain: the atlas, no lens")}"><span>${esc(shortName(l))}</span></button>`;

  function renderQuick() {
    const row = [TERRAIN, ...headline.map((id) => byId.get(id)).filter(Boolean)];
    quick.innerHTML = row.map(quickBtn).join("");
    const inRow = !active || headline.includes(active.id);
    moreBtn.classList.toggle("active", !inRow);
    moreBtn.setAttribute("aria-pressed", String(!inRow));
    moreBtn.innerHTML = `<span>${inRow ? "Lenses" : esc(shortName(active))}</span><span class="caret" aria-hidden="true">▾</span>`;
    moreBtn.title = "All lenses (L cycles)";
    moreBtn.hidden = !lenses.length;
  }

  function renderPicker() {
    const groups = [...(lensFile?.groups || [])];
    const known = new Set(groups.map((g) => g.id));
    if (lenses.some((l) => !known.has(l.group))) groups.push({ id: "__other", name: "Other" });
    const row = (l) => `<button class="lp-tile ${isActive(l) ? "active" : ""}" data-id="${esc(l.id ?? "")}" aria-pressed="${isActive(l)}"
        title="${esc(l.description || l.name)}">
        <i class="lp-ramp" style="background:linear-gradient(90deg, ${rampCss(l)})" aria-hidden="true"></i><span class="lp-nm">${esc(l.name)}</span>
      </button>`;
    const sec = (g, items) => !items.length ? "" : `<section class="lp-group"><h4>${esc(g.name)}</h4>
        <div class="lp-tiles">${items.map(row).join("")}</div></section>`;
    picker.innerHTML = `<div class="lp-head"><span>Lenses</span>
      <button class="icon-btn lp-close" aria-label="Close the lens menu">${icon("close", "✕", { size: 11 })}</button></div>
      <div class="lp-body">
      ${groups.map((g) => sec(g, lenses.filter((l) => (g.id === "__other" ? !known.has(l.group) : l.group === g.id)))).join("")}
      </div>`;
  }

  function pick(id) {
    opts.onPick(id ? byId.get(id) || null : null);
  }

  quick.onclick = (e) => {
    const b = e.target.closest("button[data-id]");
    if (b) pick(b.dataset.id);
  };
  picker.onclick = (e) => {
    if (e.target.closest(".lp-close")) return closePicker();
    const b = e.target.closest("button[data-id]");
    if (!b) return;
    pick(b.dataset.id);
    closePicker();
  };
  moreBtn.onclick = () => (picker.hidden ? openPicker() : closePicker());
  document.addEventListener("pointerdown", (e) => {
    if (!picker.hidden && !picker.contains(e.target) && !moreBtn.contains(e.target)) closePicker(false);
  });
  picker.addEventListener("keydown", (e) => {
    const tiles = [...picker.querySelectorAll(".lp-tile")];
    const i = tiles.indexOf(document.activeElement);
    if (i < 0) return;
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (step) {
      e.preventDefault();
      tiles[(i + step + tiles.length) % tiles.length].focus();
    }
  });

  function openPicker() {
    renderPicker();
    restoreFocus = document.activeElement;
    picker.hidden = false;
    legend.classList.add("behind");
    moreBtn.setAttribute("aria-expanded", "true");
    (picker.querySelector(".lp-tile.active") || picker.querySelector(".lp-tile"))?.focus();
  }
  function closePicker(restore = true) {
    if (picker.hidden) return;
    picker.hidden = true;
    legend.classList.remove("behind");
    moreBtn.setAttribute("aria-expanded", "false");
    if (restore && restoreFocus && document.contains(restoreFocus)) restoreFocus.focus();
    else if (restore) moreBtn.focus();
  }

  // ---- legend ---------------------------------------------------------------------------------------------------
  function histogram(lens) {
    if (histCache.has(lens.id)) return histCache.get(lens.id);
    const counts = new Array(BINS).fill(0);
    const t = lensScale(lens);
    const owner = w.raw.owner;
    let n = 0, none = 0;
    for (let i = 0; i < owner.length; i++) {
      if (owner[i] < 0) continue;
      const v = lens.values?.[i];
      const tv = v == null || !Number.isFinite(v) ? NaN : t(v);
      if (!Number.isFinite(tv)) { none++; continue; }
      counts[Math.max(0, Math.min(BINS - 1, Math.floor(tv * BINS)))]++;
      n++;
    }
    const h = { counts, n, none, max: Math.max(1, ...counts) };
    histCache.set(lens.id, h);
    return h;
  }

  // "CBS 85984NED, 2024 · CC BY 4.0": the publisher's short name, the lens's table and period, the licence. The full
  // title is the tooltip; the Almanac has the rest.
  const shortPub = (p) => {
    if (!p) return "";
    const m = p.match(/\(([A-Z]{2,})\b/);
    if (m) return m[1];
    if (/^Centraal Bureau voor de Statistiek/.test(p)) return "CBS";
    return p.split(",")[0].trim();
  };
  function sourceLine(lens) {
    const src = sources.find((s) => s.id === lens.source);
    if (!src) return esc(lens.source || "");
    const pub = shortPub(src.publisher);
    const table = lens.table ? (pub && !String(lens.table).includes(pub) ? `${pub} ${lens.table}` : String(lens.table)) : pub || src.title;
    const period = lens.period && lens.period !== "current" && !String(table).includes(String(lens.period)) ? `, ${String(lens.period).replace(/-/g, "–")}` : "";
    return [table + period, src.license].filter(Boolean).map(esc).join(" · ");
  }
  const sourceTitle = (lens) => {
    const src = sources.find((s) => s.id === lens.source);
    return src ? [src.title, src.publisher].filter(Boolean).join(", ") : "";
  };

  // Categorical lenses (format "category"): values are indices into lens.categories, whose colours are the ramp
  // stops (domain [0, n-1], linear), so world.js colours them exactly. The legend is a row of swatches; clicking
  // one shows only that category (the same band mechanism as the histogram).
  const isCategorical = (l) => l?.format === "category" && Array.isArray(l.categories) && l.categories.length > 0;
  const catBand = (l, k) => {
    const n = l.categories.length;
    if (n < 2) return [-Infinity, Infinity];
    const h = 0.5 / (n - 1);
    return [k === 0 ? -Infinity : k / (n - 1) - h, k === n - 1 ? Infinity : k / (n - 1) + h];
  };
  const catCounts = (l) => {
    const key = `cat:${l.id}`;
    if (histCache.has(key)) return histCache.get(key);
    const counts = new Array(l.categories.length).fill(0);
    const owner = w.raw.owner;
    for (let i = 0; i < l.values.length; i++) {
      const v = l.values[i];
      if (v == null || owner[i] < 0) continue;
      const k = Math.round(v);
      if (k >= 0 && k < counts.length) counts[k]++;
    }
    histCache.set(key, counts);
    return counts;
  };
  const noteHtml = (l) => (l.note ? `<div class="lg-note">${esc(l.note)}</div>` : "");
  // Title, the unit in italic and which way is better; the description is the title's tooltip.
  const headHtml = (l) => {
    const hib = l.higher_is === "good" ? "higher is better" : l.higher_is === "bad" ? "higher is worse" : "";
    const sub = [l.format === "category" ? "" : l.unit, hib].filter(Boolean).map(esc).join(" · ");
    return `<div class="lg-head"><span class="title" title="${esc(l.description || "")}">${esc(l.name)}</span>
        <button class="icon-btn lg-more" aria-expanded="${legendExpanded}" aria-label="Show the full legend" title="Details">${legendExpanded ? "−" : "+"}</button>
        <button class="icon-btn lg-close" aria-label="Turn the lens off (back to terrain)" title="Back to terrain">${icon("close", "✕", { size: 10 })}</button></div>
      ${sub ? `<div class="lg-sub">${sub}</div>` : ""}`;
  };

  function renderCategoricalLegend(l) {
    const counts = catCounts(l);
    const sw = l.categories.map((c, k) => `<button type="button" class="lg-cat" data-k="${k}" aria-pressed="false"
        title="${esc(c.description || c.name)} (${counts[k]} hexes)"><i style="background:${esc(c.color || l.ramp[k] || "#888")}"></i><span>${esc(c.name)}</span></button>`).join("");
    legend.hidden = false;
    legend.innerHTML = `
      ${headHtml(l)}
      ${noteHtml(l)}
      <div class="lg-cats" role="group" aria-label="${esc(l.name)} categories: click one to show only it">${sw}</div>
      <div class="lg-meta"><span class="src" title="${esc(sourceTitle(l))}">${sourceLine(l)}</span></div>
      <div class="lg-hint" aria-live="polite">Click a category to show only it</div>`;
    legend.querySelector(".lg-close").onclick = () => opts.onPick(null);
    legend.classList.toggle("expanded", legendExpanded);
    legend.querySelector(".lg-more").onclick = () => {
      legendExpanded = !legendExpanded;
      renderLegend();
    };
    legend.querySelector(".lg-cats").onclick = (e) => {
      const b = e.target.closest(".lg-cat");
      if (!b) return;
      const nb = catBand(l, +b.dataset.k);
      setBand(same(nb, band) ? null : nb);
    };
  }

  function showCategoricalBand() {
    const l = active;
    const hint = legend.querySelector(".lg-hint");
    let picked = -1;
    legend.querySelectorAll(".lg-cat").forEach((b) => {
      const on = !!band && same(catBand(l, +b.dataset.k), band);
      if (on) picked = +b.dataset.k;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
    legend.querySelector(".lg-cats")?.classList.toggle("filtered", !!band);
    if (hint) {
      hint.textContent = picked >= 0 ? `Showing only ${l.categories[picked].name}` : "Click a category to show only it";
      hint.classList.toggle("on", picked >= 0);
    }
  }

  let legendExpanded = false;
  function renderLegend() {
    if (!active) {
      legend.hidden = true;
      legend.innerHTML = "";
      return;
    }
    const l = active;
    if (isCategorical(l)) return renderCategoricalLegend(l);
    // ticks under each colour stop of a lens with value stops (Height: −4, −2, −1, 0, 20, 40, 60 m), else five evenly
    const vs = lensTickStops(l);
    const at = vs ? vs.map((_, k) => k / (vs.length - 1)) : [0, 0.25, 0.5, 0.75, 1];
    const ticks = at
      .map((t, k) => `<span style="left:${t * 100}%;transform:translateX(-${t * 100}%)">${esc(formatLensTick(l, t, k, at.length - 1))}</span>`)
      .join("");
    const none = histogram(l).none;
    legend.hidden = false;
    legend.innerHTML = `
      ${headHtml(l)}
      ${noteHtml(l)}
      <div class="lg-scale" role="slider" tabindex="0" aria-label="Show only a range of ${esc(l.name)} values. Hover or drag; arrow keys move the range, Escape clears it."
        aria-valuemin="0" aria-valuemax="100" aria-valuenow="50">
        <canvas class="lg-hist" aria-hidden="true"></canvas>
        <div class="ramp" style="background:linear-gradient(90deg, ${rampCss(l)})"><div class="band-mark" hidden></div></div>
      </div>
      <div class="ticks">${ticks}</div>
      ${l.unit ? `<div class="lg-unit">${esc(l.unit)}</div>` : ""}
      ${none ? `<div class="lg-none" title="${none} of the Dutch hexes have no figure"><i aria-hidden="true"></i>no data</div>` : ""}
      <div class="lg-meta"><span class="src" title="${esc(sourceTitle(l))}">${sourceLine(l)}</span></div>
      <div class="lg-hint" aria-live="polite">Hover or drag the scale to show only that range</div>`;
    legend.querySelector(".lg-close").onclick = () => opts.onPick(null);
    legend.classList.toggle("expanded", legendExpanded);
    legend.querySelector(".lg-more").onclick = () => {
      // Beside a docked dashboard the legend is a compact strip; this expands it (and remembers it for the session).
      legendExpanded = !legendExpanded;
      renderLegend();
    };
    wireScale(legend.querySelector(".lg-scale"));
    drawHist();
  }

  function drawHist() {
    const cv = legend.querySelector(".lg-hist");
    if (!cv || !active) return;
    const dpr = window.devicePixelRatio || 1;
    const cssW = cv.clientWidth || 256, cssH = cv.clientHeight || 38;
    if (cv.width !== Math.round(cssW * dpr)) cv.width = Math.round(cssW * dpr);
    if (cv.height !== Math.round(cssH * dpr)) cv.height = Math.round(cssH * dpr);
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!active.ramp) return;
    ctx.clearRect(0, 0, cssW, cssH);
    const h = histogram(active);
    const bw = cssW / BINS;
    // bars in their ramp colour with an ink edge, like hand-coloured blocks; out of the band they fade to the paper
    for (let b = 0; b < BINS; b++) {
      const c = h.counts[b];
      if (!c) continue;
      const tc = (b + 0.5) / BINS;
      const hh = Math.max(1.5, Math.sqrt(c / h.max) * (cssH - 2));
      const inBand = !band || (tc >= band[0] && tc <= band[1]);
      const [r, g, bl] = lensColorAt(active, tc);
      const x = b * bw + 0.5, wb = Math.max(1, bw - 1);
      ctx.globalAlpha = inBand ? 1 : 0.25;
      ctx.fillStyle = `rgb(${r | 0},${g | 0},${bl | 0})`;
      ctx.fillRect(x, cssH - hh, wb, hh);
      ctx.strokeStyle = "rgba(59,43,28,.55)";
      ctx.lineWidth = 0.6;
      ctx.strokeRect(x + 0.3, cssH - hh + 0.3, wb - 0.6, hh - 0.3);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = "rgba(59,43,28,.7)";
    ctx.fillRect(0, cssH - 0.8, cssW, 0.8);
  }

  function showBand() {
    if (isCategorical(active)) return showCategoricalBand();
    const mark = legend.querySelector(".band-mark");
    const hint = legend.querySelector(".lg-hint");
    const scale = legend.querySelector(".lg-scale");
    if (!mark || !active) return;
    if (!band) {
      mark.hidden = true;
      hint.textContent = "Hover or drag the scale to show only that range";
      hint.classList.remove("on");
    } else {
      const a = Math.max(0, band[0]), b = Math.min(1, band[1]);
      mark.hidden = false;
      mark.style.left = a * 100 + "%";
      mark.style.width = Math.max(0.5, (b - a) * 100) + "%";
      const lo = band[0] <= 0 ? "≤ " + formatLensValue(active, lensValueAt(active, b)) : null;
      const hi = band[1] >= 1 ? "≥ " + formatLensValue(active, lensValueAt(active, a)) : null;
      const txt = band[0] <= 0 && band[1] >= 1 ? "all values"
        : lo || hi || `${formatLensValue(active, lensValueAt(active, a))} – ${formatLensValue(active, lensValueAt(active, b))}`;
      hint.textContent = `Showing only ${txt}`;
      hint.classList.add("on");
      scale.setAttribute("aria-valuenow", String(Math.round(((a + b) / 2) * 100)));
    }
    drawHist();
  }

  // Normalise a raw [t0, t1] into a quantised band that reaches past the ends of the ramp when it touches them
  // (so "the top" includes values above the domain).
  function normBand(t0, t1) {
    let a = Math.min(t0, t1), b = Math.max(t0, t1);
    a = Math.round(a * QUANT) / QUANT;
    b = Math.round(b * QUANT) / QUANT;
    if (b - a < 1 / QUANT) b = a + 1 / QUANT;
    return [a <= 0 ? -Infinity : a, b >= 1 ? Infinity : b];
  }
  const same = (p, q) => (p === q) || (p && q && p[0] === q[0] && p[1] === q[1]);
  function setBand(b) {
    if (same(b, band)) return;
    band = b;
    showBand();
    opts.onBand(b);
  }

  function wireScale(el) {
    let dragFrom = null;
    let center = 0.5;
    const tAt = (e) => {
      const r = el.getBoundingClientRect();
      return Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
    };
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      dragFrom = tAt(e);
      setBand(normBand(dragFrom - HOVER_HALF / 2, dragFrom + HOVER_HALF / 2));
    });
    el.addEventListener("pointermove", (e) => {
      const t = tAt(e);
      center = t;
      if (dragFrom != null) {
        if (Math.abs(t - dragFrom) > 0.01) setBand(normBand(dragFrom, t));
      } else if (e.pointerType === "mouse") {
        // Near either end the band runs off the ramp, so "the top" includes values above the domain.
        let a = t - HOVER_HALF, b = t + HOVER_HALF;
        if (b > 0.96) b = 1;
        if (a < 0.04) a = 0;
        setBand(normBand(a, b));
      }
    });
    const end = (e) => {
      if (dragFrom == null) return;
      const wasTap = Math.abs(tAt(e) - dragFrom) <= 0.01;
      dragFrom = null;
      // Touch: a tap with no drag clears the highlight; a drag keeps it until the next tap.
      if (e.pointerType !== "mouse" && wasTap) setBand(null);
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", () => (dragFrom = null));
    el.addEventListener("pointerleave", (e) => {
      if (e.pointerType === "mouse" && dragFrom == null) setBand(null);
    });
    el.addEventListener("keydown", (e) => {
      const step = { ArrowRight: 0.05, ArrowUp: 0.05, ArrowLeft: -0.05, ArrowDown: -0.05 }[e.key];
      if (step) {
        e.preventDefault();
        center = Math.max(0, Math.min(1, center + step));
        setBand(normBand(center - HOVER_HALF, center + HOVER_HALF));
      } else if (e.key === "Escape" && band) {
        e.stopPropagation();
        setBand(null);
      }
    });
    el.addEventListener("blur", () => band && dragFrom == null && setBand(null));
  }

  window.addEventListener("resize", () => drawHist());

  return {
    // Called by main whenever the lens changes (band is reset by main at the same time).
    render(lens, b = null) {
      active = lens;
      band = b;
      renderQuick();
      if (!picker.hidden) renderPicker();
      renderLegend();
      showBand();
    },
    // usaciv kept the three most recent lenses on the bar; here the bar holds fixed headline lenses (a lens from the
    // menu shows on the menu button instead), so there is nothing to remember. Kept for the extension API.
    remember() {},
    openPicker,
    closePicker,
    clearBand() { setBand(null); },
    get pickerOpen() { return !picker.hidden; },
    get band() { return band; },
  };
}
