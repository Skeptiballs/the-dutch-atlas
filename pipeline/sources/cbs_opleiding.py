"""CBS 86232NED, population aged 15 to 75 by level of education, per gemeente (2024)."""

from ..core import odata
from ..core.source import Source, SourceInfo

TABLE = "86232NED"
TOPIC = "Bevolking15Tot75Jaar_2"
LEVELS = {"2018700": "low", "2018740": "mid", "2018790": "high"}  # basisonderwijs/vmbo/mbo1, havo/vwo/mbo2-4, hbo/wo
VALUE = "MW00000"  # the "Waarde" margin (the other two are the 95% interval bounds)
DATA = "opleiding_gemeenten.json"
DATA_NL = "opleiding_nederland.json"  # the national row (phase 5), a second small query so the gemeente file stays as cached
NATION = "NL01"
INFO = "tableinfos.json"


class CbsOpleiding(Source):
    info = SourceInfo(
        id="cbs_opleiding",
        title="CBS Bevolking 15 tot 75 jaar; opleidingsniveau, wijken en buurten, 2024 (table 86232NED)",
        publisher="Centraal Bureau voor de Statistiek (CBS StatLine)",
        homepage=f"{odata.SERVICE}/{TABLE}/table",
        license="CC BY 4.0",
        description="Persons aged 15 to 75 by highest level of education completed (low, middle, hbo/wo), per gemeente, 2024. The share "
        "with higher education is the hbo/wo count divided by the persons whose level is known. The counts are survey estimates.",
        used_for=["Share with higher education (hbo or wo) in the city panels", "Citizens: the education row of the 40 cities and the nation"],
    )

    def fetch(self, force=False):
        flt = (odata.starts_with_any("WijkenEnBuurten", ["GM"]) + f" and Marges eq '{VALUE}' and " + odata.any_of("Opleidingsniveau", list(LEVELS)))
        self.download(odata.url(TABLE, filter=flt, select=["WijkenEnBuurten", "Opleidingsniveau", TOPIC]), DATA, force=force)
        flt = f"startswith(WijkenEnBuurten,'{NATION}') and Marges eq '{VALUE}' and " + odata.any_of("Opleidingsniveau", list(LEVELS))
        self.download(odata.url(TABLE, filter=flt, select=["WijkenEnBuurten", "Opleidingsniveau", TOPIC]), DATA_NL, force=force)
        self.download(odata.url(TABLE, "TableInfos"), INFO, force=force)

    def process(self):
        regions: dict[str, dict] = {}
        for r in odata.rows(self.raw_dir / DATA):
            v = r.get(TOPIC)
            level = LEVELS[odata.code(r["Opleidingsniveau"])]
            regions.setdefault(odata.code(r["WijkenEnBuurten"]), {})[level] = None if v is None else round(v)
        nation: dict[str, int | None] = {}
        for r in odata.rows(self.raw_dir / DATA_NL):
            v = r.get(TOPIC)
            nation[LEVELS[odata.code(r["Opleidingsniveau"])]] = None if v is None else round(v)
        info = odata.table_info(self.raw_dir / INFO)
        return {
            "vintage": f"CBS {TABLE}, 2024 (table modified {info['modified']})",
            "_files": [DATA, DATA_NL, INFO],
            "table": TABLE,
            "year": 2024,
            "modified": info["modified"],
            "regions": regions,
            "nation": nation,
        }
