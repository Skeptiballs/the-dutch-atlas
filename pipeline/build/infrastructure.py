"""infrastructure.json: rail, stations, sea ports, airports of the Netherlands at hex scale (motorways were dropped: the NWB download was too slow).

Rail (ProRail via PDOK) is a polyline layer in map km, generalised to hex scale (Douglas-Peucker at 1.25 km) and rounded
to 0.1 km; they are not rasterised onto hex links. Stations carry workday boardings for 2024 (NS data via Provincie Zuid-Holland). The sea ports
are the four port areas CBS publishes (85598NED), ranked by tonnes; the airports are the five national airports (CBS 37478hvv). Ports and
airports are positioned from Kadaster Top10NL (`haven` and `vliegveld, luchthaven` areas). See docs/DATA_CONTRACTS.md for the exact shape.
"""

from __future__ import annotations

import json
import re
from collections import defaultdict
from pathlib import Path

from ..core.fetch import read_manifest
from ..core.geo import multipolygon_centroid, ring_area, ring_contains, wgs84_to_rd
from ..core.store import load_interim, write_web
from . import linework as L
from . import railnet
from . import sites as S

REQUIRES = ["_world", "cbs_gebieden", "prorail_spoor", "zh_instappers", "cbs_zeevaart", "cbs_luchtvaart", "top10nl_havens_luchthavens",
            "cities.json"]
PRODUCES = ["infrastructure.json"]

TOL_M = 1250.0  # generalisation tolerance of rail (about a quarter of a hex)
STATION_MATCH_M = 800.0  # a Zuid-Holland row with no name match is matched to the nearest unmatched ProRail station within this

RAIL_CLASSES = [{"id": "main", "name": "Main line"}, {"id": "regional", "name": "Regional line"}, {"id": "freight", "name": "Freight line"}]
RULES = {
    "rail": ("Passenger rail network of ProRail (route sections merged into continuous lines, parallel tracks already one line), generalised to "
             "1.25 km. Class main = the intercity corridors (a hand-picked list of ProRail route numbers, approximate), regional = every other "
             "passenger line, freight = freight-only lines (Betuweroute, Havenspoorlijn and a few branches). Left out: foreign sections, heritage "
             "and museum lines, yards, depots and industrial sidings."),
    "stations": ("ProRail stations on a retained line, not event-only, museum or foreign. Boardings = average workday boardings plus alightings in 2024 "
                 "(NS via Provincie Zuid-Holland); null when the dataset has no 2024 figure for the station, never an estimate. busiest = the station "
                 "with the most boardings among those inside the gemeente of one of the 40 cities (cities.json)."),
    "ports": ("The four sea port areas CBS publishes (85598NED: Rotterdam, Amsterdam, Zeeland (North Sea Port, Dutch side), Groningen Seaports), ranked by "
              "gross tonnes handled in 2025; CBS's residual 'other ports / unknown' is not a port and is left out. Position = the centre of the largest "
              "Top10NL harbour area (`haven`) of the port area, so approximate for ports that are many basins."),
    "airports": ("The five Dutch airports of national importance (CBS 37478hvv) with total passengers and freight in 2025. Position = the centre of the "
                 "Top10NL airfield area (`vliegveld, luchthaven`)."),
}


def _slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def _area(polygons) -> float:
    return sum(abs(ring_area(p[0])) - sum(abs(ring_area(h)) for h in p[1:]) for p in polygons)


def area_position(polygons: list) -> tuple[float, float]:
    """(x, y) of the area centroid of a multipolygon in [polygon -> rings] form (the first ring of a polygon is its outer ring)."""
    c = multipolygon_centroid([[[tuple(p) for p in ring] for ring in poly] for poly in polygons])
    if c:
        return c[0], c[1]
    ring = polygons[0][0]
    return sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)


def largest_area(areas: list[dict], kind: str) -> dict | None:
    """The biggest area of `type == kind` (named areas first: an unnamed fragment only if nothing is named)."""
    cand = [a for a in areas if a["type"] == kind]
    named = [a for a in cand if a["name"]]
    return max(named or cand, key=lambda a: _area(a["polygons"]), default=None)


