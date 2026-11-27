"""states.json: the 12 provinces, in world.json `states` order, with population, yields, growth, ranks and land cover.

A province uses its own CBS figures (population 70072ned, jobs 83582NED, GDP 85924NED). Its Gold is the province's own GDP, not a
carried regional one. `land` is the mean of the world.json land-cover shares over the province's land hexes.
"""

from __future__ import annotations

import json
from pathlib import Path

from ..core.paths import WEB_DATA
from ..core.store import load_interim, write_web
from ..sources.cbs_kerncijfers import LATEST
from . import growth as G
from .ranking import RANK_KEYS, add_ranks
from .yields import KEYS, economy

REQUIRES = ["_world", "cbs_gebieden", "cbs_kerncijfers", "cbs_banen", "cbs_bbp_regio", "cbs_indeling", "cities.json", "resources.json"]
PRODUCES = ["states.json"]

STATE_KEYS = ["code", "abbr", "name", "population", "yields", "jobs_total", "growth", "growth_years", "ranks", "land", "energy", "cities", "gemeenten"]
PCT_KEYS = ["woods", "heath", "dunes", "grassland", "arable", "glasshouses", "wetland", "urban"]
EMPTY_LAND = dict.fromkeys(PCT_KEYS)
ENERGY_NOTE = ("Only the power stations (500 MW or more, and Borssele) and the onshore wind hexes (50 MW or more) mapped as resources are counted: "
               "this is not the province's total generating capacity. Offshore wind, gas fields, salt and mills are not in these megawatts.")


def land_shares(world: dict, s: int) -> dict:
    """Mean world `pct` (0-100) over the province's land hexes that have land-cover samples (cover > 0), as 0..1 fractions.
    A province with no such hex gets nulls."""
    cells = [i for i, o in enumerate(world["owner"]) if o == s and world["cover"][i]]
    if not cells:
        return dict(EMPTY_LAND)
    return {k: round(sum(world["pct"][k][i] for i in cells) / len(cells) / 100, 4) for k in PCT_KEYS}


def energy_by_province() -> dict[str, dict] | None:
    """abbr -> {unit, total, by_type, sites, note}: MW summed over resources.json items of every type whose unit is MW, by the item's `province`.
    The key "" is the default row (a province without a mapped site gets real zeros: nothing mapped there). None if resources.json is not built."""
    path = WEB_DATA / "resources.json"
    if not path.exists():
        return None
    res = json.loads(path.read_text(encoding="utf-8"))
    mw_types = [t["id"] for t in res.get("types", []) if t["unit"] == "MW"]
    if not mw_types:
        return None
    mw: dict[str, dict] = {}
    sites: dict[str, dict] = {}
    for it in res["items"]:
        if it["type"] in mw_types and it.get("province"):
            mw.setdefault(it["province"], dict.fromkeys(mw_types, 0))[it["type"]] += it["value"] or 0
            sites.setdefault(it["province"], dict.fromkeys(mw_types, 0))[it["type"]] += 1
    out = {}
    for abbr in ["", *mw]:
        by_type = {k: round(v) for k, v in mw.get(abbr, dict.fromkeys(mw_types, 0)).items()}
        out[abbr] = {"unit": "MW", "total": sum(by_type.values()), "by_type": by_type, "sites": sites.get(abbr, dict.fromkeys(mw_types, 0)), "note": ENERGY_NOTE}
    return out


def build_states() -> list[dict]:
    world = load_interim("_world")
    provinces = {p["code"]: p for p in load_interim("cbs_gebieden")["provinces"]}
    kern = load_interim("cbs_kerncijfers")["regions"]
    jobs = load_interim("cbs_banen")["regions"]
    gdp = load_interim("cbs_bbp_regio")["regions"]
    indeling = load_interim("cbs_indeling")["gemeenten"]
    cities = json.loads((WEB_DATA / "cities.json").read_text(encoding="utf-8"))
    energy = energy_by_province()
    if energy is None:
        print("    resources.json not built yet: energy left null")
    states = []
    for i, code in enumerate(world["states"]):
        p = provinces[code]
        g, _ = G.growth(kern.get(code))
        econ = economy(jobs.get(code), (gdp.get(code) or {}).get("gdp_eur"))
        states.append({
            "code": code,
            "abbr": p["abbr"],
            "name": p["name"],
            "population": (kern[code].get(LATEST) or {}).get("population"),
            "yields": econ["yields"],
            "jobs_total": econ["jobs_total"],
            "growth": g,
            "growth_years": G.WINDOW,
            "land": land_shares(world, i),
            "energy": dict(energy.get(p["abbr"]) or energy[""]) if energy is not None else None,
            "cities": [c["id"] for c in cities if c["province"] == i],
            "gemeenten": sum(1 for g_ in indeling.values() if g_["province"] == code),
        })

    def value(s, key):
        return s["yields"][key] if key in KEYS else s[key]

    add_ranks(states, value)
    return [{k: s[k] for k in STATE_KEYS} for s in states]


