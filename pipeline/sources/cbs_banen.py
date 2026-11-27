"""CBS 83582NED, employee jobs in December by industry (SBI 2008) and region."""

from ..core import odata
from ..core.source import Source, SourceInfo

TABLE = "83582NED"
PERIOD = "2025JJ00"
# SBI key (padded as CBS publishes it) -> short name used downstream. B-F is CBS's own sum code 300003.
SECTORS = {
    "T001081": "total",  # A-U, all economic activities
    "301000 ": "A",  # agriculture, forestry and fishing
    "300003 ": "B-F",  # industry, energy and construction
    "391600 ": "J",  # information and communication
    "403300 ": "M",  # specialist business services
    "428100 ": "R",  # culture, sport and recreation
}
DATA = "banen_2025_gm_pv_nl.json"
PERIODEN = "perioden.json"
INFO = "tableinfos.json"


class CbsBanen(Source):
    info = SourceInfo(
        id="cbs_banen",
        title="CBS Banen van werknemers in december, SBI 2008, regio (table 83582NED)",
        publisher="Centraal Bureau voor de Statistiek (CBS StatLine)",
        homepage=f"{odata.SERVICE}/{TABLE}/table",
        license="CC BY 4.0",
        description="Employee jobs in December 2025 (provisional figures) by industry and region, from the OData API: all activities "
        "(A-U) and the letters A, B-F, J, M and R, for every gemeente, province and the nation. Published in thousands with one "
        "decimal and converted to jobs here. These are jobs of employees, counted where the work is done: the self-employed "
        "(most farmers and many artists) are not included.",
        used_for=["The Food, Production, Science and Culture yields of cities, provinces and the nation", "Total jobs of a city"],
    )

    def fetch(self, force=False):
        flt = (
            odata.starts_with_any("RegioS", ["GM", "PV", "NL"])
            + f" and Perioden eq '{PERIOD}' and "
            + odata.any_of("BedrijfstakkenBranchesSBI2008", list(SECTORS))
        )
        self.download(odata.url(TABLE, filter=flt), DATA, force=force)
        self.download(odata.url(TABLE, "Perioden"), PERIODEN, force=force)
        self.download(odata.url(TABLE, "TableInfos"), INFO, force=force)

    def process(self):
        regions: dict[str, dict] = {}
        for r in odata.rows(self.raw_dir / DATA):
            thousands = r.get("BanenVanWerknemersInDecember_1")
            sector = SECTORS[r["BedrijfstakkenBranchesSBI2008"]]
            # published x 1,000 with one decimal: 0.3 -> 300 jobs. None = not published (suppressed).
            regions.setdefault(odata.code(r["RegioS"]), {})[sector] = None if thousands is None else round(thousands * 1000)
        period = odata.period_status(self.raw_dir / PERIODEN, PERIOD)
        info = odata.table_info(self.raw_dir / INFO)
        provisional = (period["status"] or "").lower().startswith("voorlopig")
        return {
            "vintage": f"CBS {TABLE}, December 2025{' (provisional)' if provisional else ''}, table modified {info['modified']}",
            "_files": [DATA, PERIODEN, INFO],
            "table": TABLE,
            "period": PERIOD,
            "period_label": "December 2025",
            "status": period["status"],
            "provisional": provisional,
            "modified": info["modified"],
            "regions": regions,
        }