def match_boardings(stations: list[dict], rows: list[dict]) -> tuple[dict, list]:
    """Station name -> 2024 boardings (None when the row has no figure). A Zuid-Holland row matches the ProRail station with the same normalised
    name, else the nearest unmatched one within 800 m (logged). Returns (figures by station name, [(row name, station name, metres)])."""
    by_name = {railnet.norm(s["name"]): s for s in stations}
    fig, log, used = {}, [], set()
    for r in rows:
        s = by_name.get(railnet.norm(r["station"]))
        if s is None:
            q = wgs84_to_rd(r["lon"], r["lat"])
            cand = sorted(((L.dist(q, t["xy"]), t) for t in stations if t["name"] not in used and t["name"] not in fig), key=lambda c: c[0])
            if cand and cand[0][0] < STATION_MATCH_M:
                s = cand[0][1]
                log.append((r["station"], s["name"], round(cand[0][0])))
        if s is not None and r["boardings_2024"] is not None:
            fig[s["name"]] = int(r["boardings_2024"])
            used.add(s["name"])
    return fig, log


def busiest_per_city(stations: list[dict], gemeenten: dict, city_ids: list[str]) -> tuple[dict, dict]:
    """(station name -> city id for every station inside a city's gemeente, city id -> busiest station name)."""
    inside, best = {}, {}
    for cid in city_ids:
        g = gemeenten.get(cid)
        if not g:
            continue
        rings = [[tuple(p) for p in r] for r in g["rings"]]
        for s in stations:
            x, y = s["xy"]
            if any(ring_contains(r, x, y) for r in rings):  # rings are for the even-odd rule; an island ring in a hole is rare here
                inside[s["name"]] = cid
        mine = [s for s in stations if inside.get(s["name"]) == cid and s.get("boardings") is not None]
        if mine:
            best[cid] = max(mine, key=lambda s: (s["boardings"], s["name"]))["name"]
    return inside, best


def _site(P: S.Placer, x, y, *, land: bool) -> dict:
    cell = P.site(x, y, land=land)
    return {"x": x, "y": y, "cell": cell if cell >= 0 else None}


