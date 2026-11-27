// City View "Citizens": the city's people as rows of small engraved figures (citizens.json, CBS).
//
//   citizensHtml(m, data) → HTML      the rows (placeholders for the figure canvases)
//   mountCitizens(host, m, data)       paints the figures and wires the hover / focus read-out
//
// Rows, groups, nouns and phrases all come from the file (work, age, origin, education, households). Each row: its
// figures (work 20, the others 10, largest-remainder rounded by the pipeline), a caption ("each figure is about 21,600
// jobs"), a read-out that a hovered or tapped figure fills ("1 in 4 jobs in Rotterdam is in business services, finance
// or IT; nationally 1 in 4"), a thin national bar and a legend. A row CBS publishes only in part (Arnhem's and Alphen
// aan den Rijn's work) draws no figures: its published groups are listed and the withheld ones named, never zeros.
import { esc, int, pct } from "../../format.js";
import { compact } from "./fmt.js";
import { CATEGORY_COLOR, figureCanvas, swatchOf } from "./figures.js";

/** "1 in 7", "3 in 10", "fewer than 1 in 1,000". */
export function oneIn(share) {
  if (share == null || !Number.isFinite(share)) return null;
  if (share <= 0) return { text: "none", plural: true };
  if (share < 0.001) return { text: "fewer than 1 in 1,000", plural: false };
  if (share >= 0.3) {
    const k = Math.round(share * 10);
    return k >= 10 ? { text: "nearly all", plural: true } : { text: `${k} in 10`, plural: k !== 1 };
  }
  return { text: `1 in ${int(Math.round(1 / share))}`, plural: false };
}

/** The name as the app shows it: citizens.json writes CBS's names ("'s-Gravenhage" for Den Haag). */
const shown = (m, text) => (m.city.official_name ? String(text).split(m.city.official_name).join(m.city.name) : String(text));

function sentence(g, share, natShare, cityName, noun) {
  const a = oneIn(share);
  if (!a) return "";
  const ph = g?.phrase || ["is in this group", "are in this group"];
  const nat = oneIn(natShare);
  const lead = a.text.charAt(0).toUpperCase() + a.text.slice(1);
  return `${lead} ${noun[1]} in ${cityName} ${a.plural ? ph[1] : ph[0]}${nat ? `; nationally ${nat.text}` : ""}.`;
}

const specMap = (city) => new Map((city?.specialists || []).map((s) => [`${s.row}|${s.key}`, s]));

