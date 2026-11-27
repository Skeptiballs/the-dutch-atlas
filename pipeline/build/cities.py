"""cities.json: the 40 largest gemeenten by population on 1 January 2026, with yields, Gold, ranks and a banner hex.

Everything is computed here from CBS tables (population 70072ned, jobs 83582NED, GDP 85924NED, income 85984NED, education 86232NED,
areas 86247NED) and the Top10NL place polygons. A value CBS does not publish is null, never 0 and never estimated. The rules
(Gold region, growth, ranks, peers, position) are in yields.py, growth.py, ranking.py and placement.py and are documented in
docs/DATA_CONTRACTS.md.
"""

from __future__ import annotations

import json
from pathlib import Path

from ..core.geo import MapProjection, Shape
from ..core.hexgrid import HexGrid
from ..core.store import load_interim, write_web
from ..sources.cbs_kerncijfers import LATEST, largest
from . import growth as G
from . import placement
from .ranking import RANK_KEYS, add_ranks, assign_gold, peers, smallest_region
from .yields import JOBS_PERIOD, KEYS, economy

REQUIRES = ["_world", "cbs_gebieden", "cbs_kerncijfers", "cbs_banen", "cbs_bbp_regio", "cbs_inkomen", "cbs_opleiding", "cbs_indeling",
            "top10nl_plaatsen"]
PRODUCES = ["cities.json"]

N_CITIES = 40
CAPITAL = "GM0363"  # Amsterdam is the capital (Grondwet art. 32)
SEAT_OF_GOVERNMENT = "GM0518"  # the government and parliament sit in 's-Gravenhage (Den Haag)
POPULATION_DATE = f"{LATEST}-01-01"
EXPECTED_CARRIERS, EXPECTED_CARRIED = 34, 6  # docs/research/gold-regions.json: 34 cities carry their own Gold, 6 share

CITY_KEYS = ["id", "name", "province", "province_name", "capital", "seat_of_government", "x", "y", "cell", "footprint", "population",
             "population_date", "yields", "jobs_total", "jobs_period", "gold_region", "income_per_inhabitant", "woz", "share_65plus",
             "higher_education", "growth", "growth_years", "ranks", "peers"]
GOLD_REGION_KEYS = ["code", "name", "type", "gdp", "year", "provisional", "carried_by"]
# fields that may be null, for the per-field report: (label, getter)
NULLABLE = [(f"yields.{k}", lambda c, k=k: c["yields"][k]) for k in KEYS] + [
    ("jobs_total", lambda c: c["jobs_total"]), ("income_per_inhabitant", lambda c: c["income_per_inhabitant"]), ("woz", lambda c: c["woz"]),
    ("share_65plus", lambda c: c["share_65plus"]), ("higher_education", lambda c: c["higher_education"]), ("growth", lambda c: c["growth"]),
]


def share_65plus(rec: dict | None) -> float | None:
    """Share of the population aged 65 or over on 1 January 2026 (65-79 plus 80+ over the total)."""
    rec = rec or {}
    a, b, total = rec.get("age_65_79"), rec.get("age_80_plus"), rec.get("population")
    return None if None in (a, b) or not total else round((a + b) / total, 4)


def higher_education(rec: dict | None) -> float | None:
    """Share with hbo or wo among the persons aged 15-75 whose level of education is known. None unless all three counts are published."""
    rec = rec or {}
    if any(rec.get(k) is None for k in ("low", "mid", "high")):
        return None
    known = rec["low"] + rec["mid"] + rec["high"]
    return round(rec["high"] / known, 4) if known else None


def home_value(rec: dict | None) -> int | None:
    """Average WOZ value of homes in euros (CBS publishes thousands of euros)."""
    k = (rec or {}).get("woz_k")
    return None if k is None else round(k * 1000)


