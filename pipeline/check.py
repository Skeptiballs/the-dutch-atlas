"""Validate web/data/*.json against docs/DATA_CONTRACTS.md (v3) and report data quality.

    python -m pipeline check

Part 1 checks each file's shape: required keys, types, per-cell array lengths and value ranges, cross references.
Part 2 is a data-quality report for the Netherlands map: 12 provinces, 342 gemeenten, the number of land hexes, the
gemeenten that own no hex, the islands rule, and the size of the river, outline and water layers.

Every line is PASS, NOTE, WARN or FAIL. The exit code is 1 if anything FAILed. WARN thresholds are the constants below.

Part 3 runs builder-level checks: any module in pipeline/build/ may define

    def check(web_dir: Path) -> list[tuple[str, str]]   # [(level, message)], level in PASS/NOTE/WARN/FAIL

to validate the files it PRODUCES, so a new builder never has to edit this file. It is discovered
automatically (see run_builder_checks); a missing output should be reported as a NOTE (or WARN), not a FAIL,
unless the file is required. A check that raises is reported as a FAIL with the error.
"""

from __future__ import annotations

import json
import math
import re
from collections import Counter
from pathlib import Path

from .core.console import utf8_console
from .core.paths import INTERIM, WEB_DATA

CONTRACT_VERSION = 3
N_PROVINCES = 12
N_GEMEENTEN = 342
LAND_HEXES = (1600, 2200)  # Dutch land hexes (owner >= 0): fewer or more is a WARN
RIVERS = (20, 80)  # entries in world.json rivers
WATERS = (20, 400)  # large-water polygons (lakes and tidal waters)
MAX_WORLD_BYTES = 1_500_000  # world.json should stay under ~1.5 MB
FRAME_SLACK_KM = 1.0  # vector coordinates may overshoot the frame by this much

REQUIRED = ["world.json", "sources.json"]
# Placeholders in v3: the files the app still loads, with their minimal top-level type.
PLACEHOLDERS = {"cities.json": list, "states.json": list, "nation.json": dict, "lenses.json": dict, "resources.json": dict,
                "infrastructure.json": dict, "trade.json": dict, "wonders.json": dict}

WATER_IDS = range(0, 5)  # land, open sea, coast, lake, estuary
RELIEF_IDS = range(0, 3)  # flat, hills, high hills
COVER_KEYS = ["none", "woods", "heath", "dunes", "grassland", "arable", "glasshouses", "wetland", "urban"]  # index = cover id
COVER_IDS = range(len(COVER_KEYS))
PCT_KEYS = COVER_KEYS[1:]
NO_COVER_WARN = 0.005  # more than this share of Dutch land hexes without a cover class is a WARN
RIVER_KINDS = {"river", "canal", "estuary"}
WATER_KINDS = {"lake", "estuary"}
COLOR = re.compile(r"^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?([0-9a-fA-F]{2})?$")


# ---------------------------------------------------------------- reporting


class Report:
    """Collects PASS/WARN/FAIL/NOTE lines and prints them as they come."""

    def __init__(self, quiet: bool = False):
        self.lines: list[tuple[str, str]] = []
        self.quiet = quiet

    def _add(self, level: str, msg: str) -> None:
        self.lines.append((level, msg))
        if not self.quiet:
            print(f"  {level:4}  {msg}")

    def ok(self, msg):
        self._add("PASS", msg)

    def warn(self, msg):
        self._add("WARN", msg)

    def fail(self, msg):
        self._add("FAIL", msg)

    def note(self, msg):
        self._add("NOTE", msg)

    def section(self, title):
        if not self.quiet:
            print(f"\n[{title}]")

    def count(self, level: str) -> int:
        return sum(1 for lv, _ in self.lines if lv == level)

    @property
    def failed(self) -> bool:
        return self.count("FAIL") > 0


def is_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def is_num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _sample(items, n=5) -> str:
    items = list(items)
    more = f" … (+{len(items) - n})" if len(items) > n else ""
    return ", ".join(str(x) for x in items[:n]) + more


def need_keys(r: Report, what: str, obj, keys) -> bool:
    """FAIL (once per object kind) if `obj` is not a dict or lacks keys. Returns True if all present."""
    if not isinstance(obj, dict):
        r.fail(f"{what}: expected an object, got {type(obj).__name__}")
        return False
    missing = [k for k in keys if k not in obj]
    if missing:
        r.fail(f"{what}: missing {', '.join(missing)}")
        return False
    return True


