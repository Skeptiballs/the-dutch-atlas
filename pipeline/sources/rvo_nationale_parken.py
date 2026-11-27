"""RVO / PDOK: boundaries of the national parks of the Netherlands."""

import json

from ..core.source import Source, SourceInfo

URL = ("https://service.pdok.nl/rvo/nationale-parken/wfs/v2_0?service=WFS&version=2.0.0&request=GetFeature"
       "&typeNames=nationaleparken:nationaleparken&outputFormat=application/json&srsName=EPSG:28992")
DATA = "nationaleparken.json"


class RvoNationaleParken(Source):
    info = SourceInfo(
        id="rvo_nationale_parken",
        title="Nationale Parken (nationaleparken:nationaleparken), WFS",
        publisher="Rijksdienst voor Ondernemend Nederland (RVO) via PDOK",
        homepage="https://www.pdok.nl/introductie/-/article/nationale-parken",
        license="CC0 1.0",
        description="The boundaries of the national parks as multipolygons in RD New with name, number, date of designation and area in "
        "hectares. The layer holds 22 parks, including Hollandse Duinen (designated 2026), and Grenspark De Zoom - Kalmthoutse Heide, "
        "whose Dutch part is drawn.",
        used_for=["Wonders: the 22 national parks"],
    )

    def fetch(self, force=False):
        self.download(URL, DATA, force=force)

    def process(self):
        with open(self.raw_dir / DATA, encoding="utf-8") as f:
            feats = json.load(f)["features"]
        parks = []
        for ft in feats:
            p, g = ft["properties"], ft["geometry"]
            polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
            parks.append({"name": p["naam"], "nr": p.get("nr"), "designated": p.get("datum") or None, "hectares": p.get("hectares"),
                          "instrument": p.get("instrument"),
                          "polygons": [[[[round(x), round(y)] for x, y, *_ in ring] for ring in poly] for poly in polys]})  # RD metres
        parks.sort(key=lambda p: p["name"])
        return {"vintage": "RVO Nationale Parken (live WFS)", "_files": [DATA], "parks": parks}
