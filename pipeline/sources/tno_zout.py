"""TNO / Geologische Dienst Nederland: salt production wells and caverns under INSPIRE (Mineral Resources)."""

import json

from ..core.source import Source, SourceInfo

URL = ("https://www.gdngeoservices.nl/inspire/geoserver/ows?service=WFS&version=2.0.0&request=GetFeature"
       "&typeNames=mr-core:MiningFeatureOccurrence&outputFormat=application/json&count=1000")
DATA = "miningfeatureoccurrence.json"


def _title(o):
    return (o or {}).get("@title") or ((o or {}).get("@href") or "").rsplit("/", 1)[-1] or None


def parse_well(ft: dict) -> dict | None:
    """One INSPIRE MiningFeatureOccurrence (a salt well) -> a flat record; None if it has no point."""
    g = ft.get("geometry") or {}
    if g.get("type") != "Point":
        return None
    mine = ((ft.get("properties") or {}).get("specification") or {}).get("Mine") or {}
    mp = mine.get("properties") or {}
    deposits, kg = [], 0.0
    for act in mp.get("relatedActivity") or []:
        occ = (((act.get("deposit") or {}).get("MineralOccurrence")) or {}).get("properties") or {}
        if occ.get("name"):
            deposits.append(occ["name"])
        v = (act.get("oreProcessed") or {}).get("value")
        if isinstance(v, (int, float)):
            kg += v
    name = (mp.get("mineName") or {}).get("mineName")
    return {"name": name, "status": _title(mp.get("status")), "field": sorted(set(deposits))[0] if deposits else None,
            "cumulative_kg": kg if kg else None, "lon": g["coordinates"][0], "lat": g["coordinates"][1]}


class TnoZout(Source):
    info = SourceInfo(
        id="tno_zout",
        title="Zoutvelden en zoutproductieputten onder INSPIRE (Mineral Resources, MiningFeatureOccurrence), WFS",
        publisher="TNO, Geologische Dienst Nederland",
        homepage="https://data.overheid.nl/dataset/13112-zoutvelden-en-zoutproductieputten-onder-inspire",
        license="CC0 1.0",
        description="The 331 salt production wells and caverns of the Netherlands as points, with the salt field (mineral occurrence) each "
        "belongs to, its status (active or closed) and the cumulative salt production of the well in kilograms (a cavern's shape changes, "
        "so each is a point).",
        used_for=["Resources: salt (fields with active wells, cumulative production)"],
    )

    def fetch(self, force=False):
        self.download(URL, DATA, force=force)

    def process(self):
        with open(self.raw_dir / DATA, encoding="utf-8") as f:
            feats = json.load(f)["features"]
        wells = [w for w in (parse_well(ft) for ft in feats) if w]
        wells.sort(key=lambda w: (w["field"] or "", w["name"] or ""))
        return {"vintage": "TNO INSPIRE salt wells (live WFS, cumulative production to the latest report)", "_files": [DATA],
                "n_features": len(feats), "wells": wells}