def build() -> None:
    states = build_states()
    write_web("states.json", states)
    print(f"    {len(states)} provinces, {sum(len(s['cities']) for s in states)} cities in them, {sum(s['gemeenten'] for s in states)} gemeenten")


# ---------------------------------------------------------------- check


def validate(states: list, world: dict, cities: list | None) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []

    def add(level, msg):
        out.append((level, msg))

    if not isinstance(states, list):
        return [("FAIL", "states.json: expected a list")]
    if not states:
        return [("NOTE", "states.json is empty (not built yet: run the states builder)")]
    codes = [s["code"] for s in world.get("states", [])]
    if len(states) != len(codes) or any(not isinstance(s, dict) or list(s) != STATE_KEYS for s in states):
        return [("FAIL", f"states.json: expected {len(codes)} provinces with exactly the contract's keys")]
    add("PASS" if [s["code"] for s in states] == codes else "FAIL", f"states.json: {len(states)} provinces in world.json order")
    pops = [s["population"] for s in states]
    if any(not isinstance(p, int) or p <= 0 for p in pops):
        add("FAIL", "states.json: population must be a positive whole number")
    bad = []
    for key in RANK_KEYS:
        vals = [s["population"] if key == "population" else (s["growth"] if key == "growth" else s["yields"][key]) for s in states]
        rs = [s["ranks"].get(key) for s in states]
        n = sum(v is not None for v in vals)
        if any((v is None) != (r is None) for v, r in zip(vals, rs)) or sorted(r for r in rs if r is not None) != list(range(1, n + 1)):
            bad.append(key)
        else:
            have = sorted((i for i, v in enumerate(vals) if v is not None), key=lambda i: rs[i])
            if any(vals[a] < vals[b] or (vals[a] == vals[b] and pops[a] < pops[b]) for a, b in zip(have, have[1:])):
                bad.append(key)
    add("FAIL" if bad else "PASS", f"ranks run 1..{len(states)} and follow the values" if not bad else f"bad ranks: {', '.join(bad)}")
    land_bad = [s["abbr"] for s in states if any(s["land"].get(k) is None for k in PCT_KEYS) or abs(sum(s["land"].values()) - 1) > 0.002]
    add("FAIL" if land_bad else "PASS", "land shares are fractions that add up to 1" if not land_bad else f"land shares off: {', '.join(land_bad)}")
    en = [s["energy"] for s in states]
    if all(e is None for e in en):
        add("NOTE", "energy is null in every province (resources.json not built when states were built)")
    else:
        bad_en = [s["abbr"] for s in states if not isinstance(s["energy"], dict) or set(s["energy"]) != {"unit", "total", "by_type", "sites", "note"}
                  or s["energy"]["total"] != sum(s["energy"]["by_type"].values())]
        add("FAIL" if bad_en else "PASS", f"energy blocks: unit, total = sum of by_type, sites, note" if not bad_en else f"bad energy in {bad_en}")
        n_mapped = sum(1 for e in en if e and e["total"] > 0)
        add("NOTE", f"{n_mapped} of {len(states)} provinces have a mapped power site (a zero means none mapped, not none present)")
    total_g = sum(s["gemeenten"] for s in states)
    n_gem = len(world.get("counties", []))
    add("PASS" if total_g == n_gem else "FAIL", f"{total_g} gemeenten counted in the provinces (world.json has {n_gem})")
    if cities:
        listed = sorted(c for s in states for c in s["cities"])
        want = sorted(c["id"] for c in cities)
        mism = [c["id"] for c in cities if c["id"] not in states[c["province"]]["cities"]]
        add("PASS" if listed == want and not mism else "FAIL", f"the {len(listed)} cities are listed once, in their own province" if listed == want and not mism else "states cities do not match cities.json")
    nulls = {k: [s["abbr"] for s in states if s["yields"][k] is None] for k in KEYS}
    nulls["growth"] = [s["abbr"] for s in states if s["growth"] is None]
    shown = ", ".join(f"{k} {len(v)}" for k, v in nulls.items() if v)
    add("NOTE" if shown else "PASS", f"province nulls (never 0): {shown}" if shown else "no null fields in the provinces")
    return out


def check(web_dir: Path) -> list[tuple[str, str]]:
    web = Path(web_dir)
    path = web / "states.json"
    if not path.exists():
        return [("NOTE", "states.json is missing")]
    try:
        states = json.loads(path.read_text(encoding="utf-8"))
    except ValueError as exc:
        return [("FAIL", f"states.json is not valid JSON: {exc}")]
    if not states:
        return [("NOTE", "states.json is a placeholder (empty list): not built yet")]
    if not (web / "world.json").exists():
        return [("NOTE", "world.json is missing: provinces not checked against the map")]
    world = json.loads((web / "world.json").read_text(encoding="utf-8"))
    cities = json.loads((web / "cities.json").read_text(encoding="utf-8")) if (web / "cities.json").exists() else None
    return validate(states, world, cities)