def check_cells(r: Report, name: str, arr, n: int, lo=None, hi=None, *, kind="int") -> bool:
    """A per-cell array: length n, every value an int (or number) within [lo, hi]."""
    if not isinstance(arr, list) or len(arr) != n:
        got = len(arr) if isinstance(arr, list) else type(arr).__name__
        r.fail(f"{name}: expected {n} values, got {got}")
        return False
    test = is_int if kind == "int" else is_num
    bad = [i for i, v in enumerate(arr) if not test(v) or (lo is not None and v < lo) or (hi is not None and v > hi)]
    if bad:
        r.fail(f"{name}: {len(bad)} values not {kind} in [{lo}, {hi}] (cells {_sample(bad)}; e.g. {arr[bad[0]]!r})")
        return False
    return True


# ---------------------------------------------------------------- validators


def _flat_rings_ok(rings) -> bool:
    return (isinstance(rings, list) and bool(rings)
            and all(isinstance(g, list) and len(g) >= 6 and len(g) % 2 == 0 and all(is_num(v) for v in g) for g in rings))


def _outside_frame(rings, width, height) -> int:
    """Number of vertices outside the frame (plus slack) in a list of flat rings."""
    n = 0
    for g in rings:
        for k in range(0, len(g) - 1, 2):
            if not (-FRAME_SLACK_KM <= g[k] <= width + FRAME_SLACK_KM and -FRAME_SLACK_KM <= g[k + 1] <= height + FRAME_SLACK_KM):
                n += 1
    return n