def build_doc(P: S.Placer, city_ids: list[str], retrieved: str) -> dict:
    spoor = load_interim("prorail_spoor")
    proj = lambda lo, la: wgs84_to_rd(lo, la)  # noqa: E731
    kept_st, st_skipped = railnet.select_stations(spoor["stations"])
    net = railnet.build_rail(spoor["lines"], kept_st, simplify_tol=TOL_M, project=proj)
    rail = [{"class": l["class"], "pts": L.flat([P.km_rd(*q) for q in l["pts"]], 1)} for l in net["lines"]]
    stations = net["stations"]
    zh = load_interim("zh_instappers")
    fig, match_log = match_boardings(stations, zh["stations"])
    for s in stations:
        s["boardings"] = fig.get(s["name"])
    gem = {g["code"]: g for g in load_interim("cbs_gebieden")["gemeenten"]}
    inside, best = busiest_per_city(stations, gem, city_ids)
    st_out = []
    for s in sorted(stations, key=lambda s: s["name"]):
        x, y = P.km_rd(*s["xy"])
        site = _site(P, x, y, land=True)
        st_out.append({"id": _slug(s["abbr"] or s["name"]), "name": s["name"], "abbr": s["abbr"], **site, "boardings": s["boardings"],
                       "city": inside.get(s["name"]), "busiest": best.get(inside.get(s["name"])) == s["name"]})
    # sea ports and airports
    t10 = load_interim("top10nl_havens_luchthavens")["areas"]
    zv, lv = load_interim("cbs_zeevaart"), load_interim("cbs_luchtvaart")
    ports = []
    for code, rec in sorted(zv["ports"].items(), key=lambda kv: -(kv[1]["tonnes_k"] or 0)):
        key = next((k for k, v in t10.items() if v["cbs_code"] == code), None)
        area = largest_area(t10[key]["areas"], "haven") if key else None
        if area is None:
            continue
        x, y = P.km_rd(*area_position(area["polygons"]))
        ports.append({"id": code, "name": rec["name"], "type": "sea", "rank": 0, "tonnes_k": rec["tonnes_k"], "year": zv["year"],
                      **_site(P, x, y, land=False), "position": f"Top10NL harbour area {area['name'] or '(unnamed)'}"})
    for i, p in enumerate(ports, 1):
        p["rank"] = i
    airports = []
    for code, rec in sorted(lv["airports"].items(), key=lambda kv: -(kv[1]["passengers"] or 0)):
        key = next((k for k, v in t10.items() if v["cbs_code"] == code), None)
        area = largest_area(t10[key]["areas"], "vliegveld, luchthaven") if key else None
        if area is None:
            continue
        x, y = P.km_rd(*area_position(area["polygons"]))
        airports.append({"id": code, "name": rec["name"], "rank": 0, "passengers": rec["passengers"], "freight_tonnes": rec["freight_tonnes"],
                         "year": lv["year"], **_site(P, x, y, land=True), "position": f"Top10NL airfield {area['name'] or '(unnamed)'}"})
    for i, a in enumerate(airports, 1):
        a["rank"] = i
    P.settle(st_out)
    P.settle(ports)
    P.settle(airports)
    ids = set(city_ids)
    for group in (st_out, ports, airports):
        P.locate(group, ids)
    for s in st_out:  # a station's city is the one whose gemeente polygon holds the station, not its hex's gemeente
        s["city"] = inside.get(s["name"])
    return {
        "version": 3,
        "vintage": {"rail": "ProRail spoorwegen (PDOK), retrieved " + retrieved, "stations": f"NS workday boardings {zh['year']} (Provincie Zuid-Holland)",
                    "ports": f"CBS 85598NED, {zv['year']}", "airports": f"CBS 37478hvv, {lv['year']}"},
        "sources": ["prorail_spoor", "zh_instappers", "cbs_zeevaart", "cbs_luchtvaart", "top10nl_havens_luchthavens"],
        "rules": RULES, "rail_classes": RAIL_CLASSES,
        "rail": rail, "stations": st_out, "ports": ports, "airports": airports,
        "notes": {"stations_left_out": {k: len(v) for k, v in st_skipped.items()}, "rail_log": {k: v for k, v in net["log"].items() if k != "stations_off_line"},
                  "stations_off_line": net["log"]["stations_off_line"], "boardings_name_matches_by_distance": [list(m) for m in match_log],
                  "cities_without_station_figure": sorted(set(city_ids) - set(best))},
    }


def build() -> None:
    world = load_interim("_world")
    P = S.Placer(world)
    cities = json.loads(Path(__file__).resolve().parents[2].joinpath("web/data/cities.json").read_text(encoding="utf-8"))
    retrieved = (read_manifest("prorail_spoor").get("trace.json", {}).get("retrieved") or "")[:10]
    doc = build_doc(P, [c["id"] for c in cities], retrieved)
    write_web("infrastructure.json", doc)
    km = {}
    for l in doc["rail"]:
        km[l["class"]] = km.get(l["class"], 0) + sum(((l["pts"][i + 2] - l["pts"][i]) ** 2 + (l["pts"][i + 3] - l["pts"][i + 1]) ** 2) ** 0.5 for i in range(0, len(l["pts"]) - 2, 2))
    print(f"    rail {len(doc['rail'])} lines " + ", ".join(f"{k} {v:.0f} km" for k, v in km.items()) + f"; {len(doc['stations'])} stations, "
          f"{sum(1 for s in doc['stations'] if s['busiest'])} busiest; {len(doc['ports'])} ports, {len(doc['airports'])} airports")


# ----------------------------------------------------------------------------- check


def _valid_pts(pts) -> bool:
    return isinstance(pts, list) and len(pts) >= 4 and len(pts) % 2 == 0 and all(isinstance(v, (int, float)) for v in pts)


