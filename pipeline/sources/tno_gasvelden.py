"""TNO / Geologische Dienst Nederland: oil and gas fields under INSPIRE (Energy Resources, FossilFuelResource)."""

import json

from ..core.source import Source, SourceInfo

BASE = "https://www.gdngeoservices.nl/inspire/geoserver/er-v/ows"
PAGE = 200
N_PAGES = 3  # 567 fields at the time of writing; process() fails loudly if a page is missing


def page_urls() -> list[str]:
    return [f"{BASE}?service=WFS&version=2.0.0&request=GetFeature&typeNames=er-v:FossilFuelResource&outputFormat=application/json"
            f"&count={PAGE}&startIndex={i * PAGE}&sortBy=inspireId" for i in range(N_PAGES)]


def _text(o, *path):
    for k in path:
        o = o.get(k) if isinstance(o, dict) else None
        if o is None:
            return None
    return o


def parse_field(p: dict, polygons: list) -> dict:
    """One INSPIRE FossilFuelResource feature -> a flat record (name, hydrocarbons, discovery, operator, reserves)."""
    name = _text(p, "resourceName", "GeographicalName", "spelling", "text")
    kinds, q = [], {}
    for r in p.get("resource") or []:
        kind = ((r.get("typeOfResource") or {}).get("@href") or "").rsplit("/", 1)[-1]
        kinds.append(kind)
        for qu in r.get("quantity") or []:
            cls = ((qu.get("resourceClass") or {}).get("@href") or "").rsplit("/", 1)[-1]
            v = (qu.get("amount") or {}).get("value")
            if v is not None:
                q.setdefault(kind, {})[cls] = [v, qu.get("dateOfDetermination")]
    operator = None
    for a in p.get("reportingAuthority") or []:
        party = a.get("RelatedParty") or {}
        if any("operator" in (r.get("@href") or "") for r in party.get("role") or []):
            operator = _text(party, "organisationName", "CharacterString")
    begin = _text(p, "exploitationPeriod", "ExploitationPeriodType", "beginTime")
    end = _text(p, "exploitationPeriod", "ExploitationPeriodType", "endTime")
    return {"id": _text(p, "inspireId", "localId"), "name": name, "kinds": kinds, "discovered": p.get("dateOfDiscovery"),
            "production_start": (begin or "")[:10] or None, "production_end": (end or "")[:10] or None,
            "operator": operator, "quantities": q, "polygons": polygons}


class TnoGasvelden(Source):
    info = SourceInfo(
        id="tno_gasvelden",
        title="Olie- en gasvelden onder INSPIRE (Energy Resources, FossilFuelResource), WFS",
        publisher="TNO, Geologische Dienst Nederland (for the Ministry of Climate Policy and Green Growth)",
        homepage="https://data.overheid.nl/dataset/56867-olie--en-gasvelden-onder-inspire",
        license="CC0 1.0",
        description="The 567 oil and gas fields of the Netherlands, onshore and offshore, as outline polygons with name, operator, date of "
        "discovery, start of exploitation and the reserves per class (proven 1P/2P/3P and contingent 1C/2C/3C) as last determined, "
        "mostly in 2015 and 2016. There is no status or production figure in this layer, so a field's size on the map is its outline area.",
        used_for=["Resources: gas fields (largest fields per hex, Groningen marked closed)"],
    )

    def fetch(self, force=False):
        for i, u in enumerate(page_urls()):
            self.download(u, f"page{i}.json", force=force)

    def process(self):
        fields, files = {}, []
        for i in range(N_PAGES):
            name = f"page{i}.json"
            files.append(name)
            with open(self.raw_dir / name, encoding="utf-8") as f:
                for ft in json.load(f)["features"]:
                    g = ft["geometry"] or {}
                    polys = [g["coordinates"]] if g.get("type") == "Polygon" else g.get("coordinates") or []
                    polygons = [[[[round(x, 5), round(y, 5)] for x, y in ring] for ring in poly] for poly in polys]
                    fields[ft["id"]] = parse_field(ft["properties"], polygons)
        out = sorted(fields.values(), key=lambda r: (r["name"] or "", r["id"] or ""))
        return {"vintage": "TNO INSPIRE oil and gas fields, reserves as determined 2012-2016", "_files": files,
                "n_fields": len(out), "fields": out}