def check_world(r: Report, w) -> dict | None:
    """Validate world.json. Returns a small context (n, owner, states, …) for the other checks, or None."""
    if not isinstance(w, dict):
        r.fail("world.json: not an object")
        return None
    fails_before = r.count("FAIL")
    if w.get("version") != CONTRACT_VERSION:
        r.fail(f"world.json: version is {w.get('version')!r}, expected {CONTRACT_VERSION}")
    if not need_keys(r, "world.json grid", w.get("grid"), ["radius", "cols", "rows"]):
        return None
    g = w["grid"]
    if not (is_num(g["radius"]) and g["radius"] > 0 and is_int(g["cols"]) and is_int(g["rows"]) and g["cols"] > 0 and g["rows"] > 0):
        r.fail(f"world.json grid: bad values {g}")
        return None
    if abs(g["radius"] * math.sqrt(3) - 4.6) > 0.001:
        r.warn(f"world.json grid: hexes are {g['radius'] * math.sqrt(3):.3f} km across the flats, the product decision is 4.6")
    n = g["cols"] * g["rows"]
    need_keys(r, "world.json", w, ["width", "height", "margin", "projection", "owner", "county", "elev", "water", "relief", "cover", "pct", "reclaimed",
                                   "tables", "states", "counties", "rivers", "outline", "waters", "provinces"])
    for k in ("width", "height", "margin"):
        if k in w and not is_num(w[k]):
            r.fail(f"world.json {k}: not a number ({w[k]!r})")
    if "projection" in w:
        need_keys(r, "world.json projection", w["projection"], ["crs", "origin_x", "origin_y", "frame_rd", "lon", "lat"])
        if isinstance(w["projection"], dict) and w["projection"].get("crs") != "EPSG:28992":
            r.fail(f"world.json projection: crs is {w['projection'].get('crs')!r}, expected EPSG:28992")

    states, counties = w.get("states") or [], w.get("counties") or []
    if not all(isinstance(s, dict) and {"code", "abbr", "name"} <= s.keys() for s in states):
        r.fail("world.json states (provinces): every entry needs code, abbr, name")
    if not all(isinstance(c, dict) and {"code", "name"} <= c.keys() for c in counties):
        r.fail("world.json counties (gemeenten): every entry needs code, name")
    if len(states) != N_PROVINCES:
        r.fail(f"world.json states: {len(states)} provinces, expected {N_PROVINCES}")
    if len(counties) != N_GEMEENTEN:
        r.fail(f"world.json counties: {len(counties)} gemeenten, expected {N_GEMEENTEN}")
    if any(isinstance(s, dict) and not str(s.get("code", "")).startswith("PV") for s in states):
        r.fail("world.json states: province codes must be CBS codes (PV..)")
    if any(isinstance(c, dict) and not str(c.get("code", "")).startswith("GM") for c in counties):
        r.fail("world.json counties: gemeente codes must be CBS codes (GM..)")

    ok = True
    owner = w.get("owner")
    ok &= check_cells(r, "world.json owner", owner, n, -2, len(states) - 1)
    ok &= check_cells(r, "world.json county", w.get("county"), n, -1, len(counties) - 1)
    ok &= check_cells(r, "world.json elev", w.get("elev"), n)
    if "elev_max" in w:
        ok &= check_cells(r, "world.json elev_max", w["elev_max"], n, 0, 1000)
    water = w.get("water")
    if "water" in w:
        ok &= check_cells(r, "world.json water", water, n, 0, len(WATER_IDS) - 1)
    if "relief" in w:
        ok &= check_cells(r, "world.json relief", w["relief"], n, 0, len(RELIEF_IDS) - 1)
    if "cover" in w:
        ok &= check_cells(r, "world.json cover", w["cover"], n, 0, len(COVER_IDS) - 1)
    if "reclaimed" in w:
        ok &= check_cells(r, "world.json reclaimed", w["reclaimed"], n, 0, 1)
    owner_ok = isinstance(owner, list) and len(owner) == n and all(is_int(v) for v in owner)
    county, relief, elev = w.get("county"), w.get("relief"), w.get("elev")

    if owner_ok and isinstance(water, list) and len(water) == n:
        wet_land = [i for i, (o, wt) in enumerate(zip(owner, water)) if o != -1 and wt != 0]
        dry_water = [i for i, (o, wt) in enumerate(zip(owner, water)) if o == -1 and wt == 0]
        if wet_land:
            r.fail(f"world.json: {len(wet_land)} land cells have water > 0 (cells {_sample(wet_land)})")
        if dry_water:
            r.fail(f"world.json: {len(dry_water)} water cells have water = 0 (cells {_sample(dry_water)})")
        if isinstance(relief, list) and len(relief) == n:
            bad = sum(1 for wt, rl in zip(water, relief) if is_int(wt) and wt != 0 and rl != 0)
            if bad:
                r.fail(f"world.json relief: {bad} water cells have relief != 0")
        if isinstance(elev, list) and len(elev) == n:
            high = [i for i, (wt, e) in enumerate(zip(water, elev)) if is_int(wt) and wt != 0 and is_num(e) and e > 0]
            if high:
                r.fail(f"world.json elev: {len(high)} water cells have elev > 0 (water elev is the mean depth, <= 0; cells {_sample(high)})")
        if isinstance(county, list) and len(county) == n:
            stray = [i for i, (o, c) in enumerate(zip(owner, county)) if (o < 0) != (c < 0)]
            if stray:
                r.fail(f"world.json county: {len(stray)} cells where province owner and gemeente disagree about being Dutch (cells {_sample(stray)})")

    pct = w.get("pct")
    if "pct" in w and need_keys(r, "world.json pct", pct, PCT_KEYS):
        pct_ok = all([check_cells(r, f"world.json pct.{k}", pct[k], n, 0, 100) for k in PCT_KEYS])
        ok &= pct_ok
        cover, reclaimed = w.get("cover"), w.get("reclaimed")
        if pct_ok and owner_ok and isinstance(cover, list) and len(cover) == n and all(is_int(v) for v in cover) \
                and isinstance(reclaimed, list) and len(reclaimed) == n:
            outside = [i for i in range(n) if owner[i] < 0 and (cover[i] or reclaimed[i] or any(pct[k][i] for k in PCT_KEYS))]
            if outside:
                r.fail(f"world.json cover/pct/reclaimed: {len(outside)} cells that are not Dutch land carry values (cells {_sample(outside)})")
            odd = [i for i in range(n) if owner[i] >= 0 and cover[i] and sum(pct[k][i] for k in PCT_KEYS) != 100]
            if odd:
                r.fail(f"world.json pct: {len(odd)} Dutch land hexes with a cover class whose shares do not sum to 100 (cells {_sample(odd)})")
            blank = [i for i in range(n) if owner[i] >= 0 and not cover[i] and any(pct[k][i] for k in PCT_KEYS)]
            if blank:
                r.fail(f"world.json pct: {len(blank)} hexes with cover 0 have non-zero shares (cells {_sample(blank)})")

    tables = w.get("tables")
    if "tables" in w and need_keys(r, "world.json tables", tables, ["water", "relief", "cover", "islands"]):
        for t, ids in (("water", WATER_IDS), ("relief", RELIEF_IDS)):
            got = sorted(e.get("id") for e in tables[t] if isinstance(e, dict))
            if got != list(ids) or not all("name" in e for e in tables[t]):
                r.fail(f"world.json tables.{t}: expected ids {list(ids)} with names, got {got}")
        bad = [e for e in tables["water"] if isinstance(e, dict) and e.get("id", 0) and not COLOR.match(str(e.get("color", "")))]
        if bad:
            r.fail(f"world.json tables.water: {len(bad)} water classes lack a colour")
        cov = [e for e in tables["cover"] if isinstance(e, dict)] if isinstance(tables["cover"], list) else []
        if [e.get("id") for e in cov] != list(COVER_IDS) or [e.get("key") for e in cov] != COVER_KEYS:
            r.fail(f"world.json tables.cover: expected ids 0-8 with keys {COVER_KEYS}, got {[(e.get('id'), e.get('key')) for e in cov]}")
        elif not all(e.get("name") and e.get("rule") and isinstance(e.get("sources"), list) and (not e["id"] or COLOR.match(str(e.get("color", ""))))
                     for e in cov):
            r.fail("world.json tables.cover: every class needs name, rule, sources (a list) and, from id 1, a colour")
        if not isinstance(tables.get("reclaimed"), dict) or not tables["reclaimed"].get("rule"):
            r.fail("world.json tables.reclaimed: expected an object with a rule")
        if not isinstance(tables["islands"], list) or not all(isinstance(e, dict) and {"code", "name"} <= e.keys() for e in tables["islands"]):
            r.fail("world.json tables.islands: expected a list of {code, name}")

    width, height = w.get("width"), w.get("height")
    rivers = w.get("rivers") or []
    bad = [i for i, rv in enumerate(rivers) if not isinstance(rv, dict) or not {"name", "rank", "pts", "w", "prio", "kind"} <= rv.keys()
           or not is_int(rv["rank"]) or rv.get("prio") not in (1, 2) or rv.get("kind") not in RIVER_KINDS or not is_num(rv.get("w"))
           or not isinstance(rv["pts"], list) or len(rv["pts"]) < 4 or len(rv["pts"]) % 2 or not all(is_num(v) for v in rv["pts"])]
    if bad:
        r.fail(f"world.json rivers: {len(bad)} malformed (need name, int rank, w, prio 1|2, kind river|canal|estuary, pts=[x0,y0,x1,y1,…])")

    outline = w.get("outline")
    if "outline" in w and need_keys(r, "world.json outline", outline, ["nl", "neighbours"]):
        if not _flat_rings_ok(outline["nl"]):
            r.fail("world.json outline.nl: expected a non-empty list of flat rings [x0, y0, x1, y1, …]")
        nb = outline["neighbours"]
        if not isinstance(nb, list) or not all(isinstance(c, dict) and "name" in c and _flat_rings_ok(c.get("rings")) for c in nb):
            r.fail("world.json outline.neighbours: expected [{name, rings}] with flat rings")
    waters = w.get("waters")
    if "waters" in w:
        if not isinstance(waters, list) or not all(isinstance(x, dict) and {"name", "kind", "rings"} <= x.keys() and x["kind"] in WATER_KINDS
                                                   and _flat_rings_ok(x["rings"]) for x in waters):
            r.fail("world.json waters: expected [{name, kind lake|estuary, rings}] with flat rings")
    provinces = w.get("provinces")
    if "provinces" in w:
        if not isinstance(provinces, list) or not all(isinstance(x, dict) and {"code", "rings"} <= x.keys() and _flat_rings_ok(x["rings"]) for x in provinces):
            r.fail("world.json provinces: expected [{code, abbr, name, rings}] with flat rings")
        elif sorted(x["code"] for x in provinces) != sorted(s.get("code") for s in states if isinstance(s, dict)):
            r.fail("world.json provinces: codes do not match world.json states")

    if is_num(width) and is_num(height):
        stray = {"rivers": 0, "outline": 0, "waters": 0, "provinces": 0}
        stray["rivers"] = _outside_frame([[v for v in rv["pts"]] for rv in rivers if isinstance(rv, dict) and isinstance(rv.get("pts"), list)], width, height)
        if isinstance(outline, dict) and isinstance(outline.get("nl"), list):
            stray["outline"] = _outside_frame([g for g in outline["nl"] if isinstance(g, list)], width, height)
        if isinstance(waters, list):
            stray["waters"] = _outside_frame([g for x in waters if isinstance(x, dict) and isinstance(x.get("rings"), list) for g in x["rings"] if isinstance(g, list)], width, height)
        if isinstance(provinces, list):
            stray["provinces"] = _outside_frame([g for x in provinces if isinstance(x, dict) and isinstance(x.get("rings"), list) for g in x["rings"] if isinstance(g, list)], width, height)
        if any(stray.values()):
            r.warn("world.json: vector vertices outside the frame: " + ", ".join(f"{k} {v}" for k, v in stray.items() if v))

    if ok and r.count("FAIL") == fails_before:
        r.ok(f"world.json: {g['cols']}×{g['rows']} grid, {len(states)} provinces, {len(counties)} gemeenten, {len(rivers)} rivers")
    return {
        "n": n, "grid": g, "owner": owner if owner_ok else None, "county": county if isinstance(county, list) else None,
        "states": states, "counties": counties, "water": water, "relief": relief, "elev": elev,
        "cover": w.get("cover"), "pct": pct if isinstance(pct, dict) else None, "reclaimed": w.get("reclaimed"), "projection": w.get("projection"),
        "width": width, "height": height, "rivers": rivers, "outline": outline, "waters": waters, "provinces": provinces,
        "tables": tables if isinstance(tables, dict) else {},
    }


