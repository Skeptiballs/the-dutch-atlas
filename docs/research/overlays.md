# Overlays: Politics, Religion, Gold

Research date: 2026-11-26. Product rule: no estimates; a figure that is not published is left out.
Verification note: CBS numbers below were read straight from the CBS OData API. CHES positions were read from the CHES CSV itself (279 parties, 31 countries). ParlGov values and licence checks that went through a web summariser are marked "unverified".

## Politics

### Votes (available, CC0)
- Dataset: `verkiezingsuitslag-tweede-kamer-2025` on data.overheid.nl, publisher Kiesraad, licence **CC0 1.0**, modified 9 Dec 2025. Election of 29 Oct 2025.
- Resources: 4 ZIPs. (1) EML, national and kieskring level. (2) EML, gemeenten Aa en Hunze to Losser. (3) EML, gemeenten Maasdriel to Zwolle, plus NBSB and Bonaire/Saba/Sint Eustatius. (4) **CSV zip**: votes per list per gemeente, candidate-level results at national/kieskring level, and a file with votes per list per polling station.
- Use the CSV zip. I did not download it (downloads need your go-ahead), so the exact column names, and whether the CBS `GM....` code is in the file, are not confirmed. If the CSV has only gemeente names, join to CBS 86247NED by name and check for renames between the 2025 and 2026 gemeente lists (342 in 2026). NBSB (the national postal-vote bureau for voters abroad) is not a gemeente: leave it off the map and say so.
- National result (Wikipedia table quoting Kiesraad; 10,571,990 valid votes; turnout 78.30%): D66 16.94%, PVV 16.66, VVD 14.24, GL-PvdA 12.79, CDA 11.79, JA21 5.95, FvD 4.54, BBB 2.65, DENK 2.37, SGP 2.25, PvdD 2.08, CU 1.90, SP 1.89, 50PLUS 1.43, Volt 1.10, Bij1 0.38, NSC 0.37, remaining 10 lists about 0.5 combined. Recompute from the CSV before publishing.

### Party positions: candidates

| Source | Licence / terms | Currency | 2025 parties covered | Missing |
|---|---|---|---|---|
| **CHES 2024** (chesdata.eu, `CHES_2024_final_v2.csv`, variable `lrgen`, 0-10) | **No licence or terms stated** on the site or in the GitHub repo. The paper that presents it (Rovny et al. 2025, Electoral Studies 97) is CC BY 4.0, but that is the article, not the data. | Expert survey; Dutch rows are tagged election year 2023, so positions are as of about 2023-24, before the 2025 campaign | CDA, VVD, D66, PVV, SGP, SP, CU, PvdD, DENK, FvD, Volt, BBB, NSC, and GL and PvdA as two separate rows (15 rows) | **JA21**, **50PLUS**, Bij1 and all small lists. GL-PvdA stood as one list in 2025 but CHES scores GL and PvdA separately |
| **ParlGov** (Harvard Dataverse DOI 10.7910/DVN/2VZ5ZC, release 12 Aug 2024; `left_right` in `view_party`) | **CC0 1.0** (confirmed in Dataverse metadata) | Data to 2023; project retired 1 Oct 2024; no 2025 election | Unverified (read via summariser): `left_right` present for CDA, CU, D66, GL, PvdA, PVV, SGP, SP, VVD, DENK, BBB, FvD, JA21 | No value for PvdD, 50+, Volt; NSC not seen. The values for FvD, JA21, DENK and BBB (8.7, 8.7, 3.3, 5.3) look like family-level defaults, not expert scores. Only the 10 parties that carry a CHES id have expert-based values |
| **Manifesto Project** (MPDS, RILE) | Could not verify: manifesto-project.wzb.eu refused connections from here. It needs a free account and API key; do not assume it allows public redistribution | Coded manifestos; 2025 manifestos are unlikely to be coded yet | Unknown | Likely JA21 and every new 2025 position |

### Recommendation
- **Source: CHES 2024 `lrgen`, conditional on a licence.** It is the only candidate that is current, expert-based and covers most of the vote. But the data has **no stated licence**, so public use is not cleared. Before shipping, ask the CHES team (contact via chesdata.eu) for written permission to display these 15 numbers with citation. Without that, the plain answer is: leave the political lens out.
- **Method, per gemeente g:**
  - P = parties with a CHES position; L_p = `lrgen` of p (0 left, 10 right); v_gp = votes for p in g.
  - Score S_g = sum over P of (v_gp x L_p) / sum over P of v_gp.
  - Coverage c_g = sum over P of v_gp / valid votes in g. Show c_g in the tooltip ("based on x% of votes"). Votes for parties without a position (JA21, 50PLUS, tiny lists) are dropped from the denominator, not given a value.
  - GL-PvdA: CHES has GL 2.50 and PvdA 3.00. Use the plain mean 2.75 and label it as derived from two published numbers. This is the only derived input.
