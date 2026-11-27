"""pipeline.check on a tiny synthetic v3 dataset (a 20x20 grid with 12 provinces and 342 gemeenten)."""

import io
import json
import math
import sys
import tempfile
import unittest
from pathlib import Path

from pipeline import check
from pipeline.core.hexgrid import HexGrid
from pipeline.core.console import utf8_console

N = 20 * 20
RADIUS = 4.6 / math.sqrt(3)


def ring(x, y, s=3.0):
    return [x, y, x + s, y, x + s, y + s, x, y + s]


def dataset():
    """Cells 0-11 are land of province k and gemeente k (cell 0 is the island Texel), cell 12 is foreign land, 13 is a lake,
    14 an estuary, 15 coast, the rest open sea."""
    owner = [-1] * N
    county = [-1] * N
    water = [1] * N
    for k in range(12):
        owner[k], county[k], water[k] = k, k, 0
    owner[12], water[12] = -2, 0
    water[13], water[14], water[15] = 3, 4, 2
    elev = [3, -1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] + [20] + [-4, -2, -9] + [-30] * (N - 16)
    relief = [0, 1, 2] + [0] * (N - 3)
    codes = [f"PV{20 + k}" for k in range(12)]
    world = {
        "version": 3, "grid": {"radius": RADIUS, "cols": 20, "rows": 20}, "width": 90.0, "height": 80.0, "margin": 0,
        "projection": {"crs": "EPSG:28992", "origin_x": -35000, "origin_y": 644000, "frame_rd": [-35000, 301000, 298000, 644000],
                       "lon": [2.7, 7.4], "lat": [50.7, 53.75]},
        "owner": owner, "county": county, "elev": elev, "elev_max": [max(0, e) for e in elev], "water": water, "relief": relief,
        "cover": [4] * 12 + [0] * (N - 12), "reclaimed": [1, 0] + [0] * (N - 2),
        "pct": {k: [100 if k == "grassland" and i < 12 else 0 for i in range(N)] for k in check.PCT_KEYS},
        "tables": {
            "water": [{"id": 0, "name": "Land"}] + [{"id": i, "name": n, "color": "#123456"} for i, n in
                                                     enumerate(["Open sea", "Coast", "Lake", "Estuary / tidal water"], 1)],
            "relief": [{"id": i, "name": n} for i, n in enumerate(["Flat", "Hills", "High hills"])],
            "cover": [{"id": i, "key": k, "name": k, "sources": ["x"], "rule": "r", **({"color": "#336699"} if i else {})}
                      for i, k in enumerate(check.COVER_KEYS)],
            "reclaimed": {"key": "reclaimed", "rule": "r"},
            "islands": [{"code": "GM0001", "name": "Texel"}],
        },
        "states": [{"code": c, "abbr": c[2:], "name": f"Province {c}"} for c in codes],
        "counties": [{"code": f"GM{k + 1:04d}", "name": f"Gemeente {k}"} for k in range(342)],
        "rivers": [
            {"name": "Waal", "rank": 1, "prio": 1, "kind": "river", "w": 1.4, "pts": [10.0, 10.0, 20.0, 12.0, 30.0, 14.0]},
            {"name": "Nederrijn", "rank": 1, "prio": 1, "kind": "river", "w": 1.0, "pts": [10.0, 10.0, 20.0, 5.0]},
        ],
        "outline": {"nl": [ring(5, 5, 20)], "neighbours": [{"name": "Belgium", "rings": [ring(0, 60, 10)]}]},
        "waters": [{"name": "IJsselmeer", "kind": "lake", "dry": 0, "rings": [ring(40, 20, 10)]},
                   {"name": "Waddenzee", "kind": "estuary", "dry": 1, "rings": [ring(50, 5, 5)]}],
        "provinces": [{"code": c, "abbr": c[2:], "name": f"Province {c}", "rings": [ring(5 + 2 * k, 5)]} for k, c in enumerate(codes)],
    }
    sources = [{"id": "ahn", "title": "AHN", "publisher": "RWS", "homepage": "https://example.org", "license": "CC0 1.0",
                "description": "d", "used_for": ["height"], "vintage": "v",
                "files": [{"file": "a.tif", "url": "https://example.org/a.tif", "retrieved": "2026-11-26T00:00:00+00:00", "sha256": "0" * 64, "bytes": 1}]}]
    web = {
        "world.json": world, "sources.json": sources, "cities.json": [], "states.json": [], "lenses.json": {"lenses": []},
        "nation.json": {"yields": []}, "resources.json": {"items": []}, "infrastructure.json": {}, "trade.json": {}, "wonders.json": {},
    }
    interim = {"_world": {"name": "_world", "data": {"county_samples": [[k] for k in range(12)] + [[] for _ in range(N - 12)]}}}
    return web, interim


