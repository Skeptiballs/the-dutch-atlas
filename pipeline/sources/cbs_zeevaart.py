"""CBS 85598NED, Zeevaart: goods handled in the Dutch sea ports by flow and type of cargo (gross weight)."""

from ..core import odata
from ..core.source import Source, SourceInfo

TABLE = "85598NED"
PERIOD = "2025JJ00"
FLOW_ALL, CARGO_ALL = "A045946", "T001292"  # total inbound and outbound, total cargo
TOPIC = "BrutoplusgewichtOvergeslagenGoederen_1"  # 1,000 tonnes
DATA = "zeevaart_2025.json"
PORTS_FILE = "zeehavens.json"
PERIODEN = "perioden.json"
INFO = "tableinfos.json"
TOTAL = "T001293"
UNKNOWN = "A041799"  # "Overige Nederlandse zeehavens/onbekend": a residual, not a port


class CbsZeevaart(Source):
    info = SourceInfo(
        id="cbs_zeevaart",
        title="CBS Zeevaart; overgeslagen gewicht, zeehaven, vervoerstroom, soort lading (table 85598NED)",
        publisher="Centraal Bureau voor de Statistiek (CBS StatLine)",
        homepage=f"{odata.SERVICE}/{TABLE}/table",
        license="CC BY 4.0",
        description="Gross weight of goods handled in the Dutch sea ports in 2025 (thousand tonnes), all cargo, inbound and outbound together. "
        "CBS publishes four port areas: Groningen Seaports, Havengebied Amsterdam, Havengebied Rotterdam and Havengebied Zeeland (North Sea Port, "
        "Dutch side), plus a residual 'other ports / unknown' that is not a port and is not used.",
        used_for=["Infrastructure: sea ports ranked by tonnage", "Wonders: the largest port"],
    )

    def fetch(self, force=False):
        flt = f"Perioden eq '{PERIOD}' and startswith(Vervoerstroom,'{FLOW_ALL}') and startswith(SoortLading,'{CARGO_ALL}')"
        self.download(odata.url(TABLE, filter=flt, select=["NederlandseZeehavens", TOPIC]), DATA, force=force)
        self.download(odata.url(TABLE, "NederlandseZeehavens"), PORTS_FILE, force=force)
        self.download(odata.url(TABLE, "Perioden"), PERIODEN, force=force)
        self.download(odata.url(TABLE, "TableInfos"), INFO, force=force)

    def process(self):
        names = {odata.code(r["Key"]): r["Title"] for r in odata.rows(self.raw_dir / PORTS_FILE)}
        ports = {}
        for r in odata.rows(self.raw_dir / DATA):
            code = odata.code(r["NederlandseZeehavens"])
            if code in (TOTAL, UNKNOWN):
                continue
            ports[code] = {"name": names[code], "tonnes_k": odata.number(r.get(TOPIC))}
        info = odata.table_info(self.raw_dir / INFO)
        status = odata.period_status(self.raw_dir / PERIODEN, PERIOD)
        return {"vintage": f"CBS {TABLE}, 2025 ({status['status'] or 'status unknown'}; table modified {info['modified']})",
                "_files": [DATA, PORTS_FILE, PERIODEN, INFO], "table": TABLE, "year": 2025, "status": status["status"],
                "modified": info["modified"], "unit": "1,000 tonnes", "ports": ports}