def check_sources(r: Report, doc) -> set | None:
    if not isinstance(doc, list):
        r.fail("sources.json: expected a list")
        return None
    fails_before = r.count("FAIL")
    keys = ["id", "title", "publisher", "homepage", "license", "description", "used_for", "vintage", "files"]
    ids = set()
    for s in doc:
        what = f"sources.json {s.get('id') if isinstance(s, dict) else s!r}"
        if not need_keys(r, what, s, keys):
            continue
        if s["id"] in ids:
            r.fail(f"{what}: duplicate id")
        ids.add(s["id"])
        bad = [f for f in s["files"] if not isinstance(f, dict) or not {"file", "url", "retrieved", "sha256", "bytes"} <= f.keys()]
        if bad:
            r.fail(f"{what}: {len(bad)} file entries lack file/url/retrieved/sha256/bytes")
        if not s["files"]:
            r.warn(f"{what}: no files cited (not fetched yet?)")
    if r.count("FAIL") == fails_before:
        r.ok(f"sources.json: {len(doc)} sources, {sum(len(s['files']) for s in doc if isinstance(s, dict))} files")
    return ids


def check_placeholders(r: Report, docs: dict) -> None:
    """The v3 placeholder files: present (so the app does not 404) and empty of fake numbers."""
    bad = [n for n, t in PLACEHOLDERS.items() if docs.get(n) is not None and not isinstance(docs[n], t)]
    if bad:
        r.fail(f"placeholder files with the wrong top-level type: {', '.join(bad)}")
    missing = [n for n in PLACEHOLDERS if docs.get(n) is None]
    if missing:
        r.note(f"placeholder files missing (the browser tolerates that, with 404s in the network log): {', '.join(missing)}")
    if not bad and not missing:
        r.ok(f"{len(PLACEHOLDERS)} placeholder files present")


