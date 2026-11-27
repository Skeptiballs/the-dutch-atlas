# Extra Dutch open data for the map

Verified 2026-11-26 by opening the service, capabilities document, catalogue record or API (not from memory).
Status: **verified** = I opened it and saw the facts; **partly** = exists, but licence, format or coverage not confirmed;
**dropped** = missing or not openly licensed. "Public domain mark" is what data.overheid.nl lists as `publicdomain/mark`;
treat it as open with no conditions. Rule from the product owner: no estimates, so every item below is a published figure,
a published location or a published geometry.

## Corrections to PLAN.md sections 4.3 and 4.6 found along the way

- **Commute is not a gap.** CBS [85481NED](https://opendata.cbs.nl/ODataApi/OData/85481NED) (Werknemersbanen en reisafstand;
  woon- en werkregio, Dec 2021-2024, modified 2025-12-05) gives employee jobs and average commute distance between **any
  two gemeenten** (verified: Utrecht residents working in Amsterdam = 20,200 jobs, 36.6 km; living and working in Utrecht
  = 108,700 jobs, 3.3 km). This replaces the dead 81251ned and the province-only survey.
- **Income per inhabitant is empty at gemeente level in the KWB 2025 table (86165NED)**; use KWB 2024 (85984NED).
- **LGN is replaced for farmland by BRP**, but BRP does not cover forest, water or built-up land (see item 4).

## Top 15, ranked

Effort: S = about a day, M = a few days, L = a week or more. "Anim" = suits subtle animation.

| # | Dataset | Shows on the map | Anim | Effort | Status |
|---|---|---|---|---|---|
| 1 | Water levels and tides (Rijkswaterstaat DDL) | wonder / living sea | strong | S-M | verified |
| 2 | Commute flows between gemeenten (CBS 85481NED) | route/line + city fact | strong | M | verified |
| 3 | Real-time power by type (Energy-Charts) + wind farm layers | resource + animated wind/solar | strong | S | verified (licence partly) |
| 4 | BRP crop parcels (RVO/PDOK) | resource: bulbs, grassland, farmland | none | M | verified |
| 5 | Soil map (BRO Bodemkaart) | terrain: clay, sand, peat | none | M | WMS verified, vector partly |
| 6 | Windmills (RCE Landschapsatlas, Wikidata) | landmarks | strong | S | verified |
| 7 | Primary flood defences + safety standards (RWS) | route/line + lens | medium | S-M | verified |
| 8 | Locks, bridges, ferry jetties (RWS FIS) | landmarks + route/line | medium | S-M | verified |
| 9 | Rijksmonumenten (RCE) | lens + city fact | none | S | verified |
| 10 | Station boardings (NS via Zuid-Holland) + ProRail stations | city fact + rail nodes | light | S | verified |
| 11 | Nitrogen deposition (RIVM/AERIUS hexagons) | lens | yearly | S | verified |
| 12 | Elfstedentocht route + terpen and wierden | route/line + landmarks | medium | S | verified (regional) |
| 13 | Ship density (EMODnet, AIS-derived) | route/line at sea | strong | M | verified |
| 14 | Road traffic (NDW) | route/line | very strong | L | partly (licence) |
| 15 | Natura 2000 (RVO/PDOK) | lens / resource | none | S | verified |

### Recommendation

Build 1, 2, 3, 6 and 7 first. They give the map motion that comes from real data (tide, commuting, wind, sails), and
every number is published. Add 4 and 5 as the land base (they do the job LGN was meant to do) and 9 and 10 as city
facts. Items 13 and 14 are the big "wow" animations but cost more; take one only if time allows.

### Details

**1. Water levels and tides: Rijkswaterstaat Waterwebservices DDL.** Shows: a sea that actually rises and falls at the
coast (Vlissingen, Hoek van Holland, IJmuiden, Den Helder, Harlingen, Delfzijl), with the current level on a station
label. Publisher: Rijkswaterstaat. URL: `https://ddapi20-waterwebservices.rijkswaterstaat.nl/` (catalogue:
`POST /METADATASERVICES/OphalenCatalogus`; latest: `POST /ONLINEWAARNEMINGENSERVICES/OphalenLaatsteWaarnemingen`). Level:
station points (2,494 locations in the catalogue). No key needed; live JSON returned (Vlissingen 217 cm NAP at 15:30 on
2026-11-26). Station codes that worked: `vlissingen`, `hoekvanholland`, `delfzijl`, `denhelder.marsdiep`,
`harlingen.waddenzee`. Format: JSON. Freshness: 10-minute values. Licence: RWS water data is listed as public domain, but
the API's own terms were **not** confirmed. The old `waterwebservices` host only redirects. Anim: strong (tide
"breathing" of the water tiles). Why Dutch people care: the sea is the national obsession. Caveat: the API is
rate-limited and for a static game you can cache a day of values; do not call it from every player's browser.

