# Data contracts (v3)

The pipeline (Python) and the browser (web/js) agree on these files in `web/data/`. Change a contract here first, then on
both sides. All coordinates are **map km**: **RD New (EPSG:28992)** metres divided by 1000, origin at the top-left corner of the
map frame, y **down** (see `pipeline/core/geo.py`). Per-cell arrays have length `grid.cols * grid.rows`, with index
`row * cols + col` (pointy-top, odd-r layout, see `pipeline/core/hexgrid.py` ⇄ `web/js/hex.js`). `null` always means "no data".
Never write `0` as a stand-in for "unknown".

## What changed in v3 (The Dutch Atlas, phase 1 part 1)

v3 replaces the United States with the Netherlands. `world.json` and `sources.json` are real, since phase 2 so are `cities.json`,
`states.json` and `nation.json`, since phase 3 `lenses.json` and `counties.json`, and since phase 4 `resources.json`, `infrastructure.json` and `wonders.json`, and since phase 5 `citizens.json` and `districts.json`; `trade.json` is still a placeholder (see "Placeholders"). Summary of the changes to `world.json`:

* **Projection and frame.** RD New instead of Albers. The frame is lon 2.70-7.40, lat 50.70-53.75 (the Netherlands, about 30 km of
  Belgium and Germany, the North Sea out to the Borssele wind zone at 2.72 E; Gemini at 54.0 N is outside), converted to RD and rounded
  outward to whole km: x -35..298 km, y 301..644 km, so 333 x 343 km. New key `projection`.
* **Grid.** Same pointy-top odd-r layout, `radius` = 4.6 / sqrt(3) km: 4.6 km across the flats (a hex is about 18 km2).
  74 x 88 = 6,512 cells; about 1,930 of them are Dutch land.
* **Provinces and gemeenten.** The JSON keys `states` and `counties` are kept so the browser keeps working, but they now mean the
  **12 provinces** and the **342 gemeenten** (CBS, 1 January 2026). `owner` is a province index and `county` a gemeente index.
  Entries are `{code, abbr, name}` and `{code, name}` with CBS codes (`PV..`, `GM....`); `fips` and `geoid` are gone.
* **Water.** `water` has a fifth class (4 estuary / tidal water), and the coastal threshold is 20 m instead of 200 m.
* **Relief.** Three Dutch classes: flat, hills, high hills. No mountains class.
* **`elev`** is metres relative to NAP for land (negative in the polders), the mean depth for water, and for foreign land EMODnet's height.
* **Land cover** (part 2, still version 3): `cover` holds the 9 Dutch classes below, `pct` their shares (keys `woods`, `heath`, `dunes`, `grassland`,
  `arable`, `glasshouses`, `wetland`, `urban`), and there is a new per-cell array **`reclaimed`** (0/1) with `tables.reclaimed`. The usaciv ids and `pct` keys
  (`forest`, `crop`, `pasture`, `grass`, `shrub`, `wetland`, `developed`) are gone. Details in "Land cover and reclaimed land".
* **New tables:** `tables.islands`. **New vector layers:** `outline`, `waters`, `provinces`; `rivers` entries gain `w`, `prio` and `kind`.
* The military data and builder are gone (decision D10). The US-only builders (cities, citizens, counties, districts, infrastructure,
  lenses, resources, states, trade, wonders, disasters) are removed; they stay in git history at commit `ac47777`. Their files
  are placeholders until their phase.

## Pipeline conventions

* **Sources** (`pipeline/sources/*.py`) are discovered automatically: any `Source` subclass with `info = SourceInfo(...)`.
  `process()` returns a dict. It may include `"vintage"` (str) and `"_files"` (list of raw-file paths relative to
  `data/raw/<id>/` that this processing actually used; the Almanac cites only those).
* **Builders** (`pipeline/build/*.py`) are discovered automatically: a module with `REQUIRES`, `PRODUCES` and `build()`.
  They run in dependency order. Interims made by builders start with `_`. Helpers without `build()` (e.g. `waterways.py`) are fine.
* The **`_world` interim** (made by `world`) holds: `grid`, `projection` (`MapProjection` kwargs: `origin_x`, `origin_y` in RD metres),
  `owner`, `county`, `county_samples` (the 7 gemeente indices of each Dutch land cell's sample points, `[]` for other cells; sample 0 =
  centre; -1 = no gemeente), `states` (province codes, same order as world.json states), `counties` (gemeente codes), `water`,
  `cover`, `pct`, `reclaimed` (same as world.json). Builders that need to know whether a cell is land must use `owner[cell] >= 0`.
* Python is **standard library only**. Downloads go through `Source.download()` (cached, provenance in `data/raw/<id>/manifest.json`),
  `Source.download_prefix()` (the leading block of a big sorted file) or **`Source.download_features(urls, rel_path, keep=, key=, workers=)`**
  (new in v3: several GeoJSON queries, such as bbox probes or WFS pages, merged into ONE cached file; the manifest records the first URL, the
  number of requests and a note, and sha256/bytes describe the combined file). `Source.discard(rel_path)` forgets a cached file that
  turned out to be bad. All wrap `core.fetch`.
* **Raster formats.** `pipeline/core/tiff.py` reads GeoTIFF with `struct` + `zlib` (strips or tiles, either byte order, uncompressed or
  Deflate, the horizontal and the floating-point predictor, float32 and integers, georeferencing and nodata). AHN comes as little-endian
  Deflate strips with predictor 3, EMODnet as big-endian uncompressed tiles.
* Under `--offline` (`core.fetch.OFFLINE`, `Source.offline`) sources skip discovery requests and use the newest complete
  cached data; a download of a file that is not cached raises `OfflineError`.
