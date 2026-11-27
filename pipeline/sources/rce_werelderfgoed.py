"""RCE World Heritage: the Dutch UNESCO properties and their buffer zones as polygons."""

import json

from ..core.source import Source, SourceInfo

URL = ("https://services.rce.geovoorziening.nl/rce/wfs?service=WFS&version=2.0.0&request=GetFeature"
       "&typeNames=rce:WorldHeritage&outputFormat=application/json")
DATA = "worldheritage.json"


class RceWerelderfgoed(Source):
    info = SourceInfo(
        id="rce_werelderfgoed",
        title="Werelderfgoed (rce:WorldHeritage), WFS",
        publisher="Rijksdienst voor het Cultureel Erfgoed (RCE)",
        homepage="https://data.overheid.nl/dataset/68361-werelderfgoed",
        license="CC BY 4.0",
        description="The boundaries of the UNESCO World Heritage properties in the European Netherlands and of their buffer zones, in RD New, "
        "following the maps of the nomination dossiers, with the UNESCO reference number, year of inscription and type. Only the "
        "`property` polygons are used for a site's position; buffer zones are left out.",
        used_for=["Wonders: UNESCO World Heritage sites (representative hex and extra hexes)"],
    )

    def fetch(self, force=False):
        self.download(URL, DATA, force=force)

    def process(self):
        with open(self.raw_dir / DATA, encoding="utf-8") as f:
            feats = json.load(f)["features"]
        sites = {}
        for ft in feats:
            p, g = ft["properties"], ft["geometry"]
            if p.get("WAARDE") != "property" or not g:
                continue
            polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
            s = sites.setdefault(p["REF_NR"], {"ref": p["REF_NR"], "name": p["NAAM"], "year": p["JAAR"], "type": p["TYPE"], "url": p["URL"], "polygons": []})
            s["polygons"] += [[[[round(x, 1), round(y, 1)] for x, y, *_ in ring] for ring in poly] for poly in polys]  # RD metres
        out = sorted(sites.values(), key=lambda s: s["ref"])
        return {"vintage": "RCE Werelderfgoed (live WFS)", "_files": [DATA], "sites": out}
