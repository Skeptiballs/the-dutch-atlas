"""wonders.json: the heritage, nature, knowledge and engineering wonders of the Netherlands, each picked by a published rule.

* unesco: all 12 UNESCO World Heritage properties in the European Netherlands (RCE boundaries). A multi-part property gets one representative
  hex (the centroid of its largest part) plus `extra_cells` (the centroids of its other biggest parts).
* national_park: all 22 national parks (RVO / PDOK boundaries), at the hex of the centroid of the park.
* research_university: the 14 WO universities; the 5 with the most enrolled students (DUO, 1 October 2025) are wonders, the other nine are
  `minor_sites`, ranked the same way (the Open Universiteit has no figure in the DUO file and is listed last).
* delta_works: the North Sea Protection Works that the American Society of Civil Engineers put on its 1994 list of Seven Wonders of the
  Modern World: Afsluitdijk (Zuiderzee Works) and the Delta Works barriers and dams (positions from Wikidata, CC0).
* economic: the largest sea port by tonnage (Rotterdam) and the busiest airport by passengers (Schiphol).
* windmill: Zaanse Schans, curated, in a hex with at least 10 existing windmills. Kinderdijk-Elshout is a UNESCO property and counts there.
No military sites (decision D10). Unknown values are null.
"""

from __future__ import annotations

import json
import re
from collections import defaultdict
from pathlib import Path

from ..core.geo import multipolygon_centroid, ring_area
from ..core.store import load_interim, write_web
from . import sites as S

REQUIRES = ["_world", "cbs_gebieden", "rce_werelderfgoed", "rvo_nationale_parken", "duo_wo", "wikidata_locaties", "rce_molens", "infrastructure.json",
            "cities.json"]
PRODUCES = ["wonders.json"]

N_UNIVERSITY_WONDERS = 5
EXTRA_PARTS = 12  # a multi-part UNESCO property lists the cells of at most this many parts besides its main one
MIN_PART_KM2 = 0.05
MILL_SITE_MIN = 10  # a windmill site must sit in a hex with at least this many existing windmills

UNIVERSITIES = {  # wikidata_locaties key -> (DUO institution name, short name)
    "uva": ("Universiteit van Amsterdam", "University of Amsterdam"), "vu": ("Vrije Universiteit Amsterdam", "Vrije Universiteit Amsterdam"),
    "uu": ("Universiteit Utrecht", "Utrecht University"), "leiden": ("Universiteit Leiden", "Leiden University"),
    "rug": ("Rijksuniversiteit Groningen", "University of Groningen"), "eur": ("Erasmus Universiteit Rotterdam", "Erasmus University Rotterdam"),
    "tud": ("Technische Universiteit Delft", "Delft University of Technology"), "ru": ("Radboud Universiteit Nijmegen", "Radboud University"),
    "um": ("Universiteit Maastricht", "Maastricht University"), "tiu": ("Tilburg University", "Tilburg University"),
    "tue": ("Technische Universiteit Eindhoven", "Eindhoven University of Technology"), "wur": ("Wageningen University", "Wageningen University & Research"),
    "ut": ("Universiteit Twente", "University of Twente"), "ou": (None, "Open Universiteit"),
}
WORKS = [  # key, name, what
    ("afsluitdijk", "Afsluitdijk", "The 32 km closure dam of the Zuiderzee Works (1932) between North Holland and Friesland."),
    ("oosterschelde", "Oosterscheldekering", "The Eastern Scheldt storm-surge barrier (1986), the largest of the Delta Works."),
    ("maeslant", "Maeslantkering", "The movable storm-surge barrier in the Nieuwe Waterweg (1997), closing Rotterdam off from the sea."),
    ("haringvliet", "Haringvlietdam", "The Haringvliet dam with its discharge sluices (1971), part of the Delta Works."),
    ("brouwersdam", "Brouwersdam", "The dam across the Brouwershavense Gat (1971) that made the Grevelingenmeer."),
    ("hartelkering", "Hartelkering", "The storm-surge barrier in the Hartelkanaal (1997), the sister of the Maeslantkering."),
]
FORBIDDEN_SCAN = ("name", "description")


