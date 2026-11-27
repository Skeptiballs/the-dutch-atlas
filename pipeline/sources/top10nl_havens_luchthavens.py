"""Top10NL (Kadaster, via PDOK): harbour areas (`haven`) and airfield areas (`vliegveld, luchthaven`) around the sea ports and national airports.

The OGC API can only be filtered by bounding box, so each port area and airport gets one box (WGS84) and the `functioneel_gebied` polygons
inside it are kept when their type is `haven` or `vliegveld, luchthaven`. The builder picks a position from them (the largest harbour
area of a port, the airfield area of an airport).
"""

import json

from ..core.geo import wgs84_to_rd
from ..core.source import Source, SourceInfo

BASE = "https://api.pdok.nl/kadaster/brt-top10nl/ogc/v1/collections"
COLLECTIONS = ("functioneel_gebied_vlak", "functioneel_gebied_multivlak")
RD = "http://www.opengis.net/def/crs/EPSG/0/28992"
KEEP = ("haven", "vliegveld, luchthaven")
# key -> (what, bbox lon0,lat0,lon1,lat1). The port boxes cover the port area CBS names; the airport boxes the airfield.
AREAS = {
    "port_rotterdam": ("port", "A041797", (3.90, 51.82, 4.65, 51.98)),
    "port_amsterdam": ("port", "A041794", (4.50, 52.35, 5.00, 52.50)),
    "port_zeeland": ("port", "A041798", (3.50, 51.25, 4.05, 51.50)),
    "port_groningen": ("port", "A041795", (6.75, 53.25, 7.15, 53.50)),
    "airport_schiphol": ("airport", "A043590", (4.62, 52.27, 4.85, 52.36)),
    "airport_eindhoven": ("airport", "A043591", (5.35, 51.43, 5.48, 51.50)),
    "airport_rotterdam": ("airport", "A043596", (4.40, 51.93, 4.50, 51.97)),
    "airport_maastricht": ("airport", "A043595", (5.73, 50.89, 5.85, 50.96)),
    "airport_groningen": ("airport", "A043593", (6.55, 53.10, 6.62, 53.15)),
}


def _slim(f: dict) -> dict | None:
    p = f["properties"]
    if p.get("typefunctioneelgebied") not in KEEP:
        return None
    return {"type": "Feature", "properties": {"lokaal_id": p.get("lokaal_id"), "naamnl": p.get("naamnl"), "type": p.get("typefunctioneelgebied")},
            "geometry": f["geometry"]}


def urls_for(bbox) -> list[str]:
    box = ",".join(str(v) for v in bbox)
    return [f"{BASE}/{c}/items?f=json&limit=1000&crs={RD}&bbox={box}" for c in COLLECTIONS]


class Top10nlHavensLuchthavens(Source):
    info = SourceInfo(
        id="top10nl_havens_luchthavens",
        title="Top10NL functioneel gebied: haven and vliegveld/luchthaven (OGC API Features)",
        publisher="Kadaster (Basisregistratie Topografie, Top10NL) via PDOK",
        homepage="https://www.pdok.nl/introductie/-/article/basisregistratie-topografie-brt-topnl",
        license="CC BY 4.0",
        description="Polygons of the functional areas typed `haven` (harbour area, named e.g. Europoort, Maasvlakte) and `vliegveld, luchthaven` "
        "(airfield) in a bounding box around each of the four CBS port areas and five national airports, in RD New. They give a port or "
        "airport a position that comes from an open topographic source.",
        used_for=["Infrastructure: positions of the sea ports and national airports"],
    )

    def fetch(self, force=False):
        for key, (_, _, bbox) in AREAS.items():
            self.download_features(urls_for(bbox), f"{key}.json", keep=_slim, follow_next=True, key="lokaal_id", force=force)

    def process(self):
        areas = {}
        files = []
        for key, (what, code, bbox) in AREAS.items():
            name = f"{key}.json"
            files.append(name)
            with open(self.raw_dir / name, encoding="utf-8") as f:
                feats = json.load(f)["features"]
            out = []
            for ft in feats:
                g = ft["geometry"]
                polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
                out.append({"name": ft["properties"]["naamnl"], "type": ft["properties"]["type"],
                            "polygons": [[[[round(x), round(y)] for x, y, *_ in ring] for ring in poly] for poly in polys]})  # RD metres
            out.sort(key=lambda a: (a["name"] or "", a["type"]))
            areas[key] = {"what": what, "cbs_code": code, "bbox": list(bbox), "areas": out}
        return {"vintage": "Kadaster Top10NL (live OGC API)", "_files": files, "areas": areas}
