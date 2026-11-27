from urllib.parse import quote

from ..core.source import Source, SourceInfo

WFS = "https://service.pdok.nl/rws/nwbvaarwegen/wfs/v1_0"
PAGE = 1000
# vaktype D = the fairway's centre line ("doorgaande vaarweg"); the other types are connecting stretches in basins and harbours.
FILTER = "<Filter><PropertyIsEqualTo><PropertyName>vaktype</PropertyName><Literal>D</Literal></PropertyIsEqualTo></Filter>"
MATCHED = 3837  # number of D stretches when this was written; the last page is simply shorter


def _url(start: int) -> str:
    return (f"{WFS}?service=WFS&version=2.0.0&request=GetFeature&typeNames=nwbvaarwegen:vaarwegvakken"
            f"&outputFormat=application/json&sortBy=objectid&count={PAGE}&startIndex={start}&filter={quote(FILTER)}")


def _slim(f: dict) -> dict:
    p = f["properties"]
    return {"type": "Feature", "properties": {k: p.get(k) for k in ("objectid", "vaktype", "vwgNaam", "vrtNaam")}, "geometry": f["geometry"]}


class NwbVaarwegen(Source):
    info = SourceInfo(
        id="nwb_vaarwegen",
        title="Nationaal Wegenbestand Vaarwegen (fairway centre lines)",
        publisher="Rijkswaterstaat, via PDOK WFS",
        homepage="https://www.pdok.nl/ogc-apis/-/article/nationaal-wegenbestand-nwb-vaarwegen",
        license="CC0 1.0",
        description="The centre lines of the Dutch fairways (rivers, canals, lakes and estuaries), cut into stretches, each with "
        "the name of its fairway. The pipeline strings the stretches of the main rivers and canals into continuous lines "
        "from upstream to downstream. The service answers in RD New, like the area divisions.",
        used_for=["Rivers and canals drawn on the map"],
    )

    FILE = "vaarwegvakken_D.json"

    def fetch(self, force=False):
        urls = [_url(s) for s in range(0, MATCHED + PAGE, PAGE)]
        self.download_features(urls, self.FILE, keep=_slim, key="objectid", force=force,
                               note=f"{len(urls)} pages of {PAGE} stretches (vaktype D), merged")

    def process(self):
        import json

        with open(self.raw_dir / self.FILE, encoding="utf-8") as f:
            feats = json.load(f)["features"]
        stretches = []
        for f in feats:
            p, g = f["properties"], f["geometry"]
            lines = g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]
            rd = [[(round(x), round(y)) for x, y, *_ in ln] for ln in lines]
            stretches.append({"id": p["objectid"], "name": p["vwgNaam"], "route": p["vrtNaam"], "lines": rd})
        return {"vintage": "NWB Vaarwegen (PDOK live service)", "_files": [self.FILE], "stretches": stretches}