def validate(doc: dict, world: dict | None, cities: list | None) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []

    def add(level, msg):
        out.append((level, msg))

    if not doc.get("rail") and not doc.get("stations") and not doc.get("ports"):
        return [("NOTE", "infrastructure.json is a placeholder: not built yet")]
    for key in ("rail", "stations", "ports", "airports", "rail_classes", "rules"):
        if key not in doc:
            return [("FAIL", f"infrastructure.json: missing key {key}")]
    classes = {c["id"] for c in doc["rail_classes"]}
    bad = [i for i, l in enumerate(doc["rail"]) if l.get("class") not in classes or not _valid_pts(l.get("pts"))]
    add("FAIL" if bad else "PASS", f"{len(doc['rail'])} rail lines, classes valid" if not bad else f"bad rail lines: {bad[:5]}")
    n_cells = world["grid"]["cols"] * world["grid"]["rows"] if world else None
    problems = []
    for group in ("stations", "ports", "airports"):
        for it in doc[group]:
            c = it.get("cell")
            if not isinstance(c, int) or c < 0 or (n_cells and c >= n_cells):
                problems.append(f"{group}/{it.get('name')}: cell {c}")
    add("FAIL" if problems else "PASS", "every station, port and airport has a valid cell" if not problems else "; ".join(problems[:5]))
    ranks = [p["rank"] for p in doc["ports"]]
    tons = [p["tonnes_k"] for p in doc["ports"]]
    ok = ranks == list(range(1, len(ranks) + 1)) and tons == sorted(tons, reverse=True)
    add("PASS" if ok else "FAIL", f"{len(doc['ports'])} ports ranked by tonnes: {', '.join(p['name'] for p in doc['ports'])}")
    pax = [a["passengers"] for a in doc["airports"]]
    add("PASS" if len(pax) == 5 and pax == sorted(pax, reverse=True) else "FAIL", f"{len(pax)} airports ranked by passengers")
    st = doc["stations"]
    with_fig = sum(1 for s in st if s["boardings"] is not None)
    add("NOTE", f"{len(st)} stations, {with_fig} with a 2024 figure ({len(st) - with_fig} null)")
    busy = [s for s in st if s["busiest"]]
    per_city = defaultdict(int)
    for s in busy:
        per_city[s["city"]] += 1
    dup = [c for c, n in per_city.items() if n > 1]
    add("FAIL" if dup else "PASS", f"busiest station marked in {len(per_city)} cities, at most one each" if not dup else f"two busiest in {dup}")
    if cities is not None:
        unknown = [c for c in per_city if c not in {c_["id"] for c_ in cities}]
        add("FAIL" if unknown else "PASS", "busiest stations belong to cities.json cities" if not unknown else f"unknown cities {unknown}")
        missing = len(cities) - len(per_city)
        add("NOTE" if missing else "PASS", f"{missing} of {len(cities)} cities have no station with a 2024 figure" if missing else "all cities have a busiest station")
    text = json.dumps([doc["rules"], [s["name"] for s in st], [p["name"] for p in doc["ports"]]])
    from .resources import FORBIDDEN

    add("FAIL" if FORBIDDEN.search(text) else "PASS", "nothing military in the names or rules" if not FORBIDDEN.search(text) else "military words found")
    size = len(json.dumps(doc, separators=(",", ":"))) / 1e3
    add("PASS" if size < 600 else "WARN", f"infrastructure.json is about {size:.0f} kB (target under 600)")
    return out


def check(web_dir: Path) -> list[tuple[str, str]]:
    web = Path(web_dir)
    path = web / "infrastructure.json"
    if not path.exists():
        return [("NOTE", "infrastructure.json is missing")]
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except ValueError as exc:
        return [("FAIL", f"infrastructure.json is not valid JSON: {exc}")]
    world = json.loads((web / "world.json").read_text(encoding="utf-8")) if (web / "world.json").exists() else None
    cities = json.loads((web / "cities.json").read_text(encoding="utf-8")) if (web / "cities.json").exists() else None
    return validate(doc, world, cities)
