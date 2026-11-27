from collections import defaultdict

from ..core.source import Source, SourceInfo

YEAR = 2026
BASE = "https://api.pdok.nl/cbs/gebiedsindelingen/ogc/v1"
RD = "http://www.opengis.net/def/crs/EPSG/0/28992"


def _url(collection: str) -> str:
    return f"{BASE}/collections/{collection}/items?f=json&limit=1000&jaarcode={YEAR}&crs={RD}"


# (collection, file). The "gegeneraliseerd" (generalised) editions are the most detailed 2026 ones: PDOK publishes
# the ungeneralised "niet_gegeneraliseerd" gemeenten only up to 2025, and at 4.6 km per hex the difference is invisible.
FILES = {
    "provinces": ("provincie_gegeneraliseerd", f"provincie_gegeneraliseerd_{YEAR}.json"),
    "gemeenten": ("gemeente_gegeneraliseerd", f"gemeente_gegeneraliseerd_{YEAR}.json"),
    "labels": ("gemeente_labelpoint", f"gemeente_labelpoint_{YEAR}.json"),
}

# ISO 3166-2:NL abbreviations
PROVINCE_ABBR = {
    "PV20": "GR", "PV21": "FR", "PV22": "DR", "PV23": "OV", "PV24": "FL", "PV25": "GE",
    "PV26": "UT", "PV27": "NH", "PV28": "ZH", "PV29": "ZE", "PV30": "NB", "PV31": "LI",
}


def _rings(geom: dict) -> list[list[tuple[int, int]]]:
    """Rings of a (Multi)Polygon in RD metres, rounded to whole metres and without the closing vertex."""
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    out = []
    for poly in polys:
        for ring in poly:
            r = [(round(x), round(y)) for x, y, *_ in ring]
            if r and r[0] == r[-1]:
                r.pop()
            if len(r) >= 3:
                out.append(r)
    return out


def union_outline(ring_sets: list[list[list[tuple[int, int]]]]) -> list[list[tuple[int, int]]]:
    """The outer boundary of polygons that tile an area: every edge shared by two polygons cancels, what is left
    chains into the coast and the borders of the whole. Relies on neighbours sharing exact vertices, which CBS's
    topologically consistent area divisions do. Rings are for the even-odd fill rule (islands and holes included)."""
    count: dict = defaultdict(int)
    for rings in ring_sets:
        for r in rings:
            for i, a in enumerate(r):
                b = r[(i + 1) % len(r)]
                if a != b:
                    count[(a, b) if a < b else (b, a)] += 1
    adj: dict = defaultdict(list)
    for (a, b), c in count.items():
        if c % 2:
            adj[a].append(b)
            adj[b].append(a)
    used, out = set(), []
    key = lambda a, b: (a, b) if a < b else (b, a)  # noqa: E731
    for start in list(adj):
        for first in adj[start]:
            if key(start, first) in used:
                continue
            used.add(key(start, first))
            ring, cur = [start], first
            while cur != start:
                ring.append(cur)
                nxt = [x for x in adj[cur] if key(cur, x) not in used]
                if not nxt:
                    break
                used.add(key(cur, nxt[0]))
                cur = nxt[0]
            if cur == start and len(ring) >= 3:
                out.append(ring)
    return out


class CbsGebieden(Source):
    info = SourceInfo(
        id="cbs_gebieden",
        title="CBS Gebiedsindelingen 2026 (provinces and gemeenten)",
        publisher="Centraal Bureau voor de Statistiek, via PDOK",
        homepage="https://www.pdok.nl/introductie/-/article/cbs-gebiedsindelingen",
        license="CC BY 4.0",
        description="The 12 provinces and 342 gemeenten as they stand on 1 January 2026, as the generalised (gegeneraliseerd) "
        "polygons in RD New, plus one label point per gemeente. The generalised 2026 edition is the most detailed one PDOK has "
        "for 2026 (the ungeneralised gemeenten stop at 2025). The land outline of the Netherlands is not a separate "
        "layer: it is derived here as the outer boundary of the province polygons.",
        used_for=["Which province and gemeente each hex belongs to", "Land versus sea", "Province borders and the national outline"],
    )

    def fetch(self, force=False):
        for coll, name in FILES.values():
            self.download(_url(coll), name, force=force)

    def _features(self, which):
        import json

        with open(self.raw_dir / FILES[which][1], encoding="utf-8") as f:
            return json.load(f)["features"]

    def process(self):
        provinces = []
        for f in self._features("provinces"):
            p = f["properties"]
            provinces.append({"code": p["statcode"], "abbr": PROVINCE_ABBR[p["statcode"]], "name": p["statnaam"], "rings": _rings(f["geometry"])})
        provinces.sort(key=lambda p: p["code"])
        labels = {f["properties"]["statcode"]: [round(c) for c in f["geometry"]["coordinates"][:2]] for f in self._features("labels")}
        gemeenten = []
        for f in self._features("gemeenten"):
            p = f["properties"]
            gemeenten.append({"code": p["statcode"], "name": p["statnaam"], "label": labels.get(p["statcode"]), "rings": _rings(f["geometry"])})
        gemeenten.sort(key=lambda g: g["code"])
        outline = union_outline([p["rings"] for p in provinces])
        return {
            "vintage": f"CBS gebiedsindelingen {YEAR}, gegeneraliseerd",
            "_files": [name for _, name in FILES.values()],
            "provinces": provinces,
            "gemeenten": gemeenten,
            "outline": outline,
        }
