"""Provincie Zuid-Holland: boardings plus alightings at the railway stations of the Netherlands (NS data), 2013-2024."""

import json

from ..core.source import Source, SourceInfo

URL = ("https://geodata.zuid-holland.nl/geoserver/verkeer/wfs?service=WFS&version=2.0.0&request=GetFeature"
       "&typeNames=verkeer:OV_IN_EN_UITSTAPPERS_TREINSTATIONS&outputFormat=application/json&srsName=EPSG:4326")
DATA = "instappers_treinstations.json"


class ZhInstappers(Source):
    info = SourceInfo(
        id="zh_instappers",
        title="In- en uitstappers treinstations t/m 2024 (verkeer:OV_IN_EN_UITSTAPPERS_TREINSTATIONS), WFS",
        publisher="Provincie Zuid-Holland (data from NS)",
        homepage="https://data.overheid.nl/dataset/in--en-uitstappers-treinstations",
        license="CC0 1.0",
        description="275 stations of the whole Netherlands with the average number of passengers boarding plus alighting on a workday, per "
        "year from 2013 to 2024 (earlier years are filled for Zuid-Holland only). Stations of other operators than NS may have no figure.",
        used_for=["Infrastructure: station workday boardings (2024) and the busiest station of each city"],
    )

    def fetch(self, force=False):
        self.download(URL, DATA, force=force)

    def process(self):
        with open(self.raw_dir / DATA, encoding="utf-8") as f:
            feats = json.load(f)["features"]
        rows = []
        for ft in feats:
            p = ft["properties"]
            lon, lat = ft["geometry"]["coordinates"][:2]
            rows.append({"station": p["station"], "type": p.get("type_station"), "boardings_2024": p.get("jaar_2024"),
                         "lon": round(lon, 6), "lat": round(lat, 6)})
        rows.sort(key=lambda r: r["station"])
        return {"vintage": "NS via Provincie Zuid-Holland, average workday 2024", "_files": [DATA], "year": 2024, "stations": rows}