/** The Citizens section body. data = citizens.json (undefined while loading, null when missing). */
export function citizensHtml(m, data) {
  const c = m.city;
  if (data === undefined) return `<p class="cv-note">Gathering the citizens…</p>`;
  if (!data || !data.cities) return `<p class="cv-note">The citizen rows are not available.</p>`;
  const row0 = data.cities[c.id];
  if (!row0) return `<p class="cv-note">CBS publishes no citizen figures for ${esc(c.name)}.</p>`;
  const nat = data.national || {};
  const groups = data.groups || {};
  const specs = specMap(row0);

  // Chips: the three headline shares, each beside the national one; a null chip is left out.
  const chip = (v, n, lbl, tip) => (v == null ? "" : `<div class="cv-cz-chip" title="${esc(tip)}"><b>${pct(v, 0)}</b><span>${esc(lbl)}</span>${
    n != null ? `<small>Netherlands ${pct(n, 0)}</small>` : ""}</div>`);
  const chips = [
    chip(row0.aged65, nat.aged65, "aged 65 and over", "Share of residents aged 65 or over, 1 January 2026 (CBS 70072ned)"),
    chip(row0.born_abroad, nat.born_abroad, "born abroad", "Share of residents born outside the Netherlands, 1 January 2026 (CBS 70072ned)"),
    chip(row0.higher_education, nat.higher_education, "hbo or university", "Share of people aged 15 to 75 with a hbo or university degree, 2024 (CBS 86232NED)"),
  ].join("");

  // The standout: the one group most over-represented against the nation (the file's rule), in a cartouche.
  const st = row0.standout;
  const stGroup = st ? (groups[st.row] || []).find((g) => g.key === st.key) : null;
  const great = st ? `<div class="cv-great" style="--fc:${esc(CATEGORY_COLOR[st.row]?.[st.key] || "#a8432a")}" title="${esc(data.rule?.text || "")}">
      <span class="cv-great-fig" data-great="${esc(st.row)}|${esc(st.key)}" aria-hidden="true"></span>
      <div><small>Standout citizens</small><b>${esc(stGroup?.label || st.label || st.key)}</b>
      <span>${esc(shown(m, st.text))}: ${st.ratio.toFixed(1)}× the national share.</span></div></div>` : "";

  const rows = (data.rows || []).map((rd) => {
    const row = row0[rd.id];
    const gs = groups[rd.id] || [];
    const keys = gs.map((g) => g.key);
    const head = `<div class="cv-cz-h"><b>${esc(rd.title)}</b><span>${esc(rd.sub)}</span></div>`;
    if (!row) return `<div class="cv-cz-row missing" data-row="${esc(rd.id)}">${head}<p class="cv-note">CBS publishes no ${esc(rd.title.toLowerCase())} row for ${esc(c.name)}.</p></div>`;
    const natRow = nat[rd.id];
    const n = rd.figures || 10;

    // Legend: every group with its share here (and nationally in the tooltip), ▲▼ for a specialist; a withheld group
    // says so; a group that rounds to no figure is still listed.
    const legend = gs.map((g) => {
      const sh = row.shares?.[g.key], ns = natRow?.shares?.[g.key];
      const sp = specs.get(`${rd.id}|${g.key}`);
      const chev = sp ? `<em class="${sp.ratio >= 1 ? "up" : "down"}" title="${sp.ratio.toFixed(1)}× the national share">${sp.ratio >= 1 ? "▲" : "▼"}</em>` : "";
      if (sh == null) return `<span class="cv-cz-k withheld" data-k="${esc(g.key)}" title="${esc(g.label)}: withheld by CBS"><i style="background:${esc(swatchOf(rd.id, g.key))}"></i>${esc(g.short || g.label)} <small>withheld</small></span>`;
      const figs = row.figures?.[g.key];
      return `<span class="cv-cz-k${row.figures && !figs ? " zero" : ""}" data-k="${esc(g.key)}" title="${esc(g.label)} (${esc(g.lines || "")}): ${pct(sh, 1)} here${ns != null ? `, ${pct(ns, 1)} nationally` : ""}${row.figures && !figs ? ". Rounds to no figure." : ""}"><i style="background:${esc(swatchOf(rd.id, g.key))}"></i>${esc(g.short || g.label)} <small>${pct(sh, sh < 0.001 ? 2 : sh < 0.01 ? 1 : 0)}</small>${chev}</span>`;
    }).join("");

    // The national mix as a thin bar, in the figures' order.
    const natBar = natRow?.shares ? `<div class="cv-cz-us" title="The Netherlands, same order"><span>NL</span><div>${keys.map((k) => {
      const s = natRow.shares[k] || 0;
      return s > 0 ? `<i style="flex:${s};background:${esc(swatchOf(rd.id, k))}" title="${esc(gs.find((g) => g.key === k)?.short || k)}: ${pct(s, 1)} nationally"></i>` : "";
    }).join("")}</div></div>` : "";

    if (!row.figures) {
      // Incomplete: no figures (they would have to invent the withheld part).
      const wh = (row.withheld || []).map((k) => gs.find((g) => g.key === k)?.label || k);
      return `<div class="cv-cz-row partial" data-row="${esc(rd.id)}">${head}
        <p class="cv-cz-wh">CBS withholds ${esc(wh.join(" and ").toLowerCase() || "part of this row")}, so this row has no figures. The published groups:</p>
        <div class="cv-cz-legend">${legend}</div>
        <p class="cv-note">${int(row.total)} ${esc(rd.noun[1])} in all.</p></div>`;
    }
    const cells = [];
    for (const k of keys) {
      const label = gs.find((g) => g.key === k)?.label || k;
      for (let j = 0; j < (row.figures[k] || 0); j++) {
        const sp = specs.get(`${rd.id}|${k}`);
        const mark = sp ? (sp.ratio >= 1 ? "up" : "down") : "";
        cells.push(`<span class="cv-fig${mark ? ` ${mark}` : ""}" tabindex="${j ? -1 : 0}" role="img" data-k="${esc(k)}" aria-label="${esc(label)}"></span>`);
      }
    }
    const cap = `Each figure is about ${compact(row.total / n)} ${rd.noun[1]} · ${int(row.total)} in all`;
    const aria = keys.filter((k) => row.figures[k]).map((k) => `${row.figures[k]} of ${n} ${gs.find((g) => g.key === k)?.short || k}`).join(", ");
    return `<div class="cv-cz-row" data-row="${esc(rd.id)}" style="--n:${n};--fw:${n > 10 ? 26 : 31}px">${head}
      <div class="cv-figs" role="group" aria-label="${esc(rd.title)}: ${esc(aria)}">${cells.join("")}</div>
      ${natBar}
      <div class="cv-cz-out" aria-live="polite" data-default="${esc(cap)}">${esc(cap)}</div>
      <div class="cv-cz-legend">${legend}</div>
    </div>`;
  }).join("");

  const sources = [...new Set((data.rows || []).map((r) => `${r.table} (${r.period})`))].join(", ");
  return `
    ${chips ? `<div class="cv-cz-top">${chips}</div>` : ""}
    ${great}
    <div class="cv-cz">${rows}</div>
    <p class="cv-note">CBS StatLine ${esc(sources)}. Work counts employee jobs where the work is done, not residents. Figures are
      rounded so each row adds up; hover or tap a figure for its share. ▲▼ = at least 1.5× or at most 0.67× the national share.</p>`;
}

