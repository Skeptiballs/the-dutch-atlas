"""RCE Landschapsatlas, layer Molens: the mills of the Netherlands (mostly windmills) with status and function."""

import json

from ..core.source import Source, SourceInfo

URL = ("https://services.rce.geovoorziening.nl/landschapsatlas/wfs?service=WFS&version=2.0.0&request=GetFeature"
       "&typeNames=landschapsatlas:Molens&outputFormat=application/json")
DATA = "molens.json"


class RceMolens(Source):
    info = SourceInfo(
        id="rce_molens",
        title="Molens (Landschapsatlas), WFS",
        publisher="Rijksdienst voor het Cultureel Erfgoed (RCE), from data of the Vereniging De Hollandsche Molen",
        homepage="https://kennis.cultureelerfgoed.nl/index.php/Dataset/39",
        license="Public domain (data.overheid.nl: publicdomain/mark)",
        description="1,872 mills as points in RD New with name, place, category (windmill, watermill ...), function (polder mill, corn mill, "
        "saw mill ...), type, state (existing) and year of building. Only the existing windmills are used here.",
        used_for=["Resources: historic windmills (per hex)", "Wonders: windmill sites"],
    )

    def fetch(self, force=False):
        self.download(URL, DATA, force=force)

    def process(self):
        with open(self.raw_dir / DATA, encoding="utf-8") as f:
            feats = json.load(f)["features"]
        mills = []
        for ft in feats:
            p, g = ft["properties"], ft["geometry"]
            if not g or g["type"] != "Point":
                continue
            mills.append({"name": p.get("NAAM"), "place": p.get("PLAATS"), "category": p.get("CATEGORIE"), "function": p.get("HFDFUNCTIE") or p.get("FUNCTIE"),
                          "type": p.get("TYPE"), "state": p.get("STAAT"), "built": p.get("BOUWJAAR"), "rmon": p.get("RMONNUMMER"),
                          "x": round(g["coordinates"][0]), "y": round(g["coordinates"][1])})  # RD metres
        mills.sort(key=lambda m: (m["y"], m["x"], m["name"] or ""))
        return {"vintage": "RCE Landschapsatlas Molens (live WFS)", "_files": [DATA], "n_features": len(feats), "mills": mills}
