"""Top10NL places (Kadaster, via PDOK): the built-up area (woonkern) of the main town of each of the 40 largest gemeenten.

Used to put a city banner on the town centre. The PDOK OGC API has no point layer with data (`plaats_punt` is empty), only
the place polygons `plaats_vlak` and `plaats_multivlak`, and it can only be filtered by bounding box. So the polygons are
asked for per gemeente (the bounding box of its CBS outline, paged), and only the ones of type `woonkern` are kept. The 40
gemeenten come from the processed `cbs_kerncijfers` (largest by population on 1 January 2026) and their outlines from
`cbs_gebieden`, which are therefore fetched and processed first (`fetch_needs`).
"""

import json

from ..core.geo import multipolygon_centroid
from ..core.source import Source, SourceInfo
from ..core.store import load_interim
from .cbs_kerncijfers import largest

BASE = "https://api.pdok.nl/kadaster/brt-top10nl/ogc/v1/collections"
COLLECTIONS = ("plaats_vlak", "plaats_multivlak")
RD = "http://www.opengis.net/def/crs/EPSG/0/28992"
KEEP = ("woonkern",)  # typegebied: the built-up core of a town. Not stadsdeel, wijk, buurt, buurtschap, gehucht
PAD_M = 200  # the bounding box of a gemeente, grown by this much
N_CITIES = 40
FILE = "woonkernen_top40.json"


def _slim(f: dict) -> dict | None:
    p = f["properties"]
    if p.get("typegebied") not in KEEP:
        return None
    keep = ("lokaal_id", "naamnl", "naamofficieel", "naamfries", "aantalinwoners", "typegebied", "isbagwoonplaats", "bebouwdekom")
    return {"type": "Feature", "properties": {k: p.get(k) for k in keep}, "geometry": f["geometry"]}


def urls_for(gemeenten: list[dict]) -> list[str]:
    """One paged query per collection per gemeente (its CBS bounding box)."""
    urls = []
    for g in gemeenten:
        xs = [x for ring in g["rings"] for x, _ in ring]
        ys = [y for ring in g["rings"] for _, y in ring]
        bbox = f"{min(xs) - PAD_M},{min(ys) - PAD_M},{max(xs) + PAD_M},{max(ys) + PAD_M}"
        for coll in COLLECTIONS:
            urls.append(f"{BASE}/{coll}/items?f=json&limit=1000&crs={RD}&bbox-crs={RD}&bbox={bbox}")
    return urls


def _polygons(geom: dict) -> list[list[list[tuple[int, int]]]]:
    """[polygon -> [outer ring, holes...]] in whole RD metres, closing vertex dropped."""
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    out = []
    for poly in polys:
        rings = []
        for ring in poly:
            r = [(round(x), round(y)) for x, y, *_ in ring]
            if len(r) > 1 and r[0] == r[-1]:
                r.pop()
            if len(r) >= 3:
                rings.append(r)
        if rings:
            out.append(rings)
    return out


class Top10NLPlaatsen(Source):
    info = SourceInfo(
        id="top10nl_plaatsen",
        title="Top10NL places: built-up cores (woonkernen) of the largest gemeenten",
        publisher="Kadaster (BRT Top10NL), via PDOK",
        homepage="https://www.pdok.nl/ogc-apis/-/article/basisregistratie-topografie-brt-topnl",
        license="CC BY 4.0",
        description="The Top10NL place polygons (plaats_vlak, plaats_multivlak) of type woonkern (the built-up core of a town, with its "
        "name and its number of inhabitants as counted by CBS), found inside the bounding box of each of the 40 largest gemeenten. The "
        "service has no point layer with data and can only be filtered by bounding box, so the polygons are fetched per gemeente and "
        "merged. The centre of a town is taken as the centroid (RD metres) of its woonkern polygon.",
        used_for=["Where each city banner sits (the main town of the gemeente), as an alternative to OpenStreetMap landmarks"],
    )
    fetch_needs = ("cbs_kerncijfers", "cbs_gebieden")

    def fetch(self, force=False):
        kern = load_interim("cbs_kerncijfers")
        gem = {g["code"]: g for g in load_interim("cbs_gebieden")["gemeenten"]}
        top = largest(kern["regions"], gem, n=N_CITIES)
        urls = urls_for([gem[c] for c in top])
        self.download_features(
            urls, FILE, keep=_slim, follow_next=True, key="lokaal_id", workers=4, force=force, timeout=300,
            note=f"{len(urls)} bounding-box queries (the {N_CITIES} largest gemeenten x {len(COLLECTIONS)} layers), paged; "
            f"polygons of type {', '.join(KEEP)} only",
        )

    def process(self):
        with open(self.raw_dir / FILE, encoding="utf-8") as f:
            feats = json.load(f)["features"]
        places = []
        for f in feats:
            p = f["properties"]
            c = multipolygon_centroid(_polygons(f["geometry"]))
            if c is not None:
                places.append({
                    "id": p["lokaal_id"], "name": p.get("naamnl"), "official": p.get("naamofficieel"), "inhabitants": p.get("aantalinwoners"),
                    "type": p["typegebied"], "centroid": [round(c[0]), round(c[1])], "area_km2": round(c[2] / 1e6, 2),
                })
        return {"vintage": "Top10NL (PDOK live service)", "_files": [FILE], "places": places}