def _slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def _polygon_area(poly: list) -> float:
    return abs(ring_area(poly[0])) - sum(abs(ring_area(h)) for h in poly[1:])


def centroid_of(polygons: list) -> tuple[float, float]:
    """Area centroid (x, y) of a multipolygon [polygon -> rings]."""
    c = multipolygon_centroid([[[tuple(p) for p in ring] for ring in poly] for poly in polygons])
    if c:
        return c[0], c[1]
    ring = polygons[0][0]
    return sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)


def part_cells(P: S.Placer, polygons: list, main_cell: int, land: bool, limit: int = EXTRA_PARTS) -> list[int]:
    """Cells of the centroids of the `limit` biggest parts of a multi-part site (RD metres in), without the main cell, in size order."""
    parts = sorted(polygons, key=lambda p: -_polygon_area(p))[:limit + 1]
    out: list[int] = []
    for poly in parts:
        if _polygon_area(poly) / 1e6 < MIN_PART_KM2:
            continue
        c = P.site(*P.km_rd(*centroid_of([poly])), land=land)
        if c >= 0 and c != main_cell and c not in out:
            out.append(c)
    return out


def rank_universities(enrol: dict[str, int | None]) -> list[str]:
    """Keys ordered by enrolment, largest first; a university without a figure comes last (alphabetically among its kind)."""
    return sorted(enrol, key=lambda k: (enrol[k] is None, -(enrol[k] or 0), k))


def _wonder(id, name, kind, rule, cell, x, y, description, source, **extra):
    return {"id": id, "name": name, "kind": kind, "rule": rule, "cell": cell, "x": x, "y": y, "description": description, "source": source, **extra}


def unesco(P: S.Placer) -> list[dict]:
    out = []
    for s in load_interim("rce_werelderfgoed")["sites"]:
        polys = s["polygons"]
        big = max(polys, key=_polygon_area)
        x, y = P.km_rd(*centroid_of([big]))
        land = s["type"] != "natuur"
        cell = P.site(x, y, land=land)
        extra_cells = part_cells(P, polys, cell, land) if len(polys) > 1 else []
        area = sum(_polygon_area(p) for p in polys) / 1e6
        kinds = {"cultuurlandschap": "cultural landscape", "gebouwd erfgoed": "built heritage", "archeologie": "archaeological site", "natuur": "natural site"}
        out.append(_wonder(f"unesco-{s['ref']}", s["name"], "heritage", "unesco", cell, x, y,
                           f"UNESCO World Heritage since {s['year']}; {kinds.get(s['type'], s['type'])}, {area:.2f} km² inside the property boundary"
                           + (f" in {len(polys)} parts" if len(polys) > 1 else ""), "rce_werelderfgoed", url=s["url"],
                           extra_cells=extra_cells or None, metrics={"year": s["year"], "area_km2": round(area, 2), "parts": len(polys), "unesco_ref": s["ref"]}))
    out.sort(key=lambda w: (w["metrics"]["year"], w["name"]))
    for i, w in enumerate(out, 1):
        w["rank"] = i
    return out


def national_parks(P: S.Placer) -> list[dict]:
    out = []
    for p in load_interim("rvo_nationale_parken")["parks"]:
        x, y = P.km_rd(*centroid_of(p["polygons"]))
        ha = p["hectares"]
        out.append(_wonder(f"np-{_slug(p['name'])}", p["name"], "nature", "national_park", P.site(x, y, land=False), x, y,
                           f"National park" + (f", designated {p['designated']}" if p["designated"] else "") + (f"; {ha:,.0f} ha" if ha else ""),
                           "rvo_nationale_parken", metrics={"hectares": round(ha) if ha else None, "designated": p["designated"]}))
    out.sort(key=lambda w: (-(w["metrics"]["hectares"] or 0), w["name"]))
    for i, w in enumerate(out, 1):
        w["rank"] = i
    return out