# ---------------------------------------------------------------- data quality


def _interim(interim_dir: Path, name: str):
    p = interim_dir / f"{name}.json"
    if not p.exists():
        return None
    try:
        return json.loads(p.read_text())
    except ValueError:
        return None


def quality_world(r: Report, ctx: dict, world_interim: dict | None, size: int | None) -> None:
    owner, county, water = ctx["owner"], ctx["county"], ctx["water"]
    if owner is None or county is None or not isinstance(water, list):
        return
    n = ctx["n"]
    land = [i for i in range(n) if owner[i] >= 0]
    lo, hi = LAND_HEXES
    (r.ok if lo <= len(land) <= hi else r.warn)(f"{len(land)} Dutch land hexes (expected {lo}-{hi}); {sum(1 for o in owner if o == -2)} foreign land, {sum(1 for o in owner if o == -1)} water")
    by_province = Counter(owner[i] for i in land)
    empty = [s.get("abbr") for k, s in enumerate(ctx["states"]) if isinstance(s, dict) and not by_province.get(k)]
    if empty:
        r.fail(f"provinces without a land hex: {_sample(empty)}")
    r.note("water hexes: " + ", ".join(f"{e.get('name')} {sum(1 for i in range(n) if owner[i] == -1 and water[i] == e['id'])}"
                                       for e in ctx["tables"].get("water", []) if isinstance(e, dict) and e.get("id")))

    # gemeenten: owning at least one hex, or touching one (one of its sample points lies in a Dutch land hex)
    owning = {county[i] for i in land if county[i] >= 0}
    touching = set(owning)
    if world_interim and isinstance(world_interim.get("county_samples"), list):
        touching |= {g for smp in world_interim["county_samples"] for g in smp if isinstance(g, int) and g >= 0}
    names = [c.get("name") for k, c in enumerate(ctx["counties"]) if isinstance(c, dict) and k not in touching]
    unseen = [k for k in range(len(ctx["counties"])) if k not in touching]
    r.note(f"{len(ctx['counties']) - len(owning)} of {len(ctx['counties'])} gemeenten own no hex; {len(unseen)} of them do not touch one either"
           + (f": {_sample(names, 8)}" if names else ""))

    # the islands rule
    codes = {c.get("code"): k for k, c in enumerate(ctx["counties"]) if isinstance(c, dict)}
    islands = [e for e in ctx["tables"].get("islands", []) if isinstance(e, dict)]
    lost = [e.get("name") for e in islands if codes.get(e.get("code")) not in owning]
    if not islands:
        r.fail("islands rule: tables.islands is empty")
    elif lost:
        r.fail(f"islands rule: no land hex for {_sample(lost)}")
    else:
        r.ok(f"islands rule: all {len(islands)} island gemeenten own a land hex")

    below = sum(1 for i in land if isinstance(ctx["elev"], list) and ctx["elev"][i] < 0)
    r.note(f"{below} Dutch land hexes lie below NAP on average (polders)")
    if size is not None:
        (r.ok if size <= MAX_WORLD_BYTES else r.warn)(f"world.json is {size / 1e3:.0f} kB (aim: under {MAX_WORLD_BYTES / 1e6:.1f} MB)")


