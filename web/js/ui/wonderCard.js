// The wonder card (NOTES §18): name, kind, the selection rule it passed, what it is and where the record comes
// from, in the ink-and-paper card of the city card (ui/infoPanel.js showPanel). A minor site (a university outside
// the top five) gets the same card, marked as not a wonder.
import { esc, int } from "../format.js";
import { svgIcon } from "../icons.js";
import { showPanel } from "./infoPanel.js";

const fin = Number.isFinite;
const RANKED = {
  unesco: (n) => `of the ${n} UNESCO properties, by year of inscription`,
  national_park: (n) => `of the ${n} national parks, by area`,
  research_university: () => "of the 14 universities, by students enrolled",
};

// The published rule, made readable: field names of the data file are the pipeline's, not the reader's.
function ruleText(t) {
  return String(t || "")
    .split(/(?<=[.;])\s+/)
    .filter((s) => !/`extra_cells`/.test(s))
    .join(" ")
    .replace(/`minor_sites`/g, "the minor sites")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/;\s+(?=[A-Z])/g, ". ")
    .replace(/;\s*$/, ".");
}

/**
 * x: a wonders.json wonder or minor site. ctx: {kinds (WONDER_KINDS), wonders (the file), sources, states, cities,
 * onClose, onPedia, onCity(city)}
 */
export function openWonderCard(x, ctx) {
  const kind = ctx.kinds?.[x.kind] || { name: "Wonder", icon: "w-landmark", tint: "#d9b45a" };
  const minor = !!ctx.minor;
  const rule = ctx.wonders?.rules?.find((r) => r.id === x.rule);
  const src = (ctx.sources || []).find((s) => s.id === x.source);
  const prov = (ctx.states || []).find((s) => s.abbr === x.province);
  const city = x.city ? (ctx.cities || []).find((c) => c.id === x.city) : null;
  const mt = x.metrics || {};
  const peers = (ctx.wonders?.wonders || []).filter((y) => y.rule === x.rule).length;

  // the headline figure, in the place of the city card's inhabitants
  let head = null;
  if (x.kind === "heritage" && mt.year) head = ["Inscribed on the World Heritage List", String(mt.year)];
  else if (x.kind === "nature" && fin(mt.hectares)) head = ["Area", `${int(mt.hectares)} ha`];
  else if (x.kind === "university" && fin(mt.enrolment)) head = [`Students enrolled, 1 October ${mt.enrolment_year}`, int(mt.enrolment)];
  else if (fin(mt.tonnes_k)) head = [`Goods handled, ${mt.year}`, `${(mt.tonnes_k / 1000).toFixed(1)} million t`];
  else if (fin(mt.passengers)) head = [`Passengers, ${mt.year}`, `${(mt.passengers / 1e6).toFixed(1)} million`];
  else if (fin(mt.mills_in_hex)) head = ["Existing windmills in its hex", int(mt.mills_in_hex)];
  const headHtml = head ? `<div class="cp-pop"><span class="pl">${esc(head[0])}</span><b>${esc(head[1])}</b></div>` : "";

  const rankLine = fin(x.rank) && RANKED[x.rule] ? `No. ${x.rank} ${RANKED[x.rule](x.rule === "research_university" ? 14 : peers)}.` : "";
  const facts = [
    x.kind === "heritage" && fin(mt.parts) && mt.parts > 1 ? `In ${mt.parts} parts; the medallion stands on the largest.` : "",
    x.kind === "nature" && mt.designated ? `Designated ${esc(mt.designated)}.` : "",
    x.kind === "nature" && x.metrics && mt.designated === null ? "The dataset gives no designation date." : "",
  ].filter(Boolean);

  const where = [city ? `<button class="link" data-city="${esc(city.id)}">${esc(city.name)}</button>` : "", prov ? esc(prov.name) : ""]
    .filter(Boolean).join(" · ");
  const badge = `<span class="wc-badge${minor ? " minor" : ""}" style="--tint:${esc(kind.tint)}" aria-hidden="true">${svgIcon(kind.icon, { size: 22 })}</span>`;

  showPanel({
    kind: "wonder",
    kicker: minor ? `${esc(kind.name)} · a minor site, not a wonder` : `Wonder · ${esc(kind.name)}`,
    stripe: kind.tint,
    title: x.name,
    titleHtml: `${badge}<span>${esc(x.name)}</span>`,
    sub: where,
    headExtra: headHtml,
    sections: [
      { title: minor ? "Why it is on the map" : "Why it is a wonder", html: rule ? `<p class="wc-rule">${esc(ruleText(rule.text))}${rule.curated ? " <i>Curated by this project.</i>" : ""}</p>${rankLine ? `<p class="cp-caption">${esc(rankLine)}</p>` : ""}` : "" },
      { title: "About", html: `<p class="wc-desc">${esc(x.description || "")}</p>${facts.length ? `<p class="cp-caption">${facts.join(" ")}</p>` : ""}${x.url ? `<p><a class="wc-link" href="${esc(x.url)}" target="_blank" rel="noopener">The UNESCO page ›</a></p>` : ""}` },
    ],
    foot: `Source: ${esc(src?.title || x.source || "")}${src?.license ? ` (${esc(src.license)})` : ""}.`,
    onClose: ctx.onClose,
    onPedia: ctx.onPedia,
    wire(panel) {
      panel.querySelectorAll("[data-city]").forEach((b) => {
        const c = (ctx.cities || []).find((y) => y.id === b.dataset.city);
        if (c && ctx.onCity) b.onclick = () => ctx.onCity(c);
      });
    },
  });
}