**2. Commute flows: CBS 85481NED.** Shows: lines from a city to the gemeenten its workers commute to (with jobs and
km), a "commuter town" city fact (Almere, Purmerend, Zoetermeer), and drifting dots along flow lines. Publisher: CBS.
Level: gemeente to gemeente (357 work regions including COROP and provinces). Licence: CC BY 4.0. Format: OData JSON,
filterable (`WoonregioS`, `WerkregioS`). Freshness: December 2021-2024. Effort M (choose top flows per city, route
curves). Why: the daily Randstad commute. Note: employee jobs at the place of work, same caveat as sector jobs.

**3. Electricity production and wind/solar layers.** Shows: a national "weather of the grid" pulse (wind offshore and
onshore, solar, gas, coal, nuclear, biomass) driving turbine-spin and sun-shimmer on the map; offshore wind parks as
polygons and 745 turbine points. Real time: Energy-Charts API `https://api.energy-charts.info/public_power?country=nl`
(Fraunhofer ISE; no key; 15-minute series; `installed_power` yearly 2014-2025). Licence: **not stated at the endpoint**
(Energy-Charts is generally CC BY 4.0, unconfirmed): check before launch. The alternatives are worse: NED (`api.ned.nl`)
needs a free key (401 without) and TenneT gave 403. Wind parks: Rijkswaterstaat WFS
`https://geo.rijkswaterstaat.nl/services/ogc/gdr/windenergiegebieden/ows`, layers `vergunde_windparken` (24 parks, name,
status, owner, km2; **no MW**) and `windparken_turbines` (745 turbine points; no MW), CC0. Effort S. Why: the North Sea
wind race and the solar debate. No capacity per wind park is published in these layers, so show capacity only as
the national installed total.

**4. BRP crop parcels (replaces LGN for farmland).** Shows: tulip and bulb fields (Bollenstreek, Noordoostpolder, Kop
van Noord-Holland), grassland, maize, potatoes at parcel level; hexes coloured by dominant crop. Publisher: RVO via PDOK.
URL: `https://api.pdok.nl/rvo/gewaspercelen/ogc/v1/collections/brpgewas/items`, WFS
`https://service.pdok.nl/rvo/brpgewaspercelen/wfs/v1_0`. Level: parcel polygons, national. Licence: **CC0**. Format:
GeoJSON/JSON-FG, GML (EPSG:28992). Freshness: 2025 (definitief, reference date 15 May). Attributes: `category`, `gewas`,
`gewascode`; bulb classes exist (for example 1004 "Tulp, bloembollen en -knollen", 1002 "Lelie"); I did not list every
bulb code. **Not a full land-cover**: no urban, forest, water or nature, so keep BBG or Top10NL for those. The national
file is large (aggregate to hexes offline). Effort M. Why: the tulip fields.

**5. BRO soil map (sand, clay, peat).** Shows: the "terrain" of a flat country: sea clay, river clay, peat polders, Pleistocene
sand of Veluwe and Brabant, Limburg loess. Publisher: BRO/Kadaster via PDOK. WMS
`https://service.pdok.nl/bzk/bro-bodemkaart/wms/v1_0`, layer `soilarea`. National, **CC0**. I did **not** confirm a
vector download (WFS/OGC API paths I tried gave nothing) or the exact soil-type attribute names; rasterising the WMS is
the fallback. Provincial Grondsoortenkaarten exist (Drenthe, Zuid-Holland; public domain mark) but no national one was found.
Effort M. Why: veen versus klei versus zand explains why Holland floods and Brabant does not.

