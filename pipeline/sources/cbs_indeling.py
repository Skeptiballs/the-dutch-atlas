"""CBS 86247NED, Gebieden in Nederland 2026: which COROP and COROP-plus area and province each gemeente belongs to."""

import re

from ..core import odata
from ..core.source import Source, SourceInfo

TABLE = "86247NED"
# column -> name. Code_10 is the COROP area, Code_14 the COROP-plus area (Code_12 would be the COROP sub-area).
COLUMNS = {"Code_10": "corop", "Naam_11": "corop_name", "Code_14": "cp", "Naam_15": "cp_name", "Code_28": "province", "Naam_29": "province_name"}
DATA = "gemeenten_2026.json"
REGIOS = "regios.json"
INFO = "tableinfos.json"
_DATE = re.compile(r"(\d\d)-(\d\d)-(\d{4})")


def event_dates(description: str | None) -> list[str]:
    """ISO dates in a gemeente's CBS note: 'Gemeentelijke herindeling per 01-01-2022', 'Ontstaan per 01-01-2022'."""
    return sorted(f"{y}-{m}-{d}" for d, m, y in _DATE.findall(description or ""))


class CbsIndeling(Source):
    info = SourceInfo(
        id="cbs_indeling",
        title="CBS Gebieden in Nederland 2026 (table 86247NED)",
        publisher="Centraal Bureau voor de Statistiek (CBS StatLine)",
        homepage=f"{odata.SERVICE}/{TABLE}/table",
        license="CC BY 4.0",
        description="For each of the 342 gemeenten on 1 January 2026: its COROP area, COROP-plus area and province, and CBS's note on when it "
        "was formed or merged ('Ontstaan per ...', 'Gemeentelijke herindeling per ...'). The COROP-plus code is given for every gemeente, "
        "but CBS publishes GDP for only 19 of the COROP-plus areas; the others equal their COROP area.",
        used_for=["Which GDP region a city belongs to", "Whether a gemeente's borders changed between 2021 and 2026 (growth is then left out)"],
    )

    def fetch(self, force=False):
        self.download(odata.url(TABLE, select=["RegioS", *COLUMNS]), DATA, force=force)
        self.download(odata.url(TABLE, "RegioS"), REGIOS, force=force)
        self.download(odata.url(TABLE, "TableInfos"), INFO, force=force)

    def process(self):
        notes = {odata.code(r["Key"]): (r.get("Description") or "").replace("\r\n", "; ") for r in odata.rows(self.raw_dir / REGIOS)}
        gemeenten = {}
        for r in odata.rows(self.raw_dir / DATA):
            c = odata.code(r["RegioS"])
            gemeenten[c] = {name: odata.code(r.get(key)) for key, name in COLUMNS.items()}
            gemeenten[c].update({"note": notes.get(c, ""), "events": event_dates(notes.get(c))})
        info = odata.table_info(self.raw_dir / INFO)
        return {
            "vintage": f"CBS {TABLE}, {info['title']} (table modified {info['modified']})",
            "_files": [DATA, REGIOS, INFO],
            "table": TABLE,
            "modified": info["modified"],
            "gemeenten": gemeenten,
        }