- **CHES lrgen values:** PvdD 1.50, SP 1.17, GL 2.50, PvdA 3.00, DENK 3.89, CU 4.58, Volt 4.55, D66 4.67, CDA 5.75, NSC 6.58, VVD 7.67, BBB 7.75, SGP 8.00, PVV 9.08, FvD 9.83.
- **Expected national coverage: about 91.6%** (D66 16.94 + PVV 16.66 + VVD 14.24 + GL-PvdA 12.79 + CDA 11.79 + FvD 4.54 + BBB 2.65 + DENK 2.37 + SGP 2.25 + PvdD 2.08 + CU 1.90 + SP 1.89 + Volt 1.10 + NSC 0.37). Uncovered about 8.4%: JA21 5.95, 50PLUS 1.43, others about 1.05. Per gemeente it will vary a few points; choose a cut-off (for example grey out below 85%) after seeing the real distribution.
- **Fallback if CHES refuses:** ParlGov (CC0) for CDA, CU, D66, GL, PvdA, PVV, SGP, SP, VVD only. Coverage about 78.5% of votes, and the gap is almost all right of centre (JA21, FvD, BBB), so the lens would skew left. Not recommended; omit instead.

### What would make the lens misleading
1. **JA21 (5.95%) has no position.** Dropping it pulls every score to the left, and unevenly, since JA21 is stronger in some regions. Disclose next to the lens.
2. **Scale compression:** CHES puts D66 at 4.67 and CDA at 5.75, so most gemeenten will land between roughly 4.5 and 6.5. Use a relative colour scale ("compared with other gemeenten") and do not print the score as an absolute left/right grade.
3. **Positions date from 2023-24.** D66 and CDA moved in 2025 and NSC fell to 0.37%.
4. **`lrgen` blends economic and cultural left-right.** CHES also has `lrecon` and `galtan`; PVV is mid-economic but far right on galtan. Pick one and name it.
5. It shows how a gemeente voted, not who lives there (turnout, protest lists). Avoid wording like "this city is right-wing".
6. Very small gemeenten give noisy shares. NBSB votes cannot be placed.

## Religion

**Answer: not available per gemeente for 2015 or later. Leave it out.**

| Source | Geography | Year | Licence | Format / coverage |
|---|---|---|---|---|
| CBS 82904NED "Religieuze betrokkenheid; persoonskenmerken" | **National only** (split by sex, age, education) | 2010-2025, updated 13 Mar 2026 | CBS StatLine, CC BY 4.0 | OData. Share of people 15+ with a church affiliation: 2015 50%, 2019 46%, 2024 44%, 2025 42% |
| CBS 83288NED | Landsdeel and province only | 2010-2015, discontinued | CC BY 4.0 | OData |
| CBS "De religieuze kaart van Nederland, 2010-2015" (Schmeets, Bevolkingstrends, Dec 2016) | **Gemeente** (393 gemeenten, 2016 boundaries), but only as **maps and text, no numeric table**; gemeenten with under 150 respondents are blank | Pooled 2010-2015, over 600,000 respondents | CBS publication terms (not checked) | PDF only; pre-2016 and not machine-readable |
| CBS "Religie in Nederland" (Statistische Trends 2020), "Religieuze betrokkenheid in Nederland" (2023) | National only | 2012-2019 / to 2022 | CBS site terms | CSV for national tables |
| CBS 37944 and data.overheid.nl 3424 / 1227 | National / province, from 1849 | to 2018 | CC BY 4.0 | Time series |
| CBS 71124NED (1930 census), 70794ned | Gemeente (1930); region (2000/2003) | historic | CC BY 4.0 | Not current |
| RIVM / GGD Gezondheidsmonitor (CBS 85563NED, region incl. gemeente) | Gemeente | 2022 | CC BY 4.0 | The table has no religion or church-membership variable (checked the full variable list) |
| KASKI (Radboud) | National and diocese (e.g. 3.45 million Catholics in 2024) | to 2024 | PDF reports | No open per-gemeente data found |
| PKN, Catholic dioceses | National member counts; no open per-gemeente counts found | up to 2017 | n/a | Not open data |
| data.overheid.nl requests "religieuze aanhang per gemeente" (2022) | n/a | n/a | n/a | Closed by CBS as "not published in the requested form" |