**6. Windmills.** Shows: ~1,900 existing mills as landmarks whose sails turn with the live wind (KNMI 10-minute wind, or
the Energy-Charts wind output as a proxy); Kinderdijk and Zaanse Schans as named wonders. Source: RCE Landschapsatlas
WFS `https://services.rce.geovoorziening.nl/landschapsatlas/wfs`, layer `landschapsatlas:Molens` (1,872 existing mills,
from Vereniging De Hollandsche Molen data; attributes `NAAM`, `PLAATS`, `CATEGORIE`, `FUNCTIE`, `TYPE`, `STAAT`,
`BOUWJAAR`, `RMONNUMMER`; public domain mark) and a CC0 `verdwenenmolens` layer (vanished mills). Wikidata (CC0) lists
1,476 windmills with coordinates. **The Molendatabase itself (molendatabase.nl, 19,493 mills) is dropped**: I could not
find an open licence and could not read its terms page; do not scrape it. Effort S. Why: windmills are the postcard.

**7. Primary flood defences and safety standards.** Shows: dike lines around the country coloured by legal flood-safety
standard (for example 1 in 300 to 1 in 100,000 years); "dike ring" names. Source: Rijkswaterstaat WFS
`https://geo.rijkswaterstaat.nl/services/ogc/wvp/nbpw/wfs`, layer `nbpw_dijktrajecten_formeel` (237 sections,
`TRAJECT_ID`, `NORM_SW`; public domain mark; updated 2026-11-12). Dike-ring **lines** (`dijkring_l_2009`,
`dijkring_l_2012`, CC0): `https://geo.rijkswaterstaat.nl/services/ogc/gdr/dijkringen_historie/ows`. The dike-ring **area
polygons** (`dijkring_v_2012`) are listed in the catalogue but are **not served** by the live WFS; derive areas from the
lines or drop them. Anim: a slow water-level pulse behind the dikes. Effort S-M. Why: 1953 and "my dike ring".

**8. Locks, bridges and ferry jetties.** Shows: 632 locks, 6,945 bridges (with `numberofopenings`, height, width) as
landmarks; the Maeslantkering and other barriers as wonders; ferry terminals (368 jetty points, 8 jetty lines). Source:
Rijkswaterstaat Vaarweginformatie WFS `https://geo.rijkswaterstaat.nl/services/ogc/gdr/fis_vnds/ows` (layers `brug`,
`sluis`, `opening`, `sluiskolk`, `veersteiger_p`, `veersteiger_l`; CC0; updated 2026-11-23). Storm-surge barriers are in the
Geografische Areaalregistratie WFS (`kunstwerk_*`, CC0), but I did **not** confirm that the Maeslant and Oosterschelde
barriers are flagged. **Passage counts per lock are not open** (only in IVS90 analyses). **Ferry routes:** no ferry line
layer found in Top10NL; the open data gives terminals only. Drawing lines between terminals is hand-made geometry,
and OSM `route=ferry` is ODbL and was not tested. Effort S-M. Why: Delta Works, Texel and Terschelling ferries.

**9. Rijksmonumenten.** Shows: heritage density per hex and per city (monuments per 1,000 residents), cluster labels such as
"Delft". Source: RCE WFS `https://data.geo.cultureelerfgoed.nl/openbaar/wfs`, layer `rijksmonumentpunten` (63,126
points with number, category, register link; RD coordinates), also `rijksmonumentcontouren`. **CC BY 4.0.** About 1,271 are
industrial or polder mills. Effort S. Why: Open Monumentendag.

**10. Station boardings.** Shows: a "busiest stations" city fact for the 40 cities (Utrecht Centraal, Amsterdam Centraal)
and pulsing rail nodes. Counts: Provincie Zuid-Holland dataset "In- en uitstappers treinstations t/m 2024" (data from
NS), WFS `https://geodata.zuid-holland.nl/geoserver/verkeer/wfs`, layer `verkeer:OV_IN_EN_UITSTAPPERS_TREINSTATIONS`: 275
stations nationwide, columns `jaar_2013` to `jaar_2024` (average workday boardings plus alightings); the 2000-2012
columns are empty outside Zuid-Holland. CC0 (data.overheid.nl). Station points: PDOK ProRail "Station"
`https://service.pdok.nl/prorail/spoorwegen/wfs/v1_0` (no key, CC0). The NS API needs a key (not used). Effort S.

