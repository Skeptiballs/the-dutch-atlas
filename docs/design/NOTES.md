# Kaart der Nederlanden: design notes for the build

Prototype: `index.html` (one self-contained file, about 370 KB with data inline; Google Fonts only; Canvas 2D, no libraries).
Screenshots: `shot-overview.png`, `shot-wind.png`, `shot-rail.png`, `shot-delta.png`, `shot-lens.png`,
`shot-city-card.png`, `shot-mobile.png`.

Review parameters: `?lens=height|income|pop|age`, `?city=Utrecht`, `?v=zoom,lon,lat` (zoom relative to the fit),
`?motion=open`, `?legend=open`, `?rail=0` (railways off), `?debug=1` (timings in the console), `?perf=1` (motion
cost probe in the console), `?shot=1&vw=1440&vh=900` (fixed-size page for headless screenshots, without the inset fade).

## 1. Palette

| Role | Value |
|---|---|
| Paper (map) | `#efe3c3`, with fibre tile and low-frequency stains that move with the map |
| Paper (panels) | `#f4ead0` at 97% |
| Iron-gall ink (all line work) | `#3b2b1c` |
| Text ink / muted ink | `#2d2014` / `#6b5638` |
| Vermilion (seal, selection, Gold, stamps) | `#a8432a`, deep `#8d2f22`, seal cream `#f6ecd2` |
| Sea tint over paper | `rgba(96,140,138,.12)`; coastal colour band `rgba(86,132,128,.08–.09)` 12 and 30 px wide |
| River water / dike core | `#cbd7cc` / `#f1e6c8` |
| Province washes (no two neighbours share a hue) | madder `#d38c80` `#cf9a83` `#d48b85` `#d4917c`; ochre `#d9b45a` `#e0c46a` `#dcbc5e` `#e3cc80`; verdigris `#8fae7a` `#9cb98a` `#93b07f` |
| Terrain tints (under the engraving) | woods `rgba(105,140,85,.2)`, heath `rgba(150,110,140,.16)`, dunes `rgba(214,180,100,.3)`, town `rgba(178,74,54,.3)` |
| Lens: Income | `#f1e4a8 #e5bc63 #d98a48 #b8503c #7a2a2c` |
| Lens: Density | `#f0e3c8 #dcbcc0 #bb8ba5 #8d5b84 #4f2f57` |
| Lens: Height (diverging at NAP) | `#3f6f78 #86a8a3 #dfe1c6 #d6bf7a #b5874c #7a5232` |
| Lens: Aged 65+ | `#eef0cf #c9d59f #97b27c #618b5e #2f5a40` |

Province wash recipe: fill at 19%, a 14 px inner band at 30% and a 3.5 px edge at 50%. The pigment pools at the
border, as in hand-coloured copperplate.

## 2. Type

Three faces: **IM Fell English SC** (place names, titles, buttons), **IM Fell English italic** (water, rivers,
notes, captions), **EB Garamond** (all figures and body text, lining tabular numerals). The facsimile face carries the
atlas character; the book face keeps numbers crisp at 12–15 px, where Fell gets rough.

| px | Use |
|---|---|
| 10.5 | graticule degrees, stamps, inset scale |
| 11.5 | notes, sources, T3 city names, minor rivers and lakes |
| 12.5 | province names (tracking 0.22 em), section heads, *Mare Germanicum* |
| 13 | T2 city names, major rivers (italic, 1.6–2 px tracking) |
| 14–15 | card rows, buttons, T1 city names (15), lake names (14.5–15) |
| 16–17 | panel titles, top-bar title |
| 22–25 | inhabitants figure (22), *Noordzee* (23, tracking 8 px), card city name (25) |

Leading is 1.3 for notes and 1.35–1.4 for body text. Names are always set in small caps; water is always italic.

## 3. Line weights

