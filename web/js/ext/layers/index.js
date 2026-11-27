// Map-art extension (The Dutch Atlas phase 4, NOTES §18): railways and stations, offshore wind parks, ports and airports,
// and the wonders, each a static layer drawn into the cached map (nothing animates), with a switch in the "Map" menu
// next to the Resources button. The wind parks follow the Resources button (they are resources.json items).
//
// Data: infrastructure.json and wonders.json (loaded eagerly by main.js right after the first frame; app.loadData
// returns the same promise) and the core resources.json. A missing file (null) leaves its layers off and their switches
// harmless. Defaults: everything on.
//
// Also: the wonder card on a click, the neatline notes for the parks beyond the frame (Gemini), and a camera that may
// pan as far as them.
import { createModel, WONDER_KINDS } from "./model.js";
import { makeLayers } from "./layers.js";
import { tips } from "./tips.js";
import { openWonderCard } from "../../ui/wonderCard.js";

const TOGGLES = [
  { id: "rail", label: "Railways", icon: "t-rail", def: true, title: "ProRail lines and stations: main lines first, regional and freight lines as you zoom in" },
  { id: "hubs", label: "Ports & airports", icon: "h-port", def: true, title: "The four sea ports and five airports CBS publishes" },
  { id: "wonders", label: "Wonders", icon: "w-heritage", def: true, title: "UNESCO heritage, national parks, the top universities, the great water works and more, each by a published rule" },
];

const COMPASS = ["east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east"];

// "56 km north of Schiermonnikoog": from the nearest Dutch land hex (its gemeente) to the park's nearest turbine or
// outline vertex, less half a hex, so it reads as from the coast.
function distanceNote(w, park) {
  const g = w.grid, own = w.raw.owner, pts = [...(park.item.turbine_pts || [])];
  for (const poly of park.polys) for (const r of poly.rings) pts.push(...r);
  let best = Infinity, bi = -1, bx = 0, by = 0;
  for (let i = 0; i < g.size; i++) {
    if (!(own[i] >= 0)) continue;
    const x = g.cx(i), y = g.cy(i);
    for (let k = 0; k < pts.length; k += 2) {
      const d = (pts[k] - x) ** 2 + (pts[k + 1] - y) ** 2;
      if (d < best) { best = d; bi = i; bx = pts[k]; by = pts[k + 1]; }
    }
  }
  if (bi < 0) return { text: "", land: null };
  const km = Math.max(1, Math.round(Math.sqrt(best) - g.R * 0.87));
  const ang = Math.atan2(by - g.cy(bi), bx - g.cx(bi));
  const dir = COMPASS[(Math.round(ang / (Math.PI / 4)) + 8) % 8];
  const gm = w.raw.counties?.[w.raw.county?.[bi]]?.name;
  return { text: gm ? `${km} km ${dir} of ${gm}` : `${km} km offshore`, land: [g.cx(bi), g.cy(bi)] };
}

export function install(app) {
  const model = createModel(app.w, app.data.resources);
  const on = Object.fromEntries(TOGGLES.map((t) => [t.id, t.def]));

  // The card, and the wonder's hex outlined in vermilion: with a property in several parts, every part's hex
  // (wonders.json extra_cells), so the Waterlinies and the Limes show their spread.
  const unmark = () => { if (app.state.highlight?.wonder) app.setHighlight(null); };
  const closeCard = () => { unmark(); app.clearSelection(); };
  const onWonder = (x, minor) => {
    app.clearSelection();
    app.setHighlight({ cells: new Set([x.cell, ...(Array.isArray(x.extra_cells) ? x.extra_cells : [])]), color: "#a8432a", wonder: x.id });
    openWonderCard(x, {
      kinds: WONDER_KINDS, minor, wonders: model.data.wonders, sources: app.data.sources, states: app.data.states, cities: app.data.cities,
      onClose: closeCard,
      onPedia: () => app.pedia.open("Wonders"),
      onCity: (c) => { unmark(); app.selectCity(c); },
    });
  };
  // a city or province opened from elsewhere replaces the card: its outline goes too
  app.on("select", (sel) => { if (sel) unmark(); });
  // a click elsewhere on the map takes the outline away; on water (where nothing else opens) it closes the card too
  app.on("mapclick", (ev) => {
    unmark();
    if (app.panels.element?.dataset.kind === "wonder" && ev.state == null && !ev.city) app.clearSelection();
    return false;
  });
  // Esc closes an open wonder card (there is no city or province selection behind it)
  app.on("escape", () => {
    if (app.panels.element?.dataset.kind !== "wonder") return false;
    closeCard();
    return true;
  });
  const layers = makeLayers(model, on, { tips, app, onWonder });
  for (const l of layers) app.registerStaticLayer(l);

  for (const t of TOGGLES) {
    app.ui.addMapToggle({
      id: t.id, label: t.label, icon: t.icon, title: t.title, default: t.def,
      get: () => on[t.id],
      set: (v) => {
        on[t.id] = !!v;
        app.requestDraw();
      },
    });
  }

  const apply = (name, data) => {
    model.setData(name, data);
    app.requestDraw();
  };
  for (const name of ["infrastructure", "wonders"]) {
    if (app.data[name] !== undefined) apply(name, app.data[name]);
    else app.loadData(name).then((d) => apply(name, d), (err) => console.warn(`map layers: ${name} failed to load`, err));
  }

  // Parks beyond the frame: a note on the neatline at the park's true longitude (Gemini, north) or latitude
  // (Borssele, west, on narrow screens), shown while the park lies just beyond the edge; a click flies there.
  // The camera may pan as far as them.
  const edge = { Gemini: "N", Borssele: "W" };
  const notes = model.parks.filter((p) => edge[p.name]).map((p) => {
    const d = distanceNote(app.w, p), cx = (p.bb[0] + p.bb[2]) / 2, cy = (p.bb[1] + p.bb[3]) / 2;
    return {
      id: p.name, dir: edge[p.name], bb: p.bb, name: p.name.toUpperCase(), rest: `  ${p.item.turbines} turbines, ${d.text}`,
      // fly there close enough to see the turbines, with the coast it is measured from still in view
      onClick() {
        const [lx, ly] = d.land || [cx, cy];
        app.flyTo(cx + (lx - cx) * 0.42, cy + (ly - cy) * 0.42, app.cam.fitScale * 3, 900);
      },
    };
  });
  if (notes.length && app.frame?.setNotes) app.frame.setNotes(notes);
  const ys = model.parks.map((p) => p.bb[1]), xs = model.parks.map((p) => p.bb[0]);
  if (ys.length) app.cam.bounds = { x0: Math.min(0, Math.min(...xs) - 10), y0: Math.min(0, Math.min(...ys) - 10), x1: app.cam.worldW, y1: app.cam.worldH };

  // For debugging: the model and switches.
  app.mapArt = { model, on, layers };
}