**11. Nitrogen deposition.** Shows: the "stikstof" haze over Natura 2000 areas and the Veluwe, per hex. Source: RIVM via
AERIUS WFS `https://connect.aerius.nl/opendata/wfs`, layer `depositions:depositions`; 1 ha and 64 ha hexagons, national,
year 2024, field `total_deposition` (unit not stated in what I read; AERIUS normally uses mol N per ha per year, confirm).
Licence: public domain mark; RIVM's historical series on data.rivm.nl is CC BY 4.0. Effort S (already hexagonal). Anim:
yearly time series. Why: the nitrogen crisis.

**12. Elfstedentocht route and terpen/wierden (Friesland and Groningen).** Route: Provincie Fryslan WFS layer
`PGR:Schaats11stedentocht` at `https://geoportaal.fryslan.nl/arcgis/services/ProvinciaalGeoRegister/PGR2/MapServer/WFSServer`
(one line feature; public domain mark; 2025). Terpen: same WFS, layer `PGR:Terpen` (482). Groningen wierden: WFS
`https://geoservices.provinciegroningen.nl/server/services/LandelijkGebied/Cultuurhistorie/MapServer/WFSServer`, layers
`Wierden` (527) and `AfgegravenWierden` (101); public domain mark. Zeeland ringdorpen and Gelderland mounds are only partial and
no national terpen set was found. An OSM relation for the route was not confirmed. Anim: a skater dot along the 200 km
line (a toy; it does not mean the tocht happens). Effort S. Why: the winter dream.