| Weight | px | Used for |
|---|---|---|
| Hairline | 0.55 (0.4–0.55) | water-lining, below-NAP hatching, polder ruling, hex grid, river banks |
| Line | 1.0 | coast and lake shore (since §15 every coast; the neighbours' coasts 0.8 at 42%), national border dash-dot (1.05), single-line rivers at the source |
| Double rule | 2.3 with a 0.95 paper core | the Afsluitdijk and Houtribdijk (dike coasts: replaced by §15, coasts are a single line) |

Everything else is colour, not ink: the national border is a 6 px vermilion band at 30%, provinces are a dotted
1.45 px line (dot every 3.3 px), and the province wash bands. Wind-park outlines are a finer dotted line (1.15 px
dots every 2.7 px) or a dashed hairline (§10); railways are a 0.55–0.85 px line with hairline cross-ties (§11). UI uses the same discipline: a 1 px hairline, or a
1.5 px rule plus a 1 px outline at 3 px offset (the double frame on every panel).

## 4. Rivers

- **Data.** RWS NWB lines run upstream → downstream, and branches share vertices. *Replaced by §15:* the lines are generalised
  to the hex scale first (Douglas-Peucker 1.4 km, Chaikin ×2); Top10NL waters are no longer drawn.
- **Smoothing.** Per view: project the points and drop vertices under 1.4 px apart. Then apply centripetal
  Catmull-Rom (α = 0.5), converted to cubic Béziers and sampled every ~3 px with analytic tangents.
- **Drawn as a filled ribbon, not a stroke,** so width can vary. Half-width = 0.5 × w × 0.9 × s^0.6
  (s = px per km; ×0.72 for prio 2). This exaggerates at the overview and comes close to true width around 40 px/km.
- **Taper towards the source.** Rivers that start at a source (Maas, Amstel, Vechts, Eem, Hollandsche IJssel …) grow
  from 30% to 100% over min(60% of length, 75 km). Branches (Waal, Lek, IJssel, Nederrijn …), the Bovenrijn and all
  canals keep full width.
- **Engraving.** Water core = hw · smoothstep(0.42, 0.85, hw), so a thin river collapses smoothly into one ink line
  with no switch. Banks are 0.52 px (0.4 for prio 2).
- **Seamless joins (casing technique).** Two passes over all rivers: every bank in ink first, then every water core.
  Confluences and bifurcations need no special case. Both ends get round caps.
- **Order.** *Replaced by §15:* rivers are clipped to the smoothed Dutch hex land and mouths are extended to hex water. *Was:* Rivers are clipped to land. Top10NL waters are painted over them, so the lines inside Hollandsch Diep
  and other wide waters disappear. Shoreline ink is erased under river cores, so mouths open instead of being dammed.
- **Shorelines.** *Replaced by §15:* one ink line along the smoothed hex coast. *Was:* Where Top10NL and the CBS outline are within 250 m (they differ by up to ~100 m), Top10NL wins, so
  shores never double. Low or reclaimed coast gets the dike double rule; dune coast gets a single line. The
  Westerschelde's seaward edge is not a shore and is clipped away.
- **The Zeeland delta stays light.** *Replaced by §15:* the quiet waters are now tidal hexes, delta lakes and small ponds. *Was:* With nine water-lines from both shores, the narrow delta waters filled up and
  read dark. In Grevelingen, Veerse Meer, Ooster- and Westerschelde, Haringvliet, Volkerak, Hollandsch Diep and
  Krammer only the two lines nearest each shore are kept (both still breathe), and the coastal colour band is lifted
  by 40%. Rings are drawn outermost first, so this is one `destination-out` fill of the delta waters between the
  outer and the inner rings, in the base and in the motion layer.
- **Names.** Set in italic along a *smoothed* course (resampled every 5 px, moving average), never the pixel
  wiggles. Each name goes on the straightest window near the middle (chord deviation ≤ 2.5 px + 7% of the text
  length), above the water and flipped to read left to right. Every river has its own minimum zoom. Prio-2 names
  appear from about 3–5× zoom.

## 5. Motion

**Only the breathing shorelines remain in the app.** Ships, river glints and the drifting haze were tried and
removed: next to the shorelines they read as cheap, and the shorelines are the one movement that looks right on an
engraved map. The rows for ships, river current and haze below describe the prototype only. The static fog over the
neighbouring countries is not motion and stays.

Layer stack: base canvas (static; re-rendered 170 ms after the view settles, CSS-transformed while dragging) →
**motion** canvas (about 12 fps, the shorelines) → labels canvas (static) → DOM banners and panels.

- **Pause rules.** The loop uses requestAnimationFrame, pauses when the tab is hidden and stops entirely when motion
  is off. The top-bar *Motion* button is a plain on/off toggle (`aria-pressed`, tooltip says what a click does). It
  starts off if `prefers-reduced-motion` is set and on otherwise; the choice is remembered in localStorage
  (`dutchatlas.motion.enabled`). Off also stills the page: transitions become instant and the selected border no
  longer pulses.
- **Lesson for the engine:** never draw a freshly modified offscreen canvas into the visible one every frame. In
  software raster that upload cost about 40 ms per frame. Draw thin layers straight into their own canvas instead.
- **Measured in the app (after the cleanup).** The motion canvas now costs 2.8–3.3 ms per redraw with a GPU flush
  (`?perf=1`, 1024×768 at dpr 1 and 1.25, Chromium pane), at about 12 fps. The old fast canvas (glints and ships,
  30 fps) and the haze are gone, so the loop is one 12 fps layer instead of two.
- **Measured in the prototype.** Headless Chrome, software raster (worst case), 1422×804 @1x: slow layer 1.7–3.8 ms per redraw
  (×12/s ≈ 2–5% of one core; this included the tide, since removed, at 0.5–1 ms); fast layer 0.1–0.4 ms per frame
  with the real turbines. In a normal GPU browser the slow layer was ~0.9 ms. Base re-render on settle: 110–150 ms
  (GPU) or ~300 ms (software); railways and wind outlines add ~0.3 ms of geometry. World build: ~170 ms at 4.6 km,
  plus ~12 ms once for the turbine order (§10).

| Effect | What it does | Data | Cost | Port to a Canvas 2D engine |
|---|---|---|---|---|
| **Breathing shorelines** | The four water-lines nearest every coast and lake shore swell outward and settle: radius k·2.6 px + A·½(1−cos(ωt − 0.75(k−1))), ω = 2π/7 s, A = 1.4 / 1.0 / 0.62 / 0.28 px. Each ring lightens by up to 22% as it swells. Rings 5–9 stay static in the base | Ornament on real shorelines | Slow layer, about 70% of its cost | Stroke 2r+lw, then destination-out 2r−lw, outermost ring first. Mask with a water-mask canvas built once per view (destination-in) |
| **Mills and turbines** | Turbines of operating offshore parks turn clockwise, slowly, at ~9 s per turn with their own phase (real ones spin 10–15 rpm); an even subset by zoom (§10). Five mills at Kinderdijk and three at the Zaanse Schans turn **anticlockwise**, the Dutch way, at ~9 s per turn, from 2.6× zoom. Turbines never draw under a banner or a park name | Turbines real (Rijkswaterstaat); mill positions approximate | < 0.3 ms | Two shared paths per frame: towers stroked, blades filled |
| **Ink and wash transitions** | Lens change: the new lens blooms in through 22 irregular, growing watercolour blots (seeded at province centres) over 1.15 s, with a wet pigment edge that dries. The selected city's hexagon draws itself in 550 ms. Banner underlines ink in on hover (450 ms). Views glide in 800 ms with a log-zoom ease | Interaction | Only during transitions | Two static snapshots plus a clip path per frame (no per-frame uploads); `setLineDash` progress for the hexagon |

## 6. Labels and the Randstad

- **Banners** are DOM buttons at the OSM anchors, so they are clickable, focusable and screen-reader friendly. Three
  tiers by rank:
  - T1 (ranks 1–4): paper plate with a double rule, 15 px small caps plus italic population.
  - T2 (5–15): 13 px with population.
  - T3 (16–40): 11.5 px, name only.

  Dots are 10, 7 and 5 px, vermilion with an ink ring.
- **Appearing by zoom** (z = scale ÷ fit scale): top 24 below 1.25, top 32 below 1.8, all 40 from there. On phones
  the thresholds are reached later (z × 0.75), with smaller banners and no populations.
- **Placement.** Greedy by rank over four candidate sides. Coastal cities prefer the sea side (Amsterdam at the
  overview, Den Haag, Haarlem, Leiden, Alkmaar, Westland); Amsterdam swings right once zoomed in, so Haarlem gets its
  place. A label may never cover a higher-ranked city. A lower-ranked city whose dot ends up under a label is hidden
  until zooming frees it. Labels avoid panels and stay inside the neatline.
- **Canvas labels.** Sea, province and river names are placed *after* banners and avoid them. The Groningen and
  Utrecht province names wait until 1.8× zoom, so they don't stack on top of the city of the same name. *Noordzee*
  now sits north of the wind parks (4.1°E 53.33°N) and falls back to the open sea west of Den Haag (3.3°E 52.3°N)
  when a panel covers that spot.
- **Inset "Hollandia"** shows the Randstad (4.19–5.215°E, 51.845–52.445°N) at 4.6 px/km (3.7 on small screens), with railways but no wind parks,
  ≈ ×2 the overview, with its own 10 km bar.
  - While the inset shows, the main map hides Randstad cities below rank 4; the G4 keep their plates on the main map.
  - Clicking the inset flies there. It fades out once the main map passes 80% of its scale, and is hidden on phones.

## 7. Lens mode

- **The parchment steps back.** A 42% paper-white veil goes over sea and neighbours, stains drop to 20% and the sea
  tint halves. Province washes and terrain engraving switch off.
- **Data comes forward.** Hexes are filled at 90% and the grid strengthens to 0.5 px at 24%.
- **Orientation stays.** Rivers remain as pale lines (banks 50%), water-lining drops to 55%, shoreline ink to 80%,
  and borders and banners keep their weight.
- **Legend.** The ramp is shown highest class first, as hex swatches with plain labels, plus the unit, a *mockup*
  stamp and the real source to wire later. The legend unfolds automatically, because a lens is unreadable without its
  ramp.
- **Ramps.** Every ramp is sequential except Height, which diverges at NAP, with water blues below sea level. That
  makes the Dutch story legible in one glance.

## 8. Phone (≤ 700 px)

- The top bar condenses: yields scroll under a fade, and search sits behind an icon.
- The inset, compass and zoom buttons are hidden; pinch to zoom.
- The legend sits behind a button and the city card becomes a bottom sheet.
- Lens names shorten to Terrain, Income, Density, Height, 65+.
- The neatline is a single rule, and the imprint line keeps a short credit.

## 9. Hexagons

- **One size: 4.6 km** between hex centres (flat to flat), 2,189 land hexes. The 3 km / 4.6 km switch is gone; the
  legend foot reads "Hexagons of 4.6 km".
- Checked at the overview (hexes ~10.6 px, grid at 11%) and zoomed (35 px at 3.4×). Textures are screen-scale and
  world-anchored, so hatching, dunes, woods and towns keep their engraving weight; banners are unaffected.

## 10. Offshore wind parks (Rijkswaterstaat, CC0)

- **Data.** `data/windparks.json`, compacted inline as `<script id="wind">`: 24 kavel outlines with status, 725
  turbine positions, and per family a generalised outline (below). The 20 substation platforms are not drawn.
- **Families.** Kavels are grouped and named once: Borssele, Hollandse Kust Zuid, Noord and West, IJmuiden Ver,
  Nederwiek, Egmond aan Zee, Prinses Amalia, Luchterduinen, Gemini. Below 2.2× zoom a family is one **generalised
  outline**: its kavels merged by a morphological closing (raster 80 m, dilate then erode by 1 km, marching squares,
  Chaikin ×2, Douglas-Peucker 90 m), which bridges the ~1 km cable corridors between kavels. From 2.2× the real kavel
  outlines take over and the corridors show.
- **Outline.** Operating parks: an engraved dotted line (round dots 1.15 px every 2.7 px, ink 66%) over a 30% paper
  wash that calms the water-lining inside. In development or design (`In ontwikkeling`, `In ontwerp`; IJmuiden Ver,
  Hollandse Kust West, Nederwiek): a fainter dashed hairline (0.6 px, 3.2/2.6, ink 40%), no wash, no turbines.
- **Names.** One small italic per family (Fell 11 px; ink 70%, planned 50%). Tried seaward (west) first, then inside
  (first choice for planned parks, which have no turbines), below, above, east; never over another park or a banner.
  The three parks under 50 km² (Egmond aan Zee, Prinses Amalia, Luchterduinen) are named from 1.6×.
- **Density: far fewer turbines than exist.** Each real turbine gets the spacing *d* at which it joins the pattern:
  nested Poisson-disc thinning over radii from 12 km down to 0.5 km (÷1.2 per step), turbines deepest inside their
  kavel first, one seed per family always shown. A view draws those with *d* × px-per-km ≥ gap, where gap = 10 px +
  half the glyph size (~15 px); the newest step comes in at 62% ink. The overview shows ~15–20 of 673, in an even
  pattern inside each park; Hollandse Kust Zuid fills in completely around 8×. A turbine never disappears as you
  zoom in. Turbines under a banner or a park name are skipped.
- **Glyph.** 9.5–18 px with zoom, in the engraving's weights: a 1.8 px hairline base, a 0.6 px tower to the hub at
  60% of the size, three blades 44% long (a modern rotor is nearly as wide as the tower is tall), each a slender
  filled shape with a straight leading and a curved trailing edge, and a pin-head hub. The glyph stands 20% below its
  point so the rotor sits over the position. Only operating parks have turbines, and they turn (§5).
- **Status caveat.** Hollandse Kust West VI is published as `In ontwikkeling` while its 52 turbines are listed
  `In gebruik`. The park status wins: dashed, no turbines. Revisit when Rijkswaterstaat updates the layer.

## 11. Railways (ProRail via PDOK, CC0)

- **Data.** `data/rail.json`, inline as `<script id="rail">`: 155 centrelines classed main / regional / freight,
  392 stations, 251 of them with 2024 boardings plus alightings on an average workday (NS via Provincie
  Zuid-Holland, CC0), and the busiest station of 35 of the 40 cities.
- **Symbol.** The engraved railway: a fine ink line with cross-ties. The ties are one wide dashed stroke (dash
  0.6 px), so they sit square to the line on every curve, under the solid line. Polylines are rounded with
  quadratic midpoint curves. No trains.

  | Class | From | Line | Ties |
  |---|---|---|---|
  | Main | overview | 0.7 px, ink 50% (0.85 px, 62% from 1.6×) | 3 px every 5.5 px, 42% (4 px every 5.2 px, 58%) |
  | Regional | 1.6× | 0.55 px, 46% | 2.8 px every 6.5 px, 42% |
  | Freight | 2.6× | dashed hairline 2.2/2.4, 32% | none |

- **Quiet by order.** Drawn inside the land clip before the rivers, so rivers, lakes, labels and banners all sit on
  top and the water story stays first; a line over Hollandsch Diep or the Gooimeer passes under the water like a
  bridge out of view. In lens mode the layer drops to 60%.
- **Stations.** Paper rings with an ink edge, r 1.7–2 px (main stations +0.5 px). Overview: only each city's main
  station: its busiest; Emmen and Cuijk, which have no figure, get the nearest station within 1.5 km; Westland,
  Amstelveen and Hoeksche Waard have none. At the overview most sit under their city's dot. From 1.6×, stations with
  ≥ 15,000 boardings plus alightings; from 2.8×, all. Rings closer than 5.5 px are dropped, busiest first. No names.
- **Control.** A quiet checkbox *Railways* in the legend foot, on by default (`?rail=0` starts it off), and legend
  entries *Railway* and *Station*.
- **City card.** A *Busiest station* row: the name, and beneath it "N boardings and alightings per workday (2024)" in
  EB Garamond italic. Omitted when there is no figure (Westland, Amstelveen, Hoeksche Waard, Emmen, Land van Cuijk);
  never estimated. The card's source line adds "Station figure: NS, via Provincie Zuid-Holland (CC0)".

## 12. Map frame: Borssele and Gemini

- **Borssele: widen west.** On screens wider than tall the fit is set by the country's height, so the frame now
  reaches west to 2.72°E and takes in Borssele, 24 km off Walcheren, at no cost in scale (the country sits ~48 px
  further right at 1440 px, and the old left shift for the panels is no longer needed). The scale is still computed
  from the country alone (3.33–7.24°E, 50.74–53.56°N), so on narrow screens the country never shrinks; Borssele then
  slides off the left edge. Phones keep the old framing.
- **Gemini: a marginal note.** Taking in 54.0°N would cost ~18% of the scale. Gemini gets a note on the neatline
  instead, set at its true longitude in the register of the degree labels: an arrow out of the frame and
  "GEMINI 150 turbines, 56 km north of Schiermonnikoog" (distance to the nearest coast, measured on the data). A
  degree label under the note is skipped. The same mechanism gives Borssele a left-edge note when it is just off
  screen. A note shows while its park lies within ~420 px beyond the edge; a click flies there, and panning now
  reaches both parks.

## 13. What is real and what is still mockup

- **Real:** the outline and provinces (CBS 2024 via PDOK, CC BY 4.0), rivers and canals (Rijkswaterstaat NWB
  Vaarwegen, CC0), lakes and delta waters (Kadaster Top10NL, CC BY 4.0), the 40 cities and every figure on their
  cards (CBS 2026, CC BY 4.0; a missing key drops its row, and Gold is never shown per city), the city anchor
  points (© OpenStreetMap contributors), the offshore wind parks: outlines, status and every turbine position
  (Rijkswaterstaat, CC0), the railways and stations (ProRail via PDOK, CC0), and the station figures on the cards
  (NS via Provincie Zuid-Holland, CC0).
- **Mockup, marked on the page:**
  - top-bar national yields;
  - terrain classes and heights (hand-placed spot heights; real = AHN);
  - all four lens values;
  - mill positions (approximate);
  - the coarse Belgian and German coastlines;
  - the hand-placed Afsluitdijk line.

  The tide simulation and the noise-made tidal flats are gone. The projection is a simple equirectangular fit;
  production uses RD New.
- **Not built yet:** lens hover read-outs per hex, Gold per COROP region, keyboard focus traversal of banners
  beyond tab order, station names, and the substation platforms.

## 14. Port to the app (phase 1)

The brief called this §10; §10–13 were taken, so it is §14. The app (`web/`, port 8770) now draws this atlas with the
real data of `web/data/world.json` (contract v3) instead of usaciv's painted US art. Screenshots: `app-overview.png`,
`app-delta.png`, `app-zoom.png`, `app-phone.png` (retaken for §15, with `app-wadden.png`). `?perf=1` prints a cost probe to the
console.

**Modules and layers** (bottom to top):

| Layer | Module | When drawn |
|---|---|---|
| Model: rings, a 0.3 km raster that classifies every vector segment once (coast dike or natural, national border, lake and estuary shores, foreign coasts, province borders across land), rivers with taper flags, label anchors | `render/art/model.js` (+ `geo.js`: RD New ⇄ WGS84) | once per world |
| Per-view paths: land, provinces, waters, shoals, shore paths, river ribbons (§4), water mask | `render/art/geom.js` | each cache render |
| Static map: parchment and stains, sea tint, neighbour wash, province washes, terrain marks per hex, hex grid, rivers, inland waters, shoals, water-lines 5–9 and the colour band, shore ink, borders, dams | `render/art/base.js`, textures in `render/art/paper.js` | cached (`render/map.js` drawStatic) |
| Names: neighbours, seas and lakes, rivers along their course, provinces | `render/art/labels.js` | cached, after the map |
| Selection and hover: parchment veil outside the province, vermilion border inked in over 650 ms | `render/map.js` drawOverlay | per frame while something changes |
| Motion canvas: water-lines 1–4 breathing (the only motion left; ships, glints and haze were removed because they read as cheap) | `render/motion.js` | ~12 fps |
| Neatline, degree band and labels; scale bar and compass (DOM SVG) | `render/frame.js` | when the camera moves |
| Motion toggle: the top-bar button, on/off, remembered | `render/motion.js` (`initMotionToggle`) | DOM |

*Replaced by §15:* the first three rows describe the vector build. The model now derives the smoothed hex coast, the areas, the hex-edge borders, the quiet waters and the generalised rivers. The per-view paths are those km paths moved into the view. The static map draws water tints per hex instead of inland waters and shoals.

The cache covers the view plus 160 px and is rendered into a back buffer **a few steps per frame** (`drawStaticSteps`,
a generator; 10 ms budget per frame), then swapped; the old cache stays on screen meanwhile, scaled during a zoom.
Only the first render runs in one go. The motion canvas draws the cache's own geometry with the transform that
places the cache on screen, so the shorelines stay glued to it while panning and zooming.

**LOD** (z = scale ÷ home fit; max zoom 40 px/km, about ×15): hex grid at 7% under 8 px hexes, 11% under 14 px,
16% above; province names until z 5 (12.5 px under z 1.3, then 14 px; Groningen and Utrecht from 1.8); lake names
from 1.6–3.6 by size (Lauwersmeer 3.2 and Veluwemeer 3.6 are new); river names by river as in §4; phones get the single-rule neatline.

**Measured** in the app's Chromium pane (GPU canvas), 1440×900 at dpr 1.25, cache 2200×1525 device px, home view:
model build 110–130 ms once (up to ~390 ms on a cold start); a cache render costs ~40 ms of main thread in 24 steps
(longest step ~23 ms: geometry and the water mask) and 350–450 ms including the GPU flush, spread over frames;
the motion layer (shorelines only) 2.8–3.3 ms per redraw with a GPU flush at 1024×768 (dpr 1 and 1.25), i.e. under 4% of a core at 12 fps; it was 3.6–4.7 ms at 1440×900 with the haze, and the fast layer (0.12 ms per frame) is gone. Stroking long paths is the GPU cost, so the static water-lines
5–9 and the colour band use a coarser shore path (vertices 2.5 px apart instead of 1.1). *Replaced by §15:* one coarse hex
coast for all rings; the new costs are listed there.

**Deviations from the prototype, and why**
- *Land cover is real* (world.json `cover`): woods, heath, dunes, glasshouses and towns use the prototype's marks;
  arable is a very light ruling at 20°; grassland stays plain under the province wash; wetland gets a new reeds mark.
  Hills hachures (relief 1) show only where no woods, heath, dunes or glass mark sits, so the Veluwe reads as woods;
  high hills (relief 2, South Limburg) have a new, airier tile.
- *Reclaimed land is not marked* (product decision): no parcel ruling; `reclaimed` is kept for a later overlay.
- *Replaced by §15:* *Dike or natural coast* came from AHN: land behind the shore under 1 m NAP gets the dike double rule, dunes or
  higher land a single line (the prototype used mock heights under 0.3 m).
- *Replaced by §15:* *Shoals*: Top10NL waters that fall dry get a sand stipple and a dotted edge, and the water-lines stop at them.
- *Replaced by §15:* *Dams*: the Afsluitdijk and Houtribdijk were hand-placed (100 m strips the generalised outline cannot carry); the
  Delta works are not drawn as dams yet.
- *Replaced by §15:* *Neighbours* were Natural Earth 1:50m pushed out beyond the frame; the gap between it and the CBS border is
  treated as foreign land (a 2.6 km band under the border, and a flood fill in the classification raster).
- *Not in this phase*: windmills, turbines, wind parks, railways, the Hollandia inset, the legend, city banners and
  cards, lens transitions (no data or out of scope). The top bar keeps usaciv's 40 px instead of 48.

## 15. Hex-first geometry

Product decision: **the hex is the truth.** Real data still decides each hex's class (world.json `owner`, `water`,
`cover`, `elev`), and everything drawn derives from the cells, as in usaciv and Civ-style games. The survey vectors
`outline`, `waters` and `provinces` stay in world.json but are no longer drawn. This replaces the vector shorelines
of §4 and §14. Screenshots: `app-overview.png`, `app-delta.png`, `app-zoom.png`, `app-phone.png`, and
`app-wadden.png` (Texel to Schiermonnikoog and the Frisian coast at ×4.6, the view of the owner's complaint).
Code: `render/art/model.js` (the hex geometry, once per world), `geom.js` (moves it into a view), `base.js` (draws it).

- **Coasts and shores** (sea, lakes, estuaries and the neighbours' coasts) reuse usaciv's smoothed shore
  (`render/art/water.js` at `ac47777`). Every land/water hex edge is chained into closed loops; the curve runs through
  the edge midpoints and is rounded. Usaciv cut corners with Chaikin three times. Here the curve is its limit, the
  quadratic B-spline through the midpoints. It comes after a light Taubin smoothing of the midpoints
  (4 × λ 0.5 / μ −0.53), which irons one-hex steps into organic curves without shrinking the islands. Land means
  every hex that is not water, Dutch or foreign. The grid is padded by 40 cells with clamped classes, so Belgium,
  Germany and the sea carry on beyond the frame.
- **Areas.** A province, the Netherlands or a water class is its hexes plus the wedges (cell centre to edge) of
  the neighbouring hexes of the other kind, clipped to the smoothed land or water. These are usaciv's corner lobes.
  Washes, terrain marks, lens colours, the selection and the minimap all use these areas.
- **Water reads per hex,** with hard edges at the hex boundaries, like tiles:

  | Class | Tint |
  |---|---|
  | Open sea | `seaTint`, unchanged |
  | Coastal shallows | lighter: `rgba(104,148,140,.085)` |
  | Lakes | fresh and a little bluer: `rgba(86,138,156,.14)` |
  | Tidal water (Wadden, Zeeland, Eems) | pale green `rgba(132,152,118,.1)` under a sparse sand stipple (`shoal` tile: 5 dots per 17 × 15 px) |

- **Hex grid.** Over Dutch land as before, and now carried over the water: full strength up to 2 hexes from
  Dutch land, then 75%, 45% and 20%, and none from 6 hexes. There is no grid over the neighbours.
- **Breathing water-lines.** Look and timing are unchanged (§5). They are struck from the smoothed coast and cut
  to the smoothed water.
  - The **quiet waters** keep only rings 1–2 (both still breathe), and their colour band is lifted by 40%. They
    are the tidal hexes, the lakes south of 51.98° N (the delta lakes) and enclosed waters of up to 3 hexes. That
    last rule stops a one-hex pond from filling with rings like a bullseye.
  - This replaces §4's list of named delta waters.
- **Shore ink.** One 1.0 px ink line along the Dutch coast and lake shores, and 0.8 px at 42% along the
  neighbours' coasts. The line is opened under river cores. There are no dike double rules on coasts, no tidal-flat
  edges, and no harbour or jetty detail.
- **Borders follow hex edges.**
  - National border: the 6 px vermilion band at 30% plus the dash-dot ink rule, on the edges between Dutch and
    foreign hexes.
  - Provinces: the dotted 1.45 px line on shared edges.
  - Both are clipped to the smoothed land. The wash bands (14 px at 30%, 3.5 px at 50%) pool along these edges and
    along the smoothed coast. The selected province inks its hex edges and its stretch of coast in vermilion.
- **Rivers** are generalised to the hex scale once per world:
  - Douglas-Peucker at **1.4 km** (about half a hex radius) between the junction vertices. The junctions are kept,
    so branches still leave their parent exactly. Then Chaikin twice. The ribbons of §4 (Catmull-Rom, taper,
    casing) are drawn over this course.
  - They are clipped to the smoothed Dutch land. A mouth that stops short of hex water carries on along its last
    direction, up to 6 km.
  - Prio 1 shows at the overview; prio 2 and its names only from z 1.8.
- **Dams.** The Afsluitdijk sits on the hex edges where the IJsselmeer's lake hexes meet the Wadden's tidal hexes:
  a straight line fitted through their midpoints. The Houtribdijk has lake on both sides, so it keeps its real
  direction. Each is one straight double rule from hex coast to hex coast.
- **Labels.** A water name sits on a water of at least three hexes: on its anchor, else on the nearest such hex
  within two steps. The Haringvliet (a single hex at 4.6 km) and the Lauwersmeer (a notch of the Wadden) lost their
  names.
- **Measured** in the Chromium pane at 1024×768, dpr 1.25, home view, with a GPU flush. The B-spline coast has far
  fewer vertices than the survey lines, so everything got cheaper:

  | | Now | Before |
  |---|---|---|
  | Model build (once) | 30–120 ms | 110–130 ms |
  | Cache render | 90–110 ms | 330–370 ms |
  | Motion layer, per redraw | ~0.5 ms | 2.8 ms |

- **What the hexes cost.**
  - Vlieland is two one-hex islands.
  - *Fixed by the water clean-up (pipeline, `tables.water_cleanup`):* the Randmeren were a string of small ponds, so Flevoland touched the
    mainland; the Haringvliet was one hex. They are now continuous chains of water hexes.
  - The tint edge beside the Afsluitdijk zigzags along the hexes.
- **Data notes.** Five single-hex waters of class 2 sat on the land borders: three in Noord-Brabant against Belgium and two in the
  Achterhoek against Germany (the gap between the CBS outline and Natural Earth), drawn as small ponds. The pipeline now closes them
  (rule A of `tables.water_cleanup`), chains the narrow waters (rule B) and removes leftover specks (rule C); see DATA_CONTRACTS.md.
  The Waddenzee name moved north-east, along the water between the islands and the Frisian coast.

## 16. Phase 2 UI: a game at first glance

The map art of §14–15 is unchanged. Phase 2 puts usaciv's game controls on it, restyled in ink, paper and vermilion
rather than rewritten. Screenshots: `p2-overview.png`, `p2-randstad.png`, `p2-city.png` (Utrecht, with Arnhem's
"carried" Gold beside it), `p2-province.png`, `p2-report.png` (with the tile read-out) and `p2-phone.png`.

**City banners** (`render/banners.js`, usaciv's sprite banner restyled). A plate has a vermilion population badge
(EB Garamond, seal cream), the name in IM Fell English SC on paper and an ink rule. The dot sits on the city's `cell`.

| Tier | Ranks | Plate | Name / badge | Dot | Rule |
|---|---|---|---|---|---|
| T1 | 1–4 | 27 px | 16.5 / 13.5 px | 10 px with a seal centre | double: 1.1 px plus 0.75 px at 1.9 px out |
| T2 | 5–15 | 22 px | 14 / 12 px | 7 px | single 1.1 px |
| T3 | 16–40 | 18 px | 12 / 10.5 px | 5 px | single 0.9 px |

- Amsterdam has a vermilion crown before its name. Den Haag shows as "Den Haag" (a one-entry display-name map in
  `main.js`); its card adds "Gemeente 's-Gravenhage", and search finds both names.
- **The yield row** hangs under the plate: the five glyphs (`icons.js` y-*) in hand-coloured tints, with figures in
  Garamond (`37.5k`, `€123bn`). An unpublished yield is left out, never shown as 0 or a dash. The tints are food
  `#5d7a35`, production `#87572c`, Gold vermilion `#a8432a`, science `#36697a` and culture `#6e4a6e`. They also tint
  the top bar, card and reports, and override nation.json's bright usaciv colours.
- **Zoom tiers**, where z is the scale ÷ the home-fit scale (phones use z × 0.75):

  | z | What shows |
  |---|---|
  | under 1.25 | labels for the top 24 |
  | 1.25 to 1.8 | the top 32 |
  | 1.8 and up | all 40 |
  | 2.4 and up | the yield row for T1–T2 |
  | 3.4 and up | the yield row for all |

  The selected city gets its row from z 1.6. There is at most one row per 140,000 px² of screen (about 9 on a
  laptop), highest ranks first. Every city keeps its dot at every zoom.
- **Crowding.** Placement is greedy by rank: four sides of the dot (right, left, above, below), then its four
  corners. Coastal cities try the sea side first (Amsterdam until z 1.6, Den Haag, Haarlem, Leiden, Alkmaar,
  Westland).
  - A label never covers a higher-ranked dot, nor any G4 dot.
  - A lower-ranked city whose dot falls under a label is hidden until zooming frees it (Haarlem, under Amsterdam's
    plate, until z 1.6).
  - Labels stay inside the neatline and clear of the open panels, the lens dock, the minimap, the compass and the hint.
  - The selected city is placed first.
  - **The Hollandia inset is dropped:** the zoom tiers resolve the Randstad, and from z 1.6 every Randstad city has
    its plate.
- **Phones** below phone z 1.25 show names only (no badges) and smaller tiers, so the G4 all fit, as in the
  prototype's phone view.
- **States.**
  - **Hover:** an ink underline draws itself under the name (380 ms), the dot gets a ring, the cursor becomes a
    pointer, and a one-line tooltip reads "Click for the city card".
  - **Click** opens the card, inks the plate's frame in vermilion (420 ms) and outlines the gemeente's `footprint`
    hexes in vermilion over a 10% wash.
  - Both animations are skipped under reduced motion or with Motion off.
- **Layering.** Banners are drawn on their own canvas (`#map-banners`, z 2) above the breathing shorelines (a plate
  over the sea must not breathe) and under the neatline.

**City card** (`ui/cityPanel.js` + `infoPanel.js`, the prototype's card, not the deep City View):

- **Head:** a kicker "No. 4 of the 40 largest gemeenten", the name, then the province as a link plus "capital of the
  Netherlands" or "seat of government". Under it, "Inhabitants, 1 January 2026" and the figure at 23 px.
- **Yields:** up to five tiles, each with its glyph, figure, label and "#n of 40". A caption gives the units:
  - the four job yields count employee jobs where people work, with the period;
  - Gold is "GDP of the ‹region› region, 2024 (provisional)";
  - a carried Gold tile reads "with ‹carrier›", a link, and the caption says "counted with Nijmegen's region";
  - a yield that is not published is named in the caption ("Food and Production: not published for Arnhem").
- **Figures:** employee jobs, income per inhabitant, average home value, aged 65 and over, higher education and
  growth since 2021. A null row is left out.
- **Peers:** five clickable chips.
- **Sources:** one italic line, then the Almanac link.

**Province panel** (`ui/statePanel.js`):

- the name, with "Province · 26 gemeenten" over it and "No. 5 of 12 by inhabitants · +4.0% since 2021" under it;
- the inhabitants figure;
- the five yields, each with "#n of 12";
- **Land:** `land` as one bar with the double rule, in the terrain tints, with a key of the classes at 1% or more;
- the province's cities as rows (rank, name, population), each opening the city card.

**Top bar and reports** (`ui/topbar.js`, `ui/yieldReport.js`):

- **Top bar:** inhabitants and the five yields from nation.json (`18.1M · 104k · 1.26M · €1,122bn · 986k · 165k`),
  each with its tinted glyph. Stats without a value are dropped; usaciv's unemployment stat is gone.
- **Report:** a click opens an opaque paper card with the national total and context (share of all employee jobs,
  per 1,000 inhabitants, per inhabitant), the definition and the source.
- **Leaderboards:** a Cities tab (first) and a Provinces tab, the top 10 then "Show all".
  - The modes are Most jobs and Specialisation (the area's share ÷ the national share), or Largest GDP and Per
    inhabitant.
  - The top three ranks are vermilion discs.
  - Cities are not ranked on GDP per inhabitant, because a city's Gold is its whole region's.
  - Carried and unpublished values are left out, and the hint says so.

**Tile read-out** (`ui/tooltip.js`): a small paper tooltip (1 px ink rule).

| Under the pointer | What it shows |
|---|---|
| Land | the cover class in small caps (with "hills" or "reclaimed polder"), the height against NAP ("−1 m, below sea level"; hills add "rising to 321 m"), "‹gemeente›, ‹province›", and a vermilion cue "Click to open ‹province›" |
| Water | "Open sea", "Coastal water", "Lake" or "Tidal water", with "About 25 m deep" |
| A neighbour | "Abroad" |

**Click cues and the hint.**

- **Pointer:** banners and Dutch land take the pointer cursor; water and the neighbours keep the grab hand.
- **Hovered province:** it lifts slightly (a 16% paper-light fill) and shows its border in ink at 62%. This is drawn
  in the per-frame overlay, not the static map.
- **First-visit hint:** "Click a city or a province to explore", a small cartouche under the top bar.
  - It goes when dismissed (✕) or after the first city or province the user opens. A selection from the opening link
    doesn't count.
  - It is remembered in localStorage (`dutchatlas.hint.seen`, in try/catch), and `?hint=0` hides it for screenshots.
- No ambient motion was added.

**Search** finds the 40 cities, the 12 provinces and all 342 gemeenten, with the placeholder "Search cities &
provinces".

- A gemeente that is one of the 40 opens its city card.
- Any other gemeente opens its province, outlines its hexes in vermilion and says so in a toast.

**Phone (375 px).** The top bar no longer scrolls as a whole: the seal, the yields (scrolling on their own under a
right-edge fade), a search icon that opens the field across the bar while it has focus, and four icon buttons. The
Almanac button is no longer clipped.

**Wording.**

- The Almanac's About, Yields (with the six shared Gold regions listed from the data), Provinces (a table of the 12)
  and Terrain (AHN, NAP and the Dutch classes) pages are rewritten. The empty Lenses and Resources pages are hidden
  until their phases.
- The help is now "How to play".
- The page meta, share image texts and the remaining "state" wording now say province.

## 17. Lens mode in the app (phase 3)

§7 on the real lenses (`web/data/lenses.json`: 16 lenses in six groups). usaciv's lens dock, legend and brushing are
kept and restyled, not rewritten. Screenshots: `p3-height.png`, `p3-income.png` (with the tile read-out),
`p3-legend.png` (brushing €36.6k–€38.7k), `p3-menu.png` and `p3-phone.png`.

**The map** (`render/art/base.js`; colours in `world.js` `applyLens`):

- As in §7:
  - a 42% paper veil over the sea and the neighbours, stains at 20% and the sea tint halved;
  - province washes and terrain engraving off;
  - hexes at 90%, and the grid at 0.5 px and 24% (14% under 8 px hexes);
  - rivers pale, shore ink at 80% and water-lining at 55%;
  - borders and banners unchanged.

  Province names hide; water names stay. The breathing shorelines carry on at 55%.
- **Flat colour per hex.** usaciv's relief shading is off in lens mode, so a gemeente reads as one patch.
- **No data** is blank paper under an open 45° hatch (0.65 px ink at 42%, every 4.2 px), never a ramp colour. The
  legend adds a hatched "no data" key when a lens has nulls on Dutch land (income 5 hexes, wellbeing 11 (the Wadden
  islands), degrees 1).
- **Value stops.** For a lens with `stops` (one value per ramp colour), the colours sit evenly along the legend and a
  value is placed piecewise-linearly between the two stops around it. The others spread evenly over `domain`, log or
  linear. The map, the legend ramp, the histogram, the ticks and the province panel share these functions
  (`lensScale`, `lensColorAt`).
- **Brushing.** Hexes outside the range fade to a darker paper (usaciv used slate, too heavy on parchment). The band
  edge is a paper halo with an ink rule, and the banners of cities outside the range dim, as in usaciv.

**Ramp overrides** (`ui/lensStyle.js` `STYLE`, keyed by lens id). Only Height; every other ramp is the data's.

| | Stops (m) | Ramp |
|---|---|---|
| Data | −4, −2, 0, 20, 40, 60 | `#3f6f78 #86a8a3 #dfe1c6 #d6bf7a #b5874c #7a5232` |
| App | −4, −2, **−1**, 0, 20, 40, 60 | `#3f6f78 #6d969a #9dbcb8 #ddd5a0 #d3b66e #b5874c #7a5232` |

There were two problems with the data's ramp:

- At −1 m, the commonest polder depth (173 hexes), the colour sat halfway between blue and the pale NAP colour, so it
  read grey-green instead of water.
- The NAP colour `#dfe1c6` was so close to the paper that Zeeland and the Frisian coast (0–2 m) looked blank.

With the extra stop, every hex below NAP is water-blue at a glance. The colour at exactly 0 m is now a light straw.

**Lens bar** (`ui/lenses.js`, bottom right):

- Terrain, Height, Income, Density, Degrees (`HEADLINE`), then **Lenses ▾**: a two-column menu of every lens by group,
  each with a ramp swatch.
- A lens chosen from the menu takes the menu button's place in vermilion ("Wellbeing ▾").
- Fixed headline buttons replace usaciv's row of recent lenses. The short names are in `SHORT`.
- Fell SC 15 px; the active button is vermilion.
- `L` and Shift `L` cycle through Terrain and every lens; the URL keeps `#lens=<id>`.
- **Why bottom right:** at 1440×900 a 500 px bar anywhere else along the bottom covers South Limburg.

**Legend:**

- **Where:** top left over the North Sea, where no land or panel ever is; on phones, just above the bar.
- **Contents, top to bottom:**
  - the title (Fell SC 17);
  - the unit and "higher is better" (italic);
  - the caveat `note` behind a vermilion rule;
  - the histogram (ramp-coloured bars with an ink edge) over the ramp (double rule);
  - ticks in Garamond, at the stops for Height (≤ −4 … ≥ 60);
  - the "no data" key;
  - a short source line, "CBS 85984NED, 2024 · CC BY 4.0", with the full title on hover;
  - the hint.
- **Brushing:** hover or drag the scale to show only that range (a vermilion band mark); arrow keys and Esc work as
  before.
- The description is the title's tooltip, and it is in the Almanac.

**Tooltip.** In lens mode the read-out leads with the lens, over a hairline:

- the lens name in small caps;
- the value in Garamond 18 with its unit in italic ("€33.9k *per inhabitant per year*"), or *no data*;
- "‹gemeente›, ‹province›".

The tile read-out follows. On the Height lens its NAP line is dropped, because the lens already gives it.

**Province panel.** Under the inhabitants:

- the lens name and the middle value of the province's hexes;
- the lens ramp with their 5–95% range and a vermilion mark.

It refreshes in place when the lens changes. It is a picture of the province, not an official provincial figure: each
hex carries its gemeente's figure, so it is weighted by area. City banners and the city card are unchanged in lens
mode.

**Transition.** On a lens change the current map is kept, and once the new one is drawn (about 150 ms later) the old
map fades out over it in 260 ms. There is no fade under reduced motion or with Motion off, and no other new motion.

**Phone:**

- The bar fits 375 px: 13 px type, and the buttons share the width. Under 360 px the row scrolls under a fade.
- The legend sits above the bar, with a 30 px histogram; the hint shows only while brushing.
- The minimap button hides in lens mode.

**Also:** the Almanac's Lenses page describes gemeente data (usaciv's county text is gone; no emoji icons), and the help
has a Lenses group.

**Weak or open:**

- With a panel open, the bar shifts left and covers the tip of South Limburg at 1440 px (Maastricht's banner gives
  way).
- The canvas names do not avoid the legend. After a flight, the legend can cover part of *Noordzee*.
- The province value is weighted by area, not by inhabitants.

## 18. Resources, rail and wonders in the app (phase 4)

The data of phase 4 (`resources.json`, `infrastructure.json`, `wonders.json`, the `energy` block of `states.json`) on the
map, in the prototype's treatments for wind (§10) and rail (§11). Screenshots: `p4-overview.png`, `p4-randstad.png` (z 2.4),
`p4-wind.png` (Hollandse Kust, Borssele and the Gemini note), `p4-wonder.png` (the Limes card, its parts outlined) and
`p4-phone.png`.

**Reused, not rewritten.** usaciv's `ext/layers` extension is back on (`ext/index.js`), rewritten for the Dutch data on
the same API: `registerStaticLayer` layers drawn into the cached map, `addMapToggle` switches in the Map menu, `hit()` and
`tooltip()` through the existing tooltip, `click()` for the wonder card. The resource badges keep `render/map.js`
`drawResources` (placement, declutter, "+n") and `icons.js` `drawIcon` (sprites), restyled. The wonder card is
`infoPanel.js` `showPanel`, the city card's dress; the wonder's hexes use the highlight overlay. New code: `render/art/infra.js`
(the prototype's rail, stations, parks and turbines, ported), `ui/wonderCard.js`, `ext/layers/{model,layers,tips}.js`.

**One badge family** (`drawIcon(..., {atlas})`, palette of §1). Usaciv's bevelled metal medallion became an ink-and-paper
badge: a paper disc, a wash of the type's tint pooling at the rim (the province-wash recipe), a 0.9 px ink rule plus a
hairline inside from 15 px, and the glyph in iron-gall ink with its details cut in paper. No gloss, no cast shadow.

| Badge | Shape | Used for |
|---|---|---|
| Resource | round, tinted | power plants by fuel, gas fields, salt, onshore wind, historic windmills |
| Closed resource | round, no wash, dashed rule, glyph at half ink | the Groningen gas field (production ended 19 April 2024) |
| Port, airport | round, plain paper | anchor, plane |
| Wonder | the disc on an engraved 16-point star rim, vermilion inner rule | temple (UNESCO), tree (national park), book (university), a dike holding back the sea (water works), anchor or plane (economic), mill (Zaanse Schans) |
| Minor site | round, 72% size | the nine universities outside the top five, from z 3 |

Tints: nuclear `#d9b45a`, coal `#9a8a76`, gas plant `#d4917c`, fuel not recorded `#c2b08e`, gas field `#8fb3b9`, salt
`#bfc8c9`, wind `#9cb98a`, windmill `#e0c46a`; wonders madder `#d38c80`, green `#8fae7a`, blue `#8fa9b8`, sea `#86a8a3`,
ochre `#d9b45a` and `#e0c46a`. The same badge is a DOM `.ink-badge` in the Almanac and the province panel. New glyphs in
`icons.js`: `r-power_plant` (bolt), `r-gas_field` (flame over strata), `r-salt` (crystal), `r-wind_onshore` (the turbine of
§10), `r-windmill`, `w-heritage`, `w-nature`, `w-book`, `w-works`.

**Zoom rules** (z = scale ÷ home fit; the hex radius at the home view on 1440 × 900 is about 7 px):

| Layer | Overview | Closer in |
|---|---|---|
| Resources | below an 11 px hex: two headline energy or mineral sites per province, a closed site counting 40% | every hex's best site; 2 per hex from a 26 px hex, 3 from 42 px; windmills from a 20 px hex (about z 2.9) |
| Wonders | 14 headliners: Port of Rotterdam, Schiphol, the Afsluitdijk, the Oosterscheldekering, and per province its largest UNESCO property by area, else its largest national park (none within 25 km of the first four) | other UNESCO properties, parks ranked 1-8 and Zaanse Schans from 1.3; other water works 1.8; universities and the smaller parks 2; minor sites 3; names from 2.8 |
| Ports, airports | Rotterdam, Amsterdam, Schiphol | the rest from 1.25-1.6; names from 2.8. With the wonders on, Rotterdam and Schiphol are their wonder medallions |
| Railways | main lines | regional from 1.6, freight from 2.6 (weights of §11) |
| Stations | each city's busiest | 15,000 or more from 1.6, all from 2.8 |
| Wind parks | outlines, names, the sparse turbine pattern | parks under 50 km² named from 1.6; turbines fill in by spacing (§10) |

Badge sizes: resources 13-17 px at the overview, then 16-24 px (+5 for the largest of a type); wonders 20-30 px; ports and
airports 13-20 px.

**Layering.** Railways at z 45 draw *inside* the atlas base, after the hex grid and before the rivers (a new `beforeRivers`
step in `base.js`: any layer with z below 50 draws there), clipped to the hex land (`o.clipLand()`), so rivers, water, names
and banners all sit on top. Then stations 52, wind parks 55, wonders 64, ports and airports 66, the resource badges 80 and the
canvas names 90. Rail drops to 60% in lens mode, the parks to 70%.

**Collision** (one registry per cache render, css px): wonders place first, then ports and airports, then the resource
badges. A badge stands on its hex centre, or beside it when that is a city hex or taken; never on another badge, a city dot,
a name or a city banner plate (the plates of the last frame and the neatline notes, moved into the cache: `app.bannerBoxes()`).
A name goes under its badge first, then right, left or above, inside the visible frame. The canvas names avoid the site names
and badges, except the seas and the great lakes (Noordzee, Waddenzee, IJsselmeer), which keep their places.

**Offshore wind** (§10, from `resources.json`): a polygon takes its part's status, so Hollandse Kust West shows VI operating
(dotted, with turbines) and VII under construction (dashed). The turbines are the thinned `turbine_pts` (1.3 km apart),
ordered once by nested Poisson-disc thinning, and **still**: each at its own blade angle, no spin. One name per park, seaward
first.

**Gemini and the frame.** A note on the top neatline at Gemini's true longitude, in the register of the degree labels:
"GEMINI 150 turbines, 55 km north of Schiermonnikoog" (computed from the nearest Dutch land hex, less half a hex; the
prototype measured 56 on the survey coast). It shows while the park lies within 420 px beyond the edge; hovering says so, a
click flies to a point between the park and that coast at 3×, and the camera may now pan that far (`cam.bounds`). City
banners and badges keep clear of the note. **Borssele needed no widening:** the app's home view already holds it on landscape
screens from 1024 px, because the land is framed with room for the coastal banners. The same mechanism gives it a left-edge
note when it is just off screen ("BORSSELE 173 turbines, 26 km north-west of Veere"). As in the prototype, phones draw no notes.

**Tooltip** (the paper read-out of §16): the name, then the value with its unit.

| Under the pointer | Shows |
|---|---|
| Resource badge | name, type (and "closed"), "1,560 MW", "969 km² field area", "15,001 kt of salt produced to date", "21 existing windmills", "221 MW · 56 turbines"; then the hex's other sites |
| Station | name, "175,179 boardings and alightings per workday (2024)" or "No 2024 passenger figure" |
| Port, airport | the map name and CBS's, "79.0 million tonnes of goods handled in 2025" or "68.8 million passengers in 2025", rank |
| Wind park | name, turbines and status, km² |
| Wonder | name, kind, its figure (year inscribed and area, hectares, students, tonnes, passengers, mills), "Click for the wonder card" |
| Neatline note | the park, "Click to fly there" |

**Wonder card** (`ui/wonderCard.js`): the kicker "Wonder · UNESCO World Heritage", the kind's medallion before the name, the
place, a headline figure in the inhabitants' slot, *Why it is a wonder* (the published `rule` text with the pipeline's field
names taken out, "Curated by this project" for Zaanse Schans, and the rank), *About* (`description`, the parts, the UNESCO
page) and the source with its licence. The wonder's hex is outlined in vermilion, and for a property in parts every part's hex
(`extra_cells`): the Limes along the old Rhine, the Waterlinies. Esc, the close button or a click on water closes it.

**City card:** a *Busiest station* row (the name; "N boardings and alightings per workday (2024)" in italic), left out when
there is no figure; the source line adds the station figure. It fills in when `infrastructure.json` arrives after a cold open.

**Province panel:** an *Energy* block from `states.json` `energy`: a bar in the tints, a row per type with its badge, sites
and MW, the mapped total, and the data's note that only mapped sites count. A province with none says so.

**Controls.** *Resources* (and `R`) shows the badges and the wind parks. The Map menu has *Railways*, *Ports & airports* and
*Wonders*, all on by default and kept in the hash (`layers=`). At 375 px the dock still fits, both as icons.

**Almanac:** *Resources* is rewritten for the Netherlands: what shows at which zoom; each type's threshold, description, count
and source; what is left out; and the rules for railways, stations, ports and airports. A new *Wonders* page quotes each rule
with its medallion and its list.

**Measured** (`?perf=1`, 1440 × 900 at dpr 1, home view, everything on): a full cache render takes 63-77 ms.

**Weak or open:**
- The static map knows the banner plates only as they stood in the last frame, so after a zoom a badge can briefly sit under a
  plate until the next render. At mid zoom Kinderdijk's hex lies under Rotterdam's plate, so its medallion stands just below.
- Near Rotterdam the delta works and their names crowd from z 2.8, and small water names (Hollandsch Diep, Oosterschelde) give
  way to badges.
- A property in parts shows them only as the card's outline, not as marks on the map.
- Wikidata still lists Hemweg (1,085 MW, coal/gas) without a closure date, although its coal unit closed in 2019. This is a data
  issue for the pipeline, not the map.
- At the overview the station rings sit beside the city dots and add a little noise there.

## 19. City View, advisors and Explorer (phase 5)

usaciv's City View, Advisors and Explorer are back on (`ext/index.js`), on the same app API and in the same files,
with Dutch content and restyled in ink, paper and vermilion; they are not rewritten. Screenshots:
`p5-cityview-rotterdam.png`, `p5-cityview-utrecht.png`, `p5-advisor-economy.png`, `p5-advisor-land.png`,
`p5-explorer.png` and `p5-phone.png`.

**City View** (`ext/cityView/`, `css/cityview.css`). A click on a city (its banner or its hex) opens it, as in usaciv;
the city card, reached from search, a province's list or a peer chip, has a vermilion *Open City View* button. The hover
cue says so ("Click for the City View"; `ui/tooltip.js` `setCityCue`). URL `#city=<id>&view=city`; Esc or ✕ flies back.

| Part | What it shows | Data |
|---|---|---|
| Header | Kicker "City View · No. 2 of the 40 largest gemeenten"; a hexagonal crest (ink rim, vermilion seal, population); the name in Fell SC 28; province link and role; the **city-type badge** as a ruled ribbon with its district's badge; Inhabitants (date, growth since 2021) and **Gold** with its region note ("GDP of the Rijnmond region, 2024 (provisional)", or "with Nijmegen" for a carried city); rank medals for inhabitants, Gold (of 34), jobs and growth (of 37): the top 3 are vermilion seals, the top 10 a double ink ring | cities.json, districts.json |
| Tabs | Citizens, Districts, Work, Sites (only when the gemeente has any), Peers; sticky under a double rule, the active one vermilion | |
| Citizens | Three chips (65+, born abroad, hbo or university, each beside the Netherlands); the **standout** in a vermilion double-ruled cartouche with its figure in an oval and the file's sentence ("1 in 4 residents in Rotterdam was born outside Europe, against 1 in 9 nationally: 2.3× the national share"; the 14 cities without one show none); five rows of figures: work (20), generations, origins, education and households (10 each), a thin NL bar, a read-out that a hovered or tapped figure fills ("1 in 4 jobs in Rotterdam is in business services, finance or IT; nationally 1 in 4."), and a legend with ▲▼ for specialists | citizens.json |
| Districts | A lead with the badge and its reason; one card per district: a hexagonal plaque (the district's wash, ink rim, glyph), name, description, ×LQ, jobs, jobs above the norm, and the port, university or airport (with 2025 passengers); **the rule on hover** (`districts.js` `ruleFor`, from the catalog and the file's thresholds); districts CBS could not test are named; the eight most specialised industries with their quotient; the schematic note; "How districts are chosen" quotes `rule.text` | districts.json |
| Work | Employee jobs and jobs per 100 inhabitants against the country's 51; jobs by the seven sectors with the national share as a tick and ×LQ; the four job yields with ranks; income, WOZ value, 65+ and hbo/wo as hatched meters with a vermilion tick at the middle of the 40 | citizens.json, cities.json |
| Sites | The gemeente's wonders (star badges) and mapped resources (atlas badges) with value and detail; hover rings the hex in vermilion, a click flies there, and a click on one on the map lights its row | wonders.json, resources.json |
| Peers | The five peers in two sets (size and jobs; wealth and people) with thin bars; a value CBS does not publish reads *n/p* | cities.json |

The **citizen figures** (`figures.js`) are new art in the atlas's manner: iron-gall outlines of about 0.85 px at any
size, a flat hand-coloured wash for the clothes, the shadow side hatched in hairlines, one parchment tone for every face,
and a hatched patch of ground under the feet. Each group carries a Golden Age attribute: a farmer's straw hat and
pitchfork, a worker's cap and hammer, a trader's apron and bale, a merchant's collar and case, a clerk's open book, a
nurse's linen and vermilion cross, a musician's lute; a child with a hoop, a burgher's brimmed hat, an elder with a cane;
a tulip for born here, a travelling case for elsewhere in Europe, a globe for outside Europe; a book or a graduate's cap;
a door, a couple, a parent and child. Washes: work `#7f9a55 #a8693a #d6a640 #4e6b85 #7d5a86 #ece4d2 #b84a3a`; ages ochre
to grey; origins orange `#d98a3a`, slate blue and green.

**Map** (`mapLayer.js`). The gemeente keeps the selection's vermilion outline and wash; the rest goes under a parchment
veil (`render/overlays.js` `dimOthers` is now `rgba(239,229,200,.5)`, not usaciv's slate). Each district stands as a
plaque on a hex of the gemeente: a paper hexagon, its wash pooling at the rim, a ruled ink edge with a hairline inside,
the glyph in ink, and from a 30 px hex its name on a paper label ("Harbour ×2.0", the quotient in vermilion italic).
Plaques are placed per frame on the nearest free hex of the gemeente clear of every banner plate (`app.bannerRect`, new
in main.js); when a small gemeente under a big banner has none left (Utrecht owns 5 hexes), they stand on the land just
outside its border, on hexes of no other of the 40; failing that, in a row in the city's own hex. A key at the top left says the places are
schematic. The view frames the gemeente at a 34 px hex at most. usaciv's glowing, marching border, its "≈ residents per
hex" pills (an estimate) and its land-use pills are gone; no motion was added.

**Advisors** (`ext/advisors/`, `css/advisors.css`). The *Advisors* button in the top bar (usaciv's place, the columned
building glyph) opens the council in a left dock; each advisor is a ledger linked both ways with the map (hover a bar, a
row or a point to outline it; hover the map to find it; drag across a chart to select a group).

| Advisor | Role | Contents |
|---|---|---|
| Economy | the Treasurer | Gold, jobs and Gold per inhabitant; jobs by sector (hover outlines the 8 cities where a sector is largest); Gold by province as circles (area GDP, colour per inhabitant); leaderboards of provinces and cities (cities never on Gold per inhabitant); the specialisation of the 40 in a chosen sector; jobs per 100 inhabitants against growth |
| People | the Keeper of the Census | Growth of the cities or provinces; the country's mix by age, birthplace and household; a density histogram of the 342 gemeenten (by gemeenten or by people); 65+ against born abroad; the map on Density by default, or Aged 65+, Born abroad or growth |
| Housing & Prosperity | the Steward of the Hearth | The extremes (highest income, dearest homes, most owners); WOZ value against income per inhabitant with 8×, 12× and 16× lines; a low-income histogram and table; most owners and most renters among the 40; the map on Income by default |
| Energy & Resources | the Master of the Mills | Mapped power, turbines at sea and gas fields; the mapped power by type; type chips and a megawatt slider that filter the badges; every site; mapped power by province; the Groningen quakes and solar power as lenses; each type's threshold |
| Land | the Dike Reeve | The share below sea level and the highest and lowest hex; heights in 2 m steps in the Height ramp with NAP marked, and all land below NAP or the reclaimed land outlined; land cover; water by kind; each province's make-up with its share below NAP; the map on Height by default |
| Explorer | the Cartographer | See below |

The emblems (`emblems.js`) join the badge family of §18: a paper disc, the advisor's wash at the rim, a ruled ink edge
and the glyph in ink: a merchant's balance, two citizens, a stepped-gable canal house, a windmill, a dike between the sea
and a polder, a compass rose. Washes: ochre, madder, brick, slate blue, verdigris, sea. The charts keep usaciv's kit
(`core/`) in the atlas palette: ramps from the lens palettes (`util.js` `RAMPS`), scatter plots ruled in ink on paper
with Garamond ticks and Fell italic axis titles, and vermilion for the hovered point, the brush and the map beacon.

**Explorer.** Gemeenten (342), cities (40) and provinces (12): a table (sortable, searchable, any columns) and a scatter
plot (any X, Y, size and colour, log axes, drag to select, a lens button where the column has one). The columns are
CBS's own figures for each area; for provinces, three shares summed exactly from their gemeenten (density, aged 65+,
born abroad); for gemeenten and cities, the mean height and land cover of their hexes; for cities, their districts and
citizen shares. A gemeente that is one of the 40 goes by the city's name (Den Haag for 's-Gravenhage).

**Removed.** The Military, Commerce, Culture and Knowledge advisors and their files; the City View's GDP by industry,
workforce by place of residence, commute row, member counties, population sparkline, encampment and banner badges; every
US figure and source line. Culture was not kept: its usaciv charts (faith, wellbeing, disasters, visits) have no honest
Dutch counterpart beyond the lenses the People advisor already offers.

**Rules kept.** A value CBS does not publish is left out. A withheld sector (Arnhem's agriculture and industry, Alphen
aan den Rijn's public sector) leaves that row without figures and names what is withheld, with a hatched swatch and
"withheld by CBS", never 0; a small published share keeps its digits (0.06%, ×0.04). Nothing is estimated: there is no
province income or WOZ value (the gemeente figures do not add up to one) and no national income tile.

**Phone.** The City View is a 58% bottom sheet with the map and its plaques above, and icon tabs with the active one
spelled out; the advisors are a 74% sheet and frame the map in what is left above it; the *Advisors* button fits the
375 px bar.

**Weak or open:**
- A plaque standing just outside a small gemeente (Utrecht's Campus and Tech & media) can read as the neighbour's; only
  the key says the places are schematic.
- The People growth lens covers only the 40 cities, so the other gemeenten are hatched as no data, which reads heavy.
- Jobs counted where the work is done make a city of offices and hospitals look busy; the notes say so but not why.
- The Explorer's colour ramp for Height is a stand-in, not the Height lens's stops.
- Opening an advisor flies the map back to the whole country, as usaciv did.

## 20. City art at high zoom: the city tokens

At near and close zoom (a hex radius of 40 css px or more, about z 2.8 on a laptop) each of the 40 cities is drawn as a
game token on its own hex instead of the dot over the urban stipple (`render/art/cityToken.js`). Below 40 px and in
lens mode nothing changes: the overview is pixel-identical with or without the tokens. Sheets: `cities/final-<city>.png`
(Amsterdam, Rotterdam, Utrecht, Den Haag, Leiden, Zwolle, Almere at a 90 px hex), `cities/final-randstad.png` (50 px
hex) and `cities/final-compare.png` (the seven in a row).

Two directions were on trial: A, "Town plan" (the city from directly above, as in Blaeu's town plans) and B, "Game
token". The owner picked B, toned down; A was dropped because its plans read as a texture rather than a place at game
zoom and cost twice as much to paint. The trial sheets stay as history: `cities/plan-*.png`, `cities/token-*.png`,
`cities/compare.png` and `cities/overview.png`.

**The token.**

| | |
|---|---|
| Plate | One hex plate (0.86 R) on the city's hex, never more: parchment `#ecdfbd`, a shade deeper than the map paper, the province's wash faint at the rim (20%), a fine ink edge (0.7 px at 72%) and a light shadow (17%, 3 px blur). It sits on the map as part of it; the stipple under it is gone. |
| Buildings | Terraced houses with plain, stepped or eaves gables, seen from the south and a little above (fronts true, depth going up and to the right), the east walls and shaded roof slopes hatched, windows from a 70 px hex. Trees round the cluster. |
| Scale | Town, city, large city, metropolis: cluster radius 0.40-0.66 R, more rows, taller houses, flat-roofed blocks and towers from 120k. The metropolises get the largest cluster, on their one plate. |
| Modern | Flat-roofed blocks and towers in light ochre and warm grey washes (`MODERN`), the east third of a tower in a warm shade wash hatched upright, so they match the gabled houses. |
| Walls | The moat and green rampart in plan on the plate, round the cluster, a star where there were bastions. |
| Landmark | In elevation (`cityMarks.js`): the Dom, Martinitoren, Peperbus, Westertoren, a church with its spire elsewhere. |

**Recognisable touches** (`PROFILE`, cheap ones only): Amsterdam's canal-ring fan opening to the IJ; Utrecht's Dom and
Oudegracht; Rotterdam's Erasmusbrug (the bent white pylon and its cables) and its tower cluster; Den Haag's Ridderzaal
on the Hofvijver; Leiden's Burcht where the Oude and Nieuwe Rijn meet, in a star singel; walls for Zwolle,
's-Hertogenbosch, Deventer, Groningen, Maastricht and Breda (and Haarlem, Delft, Alkmaar, Leeuwarden, Amersfoort,
Dordrecht, Nijmegen); Almere, Zoetermeer, Haarlemmermeer and Amstelveen as new towns of slabs and towers (Almere by the
Weerwater), no walls. Everything else comes from the population, the rivers by the hex and a per-city seed.

**How it sits in the map.** `render/art/cityArt.js` (the hook) registers two static layers, so the tokens are part of
the cached map and cost nothing while panning:

| Pass | z | What | Why there |
|---|---|---|---|
| ground | 46 | The plate, walls and waters | After the railways (45), under the rivers: the atlas rivers run over the plate, and the shore ink, borders and names stay on top |
| over | 53 | Every building, the landmark, bridges | Over the rivers and stations, under the wind parks, wonders, ports and resource badges |

The ground pass is clipped to the smoothed land. Houses keep clear of the rivers' ribbons (their half-width at the low
end of the LOD band).

**Banners.** With the tokens on, a city has no dot (the token stands for it; the click target stays on the hex). The
plate goes beside the token's keep-clear box (the plate and the tallest building): above, below, right, left, then the
four corners, first clear of every token, failing that only of its own. Lens mode switches the tokens off and the dot
returns.

**Badges on a city's hex.** Wonder, university, port and airport badges (`ext/layers/layers.js`) and resource badges
(`render/map.js`) on a hex that holds a token stand on the token's rim, never on its buildings: the first free spot of
lower right, lower left, bottom, right, left (`rimSpots`, the badge centre just outside the plate's edge), clear of the
banners and of any other token (`tokenBoxes`, `offTokens`). Their names keep clear of every token and banner, first
under the badge running away from the token. Badges on other hexes are placed as before.

**Caching.** Each city's layout (km geometry) is generated once per LOD (near under a 70 px hex, close from it), then
painted once per pass and zoom bucket (device px per km rounded up to a sixth of an octave, so a sprite is drawn at
most 12% smaller than painted) into the shared sprite cache (`sprites.js`, LRU, 24 Mpx budget), and stamped with one
`drawImage`. The idle warm-up paints the next zoom step's sprites too.

**Measured** (headless Chrome, 1440 × 900 at dpr 1, the Randstad, main thread per static cache render; measured during
the trial with the satellite plates, so an upper bound):

| | Without tokens | With tokens |
|---|---|---|
| Static render, 50 px hex, first time at that zoom / again | 19 / 6-7 ms | 36 / 6-7 ms |
| Static render, 90 px hex, first / again | 3.6 / 3 ms | 16 / 3-4 ms |
| One city sprite | | at most 2.7 ms |
| Frame while panning (median / p90) | 1.4 / 2.3 ms | 1.5 / 2.6 ms |

**Review.** The trial (two rounds) cut B's grey towers and made them fewer and wider. The final round toned the plate
down from bright paper with a double ink rule and a heavy shadow (it read as a sticker) to parchment with a fine rim;
dropped the satellite plates of Amsterdam, Rotterdam and Den Haag (they read as separate towns); moved the badges off
the tokens (Utrecht University's badge covered the Dom); warmed Rotterdam's towers and the modern blocks from cool grey
into the atlas palette; and removed direction A and the `?cityart=` switch. No console errors in a fresh tab.

**Weak or open:**
- A token covers the stipple only on its own hex; the rest of a big city's footprint keeps the map's urban notation.
- The layout changes at the 70 px LOD switch (finer houses, more of them).
- Badge names on a city hex can drop out when the rim and the banner leave no room (they come back as you zoom).
- The site badges keep clear of the banner plates as they stood in the last frame: after a jump in zoom (not an
  animated zoom) the first cache render can leave a name out until the next render.