/** Paint the figure canvases and wire the read-outs. */
export function mountCitizens(host, m, data) {
  if (!host || !data?.cities?.[m.city.id]) return;
  const row0 = data.cities[m.city.id];
  const nat = data.national || {};
  const groups = data.groups || {};
  const dpr = Math.min(3, Math.max(1, Math.round((devicePixelRatio || 1) * 2) / 2));
  const put = (el, rid, k, h) => {
    const src = figureCanvas(rid, k, h, dpr);
    const cv = document.createElement("canvas");
    cv.width = src.width;
    cv.height = src.height;
    cv.getContext("2d").drawImage(src, 0, 0);
    el.replaceChildren(cv);
  };
  host.querySelectorAll(".cv-cz-row[data-row] .cv-fig").forEach((el) => put(el, el.closest("[data-row]").dataset.row, el.dataset.k, 36));
  const g = host.querySelector("[data-great]");
  if (g) {
    const [rid, k] = g.dataset.great.split("|");
    put(g, rid, k, 42);
  }

  host.querySelectorAll(".cv-cz-row[data-row]").forEach((rowEl) => {
    const rid = rowEl.dataset.row;
    const rd = (data.rows || []).find((r) => r.id === rid);
    const row = row0[rid];
    const out = rowEl.querySelector(".cv-cz-out");
    if (!row || !out || !rd) return;
    const show = (k) => {
      rowEl.querySelectorAll("[data-k]").forEach((el) => el.classList.toggle("lit", el.dataset.k === k));
      rowEl.classList.toggle("focus", !!k);
      if (!k) {
        out.textContent = out.dataset.default;
        out.classList.remove("on");
        return;
      }
      const grp = (groups[rid] || []).find((x) => x.key === k);
      const sh = row.shares?.[k], ns = nat[rid]?.shares?.[k];
      out.innerHTML = `${esc(sentence(grp, sh, ns, m.city.name, rd.noun))}<small>${esc(grp?.label || k)}: ${sh != null ? pct(sh, 1) : "withheld"} here${
        ns != null ? ` · ${pct(ns, 1)} nationally` : ""}${row.counts?.[k] != null ? ` · ${int(row.counts[k])} ${esc(rd.noun[1])}` : ""}</small>`;
      out.classList.add("on");
    };
    let pinned = null;
    rowEl.addEventListener("pointerover", (e) => {
      const el = e.target.closest("[data-k]");
      if (el && rowEl.contains(el)) show(el.dataset.k);
    });
    rowEl.addEventListener("pointerleave", () => show(pinned));
    rowEl.addEventListener("focusin", (e) => {
      const el = e.target.closest("[data-k]");
      if (el) show(el.dataset.k);
    });
    rowEl.addEventListener("focusout", () => show(pinned));
    // A tap pins the group (phones have no hover); another tap lets go.
    rowEl.addEventListener("click", (e) => {
      const el = e.target.closest("[data-k]");
      if (!el) return;
      pinned = pinned === el.dataset.k ? null : el.dataset.k;
      show(pinned);
    });
  });
}
