"""CBS 70072ned, Regionale kerncijfers Nederland, the people of the 40 cities: age groups, place of birth and households (phase 5)."""

from ..core import odata
from ..core.source import Source, SourceInfo
from .cbs_kerncijfers import city_codes

TABLE = "70072ned"
PERIODS = ["2025JJ00", "2026JJ00"]  # 1 January; households are not yet published for 2026
NATION = "NL01"
# topic key -> name in the interim
TOPICS = {
    "TotaleBevolking_1": "population",
    "k_0Tot15Jaar_4": "age_0_15",
    "k_15Tot25Jaar_5": "age_15_25",
    "k_25Tot45Jaar_6": "age_25_45",
    "k_45Tot65Jaar_7": "age_45_65",
    "k_65Tot80Jaar_8": "age_65_79",
    "k_80JaarOfOuder_9": "age_80_plus",
    # place of birth (the "Geboren in Nederland" and "Geboren buiten Nederland" topics, each split by region of origin):
    # born in the Netherlands = the three "Geboren in Nederland" lines, born abroad = the two "Geboren buiten Nederland" lines
    "Nederland_17": "born_nl_origin_nl",
    "EuropaExclusiefNederland_18": "born_nl_origin_europe",
    "BuitenEuropa_19": "born_nl_origin_outside",
    "EuropaExclusiefNederland_20": "born_europe",  # born outside the Netherlands, in the rest of Europe
    "BuitenEuropa_21": "born_outside_europe",
    "TotaalParticuliereHuishoudens_51": "households",
    "Eenpersoonshuishoudens_52": "hh_single",
    "MeerpersoonshuishoudensZonderKinderen_53": "hh_no_children",
    "MeerpersoonshuishoudensMetKinderen_54": "hh_children",
}
DATA = "bevolking_40_2025_2026.json"
INFO = "tableinfos.json"


class CbsBevolking(Source):
    info = SourceInfo(
        id="cbs_bevolking",
        title="CBS Regionale kerncijfers Nederland; age, place of birth, households (table 70072ned, the 40 cities)",
        publisher="Centraal Bureau voor de Statistiek (CBS StatLine)",
        homepage=f"{odata.SERVICE}/{TABLE}/table",
        license="CC BY 4.0",
        description="For the 40 largest gemeenten and the nation, from the OData API: the population on 1 January 2026 in five age groups "
        "(0-15, 15-25, 25-45, 45-65, 65 and over), by place of birth (the Netherlands, the rest of Europe, outside Europe) and the private "
        "households on 1 January 2025 (living alone, several people without children, several people with children; the 2026 households "
        "are not published yet). Used for the citizen rows of the City View.",
        used_for=["Citizens: the age, origin and households rows of the 40 cities and the nation"],
    )
    fetch_needs = ("cbs_kerncijfers", "cbs_gebieden")

    def fetch(self, force=False):
        codes = [*city_codes(), NATION]
        flt = odata.starts_with_any("RegioS", codes) + " and " + odata.any_of("Perioden", PERIODS)
        self.download(odata.url(TABLE, filter=flt, select=["RegioS", "Perioden", *TOPICS]), DATA, force=force)
        self.download(odata.url(TABLE, "TableInfos"), INFO, force=force)

    def process(self):
        regions: dict[str, dict] = {}
        for r in odata.rows(self.raw_dir / DATA):
            rec = regions.setdefault(odata.code(r["RegioS"]), {})
            rec[odata.code(r["Perioden"])[:4]] = {name: odata.number(r.get(key)) for key, name in TOPICS.items()}
        info = odata.table_info(self.raw_dir / INFO)
        return {
            "vintage": f"CBS {TABLE}, 1 January 2026 (households 1 January 2025; table modified {info['modified']})",
            "_files": [DATA, INFO],
            "table": TABLE,
            "modified": info["modified"],
            "years": {"age": 2026, "origin": 2026, "households": 2025},
            "regions": regions,
        }
