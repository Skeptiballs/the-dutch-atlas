"""RIVM Windturbines: every wind turbine in the Netherlands (and some in neighbouring countries) with power in kW."""

import json

from ..core.source import Source, SourceInfo

URL = ("https://data.rivm.nl/geo/alo/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=alo:rivm_windturbines_vermogen_actueel"
       "&outputFormat=application/json&srsName=EPSG:4326")
DATA = "windturbines_vermogen_actueel.json"


class RivmWindturbines(Source):
    info = SourceInfo(
        id="rivm_windturbines",
        title="Windturbines - vermogen (layer rivm_windturbines_vermogen_actueel, WFS)",
        publisher="Rijksinstituut voor Volksgezondheid en Milieu (RIVM), Atlas Leefomgeving",
        homepage="https://data.overheid.nl/dataset/54341-windturbines---vermogen",
        license="Public domain (data.overheid.nl: publicdomain/mark)",
        description="Every wind turbine of the Netherlands and the border region as a point with its rated power in kW, rotor diameter, hub "
        "height, location type (land, inland water, sea) and country. Offshore turbines and turbines in Belgium and Germany are in the file "
        "and are skipped here: this source keeps the Dutch turbines on land and on inland water.",
        used_for=["Resources: onshore wind per hex"],
    )

    def fetch(self, force=False):
        self.download(URL, DATA, force=force)

    def process(self):
        with open(self.raw_dir / DATA, encoding="utf-8") as f:
            feats = json.load(f)["features"]
        turbines, other, dates = [], 0, set()
        for ft in feats:
            p = ft["properties"]
            lon, lat = ft["geometry"]["coordinates"][:2]
            if p.get("land") != "Nederland" or p.get("ondergrond") not in ("land", "binnenwater"):
                other += 1
                continue
            turbines.append([round(lon, 5), round(lat, 5), p.get("kw"), p.get("ondergrond")])
            if p.get("datum"):
                dates.add(p["datum"][:10])
        turbines.sort(key=lambda t: (t[1], t[0]))
        edition = max(dates) if dates else None
        return {"vintage": f"RIVM Windturbines, edition of {edition or 'unknown date'}", "_files": [DATA],
                "edition": edition, "total_in_layer": len(feats), "skipped_other": other,
                "turbines": turbines}  # [lon, lat, kW or null, land|binnenwater]
