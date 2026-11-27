"""CBS 37478hvv, Luchtvaart: passengers and freight at the Dutch airports of national importance."""

from ..core import odata
from ..core.source import Source, SourceInfo

TABLE = "37478hvv"
PERIOD = "2025JJ00"
PASSENGERS, FREIGHT = "TotaalAantalPassagiers_12", "TotaalGoederenvervoer_43"  # people; tonnes
AIRPORTS = {"A043590": "Amsterdam Airport Schiphol", "A043596": "Rotterdam The Hague Airport", "A043591": "Eindhoven Airport",
            "A043595": "Maastricht Aachen Airport", "A043593": "Groningen Airport Eelde"}
DATA = "luchthavens_2025.json"
LIST = "luchthavens.json"
PERIODEN = "perioden.json"
INFO = "tableinfos.json"


class CbsLuchtvaart(Source):
    info = SourceInfo(
        id="cbs_luchtvaart",
        title="CBS Luchtvaart; maandcijfers Nederlandse luchthavens van nationaal belang (table 37478hvv)",
        publisher="Centraal Bureau voor de Statistiek (CBS StatLine)",
        homepage=f"{odata.SERVICE}/{TABLE}/table",
        license="CC BY 4.0",
        description="Total passengers and total freight (tonnes) in 2025 at the five Dutch airports of national importance: Schiphol, "
        "Rotterdam The Hague, Eindhoven, Maastricht Aachen and Groningen Airport Eelde.",
        used_for=["Infrastructure: the 5 national airports with passengers", "Wonders: the busiest airport"],
    )

    def fetch(self, force=False):
        flt = f"Perioden eq '{PERIOD}' and " + odata.starts_with_any("Luchthavens", AIRPORTS)
        self.download(odata.url(TABLE, filter=flt, select=["Luchthavens", PASSENGERS, FREIGHT]), DATA, force=force)
        self.download(odata.url(TABLE, "Luchthavens"), LIST, force=force)
        self.download(odata.url(TABLE, "Perioden"), PERIODEN, force=force)
        self.download(odata.url(TABLE, "TableInfos"), INFO, force=force)

    def process(self):
        titles = {odata.code(r["Key"]): r["Title"] for r in odata.rows(self.raw_dir / LIST)}
        airports = {}
        for r in odata.rows(self.raw_dir / DATA):
            code = odata.code(r["Luchthavens"])
            airports[code] = {"name": titles.get(code, AIRPORTS.get(code)), "passengers": odata.number(r.get(PASSENGERS)),
                              "freight_tonnes": odata.number(r.get(FREIGHT))}
        info = odata.table_info(self.raw_dir / INFO)
        status = odata.period_status(self.raw_dir / PERIODEN, PERIOD)
        return {"vintage": f"CBS {TABLE}, 2025 ({status['status'] or 'status unknown'}; table modified {info['modified']})",
                "_files": [DATA, LIST, PERIODEN, INFO], "table": TABLE, "year": 2025, "status": status["status"],
                "modified": info["modified"], "airports": airports}