**13. Ship density.** AIS itself is **not open** (live AIS and per-lock passages are not). What is open: EMODnet Human
Activities vessel density (EMSA AIS-derived, 1 km grid, monthly, 2017-2023, **CC BY 4.0**), covering the Dutch North
Sea; CBS shipping tables [85528NED](https://opendata.cbs.nl/ODataApi/OData/85528NED) (inland shipping, monthly to October
2026), [85602NED](https://opendata.cbs.nl/ODataApi/OData/85602NED) (sea shipping by ship type, 2015-2025) and 85598NED
(ports). Partly verified (EMODnet record and licence line seen; grid not downloaded). Anim: drifting ship lines, monthly
resolution, so a seasonal rather than live effect. Effort M. Why: busiest shipping lanes in Europe.

**14. Road traffic (NDW).** `https://opendata.ndw.nu/`: no key; live speed file `trafficspeed.xml.gz` (modified 15:03 on the
day I checked) and `measurement_current.xml.gz`. Old DATEX II 2.3 files stop on **2027-02-09**; the replacement
`snelheden_en_intensiteiten_meetgegevens.xml.gz` (DATEX II v3) exists since 2026-08-31. The page links "Gebruiksvoorwaarden
Open Data" but I did not read the terms; other NDW datasets on data.overheid.nl are CC0. Partly verified. Anim: very strong
(moving dots by speed), but XML parsing and a location join make it L. Why: de file.

**15. Natura 2000.** RVO via PDOK WFS `https://service.pdok.nl/rvo/natura2000/wfs/v1_0`, layer `natura2000:natura2000`;
209 features with name, code, status; CC0; metadata 2026-09-29. Effort S. Why: Waddenzee, Veluwe, stikstof.

## The rest, briefly

| Dataset | What and status | Verdict |
|---|---|---|
| KNMI gridded rainfall and temperature | KNMI Data Platform, CC BY 4.0, NetCDF 1 km, daily from 1951 (`Rd1` v5). An anonymous key exists but is shared and rate-limited (my test call was rate-limited, so file listing **not confirmed**); register for a free key. **No gridded sunshine hours found**: sunshine and wind climate are station normals 1991-2020. Onshore wind speed at 100 m: PDOK/RVO `https://api.pdok.nl/rvo/windsnelheden/ogc/v1`, CC0 | Worth adding as a weather lens (M); anim yes. Needs the key |
| Luchtmeetnet air quality | `https://api.luchtmeetnet.nl/open_api/stations` and measurements answered without a key; licence not read | Partly. S; hourly NO2/PM10 per station city fact and slow haze |
| BAG building years | PDOK BAG, CC0 per catalogue; service not opened by me | Partly. "Oldest buildings" city fact |
| Kiesraad election results | data.overheid.nl `verkiezingsuitslag-tweede-kamer-2025`, **CC0**, per gemeente at list level (29 Oct 2025), EML plus CSV zip; updated 2025-12-09. Archive 1848 to now at verkiezingsuitslagen.nl | Verified. **Politically sensitive**: colouring hexes by party reads as a statement. If used, show neutral facts (turnout, number of parties) rather than winners. No open gemeenteraad 2026 dataset found |
| Hanseatic towns | Wikidata (CC0) returns 21 Dutch towns incl. Deventer, Zwolle, Kampen, Zutphen, Groningen, Harderwijk, Elburg, Hattem, Hindeloopen, Stavoren, Bolsward, Nijmegen, Arnhem, Doesburg, Tiel, Zaltbommel, Roermond, Venlo, Oldenzaal (also fuzzy extras). No official open list | Partly. Needs a hand-curated list with a stated rule; S |
| 1953 flood extent | Only partial open pieces: Zuid-Holland WFS layer `WATERSNOODRAMP_1953_GO_OVERSTROOMD_GEBIED` (2 polygons, Zuid-Holland islands only, public domain mark); Brabant copy (CC0, not opened). No Zeeland extent found | Partly. Do not fill in Zeeland by hand without a source; draw only what is published |
| Sovon bird counts | On GBIF: Sovon breeding-bird monitoring CC BY-NC 4.0 (non-commercial), NDFF breeding-bird survey CC BY 4.0, eBird CC BY 4.0. **No open wintering-goose or Wadden wader counts found** | Partly. NC licence is a problem if the project is ever commercial |
| Frisian-language area | No open table of Frisian speakers per gemeente. Only a PDF atlas (Fryske Taalatlas 2020) | Dropped as data; the Fryslan gemeenten shape is available but it is not a language figure |
| Housing stock and new-build | Already inside 70072ned (woningvoorraad, nieuwbouw; text of the table description mentions both). Not queried by me per gemeente | Partly. S, as city fact |
| DUO students and international students | DUO students per university is in the plan (CC0). **International students not checked** | Not verified |
| Vektis healthcare open data | Per-gemeente files exist (2011-2024; suppressed below 10 persons); the only licence seen was CC0 for the 2014 file. Current file licence **not confirmed** | Partly. Optional replacement for the dropped "uninsured" lens: care cost per insured person |
| CBS museums 83533NED / attractieparken 85211NED | National totals only (museum visits 2015-2024); no per-museum or per-region visitors in the tables I opened | Totals only |
| CBS 1930 census by gemeente (religion, 71124NED; occupations by religion 71140NED) | Historical, pre-merger gemeenten; boundary mapping to 2026 would be needed | Interesting for the atlas feel, but L |
| Power-plant register | None official. Wikidata (CC0) has 226 plants with coordinates, 141 with capacity | Partly. Curate a short list with sources |
| Land subsidence | National Bodemdalingskaart (NCG/SkyGeo) terms require written permission; Atlas Leefomgeving copies not reachable; other hits are Zuid-Holland only | **Dropped** |
| Molendatabase | See item 6 | **Dropped** (use RCE layer) |

## Gaps from PLAN 4.6, re-checked

| Plan gap | Result | Replacement |
|---|---|---|
| Veterans | Only national totals (about 102,000 in 2023, per a Veteranenombudsman report quoted in search results); per-gemeente counts only on request from the Veteraneninstituut (personal data) | Drop; use commute lines or heritage density |
| Health insurance | Compulsory; Vektis care-cost files may replace it (licence unconfirmed) | Drop the lens |
| Broadband | ACM has a fibre-coverage map per postcode but I found no confirmed download | Drop |
| Commute | **Exists:** 85481NED (see above) | Use it |
| Faith | 83288NED (province, 2010-2015) and the 1930 census only | Optional historical item |
| Power plants | See table | Hand-curated short list |
| Disaster declarations | No register | Use 1953 flood (partial), KNMI earthquakes (already in plan) |
| Park visitors | No open per-park counts (an RVO national-parks monitor of 2026 exists but I could not see per-park visitors) | Drop; use Natura 2000 and the 22 park boundaries |
| Museum visitors | Totals only | Drop per-museum numbers |
| Military personnel per location | Only national totals (82,521 on 1 March 2026 per Defensie) | Drop the figure; keep the military areas layer |

## Not verified

KNMI file listing (rate limit); Energy-Charts licence; DDL API licence; NDW terms; EMODnet grid download; AERIUS deposition unit;
soil vector download and attribute names; OSM Elfstedentocht relation; whether Maeslant and Oosterschelde barriers are flagged in
the Areaalregistratie; DUO international students; Vektis current licence; BAG PDOK service; Luchtmeetnet licence.
