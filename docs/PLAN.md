# The Dutch Atlas: product and technical plan

*26 November 2026. Phase 0 is done; all decisions D1–D11 are made (see the table below).*

The idea: draw the real Netherlands as a hex strategy-game map, in the style of Andrej Karpathy's
[usaciv](https://karpathy.ai/usaciv/), with every tile and every number taken from public data.

---

## In one minute

- **Fork usaciv, don't rebuild it.** Its full source code is public under the MIT licence. It is a download
  linked from the in-app "?" panel (`usaciv-source.zip`), and its README says "Forks and experiments are welcome."
  About half of its ~45,000 lines (the map engine, user interface, city view, advisors and data plumbing) can
  be reused almost as is. What has to change is the data layer and the US-specific wording and tile art.
- **v1 is an explorable map, not a game**, the same as usaciv. Gameplay can come later on the same foundation.
- **Game feel first (26 Nov).** It must read as a strategy game at first glance: bold city banners with yields,
  a real yields bar, clear tile types, and obvious things to click. The data is real, but pinpoint accuracy and
  fine-grained data are not the goal. **Gemeente level is fine-grained enough** for lenses, which also keeps the
  pipeline simpler than the neighbourhood and 500 m data this plan first proposed.
- **Map basis:** the Dutch national grid (RD New) with **4.6 km hexes** (decided 26 Nov), giving about 1,931 land
  hexes.
- **The hex is the truth** (decided 26 Nov). Real data decides what each hex *is*: land or water, sea, shallows,
  lake or estuary, province, land cover and height. Everything drawn comes from the hexes, as in usaciv and
  Civ-style games: coasts and lake shores are smoothed hex outlines, borders follow hex edges, and rivers are
  smooth but simplified to suit the hex size. No survey-accurate vector shorelines, tidal flats or dike lines:
  mixing two levels of detail looked wrong and would keep causing edge cases.
- **Cities are the 40 largest gemeenten (municipalities) by population** (decided 26 Nov). Only these get banners
  and city panels. **No estimates:** a figure that isn't published for a city is left out.
- **Gold = GDP, as in usaciv** (decided 26 Nov). Usaciv puts a metro area's GDP on its principal city. We do
  the same with the smallest region CBS publishes GDP for (40 COROP regions plus 19 finer city regions such as
  Amsterdam, Almere, Rijnmond and Stadsgewest Utrecht; table 85924NED, 2024). When two of the 40 cities share a
  region, the larger one carries its Gold. In practice, 34 cities carry their own Gold and 6 share it (e.g. Arnhem's
  is carried by Nijmegen); see `docs/research/gold-regions.json`. The top bar uses the national GDP (2024
  provisional: €1,122 billion).
- **Look and feel: the Golden Age atlas** (style B) with the strategy-game controls of style A on top, restyled
  in ink and paper. Smooth rivers from real geometry. The only motion is the breathing shorelines.
- **The data is there, often finer than in the US:** statistics per neighbourhood and per 500 m grid square,
  open elevation data (CC0) and open topography. Features with no Dutch data (veterans, health insurance,
  broadband, faith, disaster declarations, visitor counts, commuting) are **dropped**. In their place: the rail
  network with the busiest stations, offshore wind parks, historic windmills, locks, bridges and storm-surge
  barriers, and Natura 2000 (section 4.7).
- **Rough effort:** much less new code than Karpathy wrote (about 12–20K lines changed or new, against his 45K).
  The work is mostly Dutch data-wrangling and new tile art. See section 7.

### Decisions you need to make

| # | Decision | Recommendation |
|---|---|---|
| **D1** | Product name | **Decided: The Dutch Atlas** (27 Nov; renamed from the working name "Lage Landen" because the owner wants an English name). No "civ" in the name (section 9). The atlas title on the map can stay "Kaart der Nederlanden". |
| **D2** | Language | **Decided:** English interface with Dutch place and water names. |
| **D3** | Personal or work project | **Decided:** personal project. |
| **D4** | Hosting | Any free static host (GitHub Pages, Netlify, Cloudflare Pages). Pick one before phase 6; nothing is pushed or published until you say so. |
| **D5** | v1 scope | **Decided:** explorable map only (section 2). |
| **D6** | Hex size | **Decided:** 4.6 km across (section 3.2). |
| **D7** | What a "city" is | **Decided:** the 40 largest gemeenten by population; no estimated figures (section 4.2). |
| **D8** | Visual style | **Decided:** Golden Age atlas (B) with style A's controls, plus subtle motion (section 6). |
| **D9** | Caribbean Netherlands | **Decided:** leave out of v1; add later as insets. |
| **D10** | Military layer | **Decided:** leave out. Usaciv's forts, restricted ground and Military advisor are removed in the fork. |
| **D11** | Fork set-up | **Done (26 Nov):** local Git repository in `C:\dev\Civilisation Game`. The first commit is the unmodified usaciv snapshot (sha256 recorded in the commit message), the second adds these docs. No remote yet. |

### Words used in this plan

| Term | Meaning |
|---|---|
| Hex / tile | One six-sided cell of the map. |
| Projection | How the round earth is flattened onto a map. |
| Lens | A map mode that recolours every tile by one statistic, such as income. |
| Yield | A game-style number (Food, Production, Gold, Science, Culture) tied to a real statistic. |
| Gemeente | Municipality (342 in 2026). **Wijk / buurt**: district / neighbourhood inside a gemeente. |
| COROP | A set of 40 statistical regions grouped around regional centres (1970s design, still CBS's main sub-provincial level). |
| CBS / StatLine | Statistics Netherlands and its open table database (machine-readable through an "OData" web API). |
| PDOK | The government's open map-data platform. |
| WCS / WFS | Standard web services that return map data (rasters / shapes) on request, so you don't download whole files. |
| GeoPackage | A single-file map-data format (an SQLite database). |
| CC0 / CC BY 4.0 | Open licences. CC0: no conditions. CC BY: free use if you credit the source. |
| Pipeline | The scripts that download public data and turn it into the files the map loads. |
| Static site | A website that is only files. It can be hosted anywhere cheaply, with no server code. |

---

## 1. What we found in usaciv's source code

**Where it is.** The help panel ("?") on the live site says: *Source code: usaciv-source.zip (MIT; run it with uv,
see its README)*. The file is at <https://karpathy.ai/usaciv/usaciv-source.zip> (8 MB, dated 26 Nov 2026). It is a
**snapshot zip, not a Git repository.** There is no issue tracker and no stream of upstream updates. We would own
our fork outright.

**Licence.** MIT, © 2026 Andrej Karpathy. That covers the code only, not the data. We must keep the MIT notice in
our copy. The README also disclaims affiliation with any game publisher; we should keep an equivalent line.

**Architecture.** This was checked by reading the README, the licence, the full Python pipeline and the JavaScript
frontend from the zip.

| Part | What it is | Size (lines) | For the Dutch version |
|---|---|---|---|
| Pipeline plumbing | Python 3.11+ using **only the standard library**, run with `uv`. Handles cached downloads with a provenance log (URL, checksum, date), build ordering, a data-quality gate (`check`), and packaging. | ~2,000 | Keep |
| Source adapters | One module per publisher (31 US sources: Census, BEA, NOAA, USGS, EIA and others) | ~3,400 | **Replace** with ~25–30 Dutch adapters |
| Builders | Put the sources onto hexes: world, states, counties, cities, yields, lenses, resources, districts, citizens, wonders, military, trade, infrastructure, disasters | ~5,900 | **Rework** most |
| Tests | Standard `unittest` | ~2,600 | Adapt |
| App shell and UI | Plain JavaScript modules and **Canvas 2D**. No framework, no npm, no build step. Includes camera, panels, search, shareable URLs, Almanac. | ~6,400 | Keep; rename US wording |
| Map renderer and tile art | All art drawn in code (terrain, water, cities, icons) | ~9,300 (of which art ~7,600) | Keep the engine. Add new Dutch tile art, or replace the art layer if the chosen style needs it |
| Extensions | City View, Advisors, Explorer and map layers, built on a small documented "app API" | ~9,100 | Keep the frameworks; rewrite US-specific content |
| Dev tools | Art gallery and in-browser trailer maker | ~3,500 | Optional |
| Data | ~15 JSON files (~6 MB). Every file's shape is documented in `docs/DATA_CONTRACTS.md` | — | Same formats |

Totals: about 13.9K lines of Python, 28.3K of JavaScript, 1.6K of CSS/HTML and 1.1K of documentation. That matches
the ~45K lines reported.

**How the data flows:** *source → tidy interim file → builder → web data → quality check.* The Almanac's
bibliography is generated from the download log, so attribution stays accurate automatically.

**Useful details for us:**

- **Hex size is a single setting** (`HEX_RADIUS_KM = 25`). The live map has 117 × 90 = 10,530 cells, of which
  4,807 are US land. Only 2,506 of the 3,109 counties own a hex; the rest exist only in tables and the Explorer.
- **No GIS software is needed.** Elevation and land cover are requested **already resampled** from public web
  services (NOAA ERDDAP, MRLC WCS). The same trick works with the Dutch elevation service (section 4.1).
- **US-specific parts:** the Albers projection, about 530 code lines mentioning "state", 250 "county" and 260
  "metro", US number and dollar formatting, terrain art tuned to US landscapes (mesas, Great Basin, snowy
  ranges), and the content of the advisor screens.

**Verdict: fork.** Roughly 20K lines carry over almost unchanged and 15K need rework. The 31 data adapters are
replaced. Rebuilding from scratch would repeat Karpathy's whole 45K-line effort without any benefit.
The data contracts, the quality gate and the provenance-tracking Almanac are exactly what a "real data" product
needs, and they already exist.

---

## 2. Scope: v1 versus later

**Recommendation: v1 is an explorable data map, like usaciv.** Gameplay (turns, units, rules, AI opponents, saved
games) is a different product with its own design and balancing work, and it is substantial. The map has to exist
first anyway, and it shows quickly whether people find the idea appealing.

| In v1 | Later (v2+) | Not planned |
|---|---|---|
| Hex map of European NL: terrain, water, polders, provinces and gemeenten, BE/DE under fog | Caribbean Netherlands insets | Real-time or multiplayer play |
| City banners (gemeenten) with population and yields | Time slider: neighbourhood key figures exist yearly back to 2004 | Anything that needs a server |
| Province and city panels with ranks; search; shareable URLs | Elections lens (Kiesraad results; not verified) | |
| ~18 lenses, including Dutch-specific ones | "What if there were no dikes?" sea-level toy based on elevation (needs a careful disclaimer) | |
| Resources: gas, salt, wind (land and sea), solar, farming | Gameplay prototype (e.g. a "keep the polders dry" scenario); "reclaimed land" overlay (data already built) | |
| Ports, airports, rail network, wonders, national parks, universities | Second language (if v1 has only one) | |
| City View (districts, citizens), Advisors, Explorer, Almanac | | |

**If time is short:** phases 1–3 (map, cities and yields, lenses) are already a shareable product. Resources,
wonders and the City View can follow.

---

## 3. Map basis

### 3.1 Projection: RD New (EPSG:28992)

RD ("Rijksdriehoeksmeting") is the Dutch national grid. Coordinates are in metres, and all of European NL has
positive x and y. **Most Dutch sources (CBS, PDOK, Kadaster, AHN) are already published in RD**, so they need no
conversion. Global data (Natural Earth outlines, offshore positions) can be converted with published approximation
formulas, which keeps the pipeline free of GIS libraries. RD is not equal-area like usaciv's Albers projection,
but at the scale of the Netherlands the area distortion is negligible.

### 3.2 Hex size

The Netherlands has **33,647 km² of land** and 7,896 km² of water (CBS, 2025). 50 km hexes would leave only about
a dozen land tiles, so the hexes must shrink about tenfold or more. Usaciv's hexes are about 1,624 km².

| Option (corner to corner) | Hex area | Land hexes (approx.) | Total cells* | Gemeenten smaller than one hex | Feel |
|---|---|---|---|---|---|
| 5 km | 16.2 km² | ~2,100 | ~8,100 | ~25 | Chunky and game-like, but the thin Wadden islands, the Zeeland channels and small gemeenten disappear |
| 4 km | 10.4 km² | ~3,200 | ~12,700 | ~7 | Close to usaciv's total cell count |
| **3 km (recommended)** | 5.8 km² | **~5,800** | ~22,400 | **0** | Similar land detail to usaciv; the delta, the islands and the IJsselmeer shoreline read correctly |

\* The total includes water and fog cells for a map frame of roughly 320 × 400 km: European NL plus about 30 km
into Belgium and Germany and up to ~100 km into the North Sea. The smallest gemeente by land area is Westervoort
(~7 km²). Real counts will differ by about ±10% depending on the coastline rules.

**Decided (26 Nov): 4.6 km across** (flat side to flat side; about 5.3 km corner to corner, ~18 km² per hex,
about 1,800 land hexes). With only 40 city banners, hexes no longer need to be small enough for every gemeente.
The larger hexes look more like a game board, and the prototype's textures are tuned for them. Coasts follow the
hexes (smoothed), so the Wadden islands and Zeeland look chunkier than on a survey map, but still recognisable;
the islands rule keeps every inhabited island on the map. The table and reasoning below are kept for reference.

**Why 3 km:** it is the largest common size at which every gemeente can own at least one hex, and gemeente lenses
are a core feature. The cost is about twice usaciv's cell count. The renderer caches the map, so this should be
fine, but it is a performance item to test early (section 8). The size is one setting and stays easy to change.

### 3.3 Water, land and borders: the Dutch special cases

| Feature | Plan |
|---|---|
| **IJsselmeer and Markermeer** | Freshwater "lake" hexes (~100 at 4.6 km). They belong to no gemeente, even though gemeente boundaries extend into the water. |
| **Wadden Sea** | Estuary/tidal water hexes with a light shallow-water tint. No drawn tidal flats (hex-first, 26 Nov). |
| **Narrow waters and specks** | Waters narrower than a hex become a continuous one-hex channel if they matter to the map's shape (the Randmeren keep Flevoland an island; Haringvliet, Hollandsch Diep, Volkerak). Leftover one-hex water specks and border gaps become land. The rules are in `tables.water_cleanup`. |
| **Wadden islands** | Usaciv's rule ("land if ≥4 of 7 sample points are land") would drop Vlieland. Add a rule that every inhabited island keeps at least one hex. |
| **Zeeland delta** | Westerschelde and Oosterschelde as estuary/sea, Grevelingen and Veerse Meer as lakes. Islands from land/water data. |
| **Dams and barriers** (Afsluitdijk, Houtribdijk, Delta Works) | Too thin to be land hexes (about 100 m wide). Draw each as one clean, schematic line across the water, like a game "improvement", and make them wonders (section 4.5). |
| **North Sea** | Usaciv's "coast = shallower than 200 m" would make the whole North Sea coast. Use Dutch thresholds instead (e.g. under 20 m = coastal). Offshore wind farms within ~100 km are inside the frame; zones further out (e.g. Doggerbank) are cut. |
| **Rivers** (Rijn, Waal, IJssel, Maas) | Drawn as lines through hexes, as usaciv does. |
| **Land below sea level** | About 26% of the country is below sea level and 59% is flood-prone (PBL). A hex whose mean AHN height is below NAP (the Dutch sea-level reference) gets a "polder" flag, with dike art at polder edges and a "Height vs NAP" lens. |
| **Reclaimed land** | Flevoland and Maasvlakte appear naturally from current elevation and land-cover data. A per-hex `reclaimed` flag (RCE droogmakerijen, 155 hexes) is in `world.json`, but **it doesn't change the tiles** (decided 26 Nov). It's kept for a possible "reclaimed land" overlay later. |
| **Belgium and Germany** | Under fog, like Canada and Mexico in usaciv, with outlines from Natural Earth (public domain). Zeeuws-Vlaanderen is reached only via Belgium; that is fine. The Baarle-Nassau enclaves are below hex size and are ignored. |

### 3.4 Relief

The Netherlands is flat, so usaciv's thresholds (hills from 85 m of height variation within a hex) would make every
tile "flat". Use Dutch classes instead: **polder** (below NAP), **flat**, **dunes** (coastal dunes, from land
cover), and **hills** (Veluwe, Utrechtse Heuvelrug, South Limburg up to ~322 m), with thresholds of a few to
tens of metres. There is no "mountains" class.

### 3.5 Caribbean Netherlands (Bonaire, Sint Eustatius, Saba)

**Recommendation: not in v1.** CBS publishes separate tables for them (e.g. population tables 85723NED and
83698NED, airports 82332NED), but they are absent from the main sources: no AHN elevation, no neighbourhood key
figures, no land-cover file. That means a separate mini-pipeline. Add them later as insets, the way usaciv plans
insets for Alaska and Hawaii. At 4.6 km, Bonaire would be about 16 hexes, and Statia and Saba about 1 each, so the insets would need a finer grid.

---

## 4. Translation table (usaciv concept → Dutch equivalent → source)

"Checked" means the source was confirmed online today: through the CBS OData catalogue, a service's capabilities
document, or the publisher's or open-data portal's page. "partly" means it exists but a detail (format, licence or
exact content) was not confirmed. "no" means the plan relies on prior knowledge. CBS StatLine tables are
CC BY 4.0, available as JSON or CSV through the OData API, and free with no API key.

### 4.1 Geography and terrain

| usaciv | Dutch equivalent | Source (publisher) | Level | Licence | Format | Freshness | Checked |
|---|---|---|---|---|---|---|---|
| State (48) | **Province (12)** | [CBS gebiedsindelingen via PDOK](https://api.pdok.nl/cbs/gebiedsindelingen/ogc/v1) | Province, COROP, gemeente, wijk, buurt | CC BY 4.0 (CBS standard; not confirmed on this service) | GeoJSON via OGC API | 2016–now, updated twice a year | partly |
| County (3,109) | **Gemeente (342)**. Wijk/buurt and 500 m squares sharpen the lenses | Same, plus [Kerncijfers wijken en buurten 2025 (86165NED)](https://www.cbs.nl/nl-nl/cijfers/detail/86165NED) | Gemeente, wijk, buurt | CC BY 4.0 | OData JSON | 2025 data, updated Jun 2026 (quarterly) | yes |
| (finer than county) | **500 m and 100 m grid squares** (population, age, origin, housing) | [CBS vierkantstatistieken](https://www.cbs.nl/nl-nl/dossier/nederland-regionaal/geografische-data/kaart-van-500-meter-bij-500-meter-met-statistieken), [PDOK 500 m API](https://api.pdok.nl/cbs/vierkantstatistieken500m/ogc/v1) | 500 m (whole country); 100 m (inhabited areas only) | CC BY | GeoPackage, OGC API | Reference dates 1 Jan 2023–2025 | yes |
| ETOPO1 elevation | **AHN (national laser elevation)** | [Rijkswaterstaat AHN WCS on PDOK](https://service.pdok.nl/rws/ahn/wcs/v1_0?service=WCS&request=GetCapabilities&version=2.0.1): coverages `dtm_05m` and `dsm_05m` | 0.5 m source, requested downsampled | **CC0** | GeoTIFF or PNG | Current | yes (server-side downsampling not tested) |
| ETOPO1 ocean depth | **EMODnet Bathymetry** (North Sea, Wadden Sea) | [EMODnet](https://emodnet.ec.europa.eu/bathymetry) | ~115 m | CC BY 4.0 (one product record) | WCS, GeoTIFF | DTM 2024 | partly |
| NLCD land cover | **BBG (Bestand Bodemgebruik)**, which has a greenhouse class | [CBS BBG](https://www.cbs.nl/nl-nl/dossier/nederland-regionaal/geografische-data/natuur-en-milieu/bestand-bodemgebruik); [BBG 2017 on PDOK](https://api.pdok.nl/cbs/bestand-bodemgebruik-2017/ogc/v1) | Parcels (vector) | CC BY 4.0 (PDOK, for 2017) | GeoPackage, OGC API | 2017 on PDOK; newer 2020/2022 editions per CBS | partly |
| (crop detail) | **LGN2024**: 51 classes, separating bulbs, maize, grass and more | [WUR LGN2024](https://research.wur.nl/en/datasets/landelijk-grondgebruik-nederland-2024-lgn2024/) | 5 m raster | **Unclear:** LGN2023 is listed as both CC BY 4.0 and CC BY-SA 4.0 | Raster | 2024 | partly |
| (alternative) | **BRT Top10NL** topography | [Kadaster Top10NL](https://www.kadaster.nl/-/top10nl), [PDOK API](https://api.pdok.nl/brt/top10nl/ogc/v1) | 1:10,000 vector | CC BY 4.0 (credit "CC-BY Kadaster") | GeoPackage, GML | Current | yes |
| (fallback; fog areas) | **CORINE Land Cover 2018** | [Copernicus CLC2018](https://land.copernicus.eu/en/products/corine-land-cover/clc2018) | 100 m, 44 classes | Free and open with attribution | Raster, vector | 2018 | partly |
| Natural Earth (neighbours, rivers) | Same | Natural Earth (as in usaciv) | 1:10m | Public domain | Shapefile | — | yes (from usaciv README) |

**Land-cover recommendation:** use BBG as the base, because it is open, CC BY and has a greenhouse class. Crop
detail (bulb fields) and a soil-type layer were considered and dropped on 26 Nov, so LGN isn't needed and its
licence question goes away. Top10NL is the most current option but its national file is large.

### 4.2 Cities, economy and yields

**Decision (26 Nov): the 40 largest gemeenten get city banners and panels.** The rest of the country is still
fully covered by the lenses, which colour each hex by its gemeente's figure (gemeente level is enough, decided
26 Nov). A city panel shows only
figures CBS publishes for that gemeente. Anything missing is left out, never estimated. The options below
are kept for reference.

The list and figures are in [`docs/research/cities-top40.json`](research/cities-top40.json) (population at
1 January 2026; Amsterdam is #1 with 941,927 and Hoeksche Waard is #40). Coverage of the 40 cities:

- **All 40:** population, province, share 65+, average WOZ home value, income per inhabitant, share with
  higher education, and jobs in total, information + professional services, and culture.
- **39 of 40:** industry and construction jobs (Arnhem's figure is suppressed by CBS).
- **38 of 40:** 5-year population change (left out for Land van Cuijk and Purmerend, whose borders changed in 2022).
- **29 of 40:** agriculture jobs (CBS rounds small numbers to 0, and we don't show a made-up zero).

Things to settle before the build:

- **Fixed reference date.** Dijk en Waard (#41) is only 34 residents behind #40, so the list must use one
  stated date (1 January 2026).
- **Income table.** Income per inhabitant comes from the 2024 edition of the neighbourhood figures, because the 2025
  edition is empty at gemeente level.
- **Banner positions.** These currently come from OpenStreetMap landmarks such as the Dam and the Domtoren. To keep
  OpenStreetMap out of the product, take them from Kadaster's BAG (the national building and address register) or
  pick them by hand.

**City unit (D7).** Usaciv's cities are 524 US metro areas, each a group of counties.

| Option | Count | Pros | Cons |
|---|---|---|---|
| **A. Gemeente (recommended)** | 342 (96 with ≥50,000 inhabitants, 32 with ≥100,000) | Names people know (Leiden, Delft and Haarlem all get banners). Richest data: jobs by sector and every neighbourhood figure. A similar count to usaciv. | GDP must be estimated (marked ≈). Suburbs such as Amstelveen and Zaanstad are separate cities, which matches how Dutch people think of them. Merged rural gemeenten (e.g. Súdwest-Fryslân) get one banner. |
| B. COROP region | 40 | Exact GDP; the same structure as usaciv (region = group of gemeenten) | Only 40 banners; odd names ("Overig Groningen"); Leiden and Delft vanish into regions |
| C. Functional Urban Area (Eurostat) | ~35–40 (not checked) | Commute-based, the closest analogue to US metros | Rural areas have none; few Dutch statistics are published per FUA |
| D. Woonplaats (town or village) | ~2,500 ([86312NED](https://opendata.cbs.nl/ODataApi/OData/86312NED)) | Finest; good for placing village art | Too many banners; almost no statistics at this level |

Banners would appear by population as you zoom in. Each banner sits at the gemeente's population-weighted centre,
computed from the 500 m squares. COROP becomes a "region" grouping in panels.

| usaciv | Dutch equivalent | Source | Level | Freshness | Checked |
|---|---|---|---|---|---|
| ACS population and demographics | Kerncijfers wijken en buurten (population, age bands, origin, households, housing, energy, education, income, poverty, benefits, cars, distance to services, area) | [86165NED](https://www.cbs.nl/nl-nl/cijfers/detail/86165NED) (~150 variables) | Gemeente, wijk, buurt | 2025 | yes |
| Census population estimates (growth) | Regionale kerncijfers Nederland | [70072ned](https://opendata.cbs.nl/ODataApi/OData/70072ned) | Gemeente, COROP, province | 1995–2026 | yes |
| **Gold = GDP (BEA, by county)** | **GDP of the smallest published region around the city** (COROP or the finer city regions), carried by its largest city, as usaciv does with metro areas. Never split or estimated | [85924NED](https://www.cbs.nl/nl-nl/cijfers/detail/85924NED) (GDP); [85925NED](https://www.cbs.nl/nl-nl/cijfers/detail/85925NED) (value added by industry) | **COROP (40)**, province | 1995–2024 | yes |
| **Food** = agriculture jobs | Jobs in SBI A (agriculture, forestry, fishing) | [83582NED](https://www.cbs.nl/nl-nl/cijfers/detail/83582NED) (employee jobs by industry) | Gemeente, COROP, province | 2010–2025, updated Oct 2026 | yes |
| **Production** = manufacturing, construction, mining | SBI B–F | Same | Same | Same | yes |
| **Science** = professional, scientific, technical + information | SBI J + M | Same | Same | Same | yes |
| **Culture** = arts and entertainment | SBI R (culture, sport, recreation) | Same | Same | Same | yes |
| Districts (BLS QCEW specialisations) | Location quotients from the same jobs table, giving "Harbor", "Campus", "Industrial zone", "Logistics hub" (H), "Government city" (O), "Finance" (K), "Tourism" (I), and "Greenhouse district" (A plus greenhouse area) | 83582NED + 80781ned | Gemeente | 2025 | yes |
| Citizens (ACS workforce mix) | Age bands, origin, education level, income groups and benefits | 86165NED | Gemeente | 2025 | yes |

**Caveats to show in the app:**

1. Dutch job counts are **employee jobs at the place of work**. Usaciv counts people where they live, and includes
   the self-employed. Most Dutch farmers and many artists are self-employed, so Food and Culture are undercounted.
   Show the number of farms (80781ned) alongside.
2. CBS publishes jobs only at the **industry-letter level**, which is coarser than US data. Something as specific
   as Detroit's "Motor city" cannot be detected.
3. A city's Gold is the GDP of its region (like a US metro), and the card says which region. Cities that share a
   region with a larger city show no Gold of their own and say which city carries it.

### 4.3 Lenses

| usaciv lens | Dutch source | Level | Status |
|---|---|---|---|
| Population density | Kerncijfers + 500 m squares | Buurt / 500 m | **Yes**, finer than the US version |
| Median age | Kerncijfers has 5 age bands only. Show "share 65+", or estimate the median | Buurt | Adapted |
| Born abroad | Kerncijfers origin (born NL / Europe / outside Europe) | Buurt | Yes |
| Veterans | National totals only | — | **Dropped** |
| Income | Average income per inhabitant | Buurt | Yes |
| Home value | WOZ value (official property valuation) | Buurt | Yes |
| Poverty | "Personen in armoede" (persons in poverty) | Buurt | Yes |
| Degrees | Education level: higher professional or university | Buurt | Yes |
| Broadband | No confirmed open download | — | **Dropped** |
| Commute | Data exists ([85481NED](https://opendata.cbs.nl/ODataApi/OData/85481NED), between any two gemeenten) | Gemeente to gemeente | **Dropped** (26 Nov; not a priority) |
| Homeowners | Share of owner-occupied homes | Buurt | Yes |
| Uninsured | Health insurance is compulsory, so this is near zero | — | **Dropped** |
| Wellbeing | RIVM Gezondheidsmonitor 2024 ([50142NED](https://statline.rivm.nl/#/RIVM/nl/dataset/50142NED/table)); modelled neighbourhood version 50150NED. CC BY 4.0; next edition ~2029 | Gemeente; modelled buurt | Yes |
| Faith / largest tradition | CBS [83288NED](https://opendata.cbs.nl/ODataApi/OData/83288NED) | Province, 2010–2015 only | **Dropped**: re-checked 26 Nov, no open gemeente-level religion data after 2015 (CBS published 2010–2015 gemeente maps only as a PDF) |
| Politics, left–right (asked for 26 Nov) | Votes per gemeente: Kiesraad 2025 (CC0). Party left–right positions: only CHES 2024 is current, but it states **no licence** and lacks JA21 and 50PLUS (~8% of votes) | Gemeente | **Left out.** It could return if the CHES team grants permission; details in `docs/research/overlays.md` |
| Disasters | KNMI earthquakes + flood-risk maps (section 4.5) | Points / raster | Redesigned |
| Forest / Farmland / Built-up | Land cover (BBG / LGN) | Hex | Yes |

**Dutch-specific lenses worth adding** (all checked unless marked):

| Lens | Source | Level |
|---|---|---|
| **Height vs NAP** (sea level) | AHN, CC0 | Hex |
| **Flood risk** | [Overstromingsrisicokaarten](https://data.overheid.nl/dataset/13224-overstromingsrisicokaarten) (CC0, WMS map images only); LIWO has no download found | Raster (partly checked) |
| **Earthquakes** (gas extraction) | KNMI catalogue | Points |
| **Gas-free homes / gas use per home** | Kerncijfers | Buurt |
| **Solar** | Kerncijfers (homes with solar) + [85005NED](https://opendata.cbs.nl/ODataApi/OData/85005NED) (capacity per gemeente, 2019–2025) | Buurt / gemeente |
| **Livestock and greenhouses** | [80781ned](https://opendata.cbs.nl/ODataApi/OData/80781ned): cows, pigs, chickens, bulbs, glasshouse crops | Gemeente |
| **EV chargers / cars per household** | Kerncijfers | Buurt |
| **Cycling** | Mobility survey 84709NED | **Province only** |
| Energy labels | RVO EP-Online needs a personal API key whose terms forbid sharing it | **Not for v1** |

### 4.4 Resources and infrastructure

| usaciv | Dutch equivalent | Source | Licence | Freshness | Checked |
|---|---|---|---|---|---|
| Oil and gas shale plays | **Gas fields** (Groningen shown as closed: production ended by law on 19 April 2024) | [TNO oil and gas fields (INSPIRE), WFS](https://data.overheid.nl/dataset/56867-olie--en-gasvelden-onder-inspire); production per field from [NLOG](https://nlog.nl/en) | CC0 | Dec 2025 | yes (production file format not checked) |
| Mines | **Salt fields and wells** | [TNO salt (INSPIRE), WFS](https://data.overheid.nl/dataset/13112-zoutvelden-en-zoutproductieputten-onder-inspire) | CC0 | Dec 2025 | yes |
| (none) | **Sand extraction** in the North Sea | Rijkswaterstaat | — | — | no |
| Wind (per hex) | **Offshore wind farms and zones** | [Rijkswaterstaat Windparken Noordzee](https://data.overheid.nl/dataset/29547-windparken-noordzee--nederlands-continentaal-plat-); [wind energy areas WFS](https://geo.rijkswaterstaat.nl/services/ogc/gdr/windenergiegebieden/ows?service=WFS&request=getcapabilities&version=2.0.0); status from [RVO](https://www.rvo.nl/onderwerpen/windenergie-op-zee/nieuwe-windparken-op-zee) (4.7 GW operating in 2023) | CC0 | Aug 2026 | yes |
| Wind (per hex) | **Onshore turbines** | [RIVM Windturbines](https://data.overheid.nl/dataset/54341-windturbines---vermogen) (WFS); capacity by province [70960ned](https://opendata.cbs.nl/ODataApi/OData/70960ned) | Public domain | Current | yes |
| Solar (per hex) | Solar capacity | 85005NED (gemeente) | CC BY 4.0 | 2025 | yes |
| Power plants (EIA-860M) | Gas, coal, nuclear (Borssele), biomass plants | **No current official open register found.** [OPSD power plants](https://data.open-power-system-data.org/conventional_power_plants/) dates from 2020 and its data licence is unclear | — | 2020 | **Gap**: curate a short list by hand, with sources |
| (Civ "bonus resources") | **Farming**: dairy cows, pigs, chickens, flower bulbs, greenhouses, potatoes, sugar beet | 80781ned | CC BY 4.0 | 2000–2025 | yes |
| Ports (USACE tonnage) | Sea ports by tonnage handled (Rotterdam, Amsterdam, North Sea Port, Groningen Seaports, and others) | [85598NED](https://opendata.cbs.nl/ODataApi/OData/85598NED) | CC BY 4.0 | to Q2 2026 | yes |
| Airports (FAA) | 5 airports of national importance (Schiphol, Eindhoven, Rotterdam The Hague, Maastricht, Groningen) | [37478hvv](https://www.cbs.nl/nl-nl/cijfers/detail/37478hvv) | CC BY 4.0 | to Oct 2026 | yes |
| Roads | Natural Earth (as usaciv); for more detail, the national road file NWB | — | — | — | no |
| Rail | **ProRail rail network and stations** via PDOK; workday station boardings (NS figures via Provincie Zuid-Holland) | [PDOK spoorwegen](https://service.pdok.nl/prorail/spoorwegen/wfs/v1_0) | CC0 | 2024 | yes |
| Trade routes (FAF5, metro to metro) | Road freight **province to province** + inland shipping flows | [83082NED](https://opendata.cbs.nl/ODataApi/OData/83082NED), [85526NED](https://opendata.cbs.nl/ODataApi/OData/85526NED) | CC BY 4.0 | 2025 | yes; **coarser than the US** |
| Military bases (DoD MIRTA) | Military areas | [Rijkswaterstaat "Militaire gebieden"](https://data.overheid.nl/en/dataset/17694-militaire-gebieden) (CC0, WMS/WFS); land sites via spatial-planning rules (not checked) | CC0 | — | partly. **Gap**: personnel per location |

### 4.5 Wonders, heritage and disasters

Wonders must follow a **published rule**, as in usaciv.

| Wonder group | Rule | Source | Checked |
|---|---|---|---|
| **Delta Works + Zuiderzee Works** (Afsluitdijk, Oosterscheldekering, Maeslantkering…) | On the American Society of Civil Engineers' 1994 "Seven Wonders of the Modern World" (as "Netherlands North Sea Protection Works") | ASCE list | partly (secondary sources only; ASCE's own page not opened) |
| **UNESCO World Heritage** | All inscribed sites: 12 in NL (13 in the Kingdom, including Willemstad, Curaçao) | [RCE](https://english.cultureelerfgoed.nl/topics/world-heritage-in-the-netherlands); RCE linked data (CC BY 4.0) | yes |
| **National parks** | All 22. Hollandse Duinen became the 22nd on 28 April 2026 | [Rijksoverheid](https://www.rijksoverheid.nl/onderwerpen/natuur-en-biodiversiteit/nieuws/2026/04/28/nederland-nieuw-nationaal-park-rijker-de-hollandse-duinen); [boundaries dataset](https://data.overheid.nl/dataset/65707-nationale-parken--inspire-geharmoniseerd-) (lists 21) | yes. **Gap**: no national visitor counts (usaciv ranked parks by visitors) |
| **Universities** | Top N research universities by enrolment (or research income) | [DUO open data](https://duo.nl/open_onderwijsdata/hoger-onderwijs/aantal-studenten/studenten-wo.jsp) (CC0) | yes for students; partly for income (per-board finance files) |
| **Economic wonders** | Largest port by tonnage, busiest airport | 85598NED, 37478hvv | yes |
| Heritage density (lens) | Rijksmonumenten (national monuments) per hex | [RCE linked data](https://data.overheid.nl/dataset/linked-data-rce) (CC BY 4.0) | yes |
| Museums | Visitors per museum | Not open; CBS has totals only | **Gap** |

| usaciv disasters | Dutch equivalent | Source | Checked |
|---|---|---|---|
| FEMA disaster declarations | **No equivalent register.** Use events instead: KNMI earthquakes (induced quakes in Groningen) | KNMI earthquake catalogue through its [FDSN service](https://rdsa.knmi.nl) (CC BY 4.0; the old Data Platform version was deprecated in Dec 2024) | yes |
| NOAA billion-dollar disasters | Flood risk maps; historic floods (1953, 1995, Limburg 2021) as curated events | Overstromingsrisicokaarten (CC0, map images only); historic flood outlines not checked | partly |

### 4.6 Gaps at a glance

**Dropped (decided 26 Nov), because no open Dutch data exists:** veterans, health-insurance coverage, broadband,
faith, disaster declarations, national-park and museum visitor counts, military personnel by location, and land
subsidence (the national map needs written permission). The military-areas layer stays only if D10 says yes.
Power plants have no official register, so they become a short hand-curated list with a source per plant
(Wikidata, CC0, has 226 plants as a starting point).

Available only at a coarser level: **GDP (COROP and city regions; carried by each region's largest city), cycling (province), freight
flows (province)**.

### 4.7 Additions: interesting Dutch data in place of what was dropped

Full details, URLs and verification notes are in [`docs/research/extra-data.md`](research/extra-data.md). The ones
recommended for v1:

| Addition | Shows on the map | Licence | Motion it enables | Effort |
|---|---|---|---|---|
| **Rail network and stations** (ProRail via PDOK; workday boardings per station, 2024) | A quiet engraved rail layer; "busiest station" fact on each city card | CC0 | None; rail stays a supporting layer | Small |
| **Offshore wind parks** (Rijkswaterstaat: about 24 parks with outlines and status, about 745 turbines) | Parks as outlined areas with a thinned-out set of turbines; operational versus under construction | CC0 | Turbines turning | Small |
| **National power mix** (Energy-Charts) | Optional "power weather" in the top bar | Licence to confirm | Turbine speed following real wind output | Small |
| **Windmills** (RCE, 1,872 existing mills) | Mills as landmarks; Kinderdijk and Zaanse Schans as wonders | Public domain mark | Sails turning | Small |
| **Locks, bridges, storm-surge barriers, ferry terminals** (Rijkswaterstaat FIS) | Infrastructure landmarks; Maeslantkering as a wonder | CC0 | None planned | Small–medium |
| **Natura 2000** (209 areas) | Nature lens | CC0 | — | Small |

**Dropped (26 Nov):** tides and water levels, commuter flows, primary flood defences, crop parcels (tulip fields),
the soil map, Rijksmonumenten, nitrogen deposition, and the Elfstedentocht with terpen and wierden. Details stay in
`docs/research/extra-data.md` in case any of them come back.

**Worth considering later:** ship density at sea (EMODnet, monthly), the KNMI weather lens (needs a free key), air
quality, oldest buildings (BAG), and live road traffic (NDW; large). **Leave out:** election results. They are open (CC0),
but colouring the map by party reads as a statement. If used at all, show only neutral facts such as turnout.

**Live data on a static site:** if the live power mix is used, its values change every 15 minutes. Calling the
service from every visitor's browser would hit rate limits and possibly its terms. Plan for a small scheduled job
that saves a recent snapshot into the site's data files a few times a day.

In the other direction, the Netherlands has **finer** data than the US for population, income, housing and energy:
neighbourhood level and 500 m squares.

---

## 5. Architecture (plain version)

```
public sources ──► 1. download (cached, logged) ──► 2. tidy each source ──► 3. put onto the hex grid
                                                                              │
browser ◄── 6. static website (map + panels) ◄── 5. ~15 compact data files ◄──┘ 4. automatic quality check
```

1. **Download.** One small script per source fetches the files once and records URL, date, size and checksum.
   That log becomes the Almanac's source list. Raw downloads will be a few hundred MB (usaciv's are ~500 MB). They
   stay on the build machine and are never published.
2. **Tidy.** Each source becomes a clean intermediate file. This step knows nothing about hexes.
3. **Grid.** For every hex, the builders work out what lies under its centre (gemeente, land or water, height,
   land cover) and attach the statistics. Lenses use neighbourhood and 500 m data where available, so a hex shows
   *its* part of a gemeente, not just the gemeente average.
4. **Check.** A built-in gate reports PASS / NOTE / WARN / FAIL. Missing data stays missing (never shown as 0),
   and estimates are marked ≈.
5. **Output.** The same JSON files and formats as usaciv (~6–10 MB).
6. **Website.** Plain JavaScript drawing on a canvas, with no server, framework or build step. It can be hosted
   anywhere for free or nearly free. Every view has a shareable link.

The pipeline stays in Python run with `uv`. Usaciv uses only Python's standard library. Dutch GeoPackages are
SQLite files, which Python reads natively, and RD coordinates avoid projection maths. Reading the AHN elevation
TIFFs needs either a small hand-written reader or one added library. That is a developer choice and not a decision
for you.

---

## 6. Visual style

**Decided (26 Nov): the Golden Age atlas** from `docs/style-options/` (option B): a hand-coloured
17th-century copperplate look with an enlarged Randstad inset. The strategy-game controls from option A (yields bar,
lens bar, city cards) go on top, restyled in ink and paper. It stays flat 2D, so usaciv's Canvas 2D renderer is
reused.

Requirements added by the product owner:

- **Designer quality bar.** Typography, line weights, spacing and label placement are reviewed like a designed
  product, not left as an engineering default.
- **Smooth rivers** from real courses (Rijkswaterstaat/PDOK), simplified to the hex scale and drawn as curves that
  taper towards the source. Coasts and borders follow the hexes (see "The hex is the truth").
- **Subtle motion**, such as water edges rippling. It must stay gentle, cost little CPU, pause when the tab is
  hidden, and respect the "reduce motion" setting.

**Design prototype:** `docs/design/index.html`, with the full design spec (palette, type, line weights, river
rules, label rules, lens mode, phone layout) in [`docs/design/NOTES.md`](design/NOTES.md). The outline, rivers,
waters and the 40 cities' figures are real; terrain, heights, lens values and tide are still placeholders.

**Motion (decided 26 Nov): only the breathing shorelines.** The engraved water-lines along coasts and lakes
swell and settle every 7 seconds. The ships, river glints and drifting haze were removed, because they made the
map look cheap. The tide was dropped with the tide data, and rail has no motion. A single Motion button turns it
on or off; it starts off when the device asks for reduced motion and pauses when the tab is hidden. Any future
motion has to clear the same bar. Interaction feedback, such as a lens washing in or a hover inking in, is
separate and judged on its own.

How the style choice affects the build (kept for reference):

| Question | Why it matters for effort |
|---|---|
| **2D top-down, isometric (2.5D) or real 3D?** | 2D reuses usaciv's renderer, which is the cheapest option. Isometric means redrawing all tile art and redoing click detection (medium to substantial). Real 3D (WebGL) means a new renderer that is heavier on phones (substantial). |
| **Art drawn in code or as image sprites?** | Usaciv draws everything in code (no image licensing, scales to any zoom). Sprites are faster to design but need an artist and a licence trail. |
| **How far from usaciv's look?** | Staying close is fastest but reads as a copy. Moving away costs art time. Either way, avoid imitating Civilization's own look and branding. |
| **Dutch tile set** (needed in any style) | Polder, dike, dune, tidal flat, peat meadow, greenhouse, bulb fields, canal town, windmill and wind turbine. Usaciv has none of these. |
| Hex orientation, banner and icon style, colours, dark/light, mobile | Small, but these should be settled before phase 1's art work. |

---

## 7. Phases and effort

Sizes: **small** = days of agent work at most; **medium** = a solid chunk; **substantial** = the hardest or longest
part.

| Phase | What is visible at the end | Size |
|---|---|---|
| **0. Decisions and set-up** ✅ | Decisions D1–D11 made; usaciv runs unchanged from our own repository (still showing the US) | Small (done 26 Nov) |
| **1. Map basis** ✅ | A painted hex map of the Netherlands: RD grid, polders, dunes, Dutch water types, provinces and gemeenten, BE/DE under fog, first Almanac entries | **Substantial**. Signed off and merged into `main` on 26 Nov |
| **2. A game at first glance** ✅ (signed off and merged 26 Nov) | The 40 city banners in a bold game style (population badge, yields), the real yields bar including Gold, province panels with ranks, yield leaderboards, tile hover read-out, obvious click cues, search and Almanac in Dutch-project wording | Medium |
| **3. Lenses** ✅ (signed off and merged 27 Nov) | Gemeente-level lenses with usaciv's drag-to-filter legend: income, home value, age, origin, degrees, density, homeowners, wellbeing, Height vs NAP, plus politics and religion if open data exists (section 4.3) | Medium |
| **4. Resources, infrastructure, wonders** ✅ (signed off and merged 27 Nov) | Wind parks, gas, salt, windmills, rail, ports, Schiphol, locks and storm-surge barriers, UNESCO, national parks, universities | Medium to substantial (many small sources, each with rules) |
| **5. City View, Advisors, Explorer** ✅ (signed off and merged 27 Nov) | Usaciv's City View depth (citizens, districts from job specialisation, city badges), about five Dutch advisors, Explorer table and scatter plot | Medium (the frameworks already exist) |
| **5b. Deep zoom: tiles worth zooming into** (tried 27 Nov and **shelved**: engraved marks on every hex made the map busy and the big cities crude; kept unmerged on branch `phase-5b-deepzoom`) | Every land hex becomes a small engraved game tile when you zoom in: tree clumps, meadow ditches and farmsteads, ruled arable parcels, glasshouses, heath, dunes, reeds. Cities grow on their hexes from village to town to walled city to metropolis (gables, spires, canal rings, a few towers), and other urban hexes get smaller towns. Resources and wonders become little engraved drawings when close (turbines, gas well, power station, salt works, windmills, harbour with ships, runway, Delta Works). Zoom levels with more detail at each step, and a lower maximum zoom so no empty hexes. Built the usaciv way (zoom-level rules, art painted once and reused, marks scaled to each hex's land-cover shares), in atlas ink and watercolour | **Substantial** (design and art) |
| **5c. Cities at high zoom** ✅ (signed off and merged 27 Nov) | From a 40 px hex radius, each of the 40 cities is one **game token**: a cluster of gabled houses, spires and (for the biggest) a few towers on a parchment hex plate, growing from town to metropolis, with landmark touches (Amsterdam canal ring, Utrecht Dom, Rotterdam towers and Erasmusbrug, Den Haag Binnenhof, walled towns' moats). Nothing else on the map changes. The town-plan alternative was built side by side and dropped by the owner | Medium |
| **Later** | Zooming into cities (skylines, town detail); reclaimed-land overlay; gameplay | — |
| **6. Polish and publish** | Language pass, mobile check, quality gate all green, attribution, hosting, social-share image | Small to medium |

**Shareable checkpoint:** after phase 3.

**Phase 0 notes (26 Nov):**

- **Running it:** `uv` isn't needed. The project uses only Python's standard library, so the installed Python
  3.14 runs it directly: `python -m pipeline serve --port 8770`, or the "app" entry in `.claude/launch.json`.
- **Checks:** the US data check passes (51 pass, 1 warning, 0 fail). 175 of 176 tests pass.
- **Windows quirks** in the upstream code, left untouched for now:
  - The data check crashes when printing "→" to a Windows console unless `PYTHONUTF8=1` is set.
  - One test (`test_staleness`) fails intermittently, about 2 in 5 runs. Windows records file times coarsely, so
    files written in the same instant look equally new. In real use this only causes an occasional extra rebuild.
    Both are one-line fixes for phase 1.

**Compared with Karpathy's 7 hours and 45K lines** (low-confidence estimate):

| | usaciv (from scratch) | Dutch fork |
|---|---|---|
| Code reused almost as is | — | ~20K lines |
| Code reworked | — | ~15K lines |
| New code (Dutch data adapters, rules, tile art) | 45K | ~5–8K |
| Total new or changed | 45K | **~12–20K** |
| Agent working time | ~7 h (by an expert, in one run) | ~1–3 days if driven the same way |
| Calendar time including your review and data checks | — | ~2–4 weeks part-time |

The uncertainty is not in the code but in Dutch data quirks (suppressed small numbers, changed definitions,
service limits) and in how much new tile art the chosen style needs.

### Deep zoom: what usaciv does that we don't (27 Nov review)

Usaciv rewards zooming. At its closest zoom each hex is a little illustrated game tile, so the map reads as a board of tiles:

- **Every hex has things in it:** painted trees, farmland patchwork with barns and silos, marsh, suburbs. The marks are scaled to the hex's land-cover shares and vary per hex, so no two neighbours look the same.
- **Cities are physical:** the city hex grows from a village into a street grid and then a skyline as population rises; big metros spill onto neighbouring urban hexes; small towns sit at crossroads.
- **Zoom levels:** whole country = flat colour; region = simple marks; province = full marks; closest = buildings, field furrows, ships at a pier. Each step adds something.
- **Cheap to draw:** the art is drawn in code once per size and then stamped, so rich art stays fast.
- **Wonders are small illustrated scenes,** not icons.

Ours at the same zoom: urban hexes are flat terracotta stipple, farmland is plain paper, woods are dots, cities are a banner plus a dot, and resources are badges floating over empty tiles. At our maximum zoom a hex is ~300 px wide with nothing in it. The atlas style has its own answer: Golden Age maps drew towns as tiny bird's-eye clusters of gabled houses and spires, woods as clumps of little trees, fields as ruled parcels and windmills as small drawings. Phase 5b brings that in.

### Working within budget

Karpathy ran the whole build in one burst with many parallel agents ("ultracode"). We won't. Instead:

| Kind of work | Who does it |
|---|---|
| Fetching and cleaning data, one adapter per source, tests, renaming US wording | **Lower-cost agents** (Sonnet, or Haiku for purely mechanical steps), one source at a time |
| Visual design, tile art, motion, label placement | **The strongest model**, because the quality bar is high and rework costs more than doing it well once |
| Architecture and review of each phase | The main session, reading results rather than doing the legwork |

- Work phase by phase, with a visible result and your sign-off after each one. We don't start the next phase
  until the current one is approved.
- No large parallel bursts. At most two or three agents at a time, each with a narrow task.
- Re-use what exists, such as usaciv's engine and the data-quality gate, rather than rebuilding it.

---

## 8. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| **Trademark** ("Civ", "Civilization") | Name change after launch | Choose a name without "civ" now (D1). Keep a "not affiliated" line. Use generic terms only (yields, wonders, districts). |
| **Data coarser than it looks** (GDP per COROP, religion per province, jobs exclude the self-employed) | Misleading numbers | Mark estimates ≈, state the caveat in every legend, as usaciv does |
| **Licences** | Takedown or rework | Prefer CC0 / CC BY sources. Check LGN's share-alike question before using it. Avoid OpenStreetMap (its licence is share-alike) and EP-Online (key terms). Keep the auto-generated Almanac with credits (e.g. "Bron: CBS", "CC-BY Kadaster"). |
| **Snapshot fork** | No upstream fixes | Accept it. We own the code (MIT). Record the snapshot date. |
| **Performance** (motion layers on phones) | Battery drain or stutter | At 4.6 km the map has fewer cells than usaciv. Motion is measured at 2–5% of one core in the worst case. Test on a mid-range phone in phase 1 |
| **Thin features** (Vlieland, dams, rivers) | Map looks wrong to Dutch eyes | Island rule; dams and rivers drawn as lines |
| **Flood and earthquake visuals** | Could alarm or mislead | Neutral wording; link to the official sources |
| **Military layer** | Defence sites are public data in NL but sensitive for some audiences; decided to leave the layer out | D10 |
| **Hard-coded English** in ~28K lines of JavaScript | Bilingual support costs more than it seems | One language in v1 (D2) |
| **Annual boundary changes** | Stale gemeenten | 2026 has no mergers. Rebuild yearly; the pipeline is built for that. |
| **AHN service limits** | Elevation step harder | Fall back to downloadable AHN 5 m tiles or a European elevation model |

---

## 9. Open decisions (detail)

- **D1 Name.** "nlciv" is only a working name. Take-Two's 2K site lists "Civilization" and "Civ" as Take-Two
  trademarks, and the US trademark records include "CIV" filings. Karpathy's personal project uses "civ"; a public
  or work product should not. Neutral directions to consider: *Lage Landen*, *Polderland*, *Deltaland*, *Hexland
  NL*. A quick trademark search is advisable once there is a favourite.
- **D2 Language.** Dutch fits a Dutch audience, and the data labels are Dutch anyway. English fits an international
  audience, like Karpathy's. Note that number formats differ (18.044.027 versus 18,044,027).
- **D3 Personal or work project.** Personal: simplest; you hold the IP; any free static host. Work: needs
  employer approval for hosting, branding and publishing, and possibly an internal review of the data layers.
- **D4–D10** are covered in the sections they refer to: hosting (section 5; free static tiers are enough for
  ~10 MB), scope (2), hex size (3.2; 4 km if performance or a chunkier look matters more), city unit (4.2),
  visual style (6; the 2D versus 3D choice is the biggest effort lever after scope), Caribbean Netherlands (3.5),
  military layer (8).
- **D11 Fork set-up.** Approve creating a repository from the usaciv snapshot (no `git init` has been done yet),
  keeping the MIT licence file and crediting usaciv in the README and Almanac.

---

## Appendix: how this plan was checked

- **usaciv:** the live page and its JavaScript were read. From `usaciv-source.zip`, only the file index and the
  text files (README, LICENSE, pipeline code, frontend code; about 0.8 MB of the 8 MB) were fetched, and nothing
  was executed. Hex and county counts come from the live `world.json`.
- **Dutch sources:** CBS table IDs, periods, last-modified dates and regional levels were queried live from the
  CBS OData catalogue. The AHN service's coverages, formats and CC0 licence come from its capabilities document.
  Licences and dates for other sources come from data.overheid.nl and publisher pages via web search.
- **Not checked** (treat as assumptions): RD conversion formula accuracy; whether the AHN WCS downsamples on the
  server; the CBS licence on the PDOK boundaries service specifically; BBG 2020/2022 availability on PDOK; the
  NLOG production file format; the ASCE primary source; the number of Eurostat FUAs; Kiesraad election data; NWB
  and ProRail; Rijkswaterstaat sand-extraction data; land-based military sites; LISA employment data (believed
  not open).