def build_cities() -> tuple[list[dict], dict]:
    """The city rows and a report {fallbacks, growth_reasons, nudged, ...} for the build log."""
    world = load_interim("_world")
    cbs = load_interim("cbs_gebieden")
    kern = load_interim("cbs_kerncijfers")["regions"]
    jobs_t = load_interim("cbs_banen")
    gdp_t = load_interim("cbs_bbp_regio")
    income = load_interim("cbs_inkomen")["regions"]
    edu = load_interim("cbs_opleiding")["regions"]
    indeling = load_interim("cbs_indeling")["gemeenten"]
    places = load_interim("top10nl_plaatsen")["places"]

    grid = HexGrid(**world["grid"])
    proj = MapProjection(**world["projection"])
    county, cover = world["county"], world["cover"]
    gem_index = {code: i for i, code in enumerate(world["counties"])}
    state_index = {code: i for i, code in enumerate(world["states"])}
    gem = {g["code"]: g for g in cbs["gemeenten"]}
    province_names = {p["code"]: p["name"] for p in cbs["provinces"]}
    footprints: dict[int, list[int]] = {}
    for cell, gi in enumerate(county):
        if gi >= 0:
            footprints.setdefault(gi, []).append(cell)

    codes = largest(kern, [c for c in gem if c in indeling], n=N_CITIES)
    pops = [kern[c][LATEST]["population"] for c in codes]
    rows = [{"id": c, "population": p} for c, p in zip(codes, pops)]
    gold = assign_gold(rows, [smallest_region(indeling[c], gdp_t["regions"]) for c in codes])

    report = {"fallbacks": [], "growth_reasons": {}, "nudged": [], "places": {}}
    cities = []
    for i, code in enumerate(codes):
        name, gi, ind = gem[code]["name"], gem_index[code], indeling[code]
        foot = sorted(footprints.get(gi, []))
        if not foot:
            raise RuntimeError(f"{name} ({code}) owns no land hex on the map")
        place = placement.find_place(name, places, Shape(gem[code]["rings"]))
        if place:
            x, y = proj.rd(*place["centroid"])
            report["places"][code] = place["name"]
        else:
            x, y = placement.centroid_of_cells(grid, placement.urban_pool(foot, cover))
            report["fallbacks"].append(name)
        cell, nudged = placement.banner_cell(grid, county, cover, foot, gi, x, y)
        if nudged:
            report["nudged"].append(name)
        g, why = G.growth(kern.get(code), ind.get("events"))
        if why:
            report["growth_reasons"][name] = why
        reg = gold[i]
        econ = economy(jobs_t["regions"].get(code), reg["gold"] if reg else None)
        rec = kern[code][LATEST]
        cities.append({
            "id": code,
            "name": name,
            "province": state_index[ind["province"]],
            "province_name": province_names[ind["province"]],
            "capital": code == CAPITAL,
            "seat_of_government": code == SEAT_OF_GOVERNMENT,
            "x": round(x, 1),
            "y": round(y, 1),
            "cell": cell,
            "footprint": foot,
            "population": rec["population"],
            "population_date": POPULATION_DATE,
            "yields": econ["yields"],
            "jobs_total": econ["jobs_total"],
            "jobs_period": JOBS_PERIOD,
            "gold_region": None if reg is None else {
                "code": reg["region"]["code"], "name": reg["region"]["name"], "type": reg["region"]["type"], "gdp": reg["region"]["gdp"],
                "year": gdp_t["year"], "provisional": gdp_t["provisional"], "carried_by": reg["carried_by"],
            },
            "income_per_inhabitant": income.get(code),
            "woz": home_value(rec),
            "share_65plus": share_65plus(rec),
            "higher_education": higher_education(edu.get(code)),
            "growth": g,
            "growth_years": G.WINDOW,
        })

    def value(c, key):
        return c["yields"][key] if key in KEYS else c[key]

    add_ranks(cities, value)
    for i, c in enumerate(cities):
        c["peers"] = [cities[j]["id"] for j in peers(pops, i)]
        cities[i] = {k: c[k] for k in CITY_KEYS}
    return cities, report


def build() -> None:
    cities, rep = build_cities()
    write_web("cities.json", cities)
    carriers = sum(1 for c in cities if c["gold_region"] and c["gold_region"]["carried_by"] == c["id"])
    print(f"    {len(cities)} cities; {carriers} carry their Gold region, {len(cities) - carriers} are carried by a larger city")
    print(f"    position from a Top10NL place: {len(rep['places'])}; urban-hex centroid (no place of that name): {', '.join(rep['fallbacks']) or '-'}")
    if rep["nudged"]:
        print(f"    banner hex moved into the gemeente (the position fell in a neighbour or in water): {', '.join(rep['nudged'])}")
    print("    growth left out: " + ("; ".join(f"{n} ({w})" for n, w in rep["growth_reasons"].items()) or "-"))


