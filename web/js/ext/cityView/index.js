// City View: a Civ-style city screen as an app mode ("city"), revived from usaciv for the 40 Dutch cities (NOTES §19).
//
//   * A click on a city (its banner or its hex) opens it, as in usaciv; the city card (from search, a province's list,
//     a peer chip) gets an "Open City View" button. Esc or the ✕ leaves it and flies back to the camera from before.
//   * URL: #city=<id>&view=city round-trips (the "view" hash key); Back leaves the view.
//   * Map: the gemeente's hexes keep the selection's vermilion outline, the rest steps back under a parchment veil,
//     and its real districts (districts.json) stand as plaques on its hexes at schematic positions (mapLayer.js).
//   * Screen: a right-hand dock (a bottom sheet on phones), see screen.js.
import { buildModel, placeDistricts } from "./model.js";
import { createMapLayer } from "./mapLayer.js";
import { render, goToSection } from "./screen.js";
import { icon } from "../../ui/icon.js";
import { esc } from "../../format.js";
import { setCityCue } from "../../ui/tooltip.js";

const MODE = "city";
const CSS_HREF = new URL("../../../css/cityview.css", import.meta.url).href;

// The stylesheet, injected once; resolves when it has loaded (or after a short timeout), so a City View opened from
// a link on page load never shows unstyled.
function injectCss() {
  if (document.getElementById("cityview-css")) return Promise.resolve();
  const l = document.createElement("link");
  l.id = "cityview-css";
  l.rel = "stylesheet";
  l.href = CSS_HREF;
  const done = new Promise((resolve) => {
    l.onload = l.onerror = () => resolve();
    setTimeout(resolve, 1500);
  });
  document.head.appendChild(l);
  return done;
}

