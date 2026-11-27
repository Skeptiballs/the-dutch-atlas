"""CBS 83582NED, employee jobs in December by industry letter, for the 40 cities and the nation (phase 5: citizens' work row and districts)."""

from ..core import odata
from ..core.source import Source, SourceInfo
from .cbs_kerncijfers import city_codes

TABLE = "83582NED"
PERIOD = "2025JJ00"
NATION = "NL01"
# SBI key (padded as CBS publishes it) -> short name used downstream. The sums CBS publishes itself (B-E, B-F, G-I, M-N) are kept
# next to the letters.
SECTORS = {
    "T001081": "total",  # A-U, all economic activities
    "301000 ": "A",  # agriculture, forestry and fishing
    "300002 ": "B-E",  # industry (no construction), mining and energy
    "300003 ": "B-F",  # industry, energy and construction
    "307500 ": "C",  # manufacturing
    "350000 ": "F",  # construction
    "300006 ": "G-I",  # trade, transport and hospitality
    "354200 ": "G",  # wholesale and retail trade
    "383100 ": "H",  # transport and storage
    "389100 ": "I",  # accommodation and food service
    "391600 ": "J",  # information and communication
    "396300 ": "K",  # financial services
    "402000 ": "L",  # real estate
    "300010 ": "M-N",  # specialist business services plus rental and other business services
    "403300 ": "M",  # specialist business services (legal, accounting, head offices, consultancy, architects, research, advertising)
    "410200 ": "N",  # rental and other business services (employment agencies, cleaning, security)
    "417400 ": "O",  # public administration
    "419000 ": "P",  # education
    "422400 ": "Q",  # health and social care
    "428100 ": "R",  # culture, sport and recreation
    "435500 ": "S",  # other service activities
}
DATA = "banen_sbi_2025_40_nl.json"
PERIODEN = "perioden.json"
INFO = "tableinfos.json"


class CbsBanenSbi(Source):
    info = SourceInfo(
        id="cbs_banen_sbi",
        title="CBS Banen van werknemers in december, SBI 2008, regio (table 83582NED), industry letters of the 40 cities",
        publisher="Centraal Bureau voor de Statistiek (CBS StatLine)",
        homepage=f"{odata.SERVICE}/{TABLE}/table",
        license="CC BY 4.0",
        description="Employee jobs in December 2025 (provisional figures) for the 40 largest gemeenten and the nation, from the OData API: "
        "all activities (A-U), the 19 industry letters A-S and the sums CBS publishes (B-E, B-F, G-I, M-N). Published in thousands with "
        "one decimal and converted to jobs here; a suppressed value stays empty. Jobs of employees, counted where the work is done: the "
        "self-employed are not included. The table has no industry detail below the letter, so research (inside M) and air transport "
        "(inside H) cannot be told apart.",
        used_for=["Citizens: the work row of the 40 cities and the nation", "Districts: location quotients of the industry letters"],
    )
    fetch_needs = ("cbs_kerncijfers", "cbs_gebieden")

    def fetch(self, force=False):
        codes = [*city_codes(), NATION]
        flt = (odata.starts_with_any("RegioS", codes) + f" and Perioden eq '{PERIOD}' and "
               + odata.any_of("BedrijfstakkenBranchesSBI2008", list(SECTORS)))
        self.download(odata.url(TABLE, filter=flt), DATA, force=force)
        self.download(odata.url(TABLE, "Perioden"), PERIODEN, force=force)
        self.download(odata.url(TABLE, "TableInfos"), INFO, force=force)

    def process(self):
        regions: dict[str, dict] = {}
        for r in odata.rows(self.raw_dir / DATA):
            thousands = r.get("BanenVanWerknemersInDecember_1")
            sector = SECTORS[r["BedrijfstakkenBranchesSBI2008"]]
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