def universities(P: S.Placer) -> tuple[list[dict], list[dict]]:
    loc = load_interim("wikidata_locaties")["items"]
    duo = load_interim("duo_wo")
    year = str(duo["year"])
    enrol = {k: ((duo["institutions"].get(v[0]) or {}).get("students", {}).get(year) if v[0] else None) for k, v in UNIVERSITIES.items()}
    ranked = rank_universities(enrol)
    out = []
    for i, k in enumerate(ranked, 1):
        name = UNIVERSITIES[k][1]
        l = loc[k]
        if l["lon"] is None:
            continue
        x, y = P.km(l["lon"], l["lat"])
        e = enrol[k]
        out.append(_wonder(f"uni-{k}", name, "university", "research_university", P.site(x, y, land=True), x, y,
                           f"Research university; {e:,} students enrolled on 1 October {year} (DUO)" if e else "Research university; no DUO enrolment figure (the Open Universiteit is not in the file)",
                           "duo_wo", rank=i, metrics={"enrolment": e, "enrolment_year": duo["year"] if e else None, "qid": l["qid"]}))
    return out[:N_UNIVERSITY_WONDERS], out[N_UNIVERSITY_WONDERS:]


def delta_works(P: S.Placer) -> list[dict]:
    loc = load_interim("wikidata_locaties")["items"]
    out = []
    for key, name, what in WORKS:
        l = loc[key]
        if l["lon"] is None:
            continue
        x, y = P.km(l["lon"], l["lat"])
        out.append(_wonder(f"works-{key}", name, "engineering", "delta_works", P.site(x, y, land=False), x, y, what, "wikidata_locaties",
                           metrics={"qid": l["qid"]}))
    return out


def economic(P: S.Placer, infra: dict) -> list[dict]:
    out = []
    if infra["ports"]:
        p = infra["ports"][0]
        out.append(_wonder("econ-port-rotterdam" if "Rotterdam" in p["name"] else f"econ-port-{_slug(p['name'])}", p["name"].replace("Havengebied ", "Port of "),
                           "economic", "economic", p["cell"], p["x"], p["y"],
                           f"The largest sea port of the Netherlands: {p['tonnes_k'] * 1000:,.0f} tonnes of goods handled in {p['year']} (CBS)", "cbs_zeevaart",
                           metrics={"tonnes_k": p["tonnes_k"], "year": p["year"]}))
    if infra["airports"]:
        a = infra["airports"][0]
        out.append(_wonder("econ-schiphol", a["name"].replace("Amsterdam Airport ", ""), "economic", "economic", a["cell"], a["x"], a["y"],
                           f"The busiest airport of the Netherlands: {a['passengers']:,} passengers in {a['year']} (CBS)", "cbs_luchtvaart",
                           metrics={"passengers": a["passengers"], "year": a["year"]}))
    return out


def windmill_wonders(P: S.Placer) -> tuple[list[dict], dict]:
    """Zaanse Schans at the hex of its Wikidata coordinate, with the mill count of that hex and its rank among all hexes (Kinderdijk's hex has
    the most and is a UNESCO wonder already)."""
    per_cell = defaultdict(int)
    for m in load_interim("rce_molens")["mills"]:
        if m["category"] == "windmolen" and m["state"] == "bestaand":
            c = P.site(*P.km_rd(m["x"], m["y"]), land=True)
            if c >= 0:
                per_cell[c] += 1
    loc = load_interim("wikidata_locaties")["items"]["zaanseschans"]
    zx, zy = P.km(loc["lon"], loc["lat"])
    zcell = P.site(zx, zy, land=True)
    n = per_cell.get(zcell, 0)
    rank = 1 + sum(1 for v in per_cell.values() if v > n)
    top = max(per_cell.values())
    stats = {"zaanse_schans_cell": zcell, "zaanse_schans_mills": n, "zaanse_schans_hex_rank": rank, "most_mills_in_a_hex": top,
             "hexes_with_10_or_more": sum(1 for v in per_cell.values() if v >= MILL_SITE_MIN)}
    w = _wonder("windmill-zaanse-schans", "Zaanse Schans", "landmark", "windmill", zcell, zx, zy,
                f"Open-air mill district of the Zaanstreek; its hex holds {n} existing windmills (RCE), one of the {stats['hexes_with_10_or_more']} hexes with "
                f"{MILL_SITE_MIN} or more", "rce_molens", curated=True, metrics={"mills_in_hex": n, "hex_rank": rank, "qid": loc["qid"]})
    return [w], stats


