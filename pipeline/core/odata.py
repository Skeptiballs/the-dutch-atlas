"""CBS StatLine through its OData API (https://opendata.cbs.nl/ODataApi/OData/<table>), the parts the sources share.

Not a source itself: each CBS table is a `Source` module that builds its query URLs here, downloads them with
`Source.download()` (so every file is cached and recorded in the manifest, and the Almanac cites the exact URL) and
reads the cached JSON back with `rows()`.

Things worth knowing about the service:

* Dimension keys come padded with spaces ("PV20  ", "301000 "); `code()` strips them.
* A response holds at most 10,000 rows and then adds an `odata.nextLink`. The sources ask for less than that on
  purpose (filtered by region type and period), and `rows()` raises if a file turns out to be cut short, so a truncated
  table can never be mistaken for a complete one.
* A value that CBS does not publish (suppressed, unknown, "." in the table) is JSON `null`. It stays `None` here.
"""

from __future__ import annotations

import json
from pathlib import Path
from urllib.parse import quote

BASE = "https://opendata.cbs.nl/ODataApi/OData"
SERVICE = "https://opendata.cbs.nl/statline/#/CBS/nl/dataset"  # human-readable page of a table: {SERVICE}/{table}/table


RIVM_BASE = "https://dataderden.cbs.nl/ODataApi/OData"  # RIVM's StatLine tables (catalog RIVM, e.g. 50142NED) are served by CBS from here
RIVM_SERVICE = "https://statline.rivm.nl/#/RIVM/nl/dataset"  # human-readable page of a RIVM table: {RIVM_SERVICE}/{table}/table


def url(table: str, entity: str = "TypedDataSet", *, filter: str | None = None, select: list[str] | None = None,
        base: str = BASE) -> str:
    """OData URL of `entity` (TypedDataSet, TableInfos, a dimension name such as Perioden or RegioS). `base` is BASE for CBS tables."""
    parts = []
    if filter:
        parts.append("$filter=" + quote(filter, safe=""))
    if select:
        parts.append("$select=" + ",".join(select))
    return f"{base}/{table}/{entity}" + ("?" + "&".join(parts) if parts else "")


def any_of(field: str, values) -> str:
    """`(field eq 'a' or field eq 'b')`. Keys that CBS pads with spaces are matched with startswith by the callers."""
    return "(" + " or ".join(f"{field} eq '{v}'" for v in values) + ")"


def starts_with_any(field: str, prefixes) -> str:
    return "(" + " or ".join(f"startswith({field},'{p}')" for p in prefixes) + ")"


def code(key) -> str | None:
    """A dimension key without its padding (None stays None)."""
    return None if key is None else str(key).strip()


def read(path: str | Path) -> dict:
    with open(path, encoding="utf-8") as f:
        doc = json.load(f)
    if doc.get("odata.nextLink"):
        raise ValueError(f"{path}: the response was cut at 10,000 rows (odata.nextLink); narrow the query")
    return doc


def rows(path: str | Path) -> list[dict]:
    """The `value` rows of a cached OData response."""
    return read(path)["value"]


def number(v, digits: int | None = None):
    """A published number as int when it is whole, else float; None stays None (CBS publishes no value)."""
    if v is None:
        return None
    if digits is not None:
        v = round(float(v), digits)
    return int(v) if float(v).is_integer() else float(v)


def table_info(path: str | Path) -> dict:
    """{title, modified, identifier} from a cached TableInfos response."""
    t = rows(path)[0]
    return {"title": t.get("Title"), "identifier": t.get("Identifier"), "modified": (t.get("Modified") or "")[:10]}


def period_status(path: str | Path, key: str) -> dict:
    """{title, status} of one period in a cached `Perioden` response ("Voorlopig" = provisional, "Definitief" = final)."""
    for p in rows(path):
        if code(p["Key"]) == key:
            return {"title": p.get("Title"), "status": p.get("Status") or None}
    raise KeyError(f"{path}: period {key} not found")