def inland_water_components(ctx: dict) -> list[list[int]] | None:
    """The water components (6-neighbour) other than the largest one (the open sea), smallest first; None if the grid is unusable."""
    from .core.hexgrid import HexGrid

    owner, g = ctx["owner"], ctx["grid"]
    try:
        grid = HexGrid(float(g["radius"]), int(g["cols"]), int(g["rows"]))
    except (TypeError, KeyError, ValueError):
        return None
    if owner is None or len(owner) != grid.size:
        return None
    seen, comps = set(), []
    for i in range(grid.size):
        if owner[i] != -1 or i in seen:
            continue
        stack, comp = [i], []
        seen.add(i)
        while stack:
            a = stack.pop()
            comp.append(a)
            for b in grid.neighbours(a):
                if owner[b] == -1 and b not in seen:
                    seen.add(b)
                    stack.append(b)
        comps.append(comp)
    comps.sort(key=len)
    return comps[:-1]


def quality_water(r: Report, ctx: dict) -> None:
    """The water clean-up (tables.water_cleanup): no single-hex inland ponds, and Flevoland is an island polder."""
    from .core.hexgrid import HexGrid

    comps = inland_water_components(ctx)
    if comps is None:
        return
    singles = [c[0] for c in comps if len(c) == 1]
    g = ctx["grid"]
    where = [f"({i % int(g['cols'])},{i // int(g['cols'])})" for i in singles]
    if singles:
        r.fail(f"water clean-up: {len(singles)} single-cell inland water components (should be 0): {_sample(where, 8)}")
    else:
        r.ok("water clean-up: 0 single-cell inland water components")
    r.note(f"inland water components: {len(comps)}, of 2 to 3 cells {sum(1 for c in comps if 2 <= len(c) <= 3)}, largest {max((len(c) for c in comps), default=0)}")
    abbrs = {s.get("abbr"): k for k, s in enumerate(ctx["states"]) if isinstance(s, dict)}
    if not {"FL", "GE", "UT"} <= abbrs.keys():
        r.note("water clean-up: provinces FL, GE and UT not all present; Flevoland separation not checked")
        return
    grid, owner = HexGrid(float(g["radius"]), int(g["cols"]), int(g["rows"])), ctx["owner"]
    for other in ("GE", "UT"):
        touch = [(i, j) for i in range(grid.size) if owner[i] == abbrs["FL"] for j in grid.neighbours(i) if owner[j] == abbrs[other]]
        label = "Gelderland" if other == "GE" else "Utrecht"
        if touch:
            r.fail(f"Flevoland touches {label} on land in {len(touch)} hex edges (should be separated by water), e.g. cells {_sample(touch, 3)}")
        else:
            r.ok(f"Flevoland is separated from {label} by water")


# --- land cover and reclaimed land: counts and spot checks (PASS or NOTE: they compare the map with places everybody knows) ---

VELUWE = (5.62, 6.00, 52.03, 52.32)  # lon0, lon1, lat0, lat1: the forest and heath ridge, a little of its farmed edge included
RANDSTAD_CITIES = {"Amsterdam": (4.90, 52.37), "Rotterdam": (4.48, 51.92), "Den Haag": (4.31, 52.08), "Utrecht": (5.12, 52.09)}
DUNE_BELT = (51.95, 53.00, 5.0)  # mainland hexes facing the open North Sea between these latitudes, west of this longitude
VELUWE_MIN, RECLAIMED_MIN, DUNES_MIN = 0.60, 0.80, 0.40


def _hex_geometry(ctx: dict):
    """(cell -> (lon, lat) of its centre, (lon, lat) -> cell, grid), or None if the projection or the grid is unusable."""
    from .core.geo import MapProjection
    from .core.hexgrid import HexGrid

    proj, g = ctx.get("projection"), ctx["grid"]
    try:
        mp = MapProjection(float(proj["origin_x"]), float(proj["origin_y"]))
        grid = HexGrid(float(g["radius"]), int(g["cols"]), int(g["rows"]))
    except (TypeError, KeyError, ValueError):
        return None
    return (lambda i: mp.inverse(*grid.center(*grid.col_row(i)))), (lambda lon, lat: grid.cell_at(*mp(lon, lat))), grid