export async function install(app) {
  await injectCss();
  const layer = createMapLayer(app);
  const cv = { city: null, model: null, dock: null, legend: null, highlight: null, pinned: -1, prevCam: null, fromPreview: false, restoreCam: true, exiting: false, resForced: false, section: null };
  const origCityPanel = app.panels.city;
  let lastCtx = null;

  // The hover cue under a city says what a click does now.
  setCityCue((city) => (app.mode !== MODE ? "Click for the City View" : city === cv.city ? "" : "Click to open its City View"));

  // --- the city card: keep it, add an "Open City View" button ---------------------------------------------------
  function addOpenButton(city) {
    const panel = app.panels.element;
    const head = panel?.querySelector(".cp-head");
    if (!head || head.querySelector(".cv-open") || panel.dataset.kind !== "city") return;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cv-open";
    b.innerHTML = `<span class="cv-open-ic" aria-hidden="true">${icon("l-developed", "▦", { size: 14 })}</span><span>Open City View</span><span class="cv-open-go" aria-hidden="true">›</span>`;
    b.title = `Open ${city.name} in the City View: its citizens, districts, work and peers`;
    b.onclick = () => openCityView(city);
    head.appendChild(b);
  }
  app.panels.city = (city, ctx) => {
    lastCtx = ctx;
    if (app.mode === MODE) {
      app.panels.close(); // the City View replaces the card while it is open
      show(city);
      return;
    }
    origCityPanel(city, ctx);
    addOpenButton(city);
  };

  // The card's callbacks, for when it was opened before this extension installed (a #city= link).
  const fallbackCtx = () => ({
    w: app.w, nation: app.data.nation, states: app.data.states, cities: app.data.cities, infra: app.data.infrastructure || null,
    onClose: () => app.clearSelection(),
    onPedia: () => app.pedia?.open?.("Yields"),
    onState: (idx) => app.selectState(idx, { fly: true }),
    onCity: (c) => app.selectCity(c, { fly: true }),
  });

  // opts.section (citizens, districts, work, sites, peers) scrolls the dock to that section.
  function openCityView(city, opts = {}) {
    if (!city) return;
    cv.section = opts.section || null;
    if (app.mode === MODE) app.selectCity(city, { fly: false });
    else app.setMode(MODE, { id: city.id });
  }

  // --- showing a city -------------------------------------------------------------------------------------------
  const dockWidth = () => {
    const w = innerWidth;
    return w >= 1500 ? 470 : w >= 1100 ? 440 : Math.max(340, Math.round(w * 0.42));
  };

  function show(city, { fit = true } = {}) {
    if (!city) return;
    const same = cv.city === city && cv.dock && !cv.dock.hidden && cv.model?.city === city;
    cv.city = city;
    // The same city again (a link's view key after the card): keep its model, which its districts were placed on.
    const m = same ? cv.model : buildModel(app, city);
    cv.model = m;
    layer.set(m);
    cv.pinned = -1;
    layer.focus(-1);

    cv.dock = app.ui.dock("right", { width: dockWidth(), label: `City View: ${city.name}` });
    if (!same) {
      render(cv.dock, m, {
        onClose: () => leave(true),
        onState: (idx) => { leave(false); app.selectState(idx, { fly: true }); },
        onPeer: (id) => openCityView(app.cityById.get(id)),
        onSite: (s) => flyToSite(s),
        onSiteHover: (s) => layer.focus(s ? s.item.cell ?? -1 : cv.pinned),
        onPedia: () => app.pedia?.open?.("City View"),
        loadData: (name) => app.loadData(name),
        onDistricts: (list) => {
          if (cv.model !== m) return;
          placeDistricts(m, list);
          app.requestDraw();
        },
      });
      installSwipe(cv.dock);
    }
    if (cv.section) {
      goToSection(cv.dock, cv.section);
      cv.section = null;
    }

    cv.highlight = { cells: new Set(m.footprint), dimOthers: true, color: "#a8432a" };
    app.setHighlight(cv.highlight);
    updateLegend(m);
    // After the caller's own camera move (selectCity(…, {fly: true}) flies to the city right after calling the
    // panel), so the gemeente's framing wins.
    if (fit) queueMicrotask(() => { if (cv.model === m) fitCity(m); });
    app.hash.update();
    app.requestDraw();
    if (!same) requestAnimationFrame(() => cv.dock?.querySelector(".cv-name")?.focus({ preventScroll: true }));
  }

  function fitCity(m) {
    const b = m.bbox;
    if (!b) return;
    const R = app.w.grid.R;
    const mobile = app.isMobile();
    // Room around the gemeente for its banner above and the plaques' names; never closer than a hex of ~34 px.
    const pad = R * 1.4;
    app.fitBounds(b.x0 - pad, b.y0 - pad, b.x1 + pad, b.y1 + pad, {
      padTop: mobile ? 60 : 84, padBottom: mobile ? 12 : 90, padLeft: mobile ? 12 : 60, padRight: mobile ? 12 : 40,
      maxScale: 34 / R, ms: 850,
    });
  }

  function flyToSite(s) {
    const it = s.item;
    const g = app.w.grid;
    const x = it.cell != null ? g.cx(it.cell) : it.x, y = it.cell != null ? g.cy(it.cell) : it.y;
    app.flyTo(x, y, Math.max(app.cam.scale, 30 / g.R), 700);
    cv.pinned = it.cell ?? -1;
    layer.focus(cv.pinned);
  }

  // --- the map key: a small cartouche at the bottom left ----------------------------------------------------------
  function updateLegend(m) {
    if (!cv.legend) {
      cv.legend = document.createElement("div");
      cv.legend.className = "panel cv-maplegend";
      cv.legend.setAttribute("role", "note");
      document.body.appendChild(cv.legend);
    }
    const n = m.footprint.length;
    cv.legend.setAttribute("aria-label", `${m.city.name} on the map`);
    cv.legend.innerHTML = `
      <div class="cv-ml-t"><i class="cv-ml-sw" aria-hidden="true"></i><b>${esc(m.city.name)}</b><span class="cv-ml-k">${n} hex${n === 1 ? "" : "es"} of the gemeente</span></div>
      <div class="cv-ml-r"><span class="cv-ml-hex" aria-hidden="true"></span>its districts: real specialisations, placed schematically</div>`;
  }

  // --- swipe the bottom sheet down to close (phones) ----------------------------------------------------------------
  function installSwipe(el) {
    if (el._cvSwipe) return;
    el._cvSwipe = true;
    let st = null;
    el.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" || !app.isMobile() || !el.classList.contains("cv-dock")) return;
      const fromHead = e.target.closest(".cv-grip, .cv-head");
      if ((!fromHead && el.scrollTop > 0) || e.target.closest("button, a, input, summary")) return;
      st = { y: e.clientY, id: e.pointerId, dy: 0, head: !!fromHead };
    });
    el.addEventListener("pointermove", (e) => {
      if (!st || e.pointerId !== st.id) return;
      st.dy = Math.max(0, e.clientY - st.y);
      if (st.dy > 6 && (st.head || el.scrollTop <= 0)) {
        el.classList.add("cv-dragging");
        el.style.transform = `translateY(${st.dy}px)`;
      }
    });
    const end = (e) => {
      if (!st || e.pointerId !== st.id) return;
      const dy = st.dy;
      st = null;
      el.classList.remove("cv-dragging");
      el.style.transform = "";
      if (dy > 80 && app.mode === MODE) leave(true);
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }

  // --- the mode ---------------------------------------------------------------------------------------------------
  function leave(restoreCam) {
    if (app.mode !== MODE) return;
    cv.restoreCam = restoreCam;
    app.setMode(null);
  }

  app.registerMode(MODE, {
    enter(p) {
      const city = (p?.id && app.cityById.get(String(p.id))) || app.state.selectedCity;
      if (!city) {
        queueMicrotask(() => app.mode === MODE && app.setMode(null));
        return;
      }
      cv.prevCam = { x: app.cam.x, y: app.cam.y, scale: app.cam.scale };
      cv.fromPreview = app.state.selectedCity === city && !!app.panels.element && !app.panels.element.hidden;
      cv.restoreCam = true;
      cv.city = null;
      document.body.classList.add("cv-on");
      if (app.w.resources && !app.state.showResources) {
        cv.resForced = true;
        app.setShowResources(true);
      }
      if (app.state.selectedCity !== city) app.selectCity(city, { fly: false }); // → app.panels.city → show()
      else {
        app.panels.close();
        show(city);
      }
    },
    exit() {
      cv.exiting = true;
      try {
        const city = cv.city;
        cv.city = null;
        cv.model = null;
        layer.set(null);
        layer.focus(-1);
        if (cv.dock) {
          cv.dock.classList.remove("cv-dock");
          cv.dock.onscroll = null;
          cv.dock.style.transform = "";
        }
        app.ui.undock("right");
        cv.dock = null;
        cv.legend?.remove();
        cv.legend = null;
        document.body.classList.remove("cv-on");
        if (app.state.highlight === cv.highlight) app.setHighlight(null);
        cv.highlight = null;
        if (cv.resForced) {
          cv.resForced = false;
          if (app.state.showResources) app.setShowResources(false);
        }
        if (cv.restoreCam && cv.prevCam) {
          const p = cv.prevCam;
          app.cam.flyTo(p.x, p.y, p.scale, 700);
          app.requestDraw();
        }
        cv.prevCam = null;
        // Back to where we came from: the card if it was open, else nothing selected.
        if (city && app.state.selectedCity === city) {
          if (cv.fromPreview) {
            origCityPanel(city, lastCtx || fallbackCtx());
            addOpenButton(city);
          } else app.clearSelection();
        }
      } finally {
        cv.exiting = false;
      }
    },
  });

  // The selection moved elsewhere (a province, nothing, Back in the browser): leave without flying back.
  app.on("select", (sel) => {
    if (app.mode !== MODE || cv.exiting) return;
    if (sel?.kind === "city") return; // app.panels.city already switched the view
    cv.restoreCam = false;
    app.setMode(null);
  });

  // Map clicks: a city opens (or switches) the City View; inside the gemeente clicks stay in it (a site lights its row);
  // a click outside closes it.
  app.on("mapclick", (e) => {
    if (app.mode && app.mode !== MODE) return false; // another mode (the advisors) owns the clicks
    if (app.mode !== MODE) {
      if (e.city) {
        openCityView(e.city);
        return true;
      }
      return false;
    }
    if (e.city) {
      if (e.city !== cv.city) openCityView(e.city);
      return true;
    }
    const m = cv.model;
    if (m && m.mask.has(e.cell)) {
      const list = [...m.wonders, ...m.sites];
      const k = list.findIndex((s) => s.item === e.item || s.item === e.resource);
      if (k >= 0) {
        cv.pinned = list[k].item.cell ?? -1;
        layer.focus(cv.pinned);
        const row = cv.dock?.querySelector(`[data-site="${k}"]`);
        row?.scrollIntoView({ block: "center", behavior: "smooth" });
        row?.classList.add("flash");
        setTimeout(() => row?.classList.remove("flash"), 1200);
      }
      return true;
    }
    // Outside the gemeente: the click only closes the City View (the camera stays where the user is looking).
    cv.restoreCam = false;
    app.setMode(null);
    return true;
  });

  // URL: #city=<id>&view=city
  app.hash.register("view", {
    get: () => (app.mode === MODE && cv.city ? "city" : null),
    set(v) {
      if (v === "city") {
        const city = app.state.selectedCity;
        if (!city) return;
        if (app.mode !== MODE) app.setMode(MODE, { id: city.id });
        else if (cv.city !== city) show(city);
      } else if (app.mode === MODE) {
        cv.restoreCam = false; // the URL's own camera ("at") wins
        app.setMode(null);
      }
    },
  });

  // A dock-width change on resize (desktop) keeps the dock proportionate.
  let rz = 0;
  addEventListener("resize", () => {
    clearTimeout(rz);
    rz = setTimeout(() => {
      if (app.mode === MODE && cv.dock && !app.isMobile()) app.ui.dock("right", { width: dockWidth(), label: `City View: ${cv.city?.name || ""}` });
    }, 150);
  });

  // If the card is already showing a city (a #city= link opened before we installed), add the button.
  if (app.state.selectedCity && app.panels.element && !app.panels.element.hidden && app.panels.element.dataset.kind === "city") {
    addOpenButton(app.state.selectedCity);
  }

  app.cityView = { open: openCityView, close: () => leave(true), get city() { return cv.city; }, get model() { return cv.model; }, layer };
}