def write(web, interim, tmp):
    wd, idir = Path(tmp) / "web", Path(tmp) / "interim"
    wd.mkdir()
    idir.mkdir()
    for name, doc in web.items():
        if doc is not None:
            (wd / name).write_text(json.dumps(doc))
    for name, doc in interim.items():
        (idir / f"{name}.json").write_text(json.dumps(doc))
    return wd, idir


def run_check(web, interim):
    with tempfile.TemporaryDirectory() as tmp:
        wd, idir = write(web, interim, tmp)
        return check.run(wd, idir, quiet=True, builder_checks_=[])


class CheckTest(unittest.TestCase):
    def fails(self, rep):
        return [m for lv, m in rep.lines if lv == "FAIL"]

    def test_clean_dataset_passes(self):
        rep = run_check(*dataset())
        self.assertEqual(self.fails(rep), [])
        self.assertTrue(any(lv == "PASS" and m.startswith("world.json: 20×20") for lv, m in rep.lines))
        self.assertIn(("PASS", "islands rule: all 1 island gemeenten own a land hex"), rep.lines)

    def test_missing_required_fails_and_missing_placeholders_are_notes(self):
        web, interim = dataset()
        web["sources.json"] = None
        web["cities.json"] = None
        rep = run_check(web, interim)
        self.assertTrue(any("sources.json: missing" in m for m in self.fails(rep)))
        self.assertTrue(any(lv == "NOTE" and "cities.json" in m for lv, m in rep.lines))

    def test_old_version_fails(self):
        web, interim = dataset()
        web["world.json"]["version"] = 2
        self.assertTrue(any("version" in m for m in self.fails(run_check(web, interim))))

    def test_contract_violations(self):
        cases = {
            "wrong province count": lambda w: w["states"].pop(),
            "wrong gemeente count": lambda w: w["counties"].pop(),
            "province code": lambda w: w["states"][0].update(code="01"),
            "gemeente code": lambda w: w["counties"][0].update(code="01001"),
            "owner range": lambda w: w["owner"].__setitem__(20, 12),
            "water id": lambda w: w["water"].__setitem__(20, 5),
            "relief id": lambda w: w["relief"].__setitem__(20, 3),
            "cover id": lambda w: w["cover"].__setitem__(5, 9),
            "cover on water": lambda w: w["cover"].__setitem__(30, 3),
            "pct on water": lambda w: w["pct"]["woods"].__setitem__(30, 10),
            "pct range": lambda w: w["pct"]["woods"].__setitem__(5, 101),
            "pct does not sum to 100": lambda w: w["pct"]["woods"].__setitem__(5, 10),
            "old pct keys": lambda w: w["pct"].pop("woods"),
            "reclaimed on water": lambda w: w["reclaimed"].__setitem__(30, 1),
            "reclaimed range": lambda w: w["reclaimed"].__setitem__(1, 2),
            "reclaimed missing": lambda w: w.pop("reclaimed"),
            "cover table keys": lambda w: w["tables"]["cover"][1].update(key="forest"),
            "cover table colour": lambda w: w["tables"]["cover"][1].pop("color"),
            "cover table sources": lambda w: w["tables"]["cover"][2].pop("sources"),
            "reclaimed table": lambda w: w["tables"].pop("reclaimed"),
            "land with water class": lambda w: w["water"].__setitem__(1, 1),
            "water with land class": lambda w: w["water"].__setitem__(30, 0),
            "water above sea level": lambda w: w["elev"].__setitem__(30, 5),
            "water relief": lambda w: w["relief"].__setitem__(30, 1),
            "county without owner": lambda w: w["county"].__setitem__(30, 3),
            "grid length": lambda w: w["elev"].pop(),
            "crs": lambda w: w["projection"].update(crs="EPSG:3857"),
            "river kind": lambda w: w["rivers"][0].update(kind="stream"),
            "river prio": lambda w: w["rivers"][0].update(prio=3),
            "river points": lambda w: w["rivers"][0].update(pts=[1.0, 2.0]),
            "outline ring": lambda w: w["outline"].update(nl=[[1, 2, 3]]),
            "water kind": lambda w: w["waters"][0].update(kind="sea"),
            "province codes differ": lambda w: w["provinces"][0].update(code="PV99"),
            "islands missing": lambda w: w["tables"].update(islands=[]),
            "island without a hex": lambda w: w["tables"].update(islands=[{"code": "GM0300", "name": "Lost"}]),
        }
        for what, change in cases.items():
            web, interim = dataset()
            change(web["world.json"])
            with self.subTest(what=what):
                self.assertTrue(self.fails(run_check(web, interim)), what)

    def test_a_province_without_a_hex_fails(self):
        web, interim = dataset()
        w = web["world.json"]
        w["owner"][11], w["county"][11], w["water"][11] = -1, -1, 1
        self.assertTrue(any("provinces without a land hex" in m for m in self.fails(run_check(web, interim))))

    def test_quality_lines(self):
        rep = run_check(*dataset())
        self.assertTrue(any(lv == "WARN" and "Dutch land hexes" in m for lv, m in rep.lines), "12 land hexes is far below 1600")
        self.assertTrue(any(lv == "NOTE" and "gemeenten own no hex" in m for lv, m in rep.lines))
        self.assertTrue(any(lv == "NOTE" and "river ends that sit exactly" in m for lv, m in rep.lines))

    def test_water_cleanup_checks(self):
        web, interim = dataset()
        rep = run_check(web, interim)
        self.assertIn(("PASS", "water clean-up: 0 single-cell inland water components"), rep.lines)
        self.assertTrue(any(lv == "NOTE" and "Flevoland separation not checked" in m for lv, m in rep.lines))
        w = web["world.json"]  # cells 0-11 are land in a row: 0 = FL, 1 = GE, 2 = UT touch each other
        for k, abbr in enumerate(["FL", "GE", "UT"]):
            w["states"][k]["abbr"] = abbr
        fails = self.fails(run_check(web, interim))
        self.assertTrue(any("Flevoland touches Gelderland" in m for m in fails), fails)
        self.assertFalse(any("Flevoland touches Utrecht" in m for m in fails), "cells 0 and 2 are two cells apart")
        pond = 20 * 5 + 5  # a single water hex in a ring of land
        w["owner"][pond], w["water"][pond] = -1, 3
        for j in HexGrid(RADIUS, 20, 20).neighbours(pond):
            w["owner"][j], w["county"][j], w["water"][j] = 3, 3, 0
        fails = self.fails(run_check(web, interim))
        self.assertTrue(any("single-cell inland water components" in m for m in fails), fails)

    def test_cover_lines_count_classes_and_flag_missing_cover(self):
        rep = run_check(*dataset())
        self.assertTrue(any(lv == "NOTE" and m.startswith("land cover hexes: woods 0, heath 0, dunes 0, grassland 12") for lv, m in rep.lines))
        self.assertIn(("NOTE", "reclaimed hexes (droogmakerijen): 1"), rep.lines)
        self.assertTrue(any(lv == "PASS" and "every Dutch land hex has a land cover class" in m for lv, m in rep.lines))
        web, interim = dataset()
        web["world.json"]["cover"][3] = 0
        for k in check.PCT_KEYS:
            web["world.json"]["pct"][k][3] = 0
        rep = run_check(web, interim)
        self.assertEqual(self.fails(rep), [])
        self.assertTrue(any(lv == "WARN" and "1 of 12 Dutch land hexes have cover = 0" in m for lv, m in rep.lines))

    def test_spot_checks_are_pass_or_note_and_never_fail(self):
        rep = run_check(*dataset())
        spots = [(lv, m) for lv, m in rep.lines if "spot check" in m]
        self.assertTrue(any("Randstad cities" in m for _, m in spots))
        self.assertTrue(all(lv in ("PASS", "NOTE") for lv, _ in spots))

    def test_vertices_outside_the_frame_warn(self):
        web, interim = dataset()
        web["world.json"]["rivers"][0]["pts"] = [10.0, 10.0, 500.0, 12.0]
        rep = run_check(web, interim)
        self.assertTrue(any(lv == "WARN" and "outside the frame" in m for lv, m in rep.lines))

    def test_console_that_cannot_encode_arrows_does_not_crash(self):
        """Windows cp1252: print('→') raises UnicodeEncodeError; utf8_console() makes the streams safe."""
        raw = io.BytesIO()
        stream = io.TextIOWrapper(raw, encoding="cp1252", errors="strict")
        old = sys.stdout
        sys.stdout = stream
        try:
            with self.assertRaises(UnicodeEncodeError):
                print("→")
            utf8_console()
            print("→ ↓")
            stream.flush()
        finally:
            sys.stdout = old
        self.assertIn("→ ↓".encode("utf-8"), raw.getvalue())


if __name__ == "__main__":
    unittest.main()