def quality_cover(r: Report, ctx: dict) -> None:
    owner, cover, reclaimed, water = ctx["owner"], ctx.get("cover"), ctx.get("reclaimed"), ctx["water"]
    n = ctx["n"]
    if owner is None or not isinstance(cover, list) or len(cover) != n or not isinstance(reclaimed, list) or len(reclaimed) != n:
        return
    land = [i for i in range(n) if owner[i] >= 0]
    if not land:
        return
    counts = Counter(cover[i] for i in land)
    r.note("land cover hexes: " + ", ".join(f"{k} {counts.get(i, 0)}" for i, k in enumerate(COVER_KEYS) if i))
    none = counts.get(0, 0)
    share = none / len(land)
    if not none:
        r.ok(f"every Dutch land hex has a land cover class (cover = 0 on 0 of {len(land)})")
    elif share <= NO_COVER_WARN:
        r.note(f"{none} of {len(land)} Dutch land hexes have cover = 0 ({share:.2%})")
    else:
        r.warn(f"{none} of {len(land)} Dutch land hexes have cover = 0 ({share:.1%}; more than {NO_COVER_WARN:.1%})")
    r.note(f"reclaimed hexes (droogmakerijen): {sum(reclaimed[i] for i in land)}")

    geo = _hex_geometry(ctx)
    if geo is None:
        r.note("land cover spot checks skipped: no usable projection or grid")
        return
    centre, locate, grid = geo
    names = [c.get("name") if isinstance(c, dict) else None for c in ctx["counties"]]
    county = ctx["county"] or [-1] * n
    abbrs = [s.get("abbr") if isinstance(s, dict) else None for s in ctx["states"]]

    def verdict(label: str, ok: bool, detail: str) -> None:
        (r.ok if ok else r.note)(f"spot check {label}: {detail}" + ("" if ok else " (below the expected level)"))

    def gemeente(name):
        return [i for i in land if 0 <= county[i] < len(names) and names[county[i]] == name]

    lonlat = {i: centre(i) for i in land}
    vel = [i for i in land if VELUWE[0] <= lonlat[i][0] <= VELUWE[1] and VELUWE[2] <= lonlat[i][1] <= VELUWE[3]]
    if vel:
        f = sum(1 for i in vel if cover[i] in (1, 2)) / len(vel)
        verdict("Veluwe is woods or heath", f >= VELUWE_MIN, f"{f:.0%} of {len(vel)} hexes (expected {VELUWE_MIN:.0%}+)")
    west = gemeente("Westland")
    pct = ctx.get("pct")
    if west and isinstance(pct, dict) and all(isinstance(pct.get(k), list) and len(pct[k]) == n for k in PCT_KEYS):
        mean = {k: sum(pct[k][i] for i in west) / len(west) for k in PCT_KEYS}
        other = max((k for k in PCT_KEYS if k != "urban"), key=mean.get)  # the largest class that is not the towns inside the glass
        glass = sum(1 for i in west if cover[i] == 6)
        verdict("Westland is glasshouses", glass >= 1 and other == "glasshouses",
                f"{glass} of {len(west)} hexes are glasshouses; mean shares glasshouses {mean['glasshouses']:.0f}%, urban {mean['urban']:.0f}%, "
                f"grassland {mean['grassland']:.0f}% (expected: at least one glasshouse hex and glasshouses the largest class that is not urban)")
    for label, sel in (("Haarlemmermeer", gemeente("Haarlemmermeer")), ("Flevoland", [i for i in land if owner[i] < len(abbrs) and abbrs[owner[i]] == "FL"])):
        if sel:
            f = sum(reclaimed[i] for i in sel) / len(sel)
            verdict(f"{label} is reclaimed", f >= RECLAIMED_MIN, f"{f:.0%} of {len(sel)} hexes (expected {RECLAIMED_MIN:.0%}+)")
    if isinstance(water, list) and len(water) == n:
        texel = set(gemeente("Texel"))
        belt = [i for i in land if i not in texel and DUNE_BELT[0] <= lonlat[i][1] <= DUNE_BELT[1] and lonlat[i][0] <= DUNE_BELT[2]
                and any(water[j] in (1, 2) for j in grid.neighbours(i))]
        if belt:
            c = Counter(cover[i] for i in belt)
            f = c.get(3, 0) / len(belt)
            verdict("the coastal dune belt is dunes", f >= DUNES_MIN and max(c, key=c.get) == 3,
                    f"{f:.0%} of {len(belt)} North Sea hexes are dunes (expected {DUNES_MIN:.0%}+ and the most common class); classes "
                    + _sample(sorted(((COVER_KEYS[k], v) for k, v in c.items()), key=lambda kv: -kv[1]), 5))
    cities = {}
    for name, (lon, lat) in RANDSTAD_CITIES.items():
        i = locate(lon, lat)
        cities[name] = COVER_KEYS[cover[i]] if 0 <= i < n and owner[i] >= 0 else "off the map"
    verdict("the Randstad cities are urban", all(v == "urban" for v in cities.values()), ", ".join(f"{k} {v}" for k, v in cities.items()))


