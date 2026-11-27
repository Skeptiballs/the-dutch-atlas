# cities-top40.json: sources and method

Retrieved 2026-11-26 from the CBS OData API (CC BY 4.0, no key). Companion file: `cities-top40.json`.

## Which 40 cities

The 40 largest gemeenten by population on **1 January 2026**, from CBS table
[70072ned](https://opendata.cbs.nl/ODataApi/OData/70072ned) (Regionale kerncijfers Nederland), period `2026JJ00`,
variable `TotaleBevolking_1`. Gemeente boundaries and province/COROP names come from CBS
[86247NED](https://opendata.cbs.nl/ODataApi/OData/86247NED) (Gebieden in Nederland 2026).

- #1 Amsterdam (941,927) ... #40 **Hoeksche Waard (91,445)**.
- **Close call at the cut:** Dijk en Waard (GM1980) is #41 with 91,411, only 34 people behind. The next preliminary
  population figure could swap them. Decide whether the cut is fixed or "40 plus ties within 0.1%".
- 3 of the 40 are merged rural gemeenten whose name is not a city: **Westland** (centre: Naaldwijk), **Hoeksche Waard**
  (Oud-Beijerland), **Land van Cuijk** (Cuijk). Haarlemmermeer is labelled at Hoofddorp, Zaanstad at Zaandam, Sittard-Geleen at
  Sittard. The JSON `coord_anchor` field says which point was used.
- Names: CBS calls the city of The Hague `'s-Gravenhage (gemeente)`; the JSON has `name` = `'s-Gravenhage` and
  `display_name` = `Den Haag`.

## Coordinates (`lat`, `lon`)

WGS84, from OpenStreetMap through Nominatim (ODbL; credit "(c) OpenStreetMap contributors"). Each point is a named
central landmark or square (Dam, Domtoren, Grote Markt, town hall...), recorded per city in `coord_anchor`. I picked the
anchors by hand (the historic centre or the town hall where it is central) and took the point OSM returns for that name.
Accuracy is about 100-300 m for most; Arnhem (bus stop named after the Eusebiuskerk), Naaldwijk (a hit on the Markt),
Ede (town hall on Bergstraat) and Apeldoorn are the least exact but still within about 1 km of the centre.
Two automated alternatives (OSM municipality boundary centres, Wikidata gemeente coordinates) were rejected because they
were off by several km for some cities (for example Rotterdam, Utrecht, Almere, Emmen). I did not verify the points
against a map; a 5-minute visual check on the first render is advisable.

## Figures (all keyed per city under `metrics` and `jobs_x1000_dec2025`)

| Key | Table | Period | How computed |
|---|---|---|---|
| `population` | 70072ned | 1 Jan 2026 | as published |
| `metrics.share_65plus_pct` | 70072ned | 1 Jan 2026 | (aged 65-80 + 80+) / total, 1 decimal |
| `metrics.population_change_5y_pct` | 70072ned | 1 Jan 2021 to 1 Jan 2026 | pop2026 / pop2021 - 1; `from` holds the 2021 count |
| `metrics.avg_woz_home_value_eur` | 70072ned `GemiddeldeWOZWaardeVanWoningen_63` | 2026 (valuation date 1 Jan 2025, **provisional**) | as published (x 1,000 euro) x 1,000 |
| `metrics.avg_income_per_inhabitant_eur` | [85984NED](https://opendata.cbs.nl/ODataApi/OData/85984NED) `GemiddeldInkomenPerInwoner_78` | Kerncijfers wijken en buurten **2024** edition | as published (x 1,000 euro) x 1,000 |
| `metrics.share_higher_education_pct` | [86232NED](https://opendata.cbs.nl/ODataApi/OData/86232NED) | 2024 | persons 15-75 with hbo/wo / persons 15-75 with a known level, 1 decimal (counts are rounded by CBS). Includes `persons_hbo_wo` and `persons_total_known_level` |
| `jobs_x1000_dec2025.values` | [83582NED](https://opendata.cbs.nl/ODataApi/OData/83582NED) | december 2025 (provisional) | employee jobs x 1,000 as published, 1 decimal: `A`, `B-F`, `J`, `M`, `R`, `total` (A-U); `J+M` is the sum of the two published values (rounding up to 0.1) |

### Coverage (40 cities)

| Figure | Cities with a value |
|---|---|
| population, province, COROP, lat/lon | 40 |
| share 65+ | 40 |
| WOZ home value | 40 |
| income per inhabitant | 40 |
| higher education share | 40 |
| population change 5 yr | **38** |
| jobs: total, J, M, J+M, R | 40 |
| jobs: B-F | **39** |
| jobs: A | **29** |

### Omitted on purpose (the key is absent, see also `omitted` per city)

- **Population change 5 yr:** Land van Cuijk (formed 1 Jan 2022, no 2021 value) and Purmerend (took in Beemster on
  1 Jan 2022, so 2021 and 2026 are different areas). Adding up the predecessor gemeenten is possible from published
  numbers but was left out to stay strict. Dijk en Waard is not in the 40.
- **Jobs B-F:** Arnhem (suppressed by CBS).
- **Jobs A (agriculture):** Arnhem (suppressed) and 10 cities where CBS publishes **0.0** (below the 50-job rounding
  threshold; unit is x 1,000): Haarlem, Amersfoort, Zwolle, Zoetermeer, Leiden, Maastricht, Dordrecht, Delft, Hilversum,
  Sittard-Geleen. 0.0 is a rounded "under 50", not a true zero, so it was not written as a zero. For these cities the **number of farms
  (80781ned)**, if CBS publishes it for them (not checked), could serve as the "food" figure instead.
- GDP is not published per gemeente: not included and not estimated.

## Caveats that matter

- **Income is not the newest.** The KWB 2025 edition (86165NED, the table the plan cites) has *no* income per inhabitant
  for any of the 40 gemeenten (all empty). The 2024 edition does. CBS metadata says the income is "over het
  verslagjaar" without naming the year. By CBS convention I expect income year 2022 but **could not confirm it**, so the
  JSON labels it only "KWB 2024 edition". The KWB 2024 note also says the income variable set changed in 2024.
- **WOZ and jobs are provisional** (CBS marks both periods so).
- **Population dates differ between tables:** KWB 2025 (86165NED) population is 1 Jan 2025 while 70072ned 2026 is
  1 Jan 2026. All shares here use 70072ned, so numerator and denominator share a date. The education share is a 2024 stock.
- **Jobs are employee jobs at the place of work** (no self-employed), as the plan already notes.

## Spot-check of populations against a second source

| City | CBS (this file, 1 Jan 2026) | Second source | Result |
|---|---|---|---|
| Amsterdam | 941,927 | overheid.nl organisation register and the business-portal factsheet (both cite CBS): 941,927 | exact match. One regional news item quoted 942,504, which looks like the municipality's own register count |
| Utrecht | 378,121 | Gemeente Utrecht (Utrecht Monitor): 378,140 | 19 higher (0.005%): municipal BRP vs CBS count |
| Amstelveen | 95,840 | Gemeente Amstelveen, "Eerste bevolkingscijfers 2026" (PDF): 95,841 | 1 higher |

Municipal figures differ slightly from CBS because they come from the local population register on a slightly different
extraction date. All three confirm the CBS numbers to within 0.02%.
