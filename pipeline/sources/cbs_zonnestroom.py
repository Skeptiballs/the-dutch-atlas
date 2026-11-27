"""CBS 85005NED, Zonnestroom; vermogen en vermogensklasse, bedrijven en woningen, regio: installed solar capacity per gemeente."""

from ..core import odata
from ..core.source import Source, SourceInfo

TABLE = "85005NED"
PERIOD = "2025JJ00"  # nader voorlopig (second provisional); 2026 covers only the first two quarters
SECTOR_ALL = "E007161"  # all economic activity and homes
TOPIC = "OpgesteldVermogenVanZonnepanelen_2"  # kWp, installed panel capacity
DATA = "zonnestroom_gemeenten_2025.json"
PERIODEN = "perioden.json"
INFO = "tableinfos.json"


class CbsZonnestroom(Source):
    info = SourceInfo(
        id="cbs_zonnestroom",
        title="CBS Zonnestroom; vermogen en vermogensklasse, bedrijven en woningen, regio (table 85005NED)",
        publisher="Centraal Bureau voor de Statistiek (CBS StatLine)",
        homepage=f"{odata.SERVICE}/{TABLE}/table",
        license="CC BY 4.0",
        description="Installed capacity of solar panels (kWp) at the end of 2025 for each gemeente, all sectors together (homes, businesses "
        "and solar parks on roofs and fields). The 2025 figures are second provisional (nader voorlopig); the 2026 figures cover only "
        "the first half of the year.",
        used_for=["Lens: installed solar capacity per inhabitant"],
    )

    def fetch(self, force=False):
        flt = (odata.starts_with_any("RegioS", ["GM"]) + f" and Perioden eq '{PERIOD}' and SectorEnVermogensklasse eq '{SECTOR_ALL}'")
        self.download(odata.url(TABLE, filter=flt, select=["RegioS", TOPIC]), DATA, force=force)
        self.download(odata.url(TABLE, "Perioden"), PERIODEN, force=force)
        self.download(odata.url(TABLE, "TableInfos"), INFO, force=force)

    def process(self):
        regions = {odata.code(r["RegioS"]): odata.number(r.get(TOPIC)) for r in odata.rows(self.raw_dir / DATA)}
        info = odata.table_info(self.raw_dir / INFO)
        status = odata.period_status(self.raw_dir / PERIODEN, PERIOD)
        return {
            "vintage": f"CBS {TABLE}, 2025 ({status['status'] or 'status unknown'}; table modified {info['modified']})",
            "_files": [DATA, PERIODEN, INFO],
            "table": TABLE,
            "year": 2025,
            "status": status["status"],
            "modified": info["modified"],
            "regions": regions,  # kWp, gemeente code -> int or None
        }