def quality_layers(r: Report, ctx: dict) -> None:
    rivers, waters, outline = ctx["rivers"], ctx["waters"], ctx["outline"]
    lo, hi = RIVERS
    (r.ok if lo <= len(rivers) <= hi else r.warn)(f"{len(rivers)} rivers and canals ({sum(len(x.get('pts', [])) // 2 for x in rivers if isinstance(x, dict))} vertices; expected {lo}-{hi})")
    prios = Counter(x.get("prio") for x in rivers if isinstance(x, dict))
    r.note(f"river priorities: {dict(sorted(prios.items()))}")
    if isinstance(waters, list):
        lo, hi = WATERS
        (r.ok if lo <= len(waters) <= hi else r.warn)(f"{len(waters)} large-water polygons (expected {lo}-{hi}); kinds {dict(Counter(x.get('kind') for x in waters if isinstance(x, dict)))}")
    if isinstance(outline, dict) and isinstance(outline.get("nl"), list):
        r.ok(f"outline: {len(outline['nl'])} Dutch land rings, {len(outline.get('neighbours') or [])} neighbouring countries")
    # exact joins: every river that starts or ends on another river's vertex shares that vertex exactly
    ends = [(x["name"], (x["pts"][0], x["pts"][1]), (x["pts"][-2], x["pts"][-1])) for x in rivers if isinstance(x, dict) and isinstance(x.get("pts"), list) and len(x["pts"]) >= 4]
    verts = {x["name"]: set(zip(x["pts"][::2], x["pts"][1::2])) for x in rivers if isinstance(x, dict) and isinstance(x.get("pts"), list)}
    joined = sum(1 for name, a, b in ends for p in (a, b) if any(p in v for o, v in verts.items() if o != name))
    r.note(f"river ends that sit exactly on another river's vertex: {joined}")


# ---------------------------------------------------------------- entry point


def _load(r: Report, web_dir: Path, name: str, required: bool):
    p = web_dir / name
    if not p.exists():
        if required:
            r.fail(f"{name}: missing")
        return None
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except ValueError as exc:
        r.fail(f"{name}: invalid JSON ({exc})")
        return None


LEVELS = ("PASS", "NOTE", "WARN", "FAIL")


def builder_checks() -> list[tuple[str, object]]:
    """(builder module name, check function) for every pipeline/build module that defines check(web_dir).

    Helpers without build() count too, so a module can check a file another builder writes.
    """
    import importlib
    import pkgutil

    from . import build as build_pkg

    out = []
    for m in sorted(pkgutil.iter_modules(build_pkg.__path__), key=lambda m: m.name):
        mod = importlib.import_module(f"{build_pkg.__name__}.{m.name}")
        fn = getattr(mod, "check", None)
        if callable(fn):
            out.append((m.name, fn))
    return out


def run_builder_checks(r: Report, web_dir: Path, checks=None) -> None:
    """Run each builder's check(web_dir) and add its lines to the report (prefixed with the builder name)."""
    checks = builder_checks() if checks is None else checks
    if not checks:
        return
    r.section("builder checks")
    for name, fn in checks:
        try:
            lines = fn(web_dir) or []
        except Exception as exc:  # a broken check must not hide the rest of the report
            r.fail(f"{name}: check() raised {type(exc).__name__}: {exc}")
            continue
        for item in lines:
            try:
                level, msg = item
            except (TypeError, ValueError):
                r.fail(f"{name}: check() returned {item!r}, expected (level, message)")
                continue
            level = str(level).upper()
            if level not in LEVELS:
                r.fail(f"{name}: unknown level {level!r} for: {msg}")
                continue
            r._add(level, f"{name}: {msg}")


def run(web_dir: Path = WEB_DATA, interim_dir: Path = INTERIM, quiet: bool = False, builder_checks_=None) -> Report:
    """Run every check and return the report.

    builder_checks_: None = discover the builder check() functions (part 3); a list of (name, fn) to run those
    instead; [] to skip part 3.
    """
    r = Report(quiet)
    r.section(f"contracts (docs/DATA_CONTRACTS.md v{CONTRACT_VERSION})")
    docs = {name: _load(r, web_dir, name, True) for name in REQUIRED}
    docs.update({name: _load(r, web_dir, name, False) for name in PLACEHOLDERS})
    ctx = check_world(r, docs["world.json"]) if docs["world.json"] is not None else None
    if docs["sources.json"] is not None:
        check_sources(r, docs["sources.json"])
    check_placeholders(r, docs)

    r.section("data quality")
    if ctx is None:
        r.note("world.json unusable; skipping the data-quality report")
        run_builder_checks(r, web_dir, builder_checks_)
        return r
    wi = _interim(interim_dir, "_world")
    world_interim = wi.get("data") if wi else None
    wp = web_dir / "world.json"
    quality_world(r, ctx, world_interim, wp.stat().st_size if wp.exists() else None)
    quality_water(r, ctx)
    quality_layers(r, ctx)
    quality_cover(r, ctx)
    run_builder_checks(r, web_dir, builder_checks_)
    return r


def main(web_dir: Path = WEB_DATA, interim_dir: Path = INTERIM) -> int:
    utf8_console()
    r = run(web_dir, interim_dir)
    print(f"\ncheck: {r.count('PASS')} pass, {r.count('NOTE')} note, {r.count('WARN')} warn, {r.count('FAIL')} fail")
    return 1 if r.failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
