"""CBS 85984NED, Kerncijfers wijken en buurten 2024: average income per inhabitant by gemeente."""

from ..core import odata
from ..core.source import Source, SourceInfo

TABLE = "85984NED"
TOPIC = "GemiddeldInkomenPerInwoner_78"  # x 1,000 euro, one decimal, only published where there are 2,500+ persons
DATA = "inkomen_gemeenten.json"
INFO = "tableinfos.json"
POVERTY = "PersonenInArmoede_81"  # % of persons in households with an income below the poverty line (low-income threshold)
POVERTY_DATA = "armoede_gemeenten.json"


class CbsInkomen(Source):
    info = SourceInfo(
        id="cbs_inkomen",
        title="CBS Kerncijfers wijken en buurten 2024: income per inhabitant (table 85984NED)",
        publisher="Centraal Bureau voor de Statistiek (CBS StatLine)",
        homepage=f"{odata.SERVICE}/{TABLE}/table",
        license="CC BY 4.0",
        description="Average personal income per inhabitant of each gemeente, from the 2024 edition of the neighbourhood key figures "
        "(published in thousand euro with one decimal, provisional). The 2025 edition is empty at gemeente level, so the 2024 edition is "
        "used. Also the share of persons in poverty (persons in households whose income is below the poverty line) per gemeente.",
        used_for=["Income per inhabitant in the city panels", "Lenses: income per inhabitant, low income (persons in poverty)"],
    )

    def fetch(self, force=False):
        flt = odata.starts_with_any("WijkenEnBuurten", ["GM"])
        self.download(odata.url(TABLE, filter=flt, select=["WijkenEnBuurten", TOPIC]), DATA, force=force)
        self.download(odata.url(TABLE, "TableInfos"), INFO, force=force)
        self.download(odata.url(TABLE, filter=flt, select=["WijkenEnBuurten", POVERTY]), POVERTY_DATA, force=force)

    def process(self):
        regions = {}
        for r in odata.rows(self.raw_dir / DATA):
            k = r.get(TOPIC)
            regions[odata.code(r["WijkenEnBuurten"])] = None if k is None else round(k * 1000)
        poverty = {odata.code(r["WijkenEnBuurten"]): odata.number(r.get(POVERTY)) for r in odata.rows(self.raw_dir / POVERTY_DATA)}
        info = odata.table_info(self.raw_dir / INFO)
        return {
            "vintage": f"CBS {TABLE}, {info['title']} (table modified {info['modified']})",
            "_files": [DATA, INFO, POVERTY_DATA],
            "table": TABLE,
            "title": info["title"],
            "modified": info["modified"],
            "regions": regions,
            "poverty": poverty,  # % of persons, per gemeente, as published (one decimal)
        }