RULES = [
    {"id": "unesco", "kind": "heritage", "text": "All 12 UNESCO World Heritage properties in the European Netherlands (RCE boundaries). A property in several parts "
     "sits at the hex of the centroid of its largest part; `extra_cells` lists the hexes of its other biggest parts. Ranked by year of inscription."},
    {"id": "national_park", "kind": "nature", "text": "All 22 national parks (RVO boundaries, including Hollandse Duinen, designated in 2026), each at the hex of "
     "its centroid. Ranked by area."},
    {"id": "research_university", "kind": "university", "text": f"The 14 WO universities. The {N_UNIVERSITY_WONDERS} with the most students enrolled on 1 October "
     "2025 (DUO) are wonders; the other nine are listed in `minor_sites`. The Open Universiteit has no figure in the DUO file, so it is listed last."},
    {"id": "delta_works", "kind": "engineering", "text": "The North Sea Protection Works of the Zuiderzee and Delta Works, which the American Society of Civil "
     "Engineers named one of the Seven Wonders of the Modern World in 1994: Afsluitdijk, Oosterscheldekering, Maeslantkering, Haringvlietdam, "
     "Brouwersdam and Hartelkering (Wikidata coordinates)."},
    {"id": "economic", "kind": "economic", "text": "The largest sea port by tonnes handled (CBS 85598NED) and the busiest airport by passengers (CBS 37478hvv), "
     "both for 2025."},
    {"id": "windmill", "kind": "landmark", "curated": True, "text": "Windmill sites. Kinderdijk-Elshout is both a UNESCO property and the hex with the most "
     "existing windmills (RCE, 21), so it is a wonder under the unesco rule. Zaanse Schans, the other famous mill district, is added by this project "
     f"(curated) at the hex of its Wikidata coordinate, a hex with at least {MILL_SITE_MIN} existing windmills."},
]


def build() -> None:
    world = load_interim("_world")
    P = S.Placer(world)
    infra = json.loads(Path(__file__).resolve().parents[2].joinpath("web/data/infrastructure.json").read_text(encoding="utf-8"))
    uni_w, uni_minor = universities(P)
    mill, mill_stats = windmill_wonders(P)
    wonders = unesco(P) + national_parks(P) + uni_w + delta_works(P) + economic(P, infra) + mill
    minor = uni_minor
    for group in (wonders, minor):
        P.settle(group)
    ids = S.city_ids()
    for group in (wonders, minor):
        P.locate(group, ids)
    for w in wonders + minor:
        if w.get("extra_cells") is None:
            w.pop("extra_cells", None)
    doc = {
        "version": 3,
        "vintage": {"heritage": "RCE Werelderfgoed boundaries", "parks": "RVO Nationale Parken (22 parks, Hollandse Duinen designated 2026)",
                    "universities": "DUO ingeschrevenen WO, 1 October 2025", "works": "Wikidata coordinates", "economic": "CBS 2025"},
        "sources": ["rce_werelderfgoed", "rvo_nationale_parken", "duo_wo", "wikidata_locaties", "cbs_zeevaart", "cbs_luchtvaart", "rce_molens"],
        "rules": RULES,
        "national": {"unesco_properties": 12, "national_parks": 22, "universities": 14, "wonders": len(wonders), "minor_sites": len(minor),
                     "windmill_check": mill_stats},
        "wonders": wonders, "minor_sites": minor,
    }
    write_web("wonders.json", doc)
    by = defaultdict(int)
    for w in wonders:
        by[w["rule"]] += 1
    print("    " + ", ".join(f"{r['id']} {by[r['id']]}" for r in RULES) + f"; {len(minor)} minor sites; windmill hex check {mill_stats}")


