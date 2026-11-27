"""ProRail via PDOK: the rail network (one centre line per route section) and the stations."""

import json

from ..core.source import Source, SourceInfo

BASE = "https://service.pdok.nl/prorail/spoorwegen/wfs/v1_0"


def _url(layer: str) -> str:
    return (f"{BASE}?service=WFS&version=2.0.0&request=GetFeature&typeNames=spoorwegen:{layer}&outputFormat=application/json"
            "&srsName=EPSG:4326&count=2000")


TRACE, STATION = "trace.json", "station.json"


class ProrailSpoor(Source):
    info = SourceInfo(
        id="prorail_spoor",
        title="Spoorwegen (ProRail): trace and station, WFS",
        publisher="ProRail via PDOK",
        homepage="https://www.pdok.nl/introductie/-/article/prorail-spoorwegen",
        license="CC0 1.0",
        description="Centre lines of the rail network (one line per route section, with the ProRail route number `geocode`, its name, the "
        "length and the km range) and the stations (name, abbreviation, manager, event-only flag), asked in WGS84. Foreign sections and "
        "stations, yards, depots, sidings and heritage lines are in the layers and are left out by the builder.",
        used_for=["Infrastructure: rail lines (main, regional, freight) and stations"],
    )

    def fetch(self, force=False):
        self.download(_url("trace"), TRACE, force=force)
        self.download(_url("station"), STATION, force=force)

    def process(self):
        with open(self.raw_dir / TRACE, encoding="utf-8") as f:
            traces = json.load(f)["features"]
        with open(self.raw_dir / STATION, encoding="utf-8") as f:
            stations = json.load(f)["features"]
        lines = []
        for ft in traces:
            p, g = ft["properties"], ft["geometry"]
            parts = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
            for part in parts:
                lines.append({"geocode": p["geocodeNr"], "sub": p.get("geosubcode"), "name": p.get("geocodeNaam"), "length_m": p.get("lengte"),
                              "pts": [[round(x, 6), round(y, 6)] for x, y, *_ in part]})
        st = []
        for ft in stations:
            p = ft["properties"]
            lon, lat = ft["geometry"]["coordinates"][:2]
            st.append({"name": p["naam"], "abbr": p.get("afkorting"), "manager": p.get("beheerder"), "event": p.get("evenement"),
                       "lon": round(lon, 6), "lat": round(lat, 6)})
        lines.sort(key=lambda r: (r["geocode"], r["sub"] or "", r["pts"][0]))
        st.sort(key=lambda r: r["name"])
        return {"vintage": "ProRail spoorwegen WFS (live)", "_files": [TRACE, STATION], "lines": lines, "stations": st}
