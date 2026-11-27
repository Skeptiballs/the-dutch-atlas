"""Wikidata (CC0): coordinates of the 14 Dutch research universities, the Delta and Zuiderzee Works and Zaanse Schans.

The items are fixed by QID (listed below, each checked against its English label when the file is processed), so the query asks only for their
labels and coordinates (P625). Nothing is guessed: an item with no coordinate keeps `null`.
"""

import json
from urllib.parse import urlencode

from ..core.source import Source, SourceInfo

ENDPOINT = "https://query.wikidata.org/sparql"
# key -> (QID, expected English label start). The universities are the 14 WO universities of the Netherlands.
ITEMS = {
    "uva": ("Q214341", "University of Amsterdam"), "vu": ("Q1065414", "Vrije Universiteit"), "uu": ("Q221653", "Utrecht University"),
    "leiden": ("Q156598", "Leiden University"), "rug": ("Q850730", "University of Groningen"), "eur": ("Q633529", "Erasmus University"),
    "tud": ("Q752663", "Delft University"), "ru": ("Q632004", "Radboud University"), "um": ("Q1137652", "Maastricht University"),
    "tiu": ("Q595668", "Tilburg University"), "tue": ("Q280824", "Eindhoven University"), "wur": ("Q422208", "Wageningen University"),
    "ut": ("Q1547084", "University of Twente"), "ou": ("Q1407397", "Open University"),
    "afsluitdijk": ("Q240960", "Afsluitdijk"), "oosterschelde": ("Q1893089", "Oosterscheldekering"), "maeslant": ("Q1647536", "Maeslantkering"),
    "haringvliet": ("Q1585379", "Haringvlietdam"), "brouwersdam": ("Q990992", "Brouwersdam"), "hartelkering": ("Q1506197", "Hartelkering"),
    "zaanseschans": ("Q136661", "Zaanse Schans"),
}
QUERY = ("SELECT ?item ?itemLabel ?coord WHERE { VALUES ?item { " + " ".join(f"wd:{q}" for q, _ in ITEMS.values())
         + ' } OPTIONAL { ?item wdt:P625 ?coord . } SERVICE wikibase:label { bd:serviceParam wikibase:language "en,nl". } }')
URL = f"{ENDPOINT}?{urlencode({'query': QUERY, 'format': 'json'})}"
HEADERS = {"Accept": "application/sparql-results+json", "User-Agent": "LageLanden-pipeline/1.0 (open data research project; Wikidata Query Service user-agent policy)"}
DATA = "locations.json"


def parse_point(wkt: str):
    try:
        a, b = wkt[wkt.index("(") + 1:wkt.index(")")].split()
        return float(a), float(b)
    except (ValueError, IndexError):
        return None


class WikidataLocaties(Source):
    info = SourceInfo(
        id="wikidata_locaties",
        title="Wikidata: coordinates of universities, storm-surge barriers and dams, Zaanse Schans (SPARQL)",
        publisher="Wikidata contributors (Wikimedia Foundation)",
        homepage="https://www.wikidata.org/",
        license="CC0 1.0",
        description="For 21 fixed Wikidata items (the 14 WO universities, Afsluitdijk, Oosterscheldekering, Maeslantkering, Haringvlietdam, "
        "Brouwersdam, Hartelkering and Zaanse Schans) the English label and the coordinate (P625). An item with several coordinates "
        "(for example a university with several sites) keeps the first one in sorted order.",
        used_for=["Wonders: research universities, Delta and Zuiderzee Works, Zaanse Schans"],
    )

    def fetch(self, force=False):
        self.download(URL, DATA, force=force, headers=HEADERS)

    def process(self):
        with open(self.raw_dir / DATA, encoding="utf-8") as f:
            rows = json.load(f)["results"]["bindings"]
        found: dict[str, dict] = {}
        for b in rows:
            qid = b["item"]["value"].rsplit("/", 1)[-1]
            x = found.setdefault(qid, {"label": b["itemLabel"]["value"], "coords": set()})
            if "coord" in b and parse_point(b["coord"]["value"]):
                x["coords"].add(parse_point(b["coord"]["value"]))
        out = {}
        for key, (qid, label) in ITEMS.items():
            x = found.get(qid)
            if x is None:
                out[key] = {"qid": qid, "label": None, "lon": None, "lat": None, "label_ok": False}
                continue
            c = sorted(x["coords"])[0] if x["coords"] else None
            out[key] = {"qid": qid, "label": x["label"], "label_ok": x["label"].lower().startswith(label.lower()),
                        "lon": c[0] if c else None, "lat": c[1] if c else None, "n_coords": len(x["coords"])}
        return {"vintage": "Wikidata, query result as retrieved (see the manifest)", "_files": [DATA], "items": out}
