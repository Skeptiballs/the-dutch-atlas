"""Rijkswaterstaat Windenergiegebieden: permitted offshore wind parks (outlines) and their turbines and platforms."""

import json

from ..core.source import Source, SourceInfo

BASE = "https://geo.rijkswaterstaat.nl/services/ogc/gdr/windenergiegebieden/ows"


def _url(layer: str) -> str:
    return (f"{BASE}?service=WFS&version=2.0.0&request=GetFeature&typeNames=windenergiegebieden:{layer}"
            "&outputFormat=application/json&srsName=EPSG:4326")


PARKS, TURBINES = "vergunde_windparken.json", "windparken_turbines.json"


class RwsWindparken(Source):
    info = SourceInfo(
        id="rws_windparken",
        title="Windenergiegebieden Noordzee: vergunde windparken and windparken_turbines (WFS)",
        publisher="Rijkswaterstaat",
        homepage="https://data.overheid.nl/dataset/29547-windparken-noordzee--nederlands-continentaal-plat-",
        license="CC0 1.0",
        description="Rijkswaterstaat's open WFS of the North Sea wind farms: 24 outline polygons of permitted wind farms (name, status, owner, "
        "area; no capacity) and about 745 points (turbines, offshore substations and platforms, with the status of each). The WFS is "
        "asked directly in WGS84. The status values are the published ones: In gebruik, In ontwikkeling, In ontwerp.",
        used_for=["Resources: offshore wind parks (outline, status, turbine count, turbine positions)"],
    )

    def fetch(self, force=False):
        self.download(_url("vergunde_windparken"), PARKS, force=force)
        self.download(_url("windparken_turbines"), TURBINES, force=force)

    def process(self):
        def load(name):
            with open(self.raw_dir / name, encoding="utf-8") as f:
                return json.load(f)["features"]

        parks = []
        for ft in load(PARKS):
            p, g = ft["properties"], ft["geometry"]
            polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
            parks.append({
                "name": (p.get("naam") or "").strip(), "status": (p.get("status") or "").strip(),
                "owner": (p.get("eigenaar") or "").strip() or None, "km2": p.get("km2"),
                "polygons": [[[[round(x, 5), round(y, 5)] for x, y in ring] for ring in poly] for poly in polys],
            })
        points = []
        for ft in load(TURBINES):
            p, (lon, lat) = ft["properties"], ft["geometry"]["coordinates"][:2]
            points.append({"name": (p.get("naam") or "").strip(), "status": (p.get("status") or "").strip(),
                           "kind": (p.get("opmerking") or "").strip(), "nr": p.get("turbine_nr"),
                           "lon": round(lon, 5), "lat": round(lat, 5)})
        parks.sort(key=lambda p: (p["name"], -(p["km2"] or 0)))
        points.sort(key=lambda p: (p["name"], str(p["nr"]), p["lon"], p["lat"]))
        return {"vintage": "Rijkswaterstaat Windenergiegebieden WFS (live, retrieved 2026)", "_files": [PARKS, TURBINES],
                "parks": parks, "points": points}
