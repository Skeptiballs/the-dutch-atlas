"""Wikidata (CC0): power stations in the Netherlands with capacity, coordinates, type and closure dates.

There is no official Dutch register of power plants. Wikidata is the open substitute; its records are incomplete (some plants have no
capacity, no fuel or no coordinates), and an item without a value keeps `null`: nothing is estimated.
"""

import json
from urllib.parse import urlencode

from ..core.source import Source, SourceInfo

ENDPOINT = "https://query.wikidata.org/sparql"
QUERY = """SELECT ?item ?itemLabel ?cap ?coord ?diss ?closed ?retired ?instLabel ?poweredLabel WHERE {
  ?item wdt:P31/wdt:P279* wd:Q159719 .
  ?item wdt:P17 wd:Q55 .
  OPTIONAL { ?item wdt:P625 ?coord . }
  OPTIONAL { ?item wdt:P2109 ?cap . }
  OPTIONAL { ?item wdt:P576 ?diss . }
  OPTIONAL { ?item wdt:P3999 ?closed . }
  OPTIONAL { ?item wdt:P730 ?retired . }
  OPTIONAL { ?item wdt:P31 ?inst . }
  OPTIONAL { ?item wdt:P516 ?powered . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,nl". }
}"""
URL = f"{ENDPOINT}?{urlencode({'query': QUERY, 'format': 'json'})}"
HEADERS = {"Accept": "application/sparql-results+json", "User-Agent": "LageLanden-pipeline/1.0 (open data research project; Wikidata Query Service user-agent policy)"}
DATA = "power_stations_nl.json"
EXCLUDE = ("wind", "solar", "photovoltaic", "battery", "energy storage", "hydro")  # classes that are not thermal or nuclear plants


def parse_point(wkt: str) -> tuple[float, float] | None:
    """'Point(5.1 52.1)' -> (lon, lat)."""
    try:
        a, b = wkt[wkt.index("(") + 1:wkt.index(")")].split()
        return float(a), float(b)
    except (ValueError, IndexError):
        return None


def group_rows(rows: list[dict]) -> list[dict]:
    """SPARQL result rows -> one record per Wikidata item (QID), merging the repeated rows of its optional values."""
    by: dict[str, dict] = {}
    for b in rows:
        qid = b["item"]["value"].rsplit("/", 1)[-1]
        x = by.setdefault(qid, {"qid": qid, "name": b["itemLabel"]["value"], "capacities": set(), "classes": set(), "powered_by": set(),
                                "dissolved": set(), "closed": set(), "retired": set(), "coords": set()})
        if "cap" in b:
            x["capacities"].add(float(b["cap"]["value"]))
        if "coord" in b and parse_point(b["coord"]["value"]):
            x["coords"].add(parse_point(b["coord"]["value"]))
        if "instLabel" in b:
            x["classes"].add(b["instLabel"]["value"].lower())
        if "poweredLabel" in b:
            x["powered_by"].add(b["poweredLabel"]["value"].lower())
        for key, field in (("dissolved", "diss"), ("closed", "closed"), ("retired", "retired")):
            if field in b:
                x[key].add(b[field]["value"][:10])
    out = []
    for x in by.values():
        out.append({"qid": x["qid"], "name": x["name"], "capacities": sorted(x["capacities"]), "classes": sorted(x["classes"]),
                    "powered_by": sorted(x["powered_by"]), "dissolved": sorted(x["dissolved"]), "closed": sorted(x["closed"]),
                    "retired": sorted(x["retired"]), "coords": [list(c) for c in sorted(x["coords"])]})
    return sorted(out, key=lambda r: r["qid"])


class WikidataCentrales(Source):
    info = SourceInfo(
        id="wikidata_centrales",
        title="Wikidata: power stations in the Netherlands (SPARQL)",
        publisher="Wikidata contributors (Wikimedia Foundation)",
        homepage="https://www.wikidata.org/",
        license="CC0 1.0",
        description="Wikidata items that are a power station (or a subclass) in the Netherlands, with installed capacity (P2109), coordinates "
        "(P625), the classes they belong to (P31, which tell coal, gas or nuclear), dissolution, closure and retirement dates (P576, P3999, "
        "P730). Wind farms, solar parks, batteries and hydro are left out by class. It is a community register, not an official one.",
        used_for=["Resources: major power plants (500 MW or more, and Borssele)"],
    )

    def fetch(self, force=False):
        self.download(URL, DATA, force=force, headers=HEADERS)

    def process(self):
        with open(self.raw_dir / DATA, encoding="utf-8") as f:
            rows = json.load(f)["results"]["bindings"]
        items = [r for r in group_rows(rows) if not any(e in " ".join(r["classes"]) for e in EXCLUDE)]
        return {"vintage": "Wikidata, query result as retrieved (see the manifest)", "_files": [DATA], "n_rows": len(rows), "items": items}
