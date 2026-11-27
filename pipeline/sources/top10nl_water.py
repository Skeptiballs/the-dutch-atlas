from ..core.source import Source, SourceInfo

BASE = "https://api.pdok.nl/kadaster/brt-top10nl/ogc/v1/collections/waterdeel_vlak/items"
RD = "http://www.opengis.net/def/crs/EPSG/0/28992"
PROBE = 0.0004  # half-width of a probe box in degrees (about 40 m): it only returns what lies under that point

# Top10NL can only be filtered by location, and the water layer holds several hundred thousand polygons, mostly
# ditches. So the big waters are found by probing: one tiny bbox query per lattice point over the windows where
# the large waters are, which returns only the polygons under that point. (lon0, lon1, dlon, lat0, lat1, dlat)
WINDOWS = [
    (3.40, 4.75, 0.05, 51.30, 51.95, 0.035),   # Zeeland and the Rhine-Meuse delta
    (4.75, 5.00, 0.05, 51.65, 51.85, 0.035),   # Biesbosch
    (4.70, 6.45, 0.06, 52.10, 53.45, 0.045),   # Randmeren, IJsselmeer, Markermeer, Friese meren, Wadden Sea (west)
    (6.45, 7.30, 0.06, 53.10, 53.60, 0.040),   # Wadden Sea (east), Eems, Dollard
    (5.70, 6.00, 0.05, 51.00, 51.35, 0.040),   # Maasplassen
]
# The North Sea polygons are huge and a few points hit them all (more probes would only re-download them).
SEEDS = [(4.0, 52.5), (3.5, 52.0), (3.5, 51.65), (3.5, 51.41), (5.9, 53.5), (3.74, 51.74), (4.76, 53.45), (5.18, 53.405),
         (6.5, 53.7), (7.2, 53.65), (5.0, 53.7), (3.0, 52.2), (3.0, 51.2), (2.9, 53.2)]

# kind per polygon: sea (the North Sea), estuary (tidal water: Wadden Sea, Delta estuaries), lake (everything else).
ESTUARY_SEA = {"Waddenzee", "Dollard", "Eems", "Oosterschelde", "Westerschelde", "Schelde", "Zoommeer", "Eendracht"}
ESTUARY_RIVER = {"Haringvliet", "Hollandsch Diep", "Volkerak", "Krammer", "Zoommeer", "Keeten", "Mastgat", "Vuile Gat"}
MIN_BBOX_KM2 = 1.5  # at fetch time: skip anything whose bounding box is smaller (cheap test; real areas come in process)
MIN_AREA_KM2 = 1.0  # at process time: the real polygon area a water must have to count as a large water


def _url(lon: float, lat: float) -> str:
    e = PROBE
    return f"{BASE}?f=json&limit=100&crs={RD}&bbox={lon - e:.4f},{lat - e:.4f},{lon + e:.4f},{lat + e:.4f}"


def probe_points() -> list[tuple[float, float]]:
    pts = list(SEEDS)  # windows overlap a little: every point is probed once
    for lon0, lon1, dlon, lat0, lat1, dlat in WINDOWS:
        i = 0
        while lon0 + i * dlon <= lon1 + 1e-9:
            j = 0
            while lat0 + j * dlat <= lat1 + 1e-9:
                pts.append((round(lon0 + i * dlon, 4), round(lat0 + j * dlat, 4)))
                j += 1
            i += 1
    return list(dict.fromkeys(pts))


def _bbox_km2(geom: dict) -> float:
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    xs = [x for p in polys for x, _ in p[0]]
    ys = [y for p in polys for _, y in p[0]]
    return (max(xs) - min(xs)) * (max(ys) - min(ys)) / 1e6


def _wanted(p: dict) -> bool:
    t, name = p.get("typewater") or "", p.get("naamnl")
    return t == "zee" or t.startswith("droogvallend") or t == "meer, plas" or (t == "waterloop" and name in ESTUARY_RIVER)


def _slim(f: dict) -> dict | None:
    p = f["properties"]
    if not _wanted(p) or _bbox_km2(f["geometry"]) < MIN_BBOX_KM2:
        return None
    return {"type": "Feature", "properties": {k: p.get(k) for k in ("lokaal_id", "naamnl", "typewater", "getijdeinvloed")},
            "geometry": f["geometry"]}


def classify(name: str | None, typewater: str) -> str:
    """'sea', 'estuary' (tidal water) or 'lake' for a Top10NL water polygon."""
    if name == "Noordzee":
        return "sea"
    if typewater == "waterloop":
        return "estuary" if name in ESTUARY_RIVER else "lake"
    if typewater == "meer, plas":
        return "estuary" if name in ESTUARY_SEA else "lake"
    return "estuary" if name in ESTUARY_SEA else "sea"  # zee / droogvallend


def ring_area(ring) -> float:
    return sum(ring[i][0] * ring[(i + 1) % len(ring)][1] - ring[(i + 1) % len(ring)][0] * ring[i][1] for i in range(len(ring))) / 2


class Top10NLWater(Source):
    info = SourceInfo(
        id="top10nl_water",
        title="Top10NL waterdeel (large waters)",
        publisher="Kadaster (BRT), via PDOK OGC API Features",
        homepage="https://www.pdok.nl/ogc-apis/-/article/basisregistratie-topografie-brt-topnl",
        license="CC BY 4.0",
        description="Water polygons of the 1:10,000 topographic map: the North Sea, Wadden Sea, Eems, Dollard, the Zeeland "
        "and Rhine-Meuse estuaries, IJsselmeer, Markermeer, the Randmeren, Friese meren, Lauwersmeer and other waters "
        f"above {MIN_AREA_KM2:g} km². The service cannot filter on size or name, so the polygons are found by probing a "
        "lattice of points over the regions that hold them; ditches, canals and rivers (drawn as lines from the NWB) are "
        "not part of this selection. Tidal flats that fall dry are kept as part of the tidal waters.",
        used_for=["Which hexes are open water, lake or tidal water", "Water shapes for the atlas renderer"],
    )

    FILE = "waterdeel_vlak_large.json"

    def fetch(self, force=False):
        urls = [_url(lon, lat) for lon, lat in probe_points()]
        self.download_features(
            urls, self.FILE, keep=_slim, key="lokaal_id", workers=8, force=force,
            note=f"{len(urls)} point probes merged; polygons with a bounding box of at least {MIN_BBOX_KM2:g} km2 only",
        )

    def process(self):
        import json

        with open(self.raw_dir / self.FILE, encoding="utf-8") as f:
            feats = json.load(f)["features"]
        waters = []
        for f in feats:
            p, g = f["properties"], f["geometry"]
            polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
            for k, poly in enumerate(polys):
                rings = [[(round(x), round(y)) for x, y, *_ in r[:-1]] for r in poly]
                area = (abs(ring_area(rings[0])) - sum(abs(ring_area(h)) for h in rings[1:])) / 1e6
                if area < MIN_AREA_KM2:
                    continue
                waters.append({
                    "id": f"{p['lokaal_id']}/{k}", "name": p["naamnl"], "type": p["typewater"],
                    "kind": classify(p["naamnl"], p["typewater"]), "dry": 1 if (p["typewater"] or "").startswith("droogvallend") else 0,
                    "area_km2": round(area, 1), "rings": rings,
                })
        waters.sort(key=lambda w: -w["area_km2"])
        return {"vintage": "Top10NL (PDOK live service)", "_files": [self.FILE], "waters": waters}