* **Console.** `python -m pipeline` makes stdout/stderr UTF-8 (`core/console.py`), so the arrows in its output cannot crash a Windows cp1252 console.
* **Builder checks.** Any module in `pipeline/build/` may define `check(web_dir: Path) -> list[(level, message)]`, level one
  of `PASS`, `NOTE`, `WARN`, `FAIL`. `pipeline check` discovers and runs them after its own checks (section "builder
  checks", each line prefixed with the module name), so a new builder never edits `pipeline/check.py`. Rules: read only
  `web_dir` (tests point it at a tiny synthetic dataset); report a **missing output as a NOTE** (never WARN/FAIL: the unit
  tests run every discovered check against a dataset without your files); a check that raises is reported as a FAIL.
  Validate your file's shape against this document (keys, types, null rules, cell ranges against world.json) and add a
  short data-quality summary (counts, coverage) as PASS/NOTE lines.

### Sources in v3

| id | What | Service | Licence |
|---|---|---|---|
| `cbs_gebieden` | 12 provinces, 342 gemeenten (2026, generalised) and one label point per gemeente, in RD | `api.pdok.nl/cbs/gebiedsindelingen/ogc/v1`, collections `provincie_gegeneraliseerd`, `gemeente_gegeneraliseerd`, `gemeente_labelpoint`, filter `jaarcode=2026`. The ungeneralised gemeenten stop at 2025, so the generalised 2026 edition is the most detailed 2026 one. There is no separate land-outline layer: `outline` is derived as the outer boundary of the provinces (shared edges cancel) | CC BY 4.0 |
| `top10nl_water` | Large-water polygons (North Sea, Wadden Sea, estuaries, IJsselmeer, Randmeren ...) | PDOK OGC API `kadaster/brt-top10nl`, `waterdeel_vlak`. Only a bbox filter exists, so ~1,760 tiny **probe** queries (a lattice over the regions that hold large waters, plus North Sea seeds) are merged into one file; polygons under 1 km2 are dropped | CC BY 4.0 |
| `nwb_vaarwegen` | Fairway centre-line stretches (`vaktype D`), 3,837 of them | PDOK WFS `rws/nwbvaarwegen`, 4 pages, RD | CC0 |
| `ahn` | AHN4 terrain model `dtm_05m`, height in m relative to NAP | PDOK WCS `rws/actueel-hoogtebestand-nederland`, 42 tiles of 45 km, `SCALESIZE` to 250 m cells, `image/tiff`; no values over water | CC0 |
| `emodnet_bathymetry` | Mean depth (negative) and land height, 1/96 degree cells | EMODnet WCS `emodnet__mean`, 4 blocks (a larger window is refused with HTTP 500), `scaleFactor=0.1`, `image/tiff` | CC BY 4.0 |
| `nbbg` | Land use of the Netherlands, **CBS Nieuw Bestand Bodemgebruik 2022** (NBBG2022, 41 categories), sampled on a 500 m lattice in RD (666 x 686 cells from the frame's top-left corner; `codes` holds the NBBG category of each lattice point, 255 = no polygon). The newest edition CBS publishes; PDOK only has BBG 2017, which cannot tell grassland from arable land | `geodata.cbs.nl/files/Bodemgebruik/NBBG2022/CBS_Publicatiebestand_NBBG2022_v1_def_GPKG.zip` (944 MB, GeoPackage; read with `sqlite3` and the GeoPackage R-tree, unzipped once into `data/raw/nbbg/gpkg/`) | CC BY 4.0 |
| `top10nl_terrein` | Top10NL `terrein_vlak` polygons of type `duin`, `zand` and `heide`, found by one bbox probe per NBBG lattice point of category 61. Decides dunes versus heath | PDOK OGC API `kadaster/brt-top10nl`, `terrein_vlak` (bbox is its only filter). `Source.fetch_needs = ("nbbg",)`: nbbg is fetched and processed first | CC BY 4.0 |
| `rce_droogmakerijen` | 245 droogmakerij polygons (name, period, year), RD | RCE WFS `services.rce.geovoorziening.nl/landschapsatlas/wfs`, layer `landschapsatlas:droogmakerijen`, GeoJSON | open data, no restrictions on use (RCE Kennisbank) |
| `natural_earth` | Belgium, Germany, France outlines (1:50m, pinned v5.1.2) | GitHub release | public domain |

## world.json

```jsonc
{
  "version": 3,
  "grid": {"radius": 2.655811, "cols": 74, "rows": 88},        // radius = 4.6 / sqrt(3) km: 4.6 km across the flats
  "width": 333.0, "height": 343.0, "margin": 0,                  // the frame, km
  "projection": {"crs": "EPSG:28992", "origin_x": -35000, "origin_y": 644000,       // RD metres of the top-left corner
                 "frame_rd": [-35000, 301000, 298000, 644000],                       // min x, min y, max x, max y
                 "lon": [2.7, 7.4], "lat": [50.7, 53.75]},                           // the lon/lat rectangle it was made from
  "owner":  [int],   // -1 water, -2 foreign land (Belgium, Germany, France), >=0 index into states (= province)
  "county": [int],   // index into counties (= gemeente), -1 if none (every Dutch land hex has one)
  "elev":   [int],   // metres. Dutch land: mean AHN height relative to NAP (negative in polders). Foreign land: mean EMODnet height.
                     // Water: mean depth of the hex's EMODnet samples below 0 m (<= 0); a tidal flat with none is 0
  "elev_max": [int], // metres, the highest land sample in the hex (0 for water)
  "water":  [int],   // 0 land, 1 open sea, 2 coast, 3 lake, 4 estuary / tidal water (see tables.water)
  "relief": [int],   // 0 flat, 1 hills, 2 high hills. 0 for water. There is no mountains class
  "cover":  [int],   // land cover id 1-8 (see tables.cover) of every Dutch land hex; 0 for water, foreign land
  "pct": {"woods": [int], "heath": [int], "dunes": [int], "grassland": [int], "arable": [int], "glasshouses": [int], "wetland": [int], "urban": [int]},
                     // 0-100 shares of the hex's land samples; sum to exactly 100 on a Dutch land hex with a cover class, 0 elsewhere
  "reclaimed": [int], // 0/1: land reclaimed from water (droogmakerijen, Zuiderzee polders). 0 for water and foreign land
  "tables": {
    "water":  [{"id": 0, "name": "Land", "rule": "..."}, {"id": 1, "name": "Open sea", "color": "#1b4266", "rule": "..."}, ...],
    "relief": [{"id": 0, "name": "Flat", "rule": "..."}, ...],
    "cover":  [{"id": 0, "key": "none", "name": "None", "sources": [], "rule": "..."},
               {"id": 1, "key": "woods", "name": "Woods", "color": "#3f6b3a", "sources": ["60 Bos"], "rule": "..."}, ...],   // ids 0-8, see below
    "reclaimed": {"key": "reclaimed", "name": "Reclaimed land", "source": "...", "rule": "...", "min_share": 0.5, "points": 19},
    "islands": [{"code": "GM0448", "name": "Texel"}, ...],                          // gemeenten that must keep a land hex
    "water_cleanup": [{"id": "A", "name": "Close border gaps", "rule": "..."}, {"id": "B", ...}, {"id": "C", ...}],   // see "Water clean-up"
    "notes": {"water": "...", "water_cleanup": "...", "relief": "...", "cover": "...", "reclaimed": "...", "islands": "..."}
  },
  "states":   [{"code": "PV20", "abbr": "GR", "name": "Groningen"}],   // the 12 provinces, in code order. Means provinces
  "counties": [{"code": "GM0014", "name": "Groningen"}],               // the 342 gemeenten, in code order. Means gemeenten
  "rivers":   [{"name": "Waal", "rank": 1, "prio": 1, "kind": "river", "w": 1.4, "pts": [x0, y0, x1, y1, ...]}],
  "outline":  {"nl": [[x0, y0, x1, y1, ...]], "neighbours": [{"name": "Belgium", "rings": [[x0, y0, ...]]}]},
  "waters":   [{"name": "IJsselmeer", "kind": "lake", "dry": 0, "rings": [[x0, y0, ...]]}],
  "provinces": [{"code": "PV20", "abbr": "GR", "name": "Groningen", "rings": [[x0, y0, ...]]}]
}
```

**Hexes.** Each hex is decided by 7 sample points: its centre and six points 60% of the way to its corners. Order of tests per point:
a large lake or tidal water of Top10NL (`waters` of kind lake/estuary) wins; else a gemeente (Dutch land); else Natural Earth
neighbour land (foreign); else sea. A hex is **land** if at least 4 of its 7 points are land, **Dutch** (`owner >= 0`) if most of those are
gemeente points. Its province and gemeente are the majority among its Dutch points (the centre breaks ties; the gemeente is always in the
owner province). A water hex is a lake, estuary or sea by the majority of its wet points.

**Water classes** (rules are in `tables.water`): 1 open sea; 2 coast, i.e. sea next to a land hex or with a mean EMODnet depth under 20 m
(usaciv used 200 m, which would make the whole North Sea coast); 3 lake (IJsselmeer, Markermeer, Randmeren, Grevelingen, Veerse Meer,
Lauwersmeer ...); 4 estuary / tidal water (Wadden Sea with its tidal flats, Eems, Dollard, Westerschelde, Oosterschelde, Haringvliet,
Hollandsch Diep, Volkerak, Krammer). Dams (Afsluitdijk, Houtribdijk, the Delta Works) are about 100 m wide and never make a land hex.

**Water clean-up** (`tables.water_cleanup`, rules A, B and C; code in `pipeline/build/waterclean.py`). The hex is the truth and the renderer
draws water as the smoothed outline of the hex mask, so a water narrower than a hex must not show up as scattered ponds with rings round them.
The rules run after the 4-of-7 and islands rules and before heights and land cover. "Water component" means 6-neighbour connected hexes with
`owner` -1; the open sea is the largest one (the North Sea and everything linked to it).
* **A, close the border gaps.** A water component other than the open sea that no Top10NL large water (any kind, the North Sea polygons too)
  covers (none of the 7 sample points of its hexes lies in one) is a gap between the CBS outline and Natural Earth. It becomes land. Owner: the
  province most of its land neighbours have, or foreign (-2) when more of them are foreign than Dutch (a tie goes to Dutch); gemeente: the most
  common one among the Dutch neighbours of that province. A component of several hexes is filled from its edge inwards.
* **B, keep the narrow waters continuous.** For the chains Randmeren (Zwarte Meer, Ketelmeer, Veluwemeer, Nuldernauw, Gooimeer, plus
  Vossemeer, Drontermeer, Wolderwijd and Eemmeer, which have no polygon of their own in the source), Haringvliet with Hollandsch Diep,
  Volkerak and Krammer, Grevelingenmeer and Lauwersmeer: the zone is every hex whose centre lies within one hex radius (2.66 km) of the water's
  Top10NL polygons (and of the straight links, up to 15 km, that bridge the gaps between consecutive polygons of a chain). The water's
  fragments are the water components inside the zone that hold a hex with a sample point in the polygons. The two nearest fragments are
  joined, again and again, by the cheapest path of zone hexes (a land hex costs 1 + 2 * distance / reach, water is nearly free), until one
  chain is left. The Randmeren chain is also joined to the IJsselmeer and Markermeer water when that takes at most 3 land hexes, and where a
  hex of Flevoland still touches Gelderland or Utrecht beside the chain, the one of the two nearer to the water becomes water too. A land hex
  that becomes water gets the class of its water (lake or estuary), `owner` -1, `county` -1, `cover` 0, `pct` 0, `reclaimed` 0, `relief` 0, and the
  EMODnet depth like every water hex (0 if none). **Never taken:** foreign land, a city hex, and the last land hex of a gemeente (reported by the
  build instead; an island gemeente therefore keeps its hex).
* **C, remove specks.** After A and B, every inland water component of a single hex (not the open sea, and not a hex that rule B turned into
  water) becomes land like in A.
* **Inheritance.** Land made by A or C has no data of its own, so it inherits from its land neighbours of the same kind: `elev` the rounded mean,
  `elev_max` the highest, `relief` and `cover` the most common (the neighbour holding most of that cover supplies `pct`, so it still sums to 100),
  `reclaimed` the most common. Foreign land made by A has `cover` 0.
* `pipeline check` reports the single-cell inland water components (FAIL unless 0) and FAILs if Flevoland touches Gelderland or Utrecht on land.

**Islands rule.** Every gemeente in `tables.islands` (the five Wadden islands, Noord-Beveland, Tholen, Schouwen-Duiveland and
Goeree-Overflakkee) owns at least one land hex: if the 4-of-7 rule dropped it, the water hex with the most of its sample points (else the
hex at its label point) becomes land of that gemeente and its province. `pipeline check` FAILs if one has none.

**Relief** (tables.relief): the standard deviation of the AHN heights (250 m samples, about 300 per hex) decides: under 5 m flat; 5 m or more
hills (Veluwe, Utrechtse Heuvelrug, Nijmegen ridge ...); 25 m or more, or a mean height of 100 m or more, high hills (the South Limburg
upland). Polders are flat and recognised by a negative `elev` (and by `reclaimed`). Dunes come from land cover.

**Vector layers** (all in map km, flat `[x0, y0, x1, y1, ...]` arrays rounded to 0.01 km, simplified with Douglas-Peucker; the file stays
under 1.5 MB). Rings are for the **even-odd fill rule** (islands and holes are rings of their own) and are not closed (the first point is not repeated).
* `outline.nl`: the Dutch land outline (CBS provinces' outer boundary, 0.1 km tolerance, clipped to the frame). `outline.neighbours`: Belgium,
  Germany and France (Natural Earth 1:50m) clipped to the frame, 0.25 km tolerance.
* `waters`: the Top10NL large-water polygons that are lakes or tidal waters, 0.12 km tolerance, holes under 0.15 km2 dropped. `kind` is `lake` or
  `estuary`; `dry: 1` marks tidal flats that fall dry. The North Sea polygons are left out: the sea is the background and its shore is `outline.nl`.
  Several polygons may share a `name`.
* `provinces`: the 12 province polygons (0.08 km tolerance), `code` as in `states`.
* `rivers`: NWB fairway centre lines strung per named waterway, **upstream to downstream** (canals: inland to the coast), clipped to nothing (all lie inside
  the frame). `kind` is `river`, `canal` or `estuary` (Hollandsch Diep), `w` a relative width 0.6-1.5 and `prio` 1 (main rivers and canals) or 2
  (smaller ones); `rank` equals `prio` (kept for the old key). A branch that leaves another river starts or ends **exactly** on one of that river's
  vertices (the same coordinates, to the 0.01 km), so confluences and bifurcations need no special case. The lines run through lakes and estuaries;
  the renderer paints those over them.

### Land cover and reclaimed land (part 2)

**Cover ids** (`cover`, `tables.cover`, agreed with the art; they replace usaciv's US ids). `pct` has one key per id from 1:

| id | key | Meaning | NBBG2022 categories (source) |
|---|---|---|---|
| 0 | none | water, foreign land, unknown | |
| 1 | woods | forest | 60 Bos |
| 2 | heath | heath and other open dry nature, drift sand | 61 Open droog natuurlijk terrein, unless dunes |
| 3 | dunes | coastal dunes and beach | 61, where Top10NL says `duin`, or `zand` or no polygon in a coastal hex |
| 4 | grassland | grassland and pasture, the default Dutch farmland | 53 Agrarisch grasland, 51 Overig agrarisch terrein, and open green inside settlements: 40 Stedelijk groen, 41 Sportterrein, 42 Volkstuin, 43 Dagrecreatief terrein |
| 5 | arable | arable farmland | 52 Akker en meerjarige teelt |
| 6 | glasshouses | greenhouse horticulture | 50 Glastuinbouw |
| 7 | wetland | reed, marsh, open wet nature | 62 Open nat natuurlijk terrein |
| 8 | urban | built-up area | 20 Woonterrein, 21 Detailhandel en horeca, 22 Openbare voorziening, 23 Sociaal-culturele voorziening, 24 Bedrijfsterrein, 12 Vliegveld, 30 Stortplaats, 33 Delfstofwinplaats, 34 Bouwterrein, 35 Semi-verhard overig terrein, 36 Zonnepark (the **built-up** group), plus 10 Spoorterrein, 11 Hoofdweg, 13 Metro en sneltram, 32 Begraafplaats, 44 Verblijfsrecreatief terrein |

Each `tables.cover` entry has `id`, `key`, `name`, `color` (from id 1), `sources` (the NBBG categories, a list of strings) and `rule`. Water (70-83) and
foreign land (90) in the NBBG are not land samples.

**Rule.** The land samples of a Dutch land hex (`owner >= 0`) are the points of a regular 500 m lattice in RD (about 73 per hex, every lattice point is
binned into the hex that contains it) that fall on NBBG land. The cover is the class with most samples, **except** that a hex whose **built-up** samples
(the first group of class 8) are 30% or more of its land samples is `urban` (usaciv's rule), **unless glasshouses are at least as common as built-up land among the samples** (a glasshouse district such as the Westland,
where the towns lie inside the horticulture: without this exception the class would never appear at 4.6 km). Ties go to the first of glasshouses, urban, wetland, woods,
dunes, heath, arable, grassland. `pct` is the share of each class among the land samples in whole percent (largest remainder: the eight add up to
exactly 100). NBBG 61 is split per sample: Top10NL `duin` is dunes, `heide` is heath, anything else is dunes if the hex is **coastal** (a neighbour is
open sea, coast or tidal water) and heath otherwise. A land hex with no NBBG land sample at all (a hex that is nearly all water in the NBBG) borrows cover and
shares from the nearest hex that has samples, within two hex steps; `pipeline check` counts any hex left with `cover` 0.
Foreign land hexes and water hexes keep `cover` 0 and `pct` 0.

**`reclaimed`** (new key, 0/1 per cell): land won from water, the cells the atlas draws with a ruled parcel grid. A Dutch land hex is 1 when at least half of
its 19 sample points (a hexagonal lattice that fills the hex evenly) lie inside a polygon of the RCE Landschapsatlas layer `droogmakerijen`
(245 lake polders: Haarlemmermeer, Beemster, Schermer, Purmer, Wieringermeer, Noordoostpolder, Oostelijk and Zuidelijk Flevoland ...), else 0.
Embanked tidal land (Zeeland, Groningen, Friesland coast) is not in that dataset and is not flagged. `tables.reclaimed` holds the rule.

## Placeholders (v3)

`web/data/` also holds the files the browser still loads, as minimal contract-valid placeholders (empty lists or nulls, never made-up numbers),
checked by `pipeline check`: `trade.json` (`"version": 1`, null vintage, empty lists). It is a static file, not built by the pipeline. **`cities.json`,
`states.json` and `nation.json` are real since phase 2, `lenses.json` and `counties.json` since phase 3, and `resources.json`, `infrastructure.json` and
`wonders.json` since phase 4** (below); their placeholders were `[]`, `[]` and a null `nation`, which the builder checks
still accept as "not built" (a NOTE). The City View, the Advisors and the map-layer extension are switched off in `web/js/ext/index.js` until their phases.
The shapes of the files after `nation.json` are the **legacy usaciv contracts**, kept as the starting point of those phases. `citizens.json`,
`districts.json` and `disasters.json` are no longer shipped (nothing loads them while the extensions are off).

## cities.json (v3, phase 2)

The **40 largest gemeenten** by population on 1 January 2026 (CBS 70072ned, computed by the pipeline; Dijk en Waard is #41), a list sorted by
population, descending. Built by `pipeline/build/cities.py`. Every key below is always present; `null` means "CBS publishes no value"
and is never `0`, an estimate or a fill-in.

```jsonc
{
  "id": "GM0363", "name": "Amsterdam",                      // CBS gemeente code and name (world.json counties); the name is CBS's: "'s-Gravenhage" is Den Haag
  "province": 7, "province_name": "Noord-Holland",           // index into world.json states, and its name
  "capital": true, "seat_of_government": false,              // capital: Amsterdam only. seat_of_government: 's-Gravenhage (Den Haag) only
  "x": 155.5, "y": 157.4,                                    // the main town centre, map km (see "Position"), 1 decimal
  "cell": 2994, "footprint": [2844, 2845, "..."],            // banner hex; the gemeente's land hexes (county == its index), sorted
  "population": 941927, "population_date": "2026-01-01",
  "yields": {"food": 300, "production": 37500, "gold": 123274000000, "science": 161500, "culture": 18900},   // any may be null
  "jobs_total": 732500, "jobs_period": "December 2025 (provisional)",
  "gold_region": {"code": "CP2311", "name": "Amsterdam", "type": "CP", "gdp": 123274000000, "year": 2024, "provisional": true,
                  "carried_by": "GM0363"},
  "income_per_inhabitant": 41000, "woz": 575000, "share_65plus": 0.1422, "higher_education": 0.497,
  "growth": null, "growth_years": [2021, 2026],
  "ranks": {"population": 1, "food": 12, "production": 2, "gold": 1, "science": 1, "culture": 1, "growth": null},
  "peers": ["GM0599", "GM0518", "GM0344", "GM0772", "GM0014"]
}
```

* **`yields`** (the five usaciv keys): `food` = employee jobs in SBI A, `production` = SBI B-F, `science` = SBI J + M, `culture` = SBI R,
  all from CBS 83582NED, December 2025 (provisional; published in thousands with one decimal and converted to jobs), counted **where the
  work is done**, employees only (no self-employed). `gold` = GDP in euros at current prices (see "Gold" below). A yield is `null` when CBS
  does not publish one of its figures: a suppressed value, or a published `0.0`, which in a table of thousands with one decimal only means "fewer
  than 50 jobs" and is therefore not shown as 0. `science` needs both J and M.
* **`jobs_total`**: all employee jobs (SBI A-U), same table and period as the yields.
* **Gold** (decided rule): a city's Gold is the GDP (85924NED, 2024, provisional) of the **smallest published region containing it**: its
  COROP-plus area (`CP..`) if CBS publishes a GDP for it, otherwise its COROP region (`CR..`); membership from 86247NED (Code_14 and
  Code_10). CBS lists a COROP-plus code for every gemeente, but only 19 have a GDP, so a code with no row in 85924NED does not count. If
  several of the 40 cities share that region, the **most populous carries it**: its `yields.gold` is the region's GDP. The others have
  `yields.gold` = `null`, and `gold_region.carried_by` is the id of the carrier (`gold_region` itself is filled for every city, with the
  region's `gdp`). Exactly one city per region carries it. With the 2026 list there are 34 carriers and 6 carried cities. This is like
  usaciv's metro GDP on its principal city: it is not the city's own GDP. `gold_region.provisional` is the table's status for the year.
* **`income_per_inhabitant`**: average personal income per inhabitant in euros, from the 2024 edition of the neighbourhood key figures
  (85984NED; the 2025 edition is empty at gemeente level). **`woz`**: average WOZ home value in euros (70072ned; CBS publishes
  thousands). **`share_65plus`**: (aged 65-79 plus 80+) / population, 1 January 2026 (70072ned), a 0..1 fraction. **`higher_education`**: the
  share with hbo or wo among persons aged 15 to 75 whose level is known (86232NED, 2024), a 0..1 fraction, `null` unless all three level
  counts are published. Fractions have 4 decimals.
* **`growth`** = population(1 Jan 2026) / population(1 Jan 2021) - 1, a 0..1 fraction (0.05 = +5%), over `growth_years` = `[2021, 2026]`
  (always set). It is `null` when the gemeente's borders changed in that window, so that it is always like for like: CBS's note on the
  gemeente in 86247NED ("Gemeentelijke herindeling per ..." or "Ontstaan per ...", dated after 1 Jan 2021 and up to 1 Jan 2026), a
  gemeente with no 2021 population (one that did not exist then), or a population series that is not continuous (31 December of a year differs
  from 1 January of the next, or 1 January plus the year's change differs from 31 December; this also catches a change the note does not
  mention; 2025 has no 31 December figure yet, so the last step relies on the note). With the 2026 list: Amsterdam (Weesp, 24 March 2022),
  Purmerend (Beemster, 1 January 2022) and Land van Cuijk (formed 1 January 2022). Dijk en Waard, Maashorst and Voorne aan Zee are not among the 40.
* **`ranks`**: rank among the 40 (1 = highest) for `population`, each yield key and `growth` (1 = fastest growing). `null` where the value is
  null; the non-null ranks of a key are a permutation of 1..n. Ties are broken by population (the larger first). `gold` ranks only the 34 carriers.
* **`peers`**: the 5 other cities whose population is nearest to this one's by ratio (|log(p / q)|), nearest first.
* **Position** (`x`, `y`, map km: RD New metres / 1000 from the frame's top-left corner, like everything else). The main town centre of the
  gemeente, from an open non-OpenStreetMap source: Kadaster **Top10NL** place polygons via PDOK (`top10nl_plaatsen`: collections `plaats_vlak` and
  `plaats_multivlak`, type `woonkern`, CC BY 4.0). The PDOK service has no point layer with data (`plaats_punt` is empty), so the centre is the
  **centroid of the built-up core (woonkern)** that has the gemeente's name and whose centroid lies inside the gemeente (the most inhabitants wins;
  Top10NL writes "Den Haag" for 's-Gravenhage, and "Den Bosch" is accepted for 's-Hertogenbosch). A gemeente with no place of its name (with the 2026
  list: Almere, Haarlemmermeer, Westland, Land van Cuijk, Sittard-Geleen, Hoeksche Waard) takes the **mean of the centres of its urban land hexes**
  (cover `urban`), or of all its land hexes if it has none. These centres were checked against the hand-made list in
  `docs/research/cities-top40.json` (OpenStreetMap landmarks, used only to cross-check): under 3.5 km for the 34 matched places and for the four
  hex-centroid cities that are not a merger of towns, and 7 km (Hoeksche Waard) and 8 km (Land van Cuijk) for those two.
* **`cell`**: the land hex containing that position, if that hex belongs to the gemeente (`world.county[cell]` is its index). Otherwise the
  gemeente's **urban hex nearest to the position** (any land hex of the gemeente if it has no urban hex). Every hex belongs to exactly one
  gemeente, so the 40 cells are unique. Banners anchor here. **`footprint`**: all the gemeente's land hexes (`county` == its index), sorted;
  it always holds `cell`.
* `check` (builder check `cities`) verifies: 40 cities, the exact keys, unique cells, each cell and footprint in its gemeente, province index
  = owner of the cell, capital and seat flags, ranks and peers, **exactly one Gold carrier per region (the most populous city)**, the
  expected 34 carriers and 6 carried (a NOTE if it differs), and reports the nulls per field.

## states.json (v3, phase 2)

The 12 provinces, in world.json `states` order, built by `pipeline/build/states.py`:

```jsonc
{
  "code": "PV27", "abbr": "NH", "name": "Noord-Holland",
  "population": 3009386,                                    // 1 January 2026, 70072ned
  "yields": {"food": 15300, "production": 158000, "gold": 243333000000, "science": 268100, "culture": 38100},
  "jobs_total": 1692300,
  "growth": 0.0419, "growth_years": [2021, 2026],
  "ranks": {"population": 2, "food": 3, "production": 4, "gold": 1, "science": 1, "culture": 1, "growth": 3},   // 1..12
  "land": {"woods": 0.0445, "heath": 0.0411, "dunes": 0.0503, "grassland": 0.3653, "arable": 0.2309, "glasshouses": 0.0053,
           "wetland": 0.0138, "urban": 0.2489},
  "energy": {"unit": "MW", "total": 1960,
             "by_type": {"nuclear": 0, "coal_plant": 0, "gas_plant": 0, "power_plant": 1748, "wind_onshore": 212},
             "sites": {"nuclear": 0, "coal_plant": 0, "gas_plant": 0, "power_plant": 3, "wind_onshore": 3},
             "note": "Only the power stations (500 MW or more, and Borssele) and the onshore wind hexes (50 MW or more) mapped as resources are counted: ..."},   // or null if resources.json was not built
  "cities": ["GM0363", "..."],                              // ids of the 40 cities that lie in the province, by population
  "gemeenten": 44                                           // gemeenten in the province (86247NED); the 12 add up to 342
}
```

* The yields are the province's own CBS figures (83582NED jobs, same definitions and nulls as the cities). **`gold` is the province's own GDP**
  (85924NED, 2024 provisional), not a carried one.
* **`growth`** is defined as for cities, from the province's population series. No gemeente changed province between 2021 and 2026 (the mergers
  of 2022-2023 lie inside Noord-Holland, Noord-Brabant and Zuid-Holland), and the continuity test finds no break, so every province has a rate.
* **`ranks`** run 1..12 for the same seven keys as the cities, ties broken by population.
* **`energy`** (phase 4): MW summed from resources.json items whose `province` is this province, for every resource type with unit `MW` (power plants and
  onshore wind; all such types appear, `0` = nothing mapped, a real zero for the map, not for the province). **Only the mapped sites above each type's threshold count**
  (plants of 500 MW or more and Borssele, wind hexes of 50 MW or more), so it is **not the province's generating capacity**, and `note` says so for the UI. Offshore wind (no province),
  gas fields (an area, not MW), salt and mills are not in it. `sites` = number of mapped sites per type. `null` if resources.json was not built.
* **`land`**: the mean of world.json `pct` over the province's land hexes that have a land-cover class (`owner == index` and `cover > 0`),
  as 0..1 fractions (they add up to 1). Keys are world.json `pct` keys.

## nation.json (v3, phase 2)

```jsonc
{
  "name": "Nederland", "year": 2026,
  "vintage": "CBS StatLine, population 1 Jan 2026; jobs Dec 2025 (provisional)",
  "gdp_vintage": "CBS 85924NED, 2024 (provisional)",
  "nation": {"population": 18130208, "yields": {"food": 104000, "production": 1261200, "gold": 1122459000000, "science": 985600, "culture": 165400},
             "jobs_total": 9201200, "growth": 0.0375, "growth_years": [2021, 2026]},
  "yields": [{"key": "food", "icon": "y-food", "emoji": "🌾", "label": "Food", "color": "#7fbf3f", "unit": "jobs",
              "description": "Employee jobs in agriculture, forestry and fishing (SBI A), counted where people work, ..."}]
}
```

* `nation` uses CBS's national rows: population (70072ned), jobs (83582NED) and **the national GDP of 85924NED, not the sum of the provinces**: the
  difference (about 4.3 billion euro, 0.4%) is CBS's "Extra-Regio" (activity that belongs to no region). `check` reports it as a NOTE.
* `yields` lists all five yields in the order food, production, gold, science, culture: `key`, `label`, `unit` (`jobs` or `eur`), a plain-English
  `description` that carries the caveat (employee jobs at the place of work, not residents, no self-employed; Gold = regional GDP carried by the
  largest city) and `icon`, `emoji`, `color` (read by `web/js/ui/topbar.js`, `yieldReport.js` and `pedia.js`; `icon` names a glyph of
  `web/js/icons.js`). The usaciv `industries` map and the per-yield `industries` lists are gone: nothing in v3 breaks a yield down by industry yet.
* `year` is the year of the population; `vintage` and `gdp_vintage` are written from the tables' own status (provisional or not) and are shown in the
  top bar and the Almanac.
* `check` (builder check `nation`) verifies the keys, the five yields, that the nation's population equals the sum of the provinces (FAIL if it
  differs by more than 0.1%) and reports the Extra-Regio difference.

### Phase 2 sources

| id | What | Service | Licence |
|---|---|---|---|
| `cbs_kerncijfers` | Population 1 Jan 2021-2026, ages 65-79 and 80+, 31 December population and yearly change, average WOZ value, for gemeenten, provinces, nation | CBS OData `70072ned`, `TypedDataSet`, filtered to GM/PV/NL and the six years | CC BY 4.0 |
| `cbs_banen` | Employee jobs in December 2025 (provisional) by SBI letter: A-U, A, B-F, J, M, R; published in thousands, converted to jobs | CBS OData `83582NED`, GM/PV/NL, period `2025JJ00` | CC BY 4.0 |
| `cbs_bbp_regio` | GDP at market prices 2024 (provisional), million euro: nation, 12 provinces, 40 COROP (CR), 19 COROP-plus (CP) | CBS OData `85924NED`, period `2024JJ00`, plus the `RegioS` names and the `Perioden` status | CC BY 4.0 |
| `cbs_inkomen` | Average income per inhabitant per gemeente, KWB 2024 | CBS OData `85984NED`, `GemiddeldInkomenPerInwoner_78` | CC BY 4.0 |
| `cbs_opleiding` | Persons 15-75 by level of education (low, middle, hbo/wo) per gemeente, 2024 | CBS OData `86232NED`, margin `MW00000` (the value) | CC BY 4.0 |
| `cbs_indeling` | Gemeente to COROP (`Code_10`), COROP-plus (`Code_14`) and province (`Code_28`), plus CBS's merger notes | CBS OData `86247NED`, and its `RegioS` descriptions | CC BY 4.0 |
| `top10nl_plaatsen` | Woonkern polygons of the main towns (centroid in RD metres, name, inhabitants) | PDOK OGC API `kadaster/brt-top10nl`, `plaats_vlak` and `plaats_multivlak`, one paged bbox query per city and layer; `fetch_needs = ("cbs_kerncijfers", "cbs_gebieden")` | CC BY 4.0 |

The CBS OData sources share `pipeline/core/odata.py` (URL building, padded keys, and a refusal of any response cut at 10,000 rows). Each downloads
its data file plus the table's `TableInfos` (and `Perioden` for the status of the year), all through `Source.download()`, so each file is in the manifest
and in the Almanac.

## lenses.json (v3, phase 3)

Produced by `pipeline/build/lenses.py` (which also writes `counties.json`; it reads `world.json`, so it runs after `world`). Sixteen lenses in six
groups. **The lens ids are a contract with the frontend** (URLs, icons, the Explorer); they will not change without a note here.

```jsonc
{
  "vintage": "CBS StatLine 2024-2026, RIVM Gezondheidsmonitor 2024, KNMI 1986-2025, AHN4, NBBG2022",
  "groups": [{"id": "people", "name": "People"}, {"id": "prosperity", "name": "Prosperity"}, {"id": "knowledge", "name": "Knowledge"},
             {"id": "life", "name": "Daily life"}, {"id": "hazards", "name": "Hazards"}, {"id": "land", "name": "Land"}],
  "lenses": [{
    "id": "density", "group": "people", "name": "Population density", "icon": "l-density", "emoji": "👥",
    "unit": "people / km²", "format": "int|float|pct", "scale": "log|linear|diverging",   // pct values are 0..1 fractions
    "domain": [83, 3300],           // 2nd-98th percentile of the Dutch land hex values, rounded outward to 2 significant digits
    "ramp": ["#f0e3c8", "..."],     // light to dark; 5 stops (height: 6)
    "higher_is": "good|bad|neutral", "source": "cbs_kerncijfers",   // source module id: the Almanac entry (sources.json id)
    "table": "70072ned", "period": "2026",                          // optional, for display: the CBS/RIVM table and period
    "description": "...",           // one or two plain lines, the table and period, and (percentile domains) the colour-span sentence
    "values": [number|null],        // one per cell (grid.cols * grid.rows); null on water, foreign land and where unpublished
    "note": "..."                   // optional caveat the legend always shows
  }]
}
```

**Gemeente lenses spread the gemeente's value to all of its hexes.** The owner's brief: gemeente level is fine-grained enough. A hex takes the
value of its `world.json` `county` (its majority gemeente); nothing is weighted or interpolated. **A value the publisher does not give is `null`, never
0 and never an estimate**, and it stays null on every hex of that gemeente. The hex values equal the `counties.json` row of the hex's gemeente
(`pipeline check` verifies this). Gemeenten that own no hex (13: Westervoort, Diemen, Huizen, Alblasserdam, Gouda, Hardinxveld-Giessendam, Hillegom,
Krimpen aan den IJssel, Maassluis, Oegstgeest, Papendrecht, Schiedam, Sliedrecht) are in `counties.json` only.

**The lenses** (file order; `table` and `period` are the newest period with gemeente values, verified in the OData on 26 Nov 2026):

| id | group | name | format, unit | scale | higher_is | source | table, period |
|---|---|---|---|---|---|---|---|
| `density` | people | Population density | `int`, people / km² | **log** | neutral | `cbs_kerncijfers` | 70072ned `Bevolkingsdichtheid_27`, 1 Jan 2026 (inhabitants per km² of land) |
| `aged65` | people | Aged 65+ | `pct` | linear | neutral | `cbs_kerncijfers` | 70072ned `k_65Tot80Jaar_8` + `k_80JaarOfOuder_9` over `TotaleBevolking_1`, 2026 |
| `born_abroad` | people | Born abroad | `pct` | linear | neutral | `cbs_kerncijfers` | 70072ned `EuropaExclusiefNederland_20` + `BuitenEuropa_21` ("Geboren buiten Nederland") over the population, 2026. Country of birth, not the parents' origin |
| `income` | prosperity | Income | `int`, € per inhabitant | linear | good | `cbs_inkomen` | 85984NED `GemiddeldInkomenPerInwoner_78`, KWB 2024 (not published under 2,500 persons) |
| `home_value` | prosperity | Home value | `int`, € average WOZ value | linear | neutral | `cbs_kerncijfers` | 70072ned `GemiddeldeWOZWaardeVanWoningen_63`, 2026 (valuation date 1 Jan 2025) |
| `low_income` | prosperity | Low income | `pct`, share of people in poverty | linear | bad | `cbs_inkomen` | 85984NED `PersonenInArmoede_81`, KWB 2024: persons in households with an income below the poverty line. No "households with a low income" variable is published per gemeente, so this is the closest poverty measure |
| `homeowners` | prosperity | Homeowners | `pct` | linear | neutral | `cbs_kerncijfers` | 70072ned `Koopwoningen_64`, **2025** (2026 not published yet). CBS counts second homes as owner-occupied |
| `degrees` | knowledge | Degrees | `pct`, aged 15-75 with hbo/wo | linear | good | `cbs_opleiding` | 86232NED, 2024; hbo/wo over the persons whose level is known |
| `wellbeing` | life | Wellbeing | `pct`, adults in good or very good health | linear | good | `rivm_gezondheid` | RIVM 50142NED `GoedErvarenGezondheid_1`, Gezondheidsmonitor 2024, all adults. **`note` required**: perceived health, one survey question, no happiness score |
| `gp_distance` | life | Distance to a GP | `float`, km | linear | **bad** | `cbs_kerncijfers` | 70072ned `AfstandTotHuisartsenpraktijk_183`, **2025** (average road distance of the inhabitants to the nearest GP practice) |
| `solar` | life | Solar power | `float`, kWp per inhabitant | linear | neutral | `cbs_zonnestroom` | 85005NED `OpgesteldVermogenVanZonnepanelen_2`, all sectors (homes, businesses, solar parks), 2025 (second provisional), over the 2026 population. **`note`**: includes solar fields and company roofs |
| `earthquakes` | hazards | Earthquakes | `int`, quakes | linear | bad | `knmi_aardbevingen` | KNMI FDSN catalogue, EventType "induced or triggered event", magnitude 1.5 or more, 1 Jan 1986 to 31 Dec 2025. **`note`** says quakes under the sea and in Germany are not on the map. Counted per hex of the epicentre; a land hex without quakes is a real 0 (water and foreign cells null). Domain is `[0, p98]` |
| `height` | land | Height | `int`, m vs NAP | **diverging** | neutral | `ahn` | world.json `elev` of Dutch land hexes (mean AHN4 height; negative below NAP) |
| `woods` | land | Woods | `pct` | linear | neutral | `nbbg` | world.json `pct.woods` / 100 |
| `farmland` | land | Farmland | `pct` | linear | neutral | `nbbg` | `(pct.grassland + pct.arable) / 100`. **`note`**: grassland includes parks, sports fields and allotments inside towns (NBBG 40-43) |
| `built_up` | land | Built-up | `pct` | linear | neutral | `nbbg` | `pct.urban / 100`. **`note`**: town parks and sports fields are grassland, not built-up |

The land lenses are `null` on water, foreign land and any Dutch hex with `cover` 0 (no land-cover samples).

**Domain.** The 2nd-98th percentile (`int(0.02 * (n - 1))` and `int(0.98 * (n - 1))` of the sorted non-null hex values, as in usaciv), rounded outward to two
significant digits. A log scale (`density`) takes positive values only. The domain is `[lo, hi]` with `lo < hi`; a constant lens still gets a usable one. Values
beyond the domain are drawn at the end colours; the description says so.

**Diverging scale (`height`).** `"scale": "diverging"`, `"center": 0`, `"domain": [lo, hi]` with `lo < 0 < hi` (the percentile domain forced across zero, now
`[-4, 60]`) and **`"stops"`**: six values in lens units, ascending, one per `ramp` colour, with `stops[0] = lo`, `stops[2] = 0` and `stops[5] = hi`
(now `[-4, -2, 0, 20, 40, 60]`). Colour = the ramp interpolated piecewise-linearly between the stops (clamped at the ends), so the two blues cover everything below NAP,
the pale `#dfe1c6` sits exactly at 0 and the three earth tones climb above it. The ramp is the atlas "Height" palette (`docs/design/NOTES.md` section 1).
Other lenses have no `stops` and spread their ramp evenly over the domain (log for `density`).

**Ramps.** Income, Density, Height and Aged 65+ use the atlas palettes of `docs/design/NOTES.md` section 1. The others are muted hand-coloured ramps in the same family,
light to dark, set in `RAMPS` in `lenses.py`; the designer may override them in the frontend.

**Icons.** `l-<id>` with dashes (`l-born-abroad`, `l-low-income`, `l-gp`, `l-built-up`, ...); they fall back to the emoji until `web/js/icons.js` has them.

**Dropped from usaciv, and why.** Median age (replaced by `aged65`), veterans, broadband, commute, uninsured (see `docs/PLAN.md` 4.3), faith, largest tradition and
politics (no open gemeente-level data; left out on purpose), amenities (replaced by `wellbeing`), disasters (replaced by `earthquakes`), forest and developed
(renamed `woods` and `built_up`). The categorical-lens mechanism (`"format": "category"`) of usaciv is unused for now but still allowed.

**Checks** (`lenses.py check()`, run by `pipeline check`): all 16 ids present; keys, group and source present; `values` length equals the cell count; values only on
Dutch land; `pct` in 0..1; domains valid and holding at least 90% of the values; the height lens diverging with matching stops; `counties.json` consistent; the null
counts per lens; and spot checks as PASS or NOTE (Amsterdam and Utrecht high on `degrees`, all Flevoland hexes below NAP, the Veluwe gemeenten far above the national
mean on `woods`, Amsterdam far denser than Schiermonnikoog, over 70% of mapped quakes in Groningen and Drenthe).

### Phase 3 sources

| id | What | Service | Licence |
|---|---|---|---|
| `cbs_kerncijfers` (extended) | A second query (gemeenten, 2025 and 2026): density, land area, born outside the Netherlands in Europe / outside Europe, owner-occupied share, distance to a GP | CBS OData `70072ned` | CC BY 4.0 |
| `cbs_inkomen` (extended) | `PersonenInArmoede_81` per gemeente (interim key `poverty`, % as published) | CBS OData `85984NED` | CC BY 4.0 |
| `cbs_zonnestroom` | Installed solar capacity (kWp), all sectors, per gemeente, 2025 (second provisional) | CBS OData `85005NED`, sector `E007161`, period `2025JJ00` | CC BY 4.0 |
| `rivm_gezondheid` | Share of adults with good or very good perceived health per gemeente, 2024 | RIVM table `50142NED`, served by CBS at `dataderden.cbs.nl/ODataApi/OData` (`odata.RIVM_BASE`), `Persoonskenmerken` = all adults, margin `MW00000`. Cite "Gezondheidsmonitor Volwassenen en Ouderen 2024, GGD'en, CBS en RIVM" | CC BY 4.0 (stated in the table's own description) |
| `knmi_aardbevingen` | Earthquakes of magnitude 1.5 or more, 1986 to 2025, in 50.5-54.0 N, 2.5-7.6 E; the interim keeps only the induced ones (`[lon, lat, magnitude, year, place]`) | KNMI FDSN event service `rdsa.knmi.nl/fdsnws/event/1/query`, `format=text`, a fixed end date so the file is reproducible | CC BY 4.0 |

## resources.json (v3, phase 4)

The meaningful energy and heritage-industry sites of the Netherlands, built by `pipeline/build/resources.py` (about 50 kB, about 115 items). Each type has a
published threshold rule, quoted in the type's `threshold` and `description`. There are **no military sites** (decision D10) and unknown values are
`null`; nothing is estimated.

```jsonc
{
  "version": 3,
  "vintage": {"power_plants": "Wikidata, retrieved 2026-11-27", "gas_fields": "...", "salt": "...", "offshore_wind": "...", "onshore_wind": "RIVM Windturbines, edition 2026-09-14", "windmills": "..."},
  "sources": ["wikidata_centrales", "tno_gasvelden", "tno_zout", "rws_windparken", "rivm_windturbines", "rce_molens"],
  "types": [{"id": "gas_plant", "name": "Gas power plant", "category": "energy|mineral|heritage", "emoji": "⚡", "icon": "r-gas_plant", "color": "#f08a24",
             "unit": "MW", "threshold": "500 MW or more, Wikidata class gas-fired or combined cycle", "description": "...", "source": "wikidata_centrales"}],
  "items": [{"type": "gas_plant", "name": "Eemscentrale", "x": 289.1, "y": 36.0, "cell": 802, "value": 2433, "detail": "Wikidata Q1295360, capacity 2433 MW",
             "province": "GR", "gemeente": "GM0010", "city": null, "qid": "Q1295360", "fuel": "gas", "capacity_values": null}],
  "summary": {"note": "...", "national": {"gas_plant": {"count": 4, "value": 5954, "unit": "MW"}},
              "provinces": {"GR": {"gas_plant": {"count": 1, "value": 2433, "unit": "MW"}}}},   // only types present; gas_field value is null (not additive)
  "notes": {"power_plants": {"closed_left_out": ["Dodewaard nuclear power plant"], "no_capacity_or_coordinate": [], "overridden": {"Hemwegcentrale": "Left out: coal unit closed 2019; the gas unit is under 500 MW"}}, "onshore_wind": {...}, "windmills": {...}, "gas_fields": {...}, "salt": {...}}
}
```

`types` are in rank order (rarest first): `nuclear`, `coal_plant`, `gas_plant`, `power_plant`, `gas_field`, `salt`, `wind_offshore`, `wind_onshore`, `windmill`. A type with no item is
not listed. The frontend may draw one icon per cell at low zoom (the highest-ranked type wins).

**Common item keys.** `type`, `name`, `x`, `y` (map km, inside `cell`), `cell`, `value`, `detail` (one sentence, quotable), `province` (province abbr of the
cell's land, `null` at sea), `gemeente` (CBS code of that land hex's gemeente, or null) and `city` (a cities.json id, which is the gemeente code, when
the gemeente is one of the 40 cities, else null). **Placing**: a site that belongs on land (plants, mills, onshore wind, salt) takes the Dutch land hex at its point, else
the nearest Dutch land hex within 2 rings (a quay or dike point); a site that belongs on water (offshore wind, gas-field hexes) keeps the hex at its point. Gas-field icons sit at the hex
centre, a mill or turbine hex at the mean position of its mills or turbines; x/y are moved to the cell centre if rounding left the cell. `cell` is `null` only for an
`offmap` item (Gemini).

| type | rule (the threshold) | `value` / unit | extra item keys |
|---|---|---|---|
| `nuclear` | Borssele, whatever its size | Wikidata capacity, MW | `qid`, `fuel`, `capacity_values` |
| `coal_plant`, `gas_plant` | Wikidata power station of at least **500 MW** whose class names the fuel (coal-fired; gas-fired, gas turbine or combined cycle) | capacity, MW | same |
| `power_plant` | at least 500 MW, fuel not named or several fuels (`fuel` null or `"coal/gas"`) | capacity, MW | same |
| `gas_field` | a TNO gas field with an outline of at least **40 km2**, thinned to about 1 hex in 9 (lattice 3) | outline area, km2 (not summed) | `status` (`"closed"` for Groningen, else null), `field_id`, `operator` |
| `salt` | a salt field with at least one operating well; one icon at the centre of the operating wells | cumulative production of all the field's wells, kt | `wells`, `wells_operating` |
| `wind_offshore` | every wind-park family of the Rijkswaterstaat layer (10 families) | number of turbines the layer lists (0 under development) | `status` (`operational`, `under_construction`, `planned`), `offmap`, `turbines`, `area_km2`, `owner`, `parts`, `outline`, `turbine_pts`, `turbine_pts_kept` |
| `wind_onshore` | hexes with at least **50 MW** of turbines on land or inland water (36 hexes); touching hexes form a cluster, and about one icon per 3x3 block of hexes is kept (at least one per cluster): 20 icons | MW of the qualifying hexes nearest to this icon in its cluster (totals unchanged) | `turbines`, `hexes` |
| `windmill` | a hex with at least **4** existing windmills (31 hexes) | number of mills | |

* **Power plants** (`wikidata_centrales`). There is no official Dutch register, so Wikidata (CC0) is used: items that are a power station in the Netherlands, with capacity
  (P2109), coordinate (P625), class (P31) and closure dates. A plant with any dissolution, official-closure or service-retirement date on or before the retrieval date is
  closed and left out (`notes.power_plants.closed_left_out`: Dodewaard). A plant without capacity or coordinate is not shown (`no_capacity_or_coordinate`, empty). Wind farms, solar
  parks, batteries and hydro are excluded by class. `fuel` comes from the classes and "powered by" (P516), never guessed (`null` when none names a fuel; `"coal/gas"` when two
  do); Wikidata has no fuel for many plants, so those are `power_plant`. Several capacities (Den Haag lists 97 and 1400 MW) use the largest and list all in `capacity_values`;
  several coordinates use the first. Wikidata is a community register: the list can be incomplete or out of date (Amercentrale and the Eemshaven and Hemweg coal units carry no closure date there).
* **Gas fields** (`tno_gasvelden`, INSPIRE `FossilFuelResource`). The layer has no production or status, so `value` is the field's **outline area**, not what it produced, and Groningen
  is marked `status: "closed"` from the law (production ended 19 April 2024). Reserves as last determined (2012-2016) are in `detail`. Thinning is the usaciv shale-play rule
  (`sites.thin_cells`): each hex belongs to the largest field covering its centre; hexes on a regular lattice (axial q and r both multiples of 3, so no two touch) keep an icon;
  a field with no lattice hex gets one icon on its most central hex that touches no other icon. Fields outside the frame get no icon.
* **Offshore wind** (`rws_windparken`). One item per family (Borssele, Hollandse Kust Zuid / Noord / West, Egmond aan Zee, Prinses Amalia, Luchterduinen, IJmuiden Ver, Nederwiek, Gemini).
  `status` follows the layer (In gebruik, In ontwikkeling, In ontwerp); a part whose turbines are all In gebruik counts as operational although its polygon says In ontwikkeling; a family
  takes its **most advanced** part's status. `parts` lists each lot `{name, status, status_raw, km2, turbines}`. `outline` is a list of polygons, each a list of flat rings
  `[x0, y0, x1, y1, ...]` (map km, 0.01 km, Douglas-Peucker at 0.1 km, not closed, first ring outer, even-odd). `turbine_pts` is a flat `[x, y, ...]` list of turbine positions thinned so no two are
  within 1.3 km (`turbine_pts_kept` of `turbines`); platforms and substations are not turbines. There is **no capacity** in the layer, so `value` is the turbine count. **Gemini lies north of the frame**:
  `offmap: true`, `cell: null`, and `x`/`y` its true position (y < 0). Offshore items have no `province`.
* **Onshore wind** (`rivm_windturbines`, RIVM Windturbines): the Dutch turbines on land and inland water, rated power per turbine; a hex's turbines are summed. The item sits at the power-weighted
  centre of the hex's turbines. There are 660 hexes with turbines and 3,588 turbines; 50 MW keeps 36 hexes (chosen to give 20-40; 40 MW would give 53, 60 MW 32).
* **Windmills** (`rce_molens`, Landschapsatlas `Molens`): only `CATEGORIE windmolen` with `STAAT bestaand`; 1,098 mills in 687 hexes; 4 or more keeps 31 hexes (chosen to give 25-50; 3 would give 73).
  The name is the most common place in the hex.
* **Salt** (`tno_zout`): wells with status `operating` mark a field as producing. Cumulative production is the sum over all the field's wells since they began, as published (not annual).

`summary`: `national` has every listed type; `provinces` has, per province abbr with at least one item, the types present there. `value` is the sum of the items' values (nulls skipped), or
`null` for `gas_field`, whose items each carry their whole field's area. Offshore items have no province and count nationally only.

### Phase 4 sources

| id | What | Service | Licence |
|---|---|---|---|
| `rws_windparken` | 24 permitted offshore wind-park polygons and 745 turbine and platform points | Rijkswaterstaat WFS `geo.rijkswaterstaat.nl/services/ogc/gdr/windenergiegebieden/ows`, layers `vergunde_windparken`, `windparken_turbines`, WGS84 | CC0 |
| `rivm_windturbines` | Dutch onshore turbines with kW | RIVM WFS `data.rivm.nl/geo/alo/wfs`, layer `alo:rivm_windturbines_vermogen_actueel`. The service answered 503 on the first pipeline run; the cache was seeded with the same request saved earlier the same day (manifest note) | public domain |
| `wikidata_centrales`, `wikidata_locaties` | power stations; coordinates of universities, the Delta Works and Zaanse Schans (fixed QIDs) | Wikidata Query Service (SPARQL, JSON), with a descriptive User-Agent | CC0 |
| `tno_gasvelden` | 567 oil and gas fields as polygons with reserves | TNO GDN INSPIRE WFS `www.gdngeoservices.nl/inspire/geoserver/er-v/ows`, `er-v:FossilFuelResource`, 3 pages of 200 | CC0 |
| `tno_zout` | 331 salt wells and caverns with status and cumulative production | same host, `/inspire/geoserver/ows`, `mr-core:MiningFeatureOccurrence` | CC0 |
| `rce_molens` | 1,872 mills | RCE WFS `services.rce.geovoorziening.nl/landschapsatlas/wfs`, `landschapsatlas:Molens`, RD | public domain |
| `prorail_spoor` | rail centre lines (`trace`) and stations | PDOK WFS `service.pdok.nl/prorail/spoorwegen/wfs/v1_0` | CC0 |
| `zh_instappers` | station boardings plus alightings, 2013-2024 | Provincie Zuid-Holland WFS `geodata.zuid-holland.nl/geoserver/verkeer/wfs`, `OV_IN_EN_UITSTAPPERS_TREINSTATIONS` | CC0 |
| `cbs_zeevaart`, `cbs_luchtvaart` | goods handled in sea ports; passengers and freight at the 5 airports, 2025 | CBS OData `85598NED`, `37478hvv` | CC BY 4.0 |
| `top10nl_havens_luchthavens` | `haven` and `vliegveld, luchthaven` areas around the 4 port areas and 5 airports | PDOK OGC API `kadaster/brt-top10nl`, `functioneel_gebied_vlak` and `_multivlak`, one WGS84 bbox each | CC BY 4.0 |
| `rce_werelderfgoed` | UNESCO property and buffer-zone polygons | RCE WFS `services.rce.geovoorziening.nl/rce/wfs`, `rce:WorldHeritage`, RD | CC BY 4.0 |
| `rvo_nationale_parken` | 22 national-park boundaries | PDOK WFS `service.pdok.nl/rvo/nationale-parken/wfs/v2_0`, RD | CC0 |
| `duo_wo` | students enrolled at the WO institutions, 2021-2025 | DUO `01a.-ingeschrevenen-wo-2025.csv` | CC0 |

## counties.json (v3, phase 3)

One row per **gemeente** (the 342 of world.json `counties`, in that order), **column-oriented**, so the Explorer (phase 5) can build its table and scatter
plots from it. Produced by `pipeline/build/lenses.py` together with `lenses.json`, from the same formulas.

```jsonc
{
  "vintage": "CBS StatLine 2024-2026, RIVM Gezondheidsmonitor 2024, KNMI 1986-2025, AHN4, NBBG2022",
  "fields": [{"key": "population", "label": "Population", "format": "int", "unit": "people", "higher_is": "neutral",
              "source": "cbs_kerncijfers", "description": "..."}],     // one entry per column, in column order
  "columns": ["code", "name", "province", "population", "cells", "density", "aged65", "born_abroad", "income", "home_value", "low_income",
              "homeowners", "degrees", "wellbeing", "gp_distance", "solar"],
  "rows": [["GM0014", "Groningen", 0, 244427, 9, 1322, 0.1587, 0.1993, 32100, 346000, 0.058, 0.41, 0.4474, 0.778, 0.9, 1.57]]
}
```

`rows[i][j]` is column `columns[j]` of gemeente `i`; `fields[j].key == columns[j]`.
* `code`, `name`: CBS gemeente code (`GM....`) and name (`format: "text"`).
* `province`: index into world.json `states` (CBS 86247NED: the province the gemeente belongs to; every gemeente has one).
* `population`: inhabitants on 1 January 2026 (CBS 70072ned), `null` only if unpublished.
* `cells`: how many hexes have this gemeente as their majority gemeente (a real count, 0 for the 13 gemeenten too small to own a hex).
  The cells add up to the number of Dutch land hexes.
* then **every gemeente-level lens value under its lens id** (`density`, `aged65`, `born_abroad`, `income`, `home_value`, `low_income`, `homeowners`, `degrees`,
  `wellbeing`, `gp_distance`, `solar`), with the same `format`, `unit`, `higher_is`, `source` and rounding as the lens, and `pct` values as **0..1 fractions**.
  Not published means `null` (income: Schiermonnikoog, Vlieland, Rozendaal; degrees: Rozendaal; wellbeing: Ameland, Schiermonnikoog, Terschelling and Vlieland,
  which the survey pools). A hex's lens value is exactly its gemeente's cell in this table.

The land lenses (`height`, `woods`, `farmland`, `built_up`) and `earthquakes` are per hex and have no column. `null` always means no data.

## Optional map-layer files

Every file below is **optional**: the app and `check` work without it, and each owning builder validates its own file with
a `check(web_dir)` (see Pipeline conventions). Shared rules:

* Top level always has `"version"` (1 for the legacy files; **3 for the three phase 4 files**), `"vintage"` (a human string, or `{part: string}`), and `"sources": [source ids]`
  (sources.json ids, so the Almanac can cite them).
* `cell` = a world.json cell index (pointy-top odd-r, `row * cols + col`); a site's `cell` is a US land cell (`owner >= 0`)
  unless stated. `x`, `y` = map km. `county` = 5-digit GEOID from world.json `counties` (or null), `cbsa` = a cities.json
  `id` (or null), `state` = postal abbr. **In the v3 files** (resources, infrastructure, wonders) a `cell` is a land or a water hex
  (the rule is in each file's section), `province` is a province abbr (or null at sea), `gemeente` a CBS code and `city` a cities.json id.
* Money is **US dollars** (not thousands or millions) unless the key says otherwise (`_musd`); shares are 0..1 fractions;
  `null` = unknown, never `0`. A value that is a **lower bound** (suppressed parts left out) says so (`lower_bound: true`
  or a `suppressed` count).
* Rules that pick things (districts, wonders, routes) are published inside the file as text (`rule` / `rules`) so the UI
  and the Almanac can quote them.
* **Loading** (browser): `infrastructure`, `wonders`, `trade` load eagerly right after the first frame (keep
  each **under ~300 kB**); `citizens`, `districts`, `disasters` load on demand with `app.loadData(name)`.

### citizens.json (v3, phase 5, lazy)

The people of the 40 cities for the City View's rows of figures, built by `pipeline/build/citizens.py` from CBS (`cbs_bevolking` 70072ned,
`cbs_banen_sbi` 83582NED, `cbs_opleiding` 86232NED). About 80 kB. **No commute row** (owner decision) and no occupations (CBS has none per
gemeente): `work` is employee jobs by industry group. Each row is a set of groups that add up to the whole.

```jsonc
{
  "version": 3, "vintage": "CBS: jobs December 2025, age and origin 1 January 2026, households 1 January 2025, education 2024",
  "sources": ["cbs_bevolking", "cbs_banen_sbi", "cbs_opleiding"],
  "rows": [{"id": "work", "title": "Work", "sub": "employee jobs by industry", "noun": ["job", "jobs"], "figures": 20, "source": "cbs_banen_sbi",
            "table": "83582NED", "period": "December 2025", "universe": "…"}, "…"],     // display order: work, age, origin, education, households
  "groups": {"work": [{"key": "agriculture", "label": "Agriculture, forestry & fishing", "short": "Agriculture", "icon": "c-farmer",
                       "lines": "SBI A", "phrase": ["is in agriculture, forestry or fishing", "are in agriculture, forestry or fishing"]}, "…"], "age": ["…"]},
  "rule": {"specialist_high": 1.5, "specialist_low": 0.67, "min_share": 0.01, "max_high": 4, "max_low": 2,
           "standout_min_share": 0.05, "standout_min_ratio": 1.5, "text": "…(quote this in the UI)…"},
  "national": { /* a city row without specialists and standout, from NL01 */ },
  "cities": {"GM0363": { /* a row */ }}                                             // every cities.json id
}
// a city row:
{
  "work": {"total": 732500, "complete": true, "withheld": [],
           "counts": {"agriculture": 0, "…": 0}, "shares": {"agriculture": 0.0004, "…": 0}, "figures": {"agriculture": 0, "…": 0}} | null,
  "age": {…}, "origin": {…}, "education": {…}, "households": {…},         // the same shape; a row is null only when CBS publishes no total
  "aged65": 0.1424, "born_abroad": 0.3869, "higher_education": 0.4956,       // chips; null if the row is null
  "specialists": [{"row": "origin", "key": "born_outside", "share": 0.2581, "national": 0.1103, "ratio": 2.34}],
  "standout": {"row": "origin", "key": "born_outside", "label": "Born outside Europe", "share": 0.2581, "national": 0.1103, "ratio": 2.34,
               "text": "1 in 4 residents in Amsterdam was born outside Europe, against 1 in 9 nationally"} | null
}
```

* **Rows, groups, sources and periods** (group keys in order; `counts` are whole people, jobs or households):
  * `work` (20 figures), 83582NED December 2025 (provisional), employee jobs where the work is done (no self-employed), `total` = all jobs (A-U):
    `agriculture` (A), `industry` (B-F industry, energy and construction), `trade` (G-I trade, transport and hospitality), `business` (J + K + L + M-N
    information, finance, real estate, business services), `public` (O + P public administration and education), `health` (Q), `culture` (R + S
    culture, sport, recreation and other services). The groups add up to the total within 0.4% (jobs are published in thousands, one decimal).
  * `age` (10), 70072ned, 1 January 2026: `child` 0-15, `young` 15-25, `adult` 25-45, `midlife` 45-65, `elder` 65+ (65-79 plus 80+). Adds up exactly.
  * `origin` (10), 70072ned, 1 January 2026, place of birth: `born_nl`, `born_europe` (elsewhere in Europe; CBS counts Turkey and the Caucasus as
    Asia), `born_outside` (outside Europe). Adds up exactly. Second-generation residents are in `born_nl`.
  * `education` (10), 86232NED, 2024 (1 October 2024), persons aged 15 to 75 whose level is known, survey estimates: `low` (primary, vmbo, mbo 1),
    `middle` (havo, vwo, mbo 2-4), `high` (hbo, wo). `total` is their sum. 2024 is the newest gemeente-level edition.
  * `households` (10), 70072ned, 1 January 2025 (the 2026 households are not published yet): `single` (living alone), `couple` (several people, no
    children), `family` (several people with children, lone parents included). Adds up exactly.
* **Figures** use largest-remainder rounding, so a complete row's figures add up exactly to the row's `figures` count. A group may round to 0 figures.
* **Null rules**: a group with a part CBS suppresses has `counts` and `shares` null, the row has `complete: false`, `withheld: [keys]` and
  `figures: null` (draw it as "CBS withholds part of this row", never as zeros). With the 2026 list: Arnhem `work` (agriculture and industry
  withheld) and Alphen aan den Rijn `work` (public sector and education). A published `0.0` (fewer than 50 jobs) is a count of 0.
* **Specialists**: groups whose share is at least 1.5x or at most 0.67x the national share (groups under 1% both here and nationally skipped), up
  to 4 over- and 2 under-represented, strongest first. Ratios from rounded shares.
* **Standout** (the call-out): among all groups of all rows with a city share of at least 5%, the one with the **highest ratio to the national
  share**, if that ratio is at least 1.5 (ties: the larger share); otherwise `null` (14 of the 40 cities have none). `text` follows the City View's
  wording ("1 in 7", "3 in 10") and names the city as cities.json spells it (Den Haag is `'s-Gravenhage`).
* `icon` ids are suggestions (`c-*`, not yet in icons.js: fall back to a person). `phrase` = [singular, plural] verb phrase for "1 in 7 jobs in X is ...".
* `check` (builder check `citizens`): all 40 cities, the catalog's group keys, counts vs totals (within 1%), figures sum, `withheld` consistent,
  the standout obeys its rule, null counts per row.

### districts.json (v3, phase 5, lazy)

Real industry specialisation of the 40 cities as strategy-game districts, from location quotients of CBS 83582NED (employee jobs, December 2025,
provisional), built by `pipeline/build/districts.py`. About 36 kB.

**LQ** = (the city's jobs in the district's industries / all its jobs) / (the same ratio for the nation). **Rule** (also `rule.text`): a district
appears when LQ >= 1.25 and it has >= 1,000 jobs, plus the extra tests below. Ranked by `strength` = jobs above the national norm (`emp - emp / LQ`),
up to 5 per city (ties: a jobs-based district before one that appears by a test alone).

```jsonc
{
  "version": 3, "vintage": "…", "year": 2025, "sources": ["cbs_banen_sbi", "cbs_zeevaart", "cbs_luchtvaart", "duo_wo", "wikidata_locaties"],
  "rule": {"min_lq": 1.25, "min_jobs": 1000, "max_per_city": 5, "text": "…"},
  "catalog": [{"id": "campus", "name": "Campus", "icon": "d-campus", "color": "#4a7bd0", "sbi": ["P"], "measure": "P",
               "needs": "university", "badge": ["scientific", "University town"], "description": "…", "caveat": "…" | null}],
  "industries": {"C": {"title": "Manufacturing", "nl_emp": 788200}},           // letters used, with the national jobs
  "national": {"emp": 9201200},
  "cities": {"GM0363": {
    "emp": 732500,
    "districts": [{"id": "commercial_hub", "lq": 2.16, "emp": 154700, "share": 0.2112, "strength": 82932,
                   "via": "jobs",                    // "jobs" | "university" (Campus only) | "airport" (Aerodrome only)
                   "suppressed": 0, "lower_bound": false}],      // + "port" (harbour), "universities" (campus), "airport" and "passengers" (aerodrome)
    "unmeasured": [],        // districts whose jobs CBS suppresses entirely, so they could not be tested (never counted as 0)
    "top": [{"sbi": "J", "emp": 40000, "lq": 2.6}],             // up to 8 industry letters by LQ (>= 1,000 jobs)
    "badge": {"id": "commercial", "label": "Business city", "district": "commercial_hub", "basis": "jobs", "text": "…"}
  }}
}
```

| id | name | industries (SBI) | extra test | badge |
|---|---|---|---|---|
| campus | Campus | P education | or a university in the city (infrastructure/wonders `city`) | University town |
| harbour | Harbour | H transport & storage | and a CBS sea port in the city | Port city |
| industrial_zone | Industrial zone | B-E industry, mining, energy (C manufacturing is 90% of it) | | Industrial city |
| commercial_hub | Commercial hub | K finance + M specialist business services | | Business city |
| government_plaza | Government plaza | O public administration | | Government town |
| theatre_square | Theatre square | R culture, sport, recreation | | Arts city |
| aerodrome | Aerodrome | H | appears for any city with a national airport (no LQ needed) | Air hub |
| logistics_hub | Logistics hub | H | no sea port and no airport | Logistics hub |
| market_garden | Market garden | A agriculture (glasshouse growers included) | | Market town |
| care_quarter | Care quarter | Q health and social care | | Care city |
| tech_media | Tech & media quarter | J information and communication | | Media & tech city |

* **Differences from the proposal**: Industrial zone uses B-E instead of C because CBS suppresses C alone in four of the 40 cities (B-E is published
  everywhere); Commercial hub is K + M without N (N holds employment agencies, which CBS counts where they are registered, not where people work);
  Campus is education only, as research (inside M) cannot be separated; **Tech & media quarter (J) is an addition**, because Hilversum (5.7x),
  Amsterdam and Utrecht would otherwise show nothing for their largest specialism. Encampment is not built (no military).
* **Transport jobs (H) count for one district**: the Harbour if the city has a sea port, else the Aerodrome if it has an airport, else the Logistics
  hub. An Aerodrome of a port city is therefore listed with `emp`, `lq` and `strength` null (`via: "airport"`). The Aerodrome of an airport city
  without a port carries the H jobs, which are all transport and storage, not only air transport.
* **Sea ports** (cities.json id with a `sea` port in infrastructure.json): Rotterdam, Amsterdam (CBS's other two port areas lie outside the 40).
  **Airports**: Haarlemmermeer (Schiphol), Eindhoven, Rotterdam (Rotterdam The Hague). **Universities**: wonders and minor sites of kind `university`
  with a `city` (a site's gemeente is taken at its true point, so Utrecht University counts for Utrecht and the VU for Amsterdam).
* **Lower bounds**: a district of several letters (only Commercial hub, K + M) sums the published ones; if CBS suppresses one, `suppressed` > 0 and
  `lower_bound` is true (show ">="). No such case occurs in the December 2025 data. A district with every letter suppressed is in `unmeasured`
  (Arnhem: market garden; Alphen aan den Rijn: campus and government plaza), never 0.
* **City-type badge**: Amsterdam is **Capital** and Den Haag **Seat of government** (status, `basis: "status"`, `district` is still the strongest
  district). Every other city gets the badge of its strongest district (`basis: "jobs"`); a city with no district is **Diversified**
  (`district: null`, `basis: "none"`; Almere, Zaanstad, Ede, Dordrecht). The aerodrome and campus-by-university have strength 0 or null and only win
  when nothing else passes.
* `check` (builder check `districts`): all 40 cities with a badge each, thresholds respected, `lower_bound` consistent with `suppressed`, the badge's
  district is one of the city's, capital and seat badges, a summary of cities per district and of the badges.

### infrastructure.json (v3, phase 4, eager)

Rail, stations, sea ports and airports. **Motorways are not in v3**: the optional NWB Wegen download (PDOK) was too slow and unreliable (repeated HTTP 500) and was dropped; they can return as a `roads` key later.
Built by `pipeline/build/infrastructure.py` (helpers `railnet.py`, `linework.py`, `sites.py`) from `prorail_spoor`, `zh_instappers`, `cbs_zeevaart`, `cbs_luchtvaart` and `top10nl_havens_luchthavens`. About 80 kB. Unlike usaciv's hex links, **lines are polylines in map km**, generalised to hex scale
(Douglas-Peucker at 1.25 km, joined at junctions) and rounded to 0.1 km, because "the hex is the truth" for sites and a line is an engraved overlay. Unknown values are `null`.

```jsonc
{
  "version": 3,
  "vintage": {"rail": "ProRail spoorwegen (PDOK), retrieved 2026-11-26", "stations": "NS workday boardings 2024 (Provincie Zuid-Holland)", "ports": "CBS 85598NED, 2025", "airports": "CBS 37478hvv, 2025"},
  "sources": ["prorail_spoor", "zh_instappers", "cbs_zeevaart", "cbs_luchtvaart", "top10nl_havens_luchthavens"],
  "rules": {"rail": "...", "stations": "...", "ports": "...", "airports": "..."},    // selection rules, quotable in the UI
  "rail_classes": [{"id": "main", "name": "Main line"}, {"id": "regional", "name": "Regional line"}, {"id": "freight", "name": "Freight line"}],
  "rail":  [{"class": "main", "pts": [x0, y0, x1, y1, ...]}],             // 156 lines, main lines first, longest first
  "stations": [{"id": "ut", "name": "Utrecht Centraal", "abbr": "Ut", "x": 163.1, "y": 187.2, "cell": 3516, "boardings": 175179,
                "city": "GM0344", "busiest": true, "province": "UT", "gemeente": "GM0344"}],            // sorted by name
  "ports": [{"id": "A041797", "name": "Havengebied Rotterdam", "type": "sea", "rank": 1, "tonnes_k": 443674, "year": 2025, "x": 96.2, "y": 202.2, "cell": 3794,
             "position": "Top10NL harbour area Maasvlakte", "province": "ZH", "gemeente": "GM0599", "city": "GM0599"}],      // by rank
  "airports": [{"id": "A043590", "name": "Amsterdam Airport Schiphol", "rank": 1, "passengers": 68770805, "freight_tonnes": 1428854, "year": 2025,
                "x": 147.1, "y": 163.2, "cell": 3065, "position": "Top10NL airfield Schiphol", "province": "NH", "gemeente": "GM0394", "city": "GM0394"}],   // by passengers
  "notes": {"stations_left_out": {"foreign": 17}, "rail_log": {...}, "stations_off_line": [...], "boardings_name_matches_by_distance": [...], "cities_without_station_figure": [...]}
}
```

* **Rail** (`prorail_spoor`, CC0). ProRail's `trace` layer holds one centre line per route section (parallel tracks already one line), tagged with the route number `geocode`. Left out by geocode:
  foreign sections (775-790), heritage and museum lines, yards, depots and industrial sidings. Class **main** = intercity corridors, **freight** = Betuweroute, Havenspoorlijn and a few branches, **regional** =
  every other passenger line; the main and freight classes are **hand-picked lists of geocodes** (approximate: ProRail publishes no such flag; see `railnet.MAIN`, `railnet.FREIGHT`). Station-area links take
  the lowest class of the lines they join. Pipeline: nodes within 120 m are joined, dangling station-area spurs pruned, near-duplicate overlaps (45 m, 85 percent of the length) dropped, sections merged
  end to end where two of one class meet, generalised, leaf ends within 1.5 km (main corridors 2.5 km) joined to the nearest line (the joint is a shared vertex), orphan fragments under 2 km dropped.
* **Stations**: ProRail stations on a retained line, not foreign, not heritage lines (manager other than ProRail), not event-only or museum stations. `boardings` = average workday boardings plus alightings
  in **2024** (NS via Provincie Zuid-Holland, CC0), matched to a ProRail station by normalised name, else the nearest unmatched station within 800 m (logged in `notes`); `null` when the dataset has no
  2024 figure (stations of other operators), never an estimate. `city` = the cities.json id whose **gemeente polygon** (CBS 2026) holds the station (not the hex's gemeente); `busiest` is true for the station with
  the most boardings among those of that city (35 of the 40 cities have one; the others have no station with a figure). `cell` is the Dutch land hex at the station, else the nearest within 2 rings.
* **Ports**: only the **four** port areas CBS publishes in 85598NED (Rotterdam, Amsterdam, Zeeland (North Sea Port, Dutch side), Groningen Seaports); the table's residual "other ports / unknown" is not a port.
  Ranked by gross tonnes handled in 2025 (`tonnes_k` in 1,000 tonnes, as CBS publishes). **Position**: the area centroid of the largest named Top10NL `haven` (harbour area) in a bounding box around the port area
  (Kadaster, PDOK OGC API; the area name is in `position`), so approximate for ports made of many basins. `cell` is the hex at that point, land or water (not moved).
* **Airports**: the five airports of national importance (CBS 37478hvv), ranked by total passengers in 2025, with `freight_tonnes` (0 where CBS reports no freight). Position: centroid of the Top10NL
  `vliegveld, luchthaven` polygon; `cell` is the Dutch land hex at it.
* `check` verifies the keys, classes, cells, ranks (ports by tonnes, airports by passengers), at most one busiest station per city, cities that exist, nothing military and the file size (under 600 kB).

### trade.json (eager)

Freight "trade routes" between FAF5 zones (`faf5`), domestic flows only (`trade_type` 1), newest FAF year. Built by
`pipeline/build/trade.py` (after infrastructure, whose road links the drawn paths follow). About 70 kB.

```jsonc
{
  "version": 1, "vintage": "FAF5.7.1, 2024", "year": 2024, "sources": ["faf5"],
  "rule": "The 40 largest domestic freight flows by value between FAF zones in different states …",   // quote in the UI
  "path_note": "FAF gives a shipment's start and end zones, not its route: …",                          // quote in the UI
  "units": {"value_musd": "million current US dollars", "tons_k": "thousand short tons", "tmiles_m": "million ton-miles"},
  "modes": [{"id": "truck", "name": "Truck"}, {"id": "rail", …}, {"id": "water"}, {"id": "air"}, {"id": "multiple"},
            {"id": "pipeline"}, {"id": "other"}],                  // FAF dms_mode 1..7, in this order
  "commodities": {"43": "Mixed freight"},                          // SCTG2 code → FAF's short name (codes used below)
  "national_musd": {"domestic": 19788731.6, "import": 3134841.1, "export": 2045950.5},   // all zones incl. AK and HI
  "zones": [{"id": "092", "faf": ["092", "341", "363", "423"], "name": "New York-Newark, NY-NJ-CT-PA", "short": "New York",
             "kind": "metro|rest_of_state", "states": ["CT", "NJ", "NY", "PA"], "cities": ["35620", "…"],   // population order
             "counties": 30,                                          // member counties on the map
             "anchor": {"cell": 3845, "x": …, "y": …, "city": "35620" | null} | null,
             "partners": [["251", 61923.5, "truck"]],                // top 5 partner zones, any state: [zone, value_musd, top mode]
             "totals_musd": {"within": …, "other_zones": …, "import": …, "export": …}}],   // sorted by id
  "routes": [{"a": "092", "b": "251", "rank": 1, "value_musd": 61923.5, "tons_k": 15089.1, "tmiles_m": 3471.2,
              "modes": {"truck": 0.7268, "rail": 0.01, "...": 0}, "top_mode": "truck", "top_commodity": "43",
              "dist_km": 306, "path": [3845, 3846, "…"]}]           // rank order (value, desc)
}
```

* **Zones**: Alaska and Hawaii are dropped (115 zones remain). The parts of one CFS area split by a state line
  (same CSA/CBSA code) are **merged** into one zone: `id` = its lowest FAF code, `faf` lists the parts. Member counties
  come from the 2023 OMB delineation (CSA or CBSA code within the part's state; Knoxville's 2017 CSA 314 is today's 315);
  a rest-of-state zone holds the state's other counties. Each cities.json city joins the zone holding most of its
  member counties. `anchor` = the biggest city's banner cell, or (no city) the land cell nearest the middle of the
  zone's cells; `null` only if neither exists.
* **Routes**: only flows between FAF parts in **different states** count, the two zones may share no state, and their
  anchors must be ≥ 250 km apart; both directions are summed; the 40 largest by value are kept. `modes` are value
  shares (sum to 1). `top_commodity` is the largest SCTG2 by value among each part pair's top 5. `path` is a chain of
  neighbouring cells from `a`'s anchor to `b`'s along the cheapest road links (Interstate < major < rail < cross-country
  < water steps): a drawing aid, not data (FAF assigns no route).
* Values are FAF model estimates in **million current dollars** (`value_musd`) and **thousand short tons** (`tons_k`), as
  FAF publishes them; say so in the UI. Pipeline-dominated routes (crude, gas) are real and should get their own style.

### wonders.json (v3, phase 4, eager)

Built by `pipeline/build/wonders.py` from `rce_werelderfgoed`, `rvo_nationale_parken`, `duo_wo`, `wikidata_locaties`, `cbs_zeevaart`, `cbs_luchtvaart` (through infrastructure.json) and `rce_molens`.
About 25 kB: **48 wonders** and 9 minor sites. Every wonder follows a published rule.

```jsonc
{
  "version": 3,
  "vintage": {"heritage": "...", "parks": "...", "universities": "DUO ingeschrevenen WO, 1 October 2025", "works": "Wikidata coordinates", "economic": "CBS 2025"},
  "sources": ["rce_werelderfgoed", "rvo_nationale_parken", "duo_wo", "wikidata_locaties", "cbs_zeevaart", "cbs_luchtvaart", "rce_molens"],
  "rules": [{"id": "unesco", "kind": "heritage", "text": "..."}, {"id": "windmill", "kind": "landmark", "curated": true, "text": "..."}],     // quote in the UI
  "national": {"unesco_properties": 12, "national_parks": 22, "universities": 14, "wonders": 48, "minor_sites": 9, "windmill_check": {...}},
  "wonders": [{"id": "unesco-818", "name": "Molens bij Kinderdijk-Elshout", "kind": "heritage", "rule": "unesco", "rank": 2, "cell": 3952, "x": 140.3, "y": 211.1,
               "extra_cells": [3146, 3963] | absent, "description": "...", "source": "rce_werelderfgoed", "url": "https://whc.unesco.org/en/list/818" | absent,
               "metrics": {...}, "province": "ZH", "gemeente": "GM0...", "city": null, "curated": true | absent}],
  "minor_sites": [ ...same shape, rule research_university, ranks 6-14... ]
}
```

`cell` is a world.json cell (land or water). Wonders are in rule order: `unesco`, `national_park`, `research_university`, `delta_works`, `economic`, `windmill`. `province`, `gemeente` and `city` are as in resources.json.

| rule | `kind` | which wonders, and `metrics` |
|---|---|---|
| `unesco` (12) | `heritage` | All 12 UNESCO World Heritage properties in the European Netherlands, from the RCE boundaries (CC BY 4.0). `rank` = order of inscription. A multi-part property (Hollandse Waterlinies, Neder-Germaanse Limes, Koloniën van Weldadigheid, Waddenzee) sits at the **hex of the centroid of its largest part**, and `extra_cells` lists the hexes of the centroids of its other biggest parts (at most 12, parts over 0.05 km2). The Waddenzee uses the hex at the point (a water hex), the others the Dutch land hex. `metrics`: `{year, area_km2, parts, unesco_ref}`; `url` is the UNESCO page. |
| `national_park` (22) | `nature` | All 22 national parks of the RVO boundary dataset (it holds Hollandse Duinen, designated 2026, and Grenspark De Zoom-Kalmthoutse Heide, whose Dutch part is drawn), at the hex of the **centroid** (a water hex for Oosterschelde). `rank` = by area. `metrics`: `{hectares, designated}` (designated is null for Van Gogh: the dataset gives no date). There are no visitor counts in open data. |
| `research_university` (5 + 9) | `university` | The 14 WO universities (position = Wikidata coordinate P625, CC0). The **5 with the most students enrolled on 1 October 2025** (DUO, CC0: UvA, Utrecht, Leiden, Groningen, VU) are wonders; the other nine are `minor_sites` with `rank` 6-14. The Open Universiteit has no figure in the DUO file (`metrics.enrolment: null`) and is listed last. `metrics`: `{enrolment, enrolment_year, qid}`; enrolment is the sum over programmes, with cells under 5 left out. |
| `delta_works` (6) | `engineering` | The North Sea Protection Works of the American Society of Civil Engineers' 1994 Seven Wonders of the Modern World: Afsluitdijk, Oosterscheldekering, Maeslantkering, Haringvlietdam, Brouwersdam, Hartelkering. Positions are the **Wikidata coordinates** (CC0) because no open Rijkswaterstaat layer with the barriers was found; the hex at the point (water). `metrics`: `{qid}`. |
| `economic` (2) | `economic` | The largest sea port by tonnes (Havengebied Rotterdam, shown as Port of Rotterdam) and the busiest airport by passengers (Schiphol), from infrastructure.json (same cells). `metrics`: `{tonnes_k, year}` or `{passengers, year}`. |
| `windmill` (1) | `landmark` | Zaanse Schans, **curated** (`curated: true`): at the hex of its Wikidata coordinate, required to hold at least 10 existing windmills (RCE; it holds 10, the third most of any hex). Kinderdijk-Elshout, which is also the hex with the most mills (21), is a wonder under `unesco` and is not repeated. `metrics`: `{mills_in_hex, hex_rank, qid}`. |

`check` verifies the keys, valid cells (also `extra_cells`), unique ids, the count per rule (12, 22, 5, 6, 2, 1), 9 minor sites and nothing military.

### disasters.json (lazy)

Built by `pipeline/build/disasters.py` from the sources `fema_declarations` (`pipeline/sources/openfema.py`) and
`noaa_billions` (`pipeline/sources/noaa_billion.py`). About 160 kB.

```jsonc
{
  "version": 1, "sources": ["fema_declarations", "noaa_billions"],
  "vintage": {"fema": "OpenFEMA declarations as of 2026-11-25", "noaa": "NOAA NCEI billion-dollar disasters 1980–2024 (final release)"},
  "fema": {
    "window": ["2000-01-01", "2026-11-25"], "as_of": "2026-11-25",     // as_of = the day the declarations were fetched
    "rule": "Distinct major-disaster (DR) declarations naming the county …",   // full text, quote it in the UI
    "types": [{"id": "hurricane", "name": "Hurricanes & tropical storms", "incident_types": ["Hurricane", "Tropical Storm", "Tropical Depression", "Typhoon"]},
              {"id": "flood", …}, {"id": "fire", …}, {"id": "severe_storm", …}, {"id": "winter", …},
              {"id": "other", "incident_types": []}],          // other = every FEMA incidentType not listed above
    "counties": {"columns": ["geoid", "total", "hurricane", "flood", "fire", "severe_storm", "winter", "other", "last_date"],
                 "rows": [["01001", 14, 3, 2, 0, 8, 1, 0, "2025-04-02"]]},   // world.json counties order; 0 = none declared; last_date null if none
    "states": {"TX": {"total": 120, "statewide": 3, "by_type": {"hurricane": 30, "...": 0}}},   // every DR disaster in the state (incl. AK, HI, territories)
    "recent_days": 365,
    "recent": [{"disaster": 4870, "type": "hurricane", "incident_type": "Hurricane", "title": "Severe Storms And Flooding",
                "date": "2026-10-02", "state": "FL", "counties": ["12086"], "statewide": false, "areas": 1}]
                // declared within recent_days of as_of, newest first; counties = map GEOIDs only (CT mapped to regions),
                // areas = FEMA's designated-county count (also counts areas off the map, e.g. Alaska or Puerto Rico)
  },
  "noaa": {
    "years": [1980, 2024], "final": true, "unit": "USD, CPI-adjusted", "rule": "…",
    "types": [{"id": "drought", "name": "Drought"}, {"id": "flooding"}, {"id": "freeze"}, {"id": "severe_storm"},
              {"id": "tropical_cyclone"}, {"id": "wildfire"}, {"id": "winter_storm"}],
    "states": {"TX": {"count": {"drought": 20, "...": 0}, "cost_usd": {"drought": 4.4e10, "...": 0}}},   // incl. AK, HI, PR, VI, GU
    "national": {"events": 403, "cost_usd": 2.92e12, "deaths": 16000,
                 "by_year": [{"year": 1980, "events": 3, "cost_usd": …}],      // from the national event list
                 "costliest": [{"name": "Hurricane Katrina (August 2005)", "type": "Tropical Cyclone", "begin": "2005-08-25",
                                "cost_usd": 2.0e11, "deaths": 1833}]}          // top 10 by CPI-adjusted cost
  }
}
```

NOAA events span many states: never add state costs together into a national figure (use `national`). The shared
helper `disasters.county_declarations(fema_interim, geoids)` gives the per-county counts used by the `disasters` lens,
the counties.json column and this file, so the three always agree.

## sources.json

A list of `{id, title, publisher, homepage, license, description, used_for, vintage, files: [{file, url, retrieved, sha256, bytes}]}`.
`files` lists only files the latest `process()` used (`_files`), or every manifest entry if the source didn't say. A file
saved by `download_prefix()` has a `partial` note in the manifest, and its `sha256`/`bytes` describe the saved part.

## Browser module boundaries (web/js)

* `world.js`: `prepareWorld(world, cities, extras) → w` with `w.grid`, `w.raw`, `w.stateColor[]`, `w.cityByCell: Map<cell, city>`;
  `applyLens(w, lens, band = null)` sets `w.colors`/`w.rgb`; exports `WATER = -1`, `FOREIGN = -2`.
* `camera.js`: `Camera` with `fit()`, `toScreen()`, `toWorld()`, `zoomAt()`, `panBy()`, `centerOn()`, `flyTo(x, y, scale, ms)`,
  `step(dt) → bool stillMoving`, `view()`.
* `render/*`: map drawing and banners. `main.js` owns input, state and wiring. `ui/*` owns DOM panels.
* The `state` object (owned by `main.js`, read by `render/*`): `cities`, `lens` (a lenses.json lens or null = terrain),
  `band` (`[t0, t1]` in normalised lens units 0..1, or null: cells outside are dimmed, see `applyLens`), `hoverCell`,
  `selectedCity` (a city object or null), `selectedState` (a state index, abbr, fips or `{index|abbr|fips}`, or null;
  resolved with `world.js` `stateIndex(w, ref)`), `showResources`.
* `render/snapshot.js`: `renderToCanvas(target, cam, w, state, nation, opts) → {cam, hits}` draws a full frame off-screen
  (share images, OG cards) without touching the on-screen cache. `target` is a canvas, OffscreenCanvas or 2D context;
  `opts`: `banners = true`, `overlay = true`, `dpr = 1`, `fit = "contain"|"cover"|"same"`, or an explicit `scale`, `x`, `y`.

## Browser extension API (window.__app; main.js "extension API", app/api.js)

Extensions live in `web/js/ext/<name>/index.js` and export `install(app)`; `ext/index.js` loads `cityView`, `advisors` and
`layers` (roads, rail, forts, ports, airports, wonders and trade routes). The API:

**Data.**
* `app.data.<name>`: the core files (`world`, `cities`, `states`, `nation`, `lenses`, `resources`, `sources`) are loaded
  before anything runs. Optional files: `undefined` until loaded, `null` when missing (404) or invalid.
* `app.loadData(name) → Promise<data | null>`: loads `data/<name>.json` once (cached promise; later calls return the same
  promise) and sets `app.data[name]`. Emits `"data"` `{name, data}` when it arrives. `infrastructure`,
  `wonders`, `trade` are requested automatically right after the first frame; `citizens`, `districts`, `disasters` (and
  `counties`) only when something calls `loadData`. `app.loadCounties()` = `app.loadData("counties")`.

**Static map layers** (art that belongs in the cached map, drawn once per cache render):

```js
const off = app.registerStaticLayer({
  id: "roads",                 // unique; registering the same id again replaces the layer
  z: 55,                       // where it draws among the built-in steps (app.layerZ / render/map.js Z)
  draw(ctx, vp, w, o) {},      // required. ctx starts in world km (saved/restored around the call)
  visible() { return on; },    // optional; false = not drawn, not hit-tested (part of the cache key)
  sig() { return "v1"; },      // optional; any string that changes when the art must re-render (cache key)
  minRpx: 6, maxRpx: Infinity, // optional zoom range in hex radius css px (drawn when minRpx <= Rpx < maxRpx)
  hit(xKm, yKm, Rpx) { return item | null; },   // optional hover / click test, pointer in world km
  tooltip(item) { return "<b>html</b>" | {text: "plain"} | null; },  // optional; a string is HTML: escape data yourself
  click(item, ev) { return true; },             // optional; true consumes the click (see below)
  warm(ctx, vp, w, o) {},      // optional; paint sprites for vp's zoom in idle time (stamps may land anywhere)
  snapshot: true,              // default true: drawn into share images too
});
off();   // or app.unregisterStaticLayer("roads" | layer)
```

* `o` = `{Rpx, s, dpr, lod, lens, selectedCity, showResources, snapshot, app, cells, range: {r0, r1, c0, c1},
  world(), screen(), toScreen(x, y) → [css px]}`. `cells` are the visible cell indices; `o.screen()` switches ctx to
  screen css px of the cache canvas (use `o.toScreen`), `o.world()` back. Use sprites (`render/art/sprites.js`
  getSprite/drawSprite) for anything richer than a few paths.
* Built-in z steps: `WATER 10`, `LAND 20` (land tiles), `GRID 30`, `GLYPHS 40` (terrain), `RIVERS_BORDERS 50`, `CITIES 60`
  (city tiles), `FOG 70` (edge mist), `RESOURCES 80` (screen-space icons), `LABELS 90` (state names). A layer with z
  between two steps draws after the lower one; equal to a step = right after it. Suggested slots: 45 terrain
  improvements, **55 roads and rail**, 58 restricted ground / protected land hatching, **65 sites** (ports, airports,
  forts, wonders, plaques), **85 trade routes** (above resources, under state names).
* The cache key includes every layer's id, `visible()` and `sig()`, so toggling or restyling re-renders the cache and
  nothing else does. Errors in `draw`/`hit`/`sig`/... are logged once per layer and the layer is skipped.
* **Performance**: nothing may animate continuously (an idle map draws no frames); keep each layer under ~3 ms per cache
  render at typical zooms (time it with `drawStatic(..., {layers: app.staticLayers(), timings: T})`: it reports
  `layer:<id>`); precompute geometry once (not per draw); cull to `vp`.
* `app.staticLayers()` lists the registered layers; `app.hitLayer(mx, my)` (screen css px) → `{layer: id, item} | null`.

**Hover and click.** The hover tooltip asks the layers (highest z first, only those drawn at the current zoom) after the
city banners: the first non-null `hit()` wins and its `tooltip(item)` is shown (the cell tooltip otherwise). The
`"hover"` event payload is `{cell, city, resource, x, y, layer, item}` (`layer` = id or null). A click builds
`ev = {cell, city, resource, state, x, y, pointerType, layer, item}`; outside a mode the layer's `click(item, ev)` goes
first (true consumes it), then the `"mapclick"` handlers, then the default (select city/state). While a mode is active
(City View, advisors) the `"mapclick"` handlers go first and the layer's `click` only after them.

**Map toggles.** `app.ui.addMapToggle({id, label, icon, get() → bool, set(on), title?, default?}) → remove()`: a switch
in the "Map" menu next to the Resources toggle in the lens dock (one button + a small menu, so it fits phones). `set` is
yours (flip the state your layer's `visible()` reads); main redraws. The hash key `layers` lists the switches that are on
(`#layers=roads,rail,wonders`, `layers=none`) and is written only while some switch differs from its default; switches
added after load are set from it, and ids whose extension has not loaded yet stay in the URL. `app.ui.mapToggles()` →
`[{id, label, on}]`. `app.ui.setMapToggle(id, on) → bool` switches one from code exactly as the menu would (redraw,
hash), e.g. an advisor's "show roads, rail and forts" button; false if no toggle has that id (yet).

**URL.** Core keys: `lens`, `city` (CBSA id), `state`, `at`, plus extension keys (`advisor`, `layers`, ...).
* `#state=` accepts a FIPS code (`48`, `6`), a postal code (`TX`, `tx`) or a state name; a link keeps the form it
  was opened with.
* `at=x,y,z`: `x`, `y` = the map-km point at the centre of the screen (rounded), and `z` = **log2(camera scale ÷
  home-fit scale)**, the zoom relative to the "whole country fits" view: `0` = home framing, `1` = twice as close,
  negative = zoomed out past it. It is relative so a link frames the same area on any screen size; it is *not* the
  absolute scale (css px per km) that `app.flyTo(x, y, scale)` and `camera.scale` use. Convert with
  `scale = fitScale × 2^z`. `at` is written only once the user (or an extension) has moved the camera.
* When the hash is written: during a fly-to the link names the **destination** right away (within one 350 ms debounce
  of the flight starting); after a pan or wheel zoom it catches up 350 ms after the camera settles; `app.setMode`
  writes it on the next task. Lens, selection and mode changes push a history entry (Back undoes them); camera moves
  replace the current one. `app.hash.flush()` writes immediately (Share calls it before copying).

**Optional state and debug handles** (not data contracts; don't rely on them from other extensions without asking):
* `state.cityBadges`: an optional `Map<city id, {label, color: "#rrggbb"}>` that `render/banners.js` reads to draw a
  city-type tab on banners that show their yield row. Filled by `ext/cityView` from districts.json; absent = no tabs.
* `app.cityView.model`: read-only getter on the City View's current model (debugging).
* `app.mapArt = {model, on, layers}`: added by `ext/layers` for debugging. `model` holds `installations`, `ports`,
  `airports`, `wonders`, each item `{data (the json row), cell, x, y}`. The layers' hit items have the shape
  `{kind: "fort"|"range"|"port"|"airport"|"wonder"|"route", data}` (route items: `data.route` with `a`/`b`); the
  advisors rely on that shape for map-to-dashboard links, so keep it.

**Who reads which fields.** The advisors read every counties.json column after `cell`, districts.json
`cities` and `counties`, and citizens.json `cities`; the City View reads citizens.json, districts.json,
trade.json zones and infrastructure.json `cbsa`. Update `web/js/ext/advisors` and `web/js/ext/cityView`
when renaming a field in those files.

**Lenses.** Legend ticks print numbers only (plus short units: %, $, min, /km²); a longer `unit` is printed once under
the ticks, so keep `unit` a plain phrase ("adherents per 100 residents"), not part of the number. `lens.note` is shown in the legend; `format: "category"` lenses get a swatch legend (see lenses.json).