- I found no CBS maatwerk Excel for religion per gemeente. CBS infoservice could be asked to make a custom table, but nothing public exists today.
- **Proxy, not recommended as religion data:** SGP (and CU) vote share per gemeente follows the Bible Belt pattern. That is politics, not religion. If wanted, show it inside the Politics lens as "SGP + CU vote share", never labelled as religion.
- Recommendation: **omit the Religion lens.** Optionally show only the national figure (42% in 2025, CBS 82904NED) in an info panel.

## Gold

### Rule and source
- Decision: Gold = GDP (bbp, market prices) of the smallest published region containing the city. Table CBS **85924NED** "Regionale kerncijfers; nationale rekeningen", variable `BbpMarktprijzen_1`, unit **million euro, current prices**. CBS StatLine, CC BY 4.0. Retrieved 2026-11-26.
- Period: **2024 is provisional (voorlopig)**; 2023 and earlier are final. CBS announces new figures for 2023-2025 in December 2026, so these numbers will change. `gold-regions.json` carries 2024 as `gdp_meur` and 2023 as `gdp_meur_2023`.
- Membership: CBS 86247NED "Gebieden in Nederland 2026" (modified 17 Nov 2026) has a COROP column and a COROP-plus column for all 342 gemeenten. 85924NED publishes only 19 COROP-plus areas (the rest of the country has plain COROPs), so a city gets a CP region only when its CP code exists in 85924NED. Done in code for all 40 cities.
- Principal-city rule: when several of the 40 cities share one smallest region, the most populous (1 Jan 2026) carries the Gold.
- The `corop` names in `cities-top40.json` match CBS 86247NED for all 40.

### Result: 34 cities carry their own Gold, 6 are carried by another; none unresolved
Carried: Helmond by Eindhoven (Zuidoost-Noord-Brabant), Arnhem by Nijmegen (Arnhem/Nijmegen), Ede by Apeldoorn (Veluwe), Delft by Westland (Delft en Westland), Sittard-Geleen by Maastricht (Zuid-Limburg), Land van Cuijk by Oss (Overig Noordoost-Noord-Brabant).

