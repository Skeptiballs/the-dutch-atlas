// The Almanac: what every number means and exactly where it comes from.
import { resolveTables } from "../terrain.js";
import { esc } from "../format.js";
import { icon, glyph, badge } from "./icon.js";
import { rampCss } from "./lenses.js";
import { RESOURCE_TINT } from "../render/map.js";

const CATEGORY = { energy: "Energy", mineral: "Minerals", heritage: "Heritage industry", agri: "Agriculture" };

export function initPedia(data) {
  const modal = document.getElementById("pedia");
  const card = modal.querySelector(".modal-card");
  const nav = document.getElementById("pedia-nav");
  const body = document.getElementById("pedia-body");
  const srcName = (id) => data.sources?.find((s) => s.id === id)?.title || id || "";
  let restoreFocus = null;

  const h2 = (ic, fb, text) => `<h2>${icon(ic, fb, { size: 24 })}<span>${esc(text)}</span></h2>`;

  const pages = {
    "About this map": () => {
      const g = data.world.grid || {};
      const land = (data.world.owner || []).filter((o) => o >= 0).length;
      const flat = g.radius ? (g.radius * Math.sqrt(3)).toFixed(1) : "4.6";
      return `
      ${h2("pedia", "📖", "About this map")}
      <p>This is the real Netherlands, drawn as a strategy-game map in the manner of a Golden Age atlas. Nothing is
      invented: every hexagon, city and number comes from public data, listed under <i>Sources</i>.</p>
      <h4>How it's built</h4>
      <p>The European Netherlands is laid out on the Dutch national grid (RD New) and cut into hexagons ${esc(flat)} km
      across${land ? `: ${land.toLocaleString("en-GB")} of them are Dutch land` : ""}. Real data decides what each hexagon is:
      land or water, the kind of water, its province and gemeente, its land cover and its height. Coasts, borders and
      rivers are drawn from the hexagons, as in a strategy game, so they are simplified on purpose.</p>
      <p><b>Cities</b> are the ${data.cities?.length || 40} largest gemeenten (municipalities) by inhabitants on 1 January
      ${esc(data.nation.year ?? 2026)}. Their figures cover the whole gemeente, villages included, not just the town.
      Three of them are rural gemeenten with no town of that name: Westland, Land van Cuijk and Hoeksche Waard.</p>
      <p>It is a game map, not a survey: a figure that CBS does not publish is left out, never estimated or shown as zero.</p>
      <h4>Controls</h4>
      <p>Drag, or the arrow keys or WASD, to pan · scroll, + and – or double-click to zoom · click a city for its City View
      or a province to open it · click a yield in the top bar for its leaderboards · <i>Advisors</i> for the council and the
      Explorer · / or Ctrl K to search · ? for all shortcuts · Esc to close.</p>
      <p>The address bar always holds a link to what you are looking at; use <i>Share</i> to copy it or to download a picture.</p>
      <p class="muted">Built on usaciv by Andrej Karpathy (MIT licence). Not affiliated with any game publisher.</p>`;
    },
    Yields: () => {
      const byId = new Map((data.cities || []).map((c) => [c.id, c]));
      const carried = (data.cities || []).filter((c) => c.gold_region?.carried_by && c.gold_region.carried_by !== c.id);
      return `
      ${h2("y-production", "⚙️", "Yields")}
      <p>A strategy game's five yields, mapped onto real Dutch measures. Four of them count <i>employee jobs where people
      work</i> (not where they live, and without the self-employed). <b>Gold is GDP</b>: what an area produces in a year.</p>
      <table>${data.nation.yields.map((y) => `<tr><td class="ic" style="color:${esc(y.color)}">${glyph(y, 26)}</td><td><b>${esc(y.label)}${y.key === "gold" ? " (GDP)" : ""}</b><br>${esc(y.description)}</td></tr>`).join("")}</table>
      <h4>Gold and regions</h4>
      <p>CBS publishes GDP for regions, not for gemeenten. A city shows the GDP of the smallest region around it, and
      when two of the 40 cities share a region, the larger one carries it.${carried.length ? " These cities share:" : ""}</p>
      ${carried.length ? `<table>${carried.map((c) => `<tr><td class="nm"><b>${esc(c.name)}</b></td><td>counted with ${esc(byId.get(c.gold_region.carried_by)?.name || c.gold_region.carried_by)}’s region (${esc(c.gold_region.name)})</td></tr>`).join("")}</table>` : ""}
      <h4>Figures on the city card</h4>
      <table>
        <tr><td class="nm"><b>Income per inhabitant</b></td><td>Average personal income per inhabitant (CBS key figures for districts and neighbourhoods).</td></tr>
        <tr><td class="nm"><b>Average home value</b></td><td>The average WOZ value of homes, the valuation used for property tax.</td></tr>
        <tr><td class="nm"><b>Aged 65 and over</b></td><td>Share of the inhabitants on 1 January.</td></tr>
        <tr><td class="nm"><b>Higher education</b></td><td>Share of people aged 15 to 75 whose highest education is hbo or university (wo).</td></tr>
        <tr><td class="nm"><b>Growth</b></td><td>Change in inhabitants since 2021. Left out where the gemeente's borders changed in between (a merger).</td></tr>
      </table>
      <p class="muted">Ranks (“#3 of 40”, “#3 of 12”) put the largest first. A city without a published figure is not ranked on it.</p>`;
    },
    Provinces: () => `
      ${h2("terrain", "🗺️", "Provinces")}
      <p>Click any land hexagon without a city to open its province. A province's numbers are its own totals from the same
      CBS tables as the cities, not the sum of its cities, so the countryside counts too. Ranks (“#3 of 12”) compare the
      12 provinces; 1 is the most.</p>
      <p><b>Land</b> on the province panel is the share of each land-cover class in the province (CBS Bodemgebruik 2022);
      the classes are explained under <i>Terrain</i>.</p>
      ${data.states?.length ? `<table><tr><th>Province</th><th class="num">Inhabitants</th><th class="num">Gemeenten</th><th class="num">Cities on the map</th></tr>
        ${data.states.map((s) => `<tr><td class="nm"><b>${esc(s.name)}</b></td><td class="num">${Number.isFinite(s.population) ? s.population.toLocaleString("en-GB") : ""}</td>
          <td class="num">${Number.isFinite(s.gemeenten) ? s.gemeenten : ""}</td><td class="num">${(s.cities || []).length}</td></tr>`).join("")}</table>`
        : `<p class="muted">This data build has no province figures yet.</p>`}`,
    Terrain: () => {
      const t = data.w?.tables || resolveTables(data.world.tables);
      const row = (x) => `<tr><td class="nm">${x.color ? `<span class="swatch" style="background:${esc(x.color)}"></span>` : ""}<b>${esc(x.name)}</b></td><td>${esc(x.rule || "")}</td></tr>`;
      return `
      ${h2("terrain", "🗺️", "Terrain")}
      <p>Every hexagon carries one land-cover class, a relief class and its mean height. Hover over a hexagon for its
      read-out: cover, height against NAP, gemeente and province, or the kind of water.</p>
      <h4>Land cover</h4>
      <table>${t.cover.filter((x) => x.id > 0).map(row).join("")}</table>
      <h4>Height and relief</h4>
      <p>Heights come from AHN, the laser-measured height model of the Netherlands, in metres against NAP (Normaal
      Amsterdams Peil, roughly mean sea level). About a quarter of the country lies below it: the read-out says “−4 m,
      below sea level”.</p>
      <table>${t.relief.map(row).join("")}</table>
      <h4>Water</h4>
      <table>${t.water.filter((x) => x.id > 0).map(row).join("")}</table>
      <h4>Beyond the borders</h4>
      <p class="muted">Belgium and Germany are drawn under a light fog: shown for context, not mapped in detail.</p>`;
    },
    Lenses: () => `
      ${h2("layers", "▤", "Lenses")}
      <p>Lenses recolour the map by one measure (${esc(data.lenses.vintage)}). Most are CBS or RIVM figures per gemeente,
      so every hex shows its gemeente's figure: a lens shows the pattern across the country, not the detail inside a town.
      Height, earthquakes and the land lenses are measured per hex. Colours span the 2nd to 98th percentile of the hexes;
      a hex without a figure is hatched, never coloured as a low value.</p>
      <p>The legend shows how many hexes fall at each value. Hover or drag on it to show only that range on the map.</p>
      ${(data.lenses.groups || [{ id: null, name: "" }]).map((g) => {
        const ls = data.lenses.lenses.filter((l) => !g.id || l.group === g.id);
        if (!ls.length) return "";
        return `${g.name ? `<h3 class="grp">${icon(`g-${g.id}`, "", { size: 16 })} ${esc(g.name)}</h3>` : ""}${ls.map((l) => `
          <div class="lens-entry"><div>
          <h4>${esc(l.name)}</h4><p>${esc(l.description)}<br>
          <i class="le-ramp" style="background:linear-gradient(90deg, ${l.ramp ? rampCss(l) : ""})"></i>
          <span class="muted">Scale: ${esc(l.scale)}, ${l.domain[0].toLocaleString()}–${l.domain[1].toLocaleString()} ${esc(l.unit)}${
            l.higher_is === "good" ? " · higher is better" : l.higher_is === "bad" ? " · higher is worse" : ""}${l.source ? " · " + esc(srcName(l.source)) : ""}</span></p></div></div>`).join("")}`;
      }).join("")}`,
    Resources: () => {
      const r = data.resources;
      if (!r?.types?.length) return `${h2("resources", "⛏️", "Resources")}<p class="muted">This data build has no resources layer.</p>`;
      const count = new Map();
      for (const it of r.items || []) count.set(it.type, (count.get(it.type) || 0) + 1);
      const cats = [...new Set(r.types.map((t) => t.category || "other"))];
      const n = r.notes || {};
      const infra = data.live?.().infrastructure;
      const fmt = (v) => (Number.isFinite(v) ? v.toLocaleString("en-GB") : "");
      return `
      ${h2("resources", "⛏️", "Resources")}
      <p>Resources mark where the Netherlands makes its energy and where its old industries stand, on the hexes where
      they are: the large power stations, the gas fields and the salt, the wind parks at sea and the wind hexes on land,
      and the historic windmills. Every type has a published threshold, so only meaningful sites show, and an unknown
      value is left out, never estimated. Press <b>R</b> or the <i>Resources</i> button to show or hide them.</p>
      <h4>On the map</h4>
      <p>Each site is a round badge on its hex: an ink glyph on paper with a wash of its colour. Zoomed out, every
      province shows its two headline energy or mineral sites; closer in, every hex shows its best site and, closer
      still, up to three with a small “+n” for the rest. The historic windmills join once the hexes are large. The
      Groningen gas field is drawn faded with a dashed rule: production ended by law on 19 April 2024. The wind parks
      at sea are drawn as parks, not badges: an engraved dotted outline for a park at work, a dashed one for a park
      still being built or planned, and a thinned pattern of turbines that fills in as you zoom. Gemini, beyond the top
      of the frame, has a note on the border; click it to fly there. Hover any badge for its name and value.</p>
      ${cats.map((c) => `<h4>${esc(CATEGORY[c] || c)}</h4><table class="res-table">
        <tr><th></th><th>Type</th><th>What counts</th><th class="num">Sites</th></tr>
        ${r.types.filter((t) => (t.category || "other") === c).map((t) => `<tr>
          <td class="ic">${badge(t.icon || `r-${t.id}`, RESOURCE_TINT[t.id], { size: 30 })}</td>
          <td class="nm"><b>${esc(t.name)}</b>${t.unit ? `<br><span class="muted">value: ${esc(t.unit)}</span>` : ""}</td>
          <td><b class="thr">${esc(t.threshold || "")}</b><br>${esc(t.description || "")}<br><span class="muted">Source: ${esc(srcName(t.source))}</span></td>
          <td class="num">${count.get(t.id) || 0}</td></tr>`).join("")}</table>`).join("")}
      <h4>What is left out</h4>
      <p>${n.power_plants?.closed_left_out?.length ? `Closed plants: ${esc(n.power_plants.closed_left_out.join(", "))}. ` : ""}Wikidata is a
      community register, so the power stations can be incomplete or out of date: there is no official Dutch register of plants.
      ${n.onshore_wind ? `Onshore wind: ${fmt(n.onshore_wind.hexes_with_turbines)} hexes hold ${fmt(n.onshore_wind.turbines_mapped)} turbines; the 50 MW threshold keeps ${fmt(count.get("wind_onshore"))} of them.` : ""}
      ${n.windmills ? `Windmills: ${fmt(n.windmills.mills_existing)} existing mills in ${fmt(n.windmills.hexes_with_mills)} hexes; four or more keeps ${fmt(count.get("windmill"))} hexes.` : ""}
      ${n.gas_fields ? `Gas fields: ${fmt(n.gas_fields.fields_over_threshold)} fields of 40 km² or more, thinned to ${fmt(n.gas_fields.icons)} badges so no two touch.` : ""}
      There are no military sites.</p>
      <p class="muted">The province panel adds up the megawatts of the mapped power stations and onshore wind hexes:
      mapped sites only, not a province's generating capacity. ${esc(r.summary?.note || "")}</p>
      ${infra?.rules ? `<h4>Railways, ports and airports</h4>
      <p><b>Railways.</b> ${esc(infra.rules.rail)} Main lines show from the overview, regional lines as you zoom in, freight lines faint and only close in.</p>
      <p><b>Stations.</b> ${esc(infra.rules.stations)} Zoomed out, only each city's busiest station shows.</p>
      <p><b>Ports.</b> ${esc(infra.rules.ports)}</p>
      <p><b>Airports.</b> ${esc(infra.rules.airports)}</p>` : ""}`;
    },
    Wonders: () => {
      const wd = data.live?.().wonders;
      if (!wd?.wonders?.length) return `${h2("w-heritage", "★", "Wonders")}<p class="muted">The wonders are still loading, or this data build has none.</p>`;
      const ruleText = (t) => String(t || "").split(/(?<=[.;])\s+/).filter((s) => !/`extra_cells`/.test(s)).join(" ")
        .replace(/`minor_sites`/g, "the minor sites").replace(/`([^`]+)`/g, "$1").replace(/;\s+(?=[A-Z])/g, ". ");
      const KIND = { heritage: ["w-heritage", "#d38c80"], nature: ["w-nature", "#8fae7a"], university: ["w-book", "#8fa9b8"],
        engineering: ["w-works", "#86a8a3"], economic: ["h-port", "#d9b45a"], landmark: ["w-mill", "#e0c46a"] };
      const TITLE = { unesco: "UNESCO World Heritage", national_park: "National parks", research_university: "Universities",
        delta_works: "The great water works", economic: "Port and airport", windmill: "Windmills" };
      return `
      ${h2("w-heritage", "★", "Wonders")}
      <p>Wonders are the country's landmarks, as in a strategy game, but none is picked by taste: each follows a published
      rule, quoted below. There are ${wd.wonders.length}. They are star medallions on their hexes: zoomed out you see the
      headliners (the port, the airport, the Afsluitdijk, the Oosterscheldekering and one per province), and the rest as you
      zoom in. Click one for its card: what it is, the rule it passed and the source.</p>
      ${(wd.rules || []).map((r) => {
        const list = wd.wonders.filter((x) => x.rule === r.id);
        const [ic, tint] = KIND[r.kind] || ["w-landmark", "#d9b45a"];
        return `<div class="wd-rule">${badge(ic, tint, { size: 30, star: true })}<div><h4>${esc(TITLE[r.id] || r.id)} <span class="muted">· ${list.length}</span></h4>
          <p>${esc(ruleText(r.text))}${r.curated ? " <i>Curated by this project.</i>" : ""}</p>
          <p class="muted">${list.map((x) => esc(x.name)).join(" · ")}</p></div></div>`;
      }).join("")}
      ${wd.minor_sites?.length ? `<p class="muted">The other ${wd.minor_sites.length} universities are minor sites: plain medallions, shown only close in.</p>` : ""}`;
    },
    "City View": () => `
      ${h2("l-developed", "▦", "City View")}
      <p>Click a city's banner, or <i>Open City View</i> on its card, for its city screen, as in a strategy game. The
      gemeente's hexes stay outlined in vermilion and the rest of the map steps back; Esc or the ✕ returns to the map.</p>
      <h4>What it shows</h4>
      <table>
        <tr><td class="nm"><b>Header</b></td><td>The city type (from its districts), inhabitants on 1 January 2026 and growth since 2021, Gold
          (its region's GDP, or the city whose region carries it) and its ranks among the 40.</td></tr>
        <tr><td class="nm"><b>Citizens</b></td><td>Rows of small engraved figures: employee jobs by sector (20 figures), and residents by age,
          by country of birth, by level of education and by household (10 each). Hover or tap a figure for its share
          against the nation. The standout is the one group most over-represented against the national share (at least
          1.5×); 14 of the 40 cities have none.</td></tr>
        <tr><td class="nm"><b>Districts</b></td><td>Real industry specialisation from CBS employee jobs: a district appears when the jobs in its
          industries are at least 1.25× the national share and number at least 1,000 (a harbour also needs a sea port, a
          campus may come from a university, an aerodrome from a national airport). Each plaque gives its rule on hover. On the
          map the plaques stand on the gemeente's own hexes, but their places are schematic.</td></tr>
        <tr><td class="nm"><b>Work</b></td><td>Employee jobs by sector with the national share as a tick, the job yields with their ranks, and
          income and home values against the middle of the 40.</td></tr>
        <tr><td class="nm"><b>Sites</b></td><td>The gemeente's wonders and mapped resource sites; click one to fly there.</td></tr>
        <tr><td class="nm"><b>Peers</b></td><td>The five cities nearest in inhabitants, side by side.</td></tr>
      </table>
      <p>Nothing is estimated. Where CBS withholds part of a row (Arnhem's and Alphen aan den Rijn's jobs by sector) the row has
      no figures and names what is withheld; a figure that is not published is left out, never shown as 0. There is no
      commuting row and no military.</p>`,
    Advisors: () => `
      ${h2("g-people", "👥", "Advisors and Explorer")}
      <p>The <i>Advisors</i> button in the top bar opens a council of ledgers docked beside the map (a tall sheet on a phone).
      Each is linked both ways with the map: hover a bar, a row or a point to see it on the map; hover the map to find it in
      the ledger; drag across a chart to select a group and outline it.</p>
      <table>
        <tr><td class="nm"><b>Economy</b><br><span class="muted">the Treasurer</span></td><td>Employee jobs by sector, Gold by province on the map,
          leaderboards, which cities specialise in which sector, and jobs against growth.</td></tr>
        <tr><td class="nm"><b>People</b><br><span class="muted">the Keeper of the Census</span></td><td>Growth of the cities and provinces, the country's
          mix by age, birthplace and household, density of the 342 gemeenten, and age against birthplace.</td></tr>
        <tr><td class="nm"><b>Housing &amp; Prosperity</b><br><span class="muted">the Steward of the Hearth</span></td><td>Income per inhabitant against the
          average WOZ value, the share on a low income, and owners against renters.</td></tr>
        <tr><td class="nm"><b>Energy &amp; Resources</b><br><span class="muted">the Master of the Mills</span></td><td>The mapped power stations and wind,
          gas fields and salt, the provinces' mapped megawatts, and the Groningen quakes. Mapped sites only: not the country's
          capacity.</td></tr>
        <tr><td class="nm"><b>Land</b><br><span class="muted">the Dike Reeve</span></td><td>Height against NAP hex by hex, land cover, the water,
          reclaimed land and each province's make-up.</td></tr>
        <tr><td class="nm"><b>Explorer</b><br><span class="muted">the Cartographer</span></td><td>Any figure of the 342 gemeenten, the 40 cities or the 12
          provinces as a sortable table and a scatter plot, with filters, and a lens where the column has one.</td></tr>
      </table>
      <p>Every figure is CBS's own for that area, or summed exactly from its gemeenten (a province's density, its share aged
      65 and over and its share born abroad). A gemeente's height and land cover in the Explorer are the means of its hexes
      on this map. Politics and religion are left out: there is no open data for them per gemeente.</p>`,
    Sources: () => `
      ${h2("pedia", "📖", "Sources")}
      ${data.sources.map((s) => `
        <h4>${esc(s.title)}</h4>
        <p>${esc(s.description)}<br>
        <span class="muted">${esc(s.publisher)} · ${esc(s.license)}${s.vintage ? " · " + esc(s.vintage) : ""} ·
        <a href="${esc(s.homepage)}" target="_blank" rel="noopener">homepage</a></span></p>
        <table>${(s.files || []).map((f) => `<tr><td><code>${esc(f.url)}</code></td><td class="muted" style="white-space:nowrap">${esc((f.retrieved || "").slice(0, 10))}<br>${((f.bytes || 0) / 1e6).toFixed(1)} MB</td></tr>`).join("")}</table>`).join("")}`,
  };

  // Lenses and resources are later phases: their pages show only once the data has them.
  if (!data.lenses?.lenses?.length) delete pages.Lenses;
  if (!data.resources?.types?.length) delete pages.Resources;
  pages.States = pages.Provinces; // older links open pedia.open("States"); hidden from the page list

  const show = (name) => {
    if (!pages[name]) name = "About this map";
    body.innerHTML = pages[name]();
    body.scrollTop = 0;
    nav.querySelectorAll("button").forEach((b) => {
      const on = b.dataset.page === name;
      b.classList.toggle("active", on);
      b.setAttribute("aria-current", on ? "page" : "false");
    });
  };
  nav.innerHTML = `<div class="hd">Almanac</div>` + Object.keys(pages).filter((p) => p !== "States").map((p) => `<button data-page="${esc(p)}">${esc(p)}</button>`).join("");
  nav.onclick = (e) => {
    const b = e.target.closest("button[data-page]");
    if (b) show(b.dataset.page);
  };
  const close = () => {
    if (modal.hidden) return;
    modal.hidden = true;
    if (restoreFocus && document.contains(restoreFocus)) restoreFocus.focus();
    restoreFocus = null;
  };
  modal.onclick = (e) => {
    if (e.target === modal || e.target.closest("[data-close]")) close();
  };
  // Keep Tab inside the dialog.
  modal.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const f = [...card.querySelectorAll("button, a[href], [tabindex]:not([tabindex='-1'])")].filter((x) => x.offsetParent);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  return {
    open(page = "About this map") {
      if (modal.hidden) restoreFocus = document.activeElement;
      show(page);
      modal.hidden = false;
      (nav.querySelector("button.active") || card.querySelector("[data-close]"))?.focus();
    },
    close,
    get isOpen() {
      return !modal.hidden;
    },
  };
}
