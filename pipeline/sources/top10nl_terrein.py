"""Top10NL terrein (land use), probed only where it is needed: at the NBBG lattice points of "open droog natuurlijk terrein".

NBBG lumps heath, drift sand, dunes and beach together; Top10NL knows `duin`, `zand` and `heide`. The service can only be
filtered by bounding box, so one tiny box is asked per such point (like top10nl_water). The points come from the processed
`nbbg` source, so that source is fetched and processed first (`fetch_needs`).
"""

from ..core.geo import rd_to_wgs84
from ..core.source import Source, SourceInfo
from ..core.store import load_interim
from . import nbbg

BASE = "https://api.pdok.nl/kadaster/brt-top10nl/ogc/v1/collections/terrein_vlak/items"
RD = "http://www.opengis.net/def/crs/EPSG/0/28992"
PROBE = 0.0004  # half-width of a probe box in degrees (about 30-45 m)
KEEP = ("duin", "zand", "heide")  # typelandgebruik values that decide dunes versus heath


def _url(lon: float, lat: float) -> str:
    e = PROBE
    return f"{BASE}?f=json&limit=100&crs={RD}&bbox={lon - e:.5f},{lat - e:.5f},{lon + e:.5f},{lat + e:.5f}"


def _slim(f: dict) -> dict | None:
    p = f["properties"]
    if p.get("typelandgebruik") not in KEEP:
        return None
    return {"type": "Feature", "properties": {"lokaal_id": p["lokaal_id"], "typelandgebruik": p["typelandgebruik"]}, "geometry": f["geometry"]}


def probe_points(codes: list[list[int]]) -> list[tuple[float, float]]:
    """(lon, lat) of every lattice cell centre whose NBBG category is 61 (open dry natural terrain)."""
    pts = []
    for r, row in enumerate(codes):
        for c, v in enumerate(row):
            if v == nbbg.OPEN_DRY:
                lon, lat = rd_to_wgs84(nbbg.X0 + (c + 0.5) * nbbg.STEP_M, nbbg.Y_TOP - (r + 0.5) * nbbg.STEP_M)
                pts.append((round(lon, 5), round(lat, 5)))
    return pts


class Top10NLTerrein(Source):
    info = SourceInfo(
        id="top10nl_terrein",
        title="Top10NL terrein: dunes, sand and heath",
        publisher="Kadaster (BRT), via PDOK OGC API Features",
        homepage="https://www.pdok.nl/ogc-apis/-/article/basisregistratie-topografie-brt-topnl",
        license="CC BY 4.0",
        description="Land-use polygons of the 1:10,000 topographic map, of the types duin (dune), zand (sand: beach, drift sand) and "
        "heide (heath) only. They tell dunes from heath inside the NBBG category 'open droog natuurlijk terrein'. The service can only "
        "be filtered by location, so a tiny box is asked for each of the NBBG lattice points of that category, and the polygons "
        "found are merged.",
        used_for=["Dunes versus heath in the land cover of a hex"],
    )
    fetch_needs = ("nbbg",)
    FILE = "terrein_vlak_dune_heath.json"

    def fetch(self, force=False):
        pts = probe_points(load_interim("nbbg")["codes"])
        urls = [_url(lon, lat) for lon, lat in pts]
        self.download_features(
            urls, self.FILE, keep=_slim, key="lokaal_id", workers=8, force=force,
            note=f"{len(urls)} point probes merged; polygons of the types {', '.join(KEEP)} only",
        )

    def process(self):
        import json

        with open(self.raw_dir / self.FILE, encoding="utf-8") as f:
            feats = json.load(f)["features"]
        out = []
        for f in feats:
            g = f["geometry"]
            polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
            rings = []
            for poly in polys:
                for ring in poly:
                    r = [(round(x), round(y)) for x, y, *_ in ring]
                    if len(r) > 1 and r[0] == r[-1]:
                        r.pop()
                    if len(r) >= 3:
                        rings.append(r)
            if rings:
                out.append({"id": f["properties"]["lokaal_id"], "type": f["properties"]["typelandgebruik"], "rings": rings})
        return {"vintage": "Top10NL (PDOK live service)", "_files": [self.FILE], "terrain": out}