# ---------------------------------------------------------------- check


def validate(cities: list, world: dict) -> list[tuple[str, str]]:
    """Check cities.json against docs/DATA_CONTRACTS.md and world.json. Returns (level, message) lines."""
    out: list[tuple[str, str]] = []

    def add(level, msg):
        out.append((level, msg))

    if not isinstance(cities, list):
        return [("FAIL", "cities.json: expected a list")]
    if not cities:
        return [("NOTE", "cities.json is empty (not built yet: run the cities builder)")]
    n = len(cities)
    add("PASS" if n == N_CITIES else "FAIL", f"cities.json: {n} cities (expected {N_CITIES})")
    bad = [c.get("id") if isinstance(c, dict) else c for c in cities if not isinstance(c, dict) or list(c) != CITY_KEYS]
    if bad:
        return out + [("FAIL", f"cities.json: rows with other keys than the contract: {bad[:5]}")]
    pops = [c["population"] for c in cities]
    if not all(isinstance(p, int) and p > 0 for p in pops) or pops != sorted(pops, reverse=True):
        add("FAIL", "cities.json: population must be positive whole numbers sorted descending")
    ids = [c["id"] for c in cities]
    if len(set(ids)) != n:
        add("FAIL", "cities.json: duplicate ids")
    counties = [c["code"] for c in world.get("counties", [])]
    states = world.get("states", [])
    county, owner = world.get("county", []), world.get("owner", [])
    cells = [c["cell"] for c in cities]
    if len(set(cells)) != n:
        add("FAIL", f"cities.json: cells are not unique ({n - len(set(cells))} shared)")
    wrong, no_foot, bad_xy, off = [], [], [], []
    for c in cities:
        gi = counties.index(c["id"]) if c["id"] in counties else -1
        cell = c["cell"]
        if gi < 0:
            add("FAIL", f"{c['name']}: {c['id']} is not a gemeente of world.json")
            continue
        if not isinstance(cell, int) or not 0 <= cell < len(county) or county[cell] != gi:
            wrong.append(c["name"])
        foot = c["footprint"]
        if not foot or foot != sorted(set(foot)) or any(not 0 <= f < len(county) or county[f] != gi for f in foot):
            no_foot.append(c["name"])
        elif cell not in foot:
            no_foot.append(c["name"])
        if not isinstance(c["province"], int) or not 0 <= c["province"] < len(states) or (isinstance(cell, int) and 0 <= cell < len(owner) and owner[cell] != c["province"]):
            off.append(c["name"])
        elif states[c["province"]]["name"] != c["province_name"]:
            off.append(c["name"])
        if not all(isinstance(c[k], (int, float)) for k in ("x", "y")) or not (0 <= c["x"] <= world.get("width", 0) and 0 <= c["y"] <= world.get("height", 0)):
            bad_xy.append(c["name"])
    add("FAIL" if wrong else "PASS", "every city's cell lies in its own gemeente" if not wrong else f"cell not in the gemeente: {', '.join(wrong)}")
    add("FAIL" if no_foot else "PASS", "footprints are the gemeente's land hexes, sorted, and hold the cell" if not no_foot else f"bad footprint: {', '.join(no_foot)}")
    add("FAIL" if off else "PASS", "province index, name and the owner of the cell agree" if not off else f"province mismatch: {', '.join(off)}")
    if bad_xy:
        add("FAIL", f"x/y outside the map: {', '.join(bad_xy)}")
    caps = [c["id"] for c in cities if c["capital"]]
    seats = [c["id"] for c in cities if c["seat_of_government"]]
    add("PASS" if caps == [CAPITAL] and seats == [SEAT_OF_GOVERNMENT] else "FAIL",
        f"capital {caps} (Amsterdam only), seat of government {seats} (Den Haag only)")
    # ranks
    rank_bad = []
    for key in RANK_KEYS:
        vals = [c["population"] if key == "population" else (c["growth"] if key == "growth" else c["yields"][key]) for c in cities]
        rs = [c["ranks"].get(key) for c in cities]
        if any((v is None) != (r is None) for v, r in zip(vals, rs)) or sorted(r for r in rs if r is not None) != list(range(1, sum(v is not None for v in vals) + 1)):
            rank_bad.append(key)
        else:  # the order must follow the values, ties by population
            have = sorted((i for i, v in enumerate(vals) if v is not None), key=lambda i: rs[i])
            if any(vals[a] < vals[b] or (vals[a] == vals[b] and pops[a] < pops[b]) for a, b in zip(have, have[1:])):
                rank_bad.append(key)
    add("FAIL" if rank_bad else "PASS", "ranks are permutations that follow the values (null where the value is null)" if not rank_bad else f"bad ranks: {', '.join(rank_bad)}")
    # peers
    pb = [c["name"] for c in cities if len(c["peers"]) != 5 or len(set(c["peers"])) != 5 or c["id"] in c["peers"] or any(p not in ids for p in c["peers"])]
    add("FAIL" if pb else "PASS", "5 peers per city, other cities of the list" if not pb else f"bad peers: {', '.join(pb)}")
    # Gold
    by_id = {c["id"]: c for c in cities}
    regions: dict[str, list[dict]] = {}
    gold_bad = []
    for c in cities:
        reg, gold = c["gold_region"], c["yields"]["gold"]
        if reg is None:
            if gold is not None:
                gold_bad.append(c["name"])
            continue
        if list(reg) != GOLD_REGION_KEYS or reg["carried_by"] not in by_id:
            gold_bad.append(c["name"])
            continue
        regions.setdefault(reg["code"], []).append(c)
        if (gold is not None) != (reg["carried_by"] == c["id"]) or (gold is not None and gold != reg["gdp"]):
            gold_bad.append(c["name"])
    for code, members in regions.items():
        carriers = [c["id"] for c in members if c["yields"]["gold"] is not None]
        top = max(members, key=lambda c: c["population"])["id"]
        if len(carriers) != 1 or carriers != [top] or any(c["gold_region"]["carried_by"] != top or c["gold_region"]["gdp"] != members[0]["gold_region"]["gdp"] for c in members):
            gold_bad.append(f"region {code}")
    add("FAIL" if gold_bad else "PASS", "Gold: exactly one carrier per region, the most populous city" if not gold_bad else f"Gold rule broken: {', '.join(gold_bad)}")
    carriers = sum(1 for c in cities if c["yields"]["gold"] is not None)
    carried = sum(1 for c in cities if c["gold_region"] and c["yields"]["gold"] is None)
    msg = f"Gold: {carriers} cities carry a region's GDP, {carried} share a region with a larger city (the {n} cities lie in {len(regions)} regions)"
    if (carriers, carried) == (EXPECTED_CARRIERS, EXPECTED_CARRIED):
        add("PASS", msg)
    else:
        add("NOTE", msg + f"; docs/research/gold-regions.json expects {EXPECTED_CARRIERS} and {EXPECTED_CARRIED}")
    # nulls
    nulls = {label: [c["name"] for c in cities if get(c) is None] for label, get in NULLABLE}
    shown = ", ".join(f"{label} {len(v)}" + (" (carried by a larger city)" if label == "yields.gold" else "") for label, v in nulls.items() if v)
    add("NOTE" if shown else "PASS", f"nulls (never 0): {shown}" if shown else "no null fields")
    add("NOTE", "growth left out for: " + (", ".join(nulls["growth"]) or "-"))
    if (n_unnamed := [c["name"] for c in cities if c["jobs_period"] != JOBS_PERIOD or c["population_date"] != POPULATION_DATE]):
        add("FAIL", f"population_date or jobs_period differ from the vintage: {', '.join(n_unnamed)}")
    return out


def check(web_dir: Path) -> list[tuple[str, str]]:
    path = Path(web_dir) / "cities.json"
    if not path.exists():
        return [("NOTE", "cities.json is missing")]
    try:
        cities = json.loads(path.read_text(encoding="utf-8"))
    except ValueError as exc:
        return [("FAIL", f"cities.json is not valid JSON: {exc}")]
    if not cities:
        return [("NOTE", "cities.json is a placeholder (empty list): not built yet")]
    wpath = Path(web_dir) / "world.json"
    if not wpath.exists():
        return [("NOTE", "world.json is missing: cities not checked against the map")]
    return validate(cities, json.loads(wpath.read_text(encoding="utf-8")))
