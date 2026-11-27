"""CBS 85924NED, regional accounts: GDP at market prices for the nation, provinces, COROP and COROP-plus regions."""

import re

from ..core import odata
from ..core.source import Source, SourceInfo

TABLE = "85924NED"
PERIOD = "2024JJ00"
TOPIC = "BbpMarktprijzen_1"  # GDP at market prices, million euro, current prices
DATA = "bbp_2024.json"
REGIOS = "regios.json"
PERIODEN = "perioden.json"
INFO = "tableinfos.json"
_SUFFIX = re.compile(r" \((PV|CP|CR|LD)\)$")


def region_name(title: str) -> str:
    """CBS titles read 'Amsterdam (CP)', 'Groningen (PV)', 'Nederland': drop the type suffix."""
    return _SUFFIX.sub("", title)


class CbsBbpRegio(Source):
    info = SourceInfo(
        id="cbs_bbp_regio",
        title="CBS Regionale kerncijfers; nationale rekeningen, GDP (table 85924NED)",
        publisher="Centraal Bureau voor de Statistiek (CBS StatLine)",
        homepage=f"{odata.SERVICE}/{TABLE}/table",
        license="CC BY 4.0",
        description="Gross domestic product at market prices, 2024 (provisional), in million euro at current prices, for the nation, the "
        "12 provinces, the 40 COROP regions (CR) and 19 finer COROP-plus regions (CP). GDP is counted where production takes place. "
        "The national figure is not the sum of the provinces: the difference is CBS's 'Extra-Regio' (activity that belongs to no region).",
        used_for=["The Gold yield: the GDP of the smallest published region around a city, of a province and of the nation"],
    )

    def fetch(self, force=False):
        flt = odata.starts_with_any("RegioS", ["NL", "PV", "CR", "CP"]) + f" and Perioden eq '{PERIOD}'"
        self.download(odata.url(TABLE, filter=flt, select=["RegioS", "Perioden", TOPIC]), DATA, force=force)
        self.download(odata.url(TABLE, "RegioS"), REGIOS, force=force)
        self.download(odata.url(TABLE, "Perioden"), PERIODEN, force=force)
        self.download(odata.url(TABLE, "TableInfos"), INFO, force=force)

    def process(self):
        titles = {odata.code(r["Key"]): r["Title"] for r in odata.rows(self.raw_dir / REGIOS)}
        regions = {}
        for r in odata.rows(self.raw_dir / DATA):
            c = odata.code(r["RegioS"])
            mln = r.get(TOPIC)
            regions[c] = {"name": region_name(titles.get(c, c)), "type": c[:2], "gdp_eur": None if mln is None else round(mln * 1_000_000)}
        period = odata.period_status(self.raw_dir / PERIODEN, PERIOD)
        info = odata.table_info(self.raw_dir / INFO)
        provisional = (period["status"] or "").lower().startswith("voorlopig")
        return {
            "vintage": f"CBS {TABLE}, {PERIOD[:4]}{' (provisional)' if provisional else ''}, table modified {info['modified']}",
            "_files": [DATA, REGIOS, PERIODEN, INFO],
            "table": TABLE,
            "year": int(PERIOD[:4]),
            "status": period["status"],
            "provisional": provisional,
            "modified": info["modified"],
            "regions": regions,
        }
