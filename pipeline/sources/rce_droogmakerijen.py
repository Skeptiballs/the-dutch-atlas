from ..core.source import Source, SourceInfo

WFS = ("https://services.rce.geovoorziening.nl/landschapsatlas/wfs?service=WFS&version=2.0.0&request=GetFeature"
       "&typeNames=landschapsatlas:droogmakerijen&outputFormat=application/json")
FILE = "droogmakerijen.json"


class RceDroogmakerijen(Source):
    info = SourceInfo(
        id="rce_droogmakerijen",
        title="Droogmakerijen (reclaimed polders), Landschapsatlas",
        publisher="Rijksdienst voor het Cultureel Erfgoed (RCE)",
        homepage="https://kennis.cultureelerfgoed.nl/index.php/Dataset/49",
        license="Open data, no restrictions on use (RCE Kennisbank: 'Beperkingen in gebruik: Geen')",
        description="The national mapping of droogmakerijen: former lakes and bays that were pumped dry, as 245 polygons in RD "
        "New in the sense of the NAi Polderatlas, by period of reclamation (up to 1550, 1550-1830, 1830-1918, since 1918) with the "
        "year and the polder level. It holds Haarlemmermeer, Beemster, Schermer, Purmer, Wieringermeer, the Noordoostpolder and "
        "Oostelijk and Zuidelijk Flevoland. Its source is Geuze and Feddes, Polders! Gedicht Nederland (2005).",
        used_for=["The `reclaimed` flag of a hex: land won from water, drawn with a ruled parcel grid"],
    )

    def fetch(self, force=False):
        self.download(WFS, FILE, force=force)

    def process(self):
        import json

        with open(self.raw_dir / FILE, encoding="utf-8") as f:
            feats = json.load(f)["features"]
        polders = []
        for ft in feats:
            p, g = ft["properties"], ft["geometry"]
            polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
            rings = []
            for poly in polys:
                for ring in poly:
                    r = [(round(x), round(y)) for x, y, *_ in ring]
                    if len(r) > 1 and r[0] == r[-1]:
                        r.pop()
                    if len(r) >= 3:
                        rings.append(r)
            polders.append({"id": p["id"], "name": p["poldernaam"], "period": p["periode"], "year": p["datum_droo"], "rings": rings})
        polders.sort(key=lambda p: p["id"])
        return {"vintage": "RCE Landschapsatlas droogmakerijen (live WFS)", "_files": [FILE], "polders": polders}