# ----------------------------------------------------------------------------- check

EXPECTED = {"unesco": 12, "national_park": 22, "research_university": 5, "delta_works": 6, "economic": 2, "windmill": 1}
WONDER_KEYS = {"id", "name", "kind", "cell", "rule", "description", "source", "x", "y", "province", "gemeente", "city"}


def validate(doc: dict, world: dict | None, cities: list | None) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []

    def add(level, msg):
        out.append((level, msg))

    wonders = doc.get("wonders") or []
    if not wonders:
        return [("NOTE", "wonders.json is a placeholder (no wonders): not built yet")]
    rules = {r["id"]: r for r in doc.get("rules", [])}
    ids = [w.get("id") for w in wonders + (doc.get("minor_sites") or [])]
    add("PASS" if len(set(ids)) == len(ids) else "FAIL", f"{len(ids)} wonders and minor sites with unique ids")
    n_cells = world["grid"]["cols"] * world["grid"]["rows"] if world else None
    problems = []
    for w in wonders + (doc.get("minor_sites") or []):
        if not WONDER_KEYS <= set(w) or w["rule"] not in rules:
            problems.append(f"{w.get('id')}: keys or rule")
            continue
        for c in [w["cell"], *(w.get("extra_cells") or [])]:
            if not isinstance(c, int) or c < 0 or (n_cells and c >= n_cells):
                problems.append(f"{w['id']}: cell {c}")
    add("FAIL" if problems else "PASS", "every wonder has its keys and valid cells" if not problems else "; ".join(problems[:6]))
    counts = defaultdict(int)
    for w in wonders:
        counts[w["rule"]] += 1
    bad = {r: (counts[r], n) for r, n in EXPECTED.items() if counts[r] != n}
    add("FAIL" if bad else "PASS", "wonder counts per rule: " + ", ".join(f"{r} {counts[r]}" for r in EXPECTED) if not bad else f"unexpected counts (got, want): {bad}")
    minor = doc.get("minor_sites") or []
    add("PASS" if len(minor) == 9 else "FAIL", f"{len(minor)} minor university sites (want 9)")
    from .resources import FORBIDDEN

    text = " ".join(f"{w['name']} {w['description']}" for w in wonders + minor) + " " + " ".join(r["text"] for r in doc.get("rules", []))
    add("FAIL" if FORBIDDEN.search(text) else "PASS", "nothing military" if not FORBIDDEN.search(text) else "military words found")
    chk = (doc.get("national") or {}).get("windmill_check") or {}
    if chk:
        ok = chk.get("zaanse_schans_mills", 0) >= MILL_SITE_MIN
        add("PASS" if ok else "WARN", f"Zaanse Schans' hex holds {chk.get('zaanse_schans_mills')} existing windmills (rule: at least {MILL_SITE_MIN})")
    return out


def check(web_dir: Path) -> list[tuple[str, str]]:
    web = Path(web_dir)
    path = web / "wonders.json"
    if not path.exists():
        return [("NOTE", "wonders.json is missing")]
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except ValueError as exc:
        return [("FAIL", f"wonders.json is not valid JSON: {exc}")]
    world = json.loads((web / "world.json").read_text(encoding="utf-8")) if (web / "world.json").exists() else None
    cities = json.loads((web / "cities.json").read_text(encoding="utf-8")) if (web / "cities.json").exists() else None
    return validate(doc, world, cities)
