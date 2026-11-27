"""CBS 70072ned, Regionale kerncijfers Nederland: population, age, home values for gemeenten, provinces and the nation."""

from ..core import odata
from ..core.source import Source, SourceInfo
from ..core.store import load_interim

TABLE = "70072ned"
YEARS = [2021, 2022, 2023, 2024, 2025, 2026]  # 1 January of each year; 2021 and 2026 are the growth window
# topic key -> name in the interim
TOPICS = {
    "TotaleBevolking_1": "population",  # 1 January
    "InwonersOp31December_47": "dec31",  # population on 31 December of that year (not yet published for 2025)
    "Bevolkingsgroei_48": "change",  # change during that calendar year
    "k_65Tot80Jaar_8": "age_65_79",
    "k_80JaarOfOuder_9": "age_80_plus",
    "GemiddeldeWOZWaardeVanWoningen_63": "woz_k",  # x 1,000 euro
}
DATA = "regions_2021_2026.json"
INFO = "tableinfos.json"
# Gemeente lenses (phase 3). A second, small query (gemeenten only, 2025 and 2026) so the city data above keeps its cached file.
LENS_TOPICS = {
    "Bevolkingsdichtheid_27": "density",  # inhabitants per km2 of land
    "Land_218": "land_km2",
    "EuropaExclusiefNederland_20": "born_abroad_europe",  # born outside the Netherlands, in the rest of Europe
    "BuitenEuropa_21": "born_abroad_outside_europe",  # born outside the Netherlands, outside Europe
    "Koopwoningen_64": "owner_occupied_pct",  # % of the housing stock, 1 January (not yet published for 2026)
    "AfstandTotHuisartsenpraktijk_183": "gp_km",  # km, average over the inhabitants (not yet published for 2026)
}
LENS_YEARS = [2025, 2026]
LENS_DATA = "lens_gemeenten_2025_2026.json"
LATEST = "2026"  # the year the city list is ranked on


def largest(regions: dict, codes, n: int = 40, year: str = LATEST) -> list[str]:
    """The `n` gemeente codes (among `codes`) with the largest population on 1 January of `year`, biggest first.
    A gemeente without a published population is left out, never counted as 0."""
    have = [(regions[c][year]["population"], c) for c in codes if c in regions and regions[c].get(year, {}).get("population") is not None]
    have.sort(key=lambda t: (-t[0], t[1]))
    return [c for _, c in have[:n]]


def city_codes(n: int = 40) -> list[str]:
    """The `n` largest gemeenten on 1 January 2026 (the cities.json list), from the processed `cbs_kerncijfers` and `cbs_gebieden`.
    Sources that only need the cities' rows (phase 5) fetch with this list: a filtered query instead of all 342 gemeenten."""
    gem = {g["code"] for g in load_interim("cbs_gebieden")["gemeenten"]}
    return largest(load_interim("cbs_kerncijfers")["regions"], gem, n=n)


class CbsKerncijfers(Source):
    info = SourceInfo(
        id="cbs_kerncijfers",
        title="CBS Regionale kerncijfers Nederland (table 70072ned)",
        publisher="Centraal Bureau voor de Statistiek (CBS StatLine)",
        homepage=f"{odata.SERVICE}/{TABLE}/table",
        license="CC BY 4.0",
        description="Population on 1 January 2021-2026, the age groups 65-79 and 80+, the population on 31 December and the "
        "change during the year, and the average WOZ home value (valuation date 1 January 2025 for 2026), for every gemeente, "
        "province and the nation, from the OData API. Used to pick the 40 largest gemeenten, for the share aged 65+ and for the "
        "five-year growth (which is left out where borders changed). For the map lenses it also holds, per gemeente, the population "
        "density and land area, the residents born outside the Netherlands (Europe and outside Europe, 1 January 2026), the share of "
        "owner-occupied homes and the average distance to a GP practice (both 2025: the 2026 values are not published yet).",
        used_for=["The 40 largest gemeenten (city list) and their population", "Share aged 65+, average WOZ home value",
                  "Five-year population growth, 1 Jan 2021 to 1 Jan 2026", "Province and national population",
                  "Lenses: density, aged 65+, born abroad, home value, homeowners, distance to a GP"],
    )

    def fetch(self, force=False):
        flt = odata.starts_with_any("RegioS", ["GM", "PV", "NL"]) + " and " + odata.any_of("Perioden", [f"{y}JJ00" for y in YEARS])
        self.download(odata.url(TABLE, filter=flt, select=["RegioS", "Perioden", *TOPICS]), DATA, force=force)
        self.download(odata.url(TABLE, "TableInfos"), INFO, force=force)
        flt = odata.starts_with_any("RegioS", ["GM"]) + " and " + odata.any_of("Perioden", [f"{y}JJ00" for y in LENS_YEARS])
        self.download(odata.url(TABLE, filter=flt, select=["RegioS", "Perioden", *LENS_TOPICS]), LENS_DATA, force=force)

    def process(self):
        regions: dict[str, dict] = {}
        for r in odata.rows(self.raw_dir / DATA):
            rec = regions.setdefault(odata.code(r["RegioS"]), {})
            rec[odata.code(r["Perioden"])[:4]] = {name: odata.number(r.get(key)) for key, name in TOPICS.items()}
        for r in odata.rows(self.raw_dir / LENS_DATA):  # extra columns for the lenses, merged into the same year records
            rec = regions.setdefault(odata.code(r["RegioS"]), {}).setdefault(odata.code(r["Perioden"])[:4], {})
            rec.update({name: odata.number(r.get(key)) for key, name in LENS_TOPICS.items()})
        info = odata.table_info(self.raw_dir / INFO)
        return {
            "vintage": f"CBS {TABLE}, population 1 January 2026 (table modified {info['modified']})",
            "_files": [DATA, INFO, LENS_DATA],
            "table": TABLE,
            "modified": info["modified"],
            "years": YEARS,
            "regions": regions,
        }