Notes for the designer:
- 15 cities sit in a COROP-plus area (Amsterdam, Rotterdam, Den Haag, Utrecht, Almere, Haarlemmermeer, Amersfoort, 's-Hertogenbosch, Zoetermeer, Dordrecht, Purmerend, Amstelveen, Oss, Land van Cuijk, Hoeksche Waard); their Gold is the smaller CP figure, not the COROP's. The other 25 use their COROP.
- Westland carries Delft's region because it has more inhabitants (118,874 against 110,089).
- Den Haag's region is "Aggl.'s-Gravenhage excl. Zoetermeer" (CP2601); Zoetermeer has its own (CP2602).
- Regions are CBS statistical areas, not metro areas in the OECD sense. Eindhoven's region includes Helmond. Use "GDP of region" wording in the UI.
- GDP is by place of production, so it can exceed what residents earn (commuters).

### Provinces and national total (M EUR, current prices; 2024 provisional)
| Province | Code | GDP 2024 | GDP 2023 |
|---|---|---:|---:|
| Groningen | PV20 | 32,846 | 32,307 |
| Friesland | PV21 | 30,148 | 28,562 |
| Drenthe | PV22 | 22,579 | 20,976 |
| Overijssel | PV23 | 64,464 | 59,602 |
| Flevoland | PV24 | 21,879 | 20,729 |
| Gelderland | PV25 | 114,888 | 105,815 |
| Utrecht | PV26 | 106,259 | 98,296 |
| Noord-Holland | PV27 | 243,333 | 229,180 |
| Zuid-Holland | PV28 | 231,244 | 215,639 |
| Zeeland | PV29 | 20,627 | 19,653 |
| Noord-Brabant | PV30 | 171,627 | 159,772 |
| Limburg | PV31 | 58,265 | 55,388 |
| **Netherlands** | NL01 | **1,122,459** | **1,050,133** |

The 12 provinces sum to 1,118,159 for 2024. The difference of 4,300 is CBS "Extra-Regio" (LDZZ), so use the NL01 figure for the top bar and do not add up provinces. GDP per inhabitant 2024: Netherlands 62,381 EUR (2023: 58,742).

### Per city
| City | Region (code, type) | GDP 2024 (M EUR) | GDP 2023 (M EUR) | Gold |
|---|---|---:|---:|---|
| Amsterdam | Amsterdam (CP2311, CP) | 123,274 | 116,391 | carries |
| Rotterdam | Rijnmond (CP2910, CP) | 88,931 | 84,851 | carries |
| 's-Gravenhage | Aggl.'s-Gravenhage excl. Zoetermeer (CP2601, CP) | 48,459 | 44,148 | carries |
| Utrecht | Stadsgewest Utrecht (CP1703, CP) | 72,719 | 66,788 | carries |
| Eindhoven | Zuidoost-Noord-Brabant (CR36, CR) | 63,116 | 58,732 | carries (also holds Helmond) |
| Groningen | Overig Groningen (CR03, CR) | 25,508 | 24,978 | carries |
| Almere | Almere (CP4001, CP) | 9,778 | 9,299 | carries |
| Tilburg | Midden-Noord-Brabant (CR34, CR) | 26,580 | 24,682 | carries |
| Breda | West-Noord-Brabant (CR33, CR) | 38,925 | 36,303 | carries |
| Nijmegen | Arnhem/Nijmegen (CR15, CR) | 42,101 | 38,645 | carries (also holds Arnhem) |
| Arnhem | Arnhem/Nijmegen (CR15, CR) | - | - | carried by Nijmegen |
| Apeldoorn | Veluwe (CR13, CR) | 40,884 | 37,581 | carries (also holds Ede) |
| Haarlem | Agglomeratie Haarlem (CR21, CR) | 10,519 | 9,861 | carries |
| Haarlemmermeer | Haarlemmermeer en omgeving (CP2323, CP) | 32,957 | 31,164 | carries |
| Zaanstad | Zaanstreek (CR22, CR) | 7,435 | 6,989 | carries |
| Amersfoort | Stadsgewest Amersfoort (CP1702, CP) | 19,037 | 17,875 | carries |
| Enschede | Twente (CR12, CR) | 33,947 | 31,331 | carries |
| 's-Hertogenbosch | Stadsgewest 's-Hertogenbosch (CP3510, CP) | 20,562 | 19,324 | carries |
| Zwolle | Noord-Overijssel (CR10, CR) | 22,464 | 20,787 | carries |
| Zoetermeer | Zoetermeer (CP2602, CP) | 7,193 | 6,774 | carries |
| Leiden | Agglomeratie Leiden en Bollenstreek (CR25, CR) | 22,921 | 20,898 | carries |
| Leeuwarden | Noord-Friesland (CR04, CR) | 14,396 | 14,034 | carries |
| Maastricht | Zuid-Limburg (CR39, CR) | 29,225 | 28,495 | carries (also holds Sittard-Geleen) |
| Ede | Veluwe (CR13, CR) | - | - | carried by Apeldoorn |
| Dordrecht | Drechtsteden (CP3001, CP) | 15,208 | 14,266 | carries |
| Westland | Delft en Westland (CR27, CR) | 16,905 | 15,466 | carries (also holds Delft) |
| Alphen aan den Rijn | Oost-Zuid-Holland (CR28, CR) | 15,681 | 14,433 | carries |
| Alkmaar | Alkmaar en omgeving (CR19, CR) | 11,689 | 10,733 | carries |
| Delft | Delft en Westland (CR27, CR) | - | - | carried by Westland |
| Emmen | Zuidoost-Drenthe (CR08, CR) | 6,984 | 6,481 | carries |
| Deventer | Zuidwest-Overijssel (CR11, CR) | 8,054 | 7,484 | carries |
| Venlo | Noord-Limburg (CR37, CR) | 16,573 | 15,551 | carries |
| Helmond | Zuidoost-Noord-Brabant (CR36, CR) | - | - | carried by Eindhoven |
| Purmerend | Edam-Volendam en omgeving (CP2322, CP) | 4,735 | 4,428 | carries |
| Amstelveen | Overig Agglomeratie Amsterdam (CP2321, CP) | 14,320 | 13,605 | carries |
| Oss | Overig Noordoost-Noord-Brabant (CP3520, CP) | 22,445 | 20,730 | carries (also holds Land van Cuijk) |
| Hilversum | Het Gooi en Vechtstreek (CR24, CR) | 13,019 | 12,349 | carries |
| Land van Cuijk | Overig Noordoost-Noord-Brabant (CP3520, CP) | - | - | carried by Oss |
| Sittard-Geleen | Zuid-Limburg (CR39, CR) | - | - | carried by Maastricht |
| Hoeksche Waard | Overig Groot-Rijnmond (CP2920, CP) | 8,519 | 8,013 | carries |
