"""Phase 4 data: resources, infrastructure and wonders. The threshold and thinning rules, the pure helpers of the builders, the line work,
the parsers of the sources and the validators."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from pipeline.build import infrastructure as I
from pipeline.build import linework as L
from pipeline.build import railnet as R
from pipeline.build import resources as RES
from pipeline.build import sites as S
from pipeline.build import states as ST
from pipeline.build import wonders as W
from pipeline.core.hexgrid import HexGrid
from pipeline.sources import duo_wo, tno_gasvelden, tno_zout, wikidata_centrales

R_ = 2.655811


def world(cols=10, rows=10, land=()):
    """A cols x rows grid where the listed cells are Dutch land of province 0 (gemeente 0), the rest water."""
    n = cols * rows
    owner = [-1] * n
    county = [-1] * n
    for c in land:
        owner[c], county[c] = 0, 0
    return {"grid": {"radius": R_, "cols": cols, "rows": rows}, "projection": {"origin_x": -35000.0, "origin_y": 644000.0}, "owner": owner,
            "county": county, "counties": ["GM0001"], "states": ["PV20"]}


class SitesTest(unittest.TestCase):
    def test_land_cell_snaps_to_nearest_land_within_rings(self):
        w = world(land=[45])
        P = S.Placer(w)
        grid = P.grid
        neighbour = grid.neighbours(45)[0]
        x, y = P.center(neighbour)
        self.assertEqual(P.land_cell(x, y, 1), 45)  # a water hex next to the land snaps to it
        far = 0
        self.assertEqual(P.land_cell(*P.center(far), rings=1), -1)  # no land within one ring
        self.assertEqual(P.site(x, y, land=False), neighbour)  # a water site keeps its own hex
        self.assertEqual(P.site(x, y, land=True), 45)
        self.assertEqual(P.site(-50.0, -50.0, land=False), -1)  # outside the frame

    def test_settle_moves_a_point_that_left_its_cell_to_the_centre(self):
        P = S.Placer(world(land=[45]))
        cx, cy = P.center(45)
        items = [{"cell": 45, "x": cx + 0.01, "y": cy}, {"cell": 45, "x": cx + 50, "y": cy}, {"cell": None, "x": 1.234, "y": 2.0}]
        self.assertEqual(P.settle(items), 1)
        self.assertEqual((items[0]["x"], items[0]["y"]), (round(cx + 0.01, 1), round(cy, 1)))
        self.assertEqual(items[1]["x"], round(cx, 1))
        self.assertEqual(items[2]["x"], 1.2)

    def test_thin_points_keeps_spacing_and_is_reproducible(self):
        pts = [(i * 0.5, 0.0) for i in range(20)] + [(i * 0.5, 10.0) for i in range(20)]
        keep = S.thin_points(pts, 1.3)
        for a in keep:
            for b in keep:
                if a < b:
                    self.assertGreaterEqual(S.dist2(pts[a], pts[b]), 1.3 ** 2)
        self.assertEqual(keep, S.thin_points(pts, 1.3))
        self.assertEqual(keep[0], 0)
        self.assertLess(len(keep), len(pts))

    def test_lattice_hexes_never_touch(self):
        grid = HexGrid(R_, 12, 12)
        lat = [c for c in range(grid.size) if S.on_lattice(grid, c, 2)]
        for c in lat:
            self.assertFalse(set(grid.neighbours(c)) & set(lat))
        self.assertAlmostEqual(len(lat) / grid.size, 0.25, delta=0.04)
        lat3 = [c for c in range(grid.size) if S.on_lattice(grid, c, 3)]
        self.assertAlmostEqual(len(lat3) / grid.size, 1 / 9, delta=0.03)

    def test_thin_cells_gives_a_small_field_one_icon_and_keeps_the_lattice(self):
        grid = HexGrid(R_, 12, 12)
        # a big field of every cell, and a small one on the cells next to nothing on the lattice
        lat = [c for c in range(grid.size) if S.on_lattice(grid, c, 3)]
        big = list(range(grid.size))
        off = next(c for c in range(grid.size) if c not in lat and not set(grid.neighbours(c)) & set(lat) and grid.col_row(c)[0] > 0)
        keep = S.thin_cells(grid, {"big": big, "small": [off]}, 3)
        self.assertTrue(set(lat) <= keep)
        self.assertIn(off, keep)  # a field with no lattice hex still gets its icon when a free hex exists
        single = S.thin_cells(grid, {"s": [lat[0]]}, 3)
        self.assertEqual(single, {lat[0]})
        touching = next(c for c in range(grid.size) if c not in lat and set(grid.neighbours(c)) & set(lat))
        self.assertNotIn(touching, S.thin_cells(grid, {"big": big}, 3))  # a hex next to an icon stays empty

    def test_point_in_rings_even_odd(self):
        outer = [[0, 0], [10, 0], [10, 10], [0, 10]]
        hole = [[4, 4], [6, 4], [6, 6], [4, 6]]
        self.assertTrue(S.point_in_rings(1, 1, [outer, hole]))
        self.assertFalse(S.point_in_rings(5, 5, [outer, hole]))
        self.assertFalse(S.point_in_rings(11, 5, [outer]))


class ThresholdRulesTest(unittest.TestCase):
    def test_onshore_wind_threshold_is_megawatts_per_hex(self):
        per_cell = {1: [49.9, 20, 0, 0], 2: [50.0, 16, 0, 0], 3: [120.0, 30, 0, 0], 4: [10.0, 100, 0, 0]}
        self.assertEqual(RES.hexes_over(per_cell, 0, RES.ONSHORE_MIN_MW), [2, 3])  # at least 50 MW, however few or many turbines
        self.assertEqual(RES.ONSHORE_MIN_MW, 50)

    def test_mill_threshold_counts_existing_windmills_only(self):
        mills = [{"category": "windmolen", "state": "bestaand", "place": "A", "name": f"m{i}", "built": "1700", "x": 130000 + i, "y": 460000}
                 for i in range(RES.MILL_MIN)]
        mills += [{"category": "windmolen", "state": "restant", "place": "A", "name": "ruin", "built": "1700", "x": 130000, "y": 460000}] * 5
        mills += [{"category": "watermolen", "state": "bestaand", "place": "A", "name": "water", "built": "1700", "x": 130000, "y": 460000}] * 5
        P = S.Placer(world(cols=74, rows=88, land=range(74 * 88)))
        with mock.patch.object(RES, "load_interim", return_value={"mills": mills}):
            items, stats = RES.windmills(P)
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["value"], RES.MILL_MIN)
        self.assertEqual(stats["mills_existing"], RES.MILL_MIN)
        with mock.patch.object(RES, "load_interim", return_value={"mills": mills[: RES.MILL_MIN - 1]}):
            self.assertEqual(RES.windmills(P)[0], [])

    def test_power_plant_rules(self):
        def rec(**kw):
            base = {"qid": "Q1", "name": "X", "capacities": [], "classes": [], "powered_by": [], "dissolved": [], "closed": [], "retired": [], "coords": [[5.0, 52.0]]}
            return {**base, **kw}

        self.assertEqual(RES.fuel_of(rec(classes=["coal-fired power station", "thermal power station"])), ["coal"])
        self.assertEqual(RES.fuel_of(rec(classes=["combined cycle power station"])), ["gas"])
        self.assertEqual(RES.fuel_of(rec(classes=["nuclear power plant"])), ["nuclear"])
        self.assertEqual(RES.fuel_of(rec(classes=["thermal power station"])), [])  # no fuel named: not guessed
        self.assertEqual(RES.fuel_of(rec(classes=["coal-fired power station", "gas-fired power station"])), ["coal", "gas"])
        self.assertTrue(RES.plant_selected(rec(capacities=[500.0]), ["gas"]))
        self.assertFalse(RES.plant_selected(rec(capacities=[499.0]), ["gas"]))
        self.assertFalse(RES.plant_selected(rec(), ["gas"]))  # no capacity: unknown, not shown
        self.assertTrue(RES.plant_selected(rec(capacities=[60.0]), ["nuclear"]))  # nuclear whatever its size
        self.assertFalse(RES.plant_selected(rec(capacities=[900.0], coords=[]), ["gas"]))  # no coordinate
        self.assertEqual(RES.plant_type(["coal"]), "coal_plant")
        self.assertEqual(RES.plant_type(["gas"]), "gas_plant")
        self.assertEqual(RES.plant_type(["nuclear"]), "nuclear")
        self.assertEqual(RES.plant_type(["coal", "gas"]), "power_plant")
        self.assertEqual(RES.plant_type([]), "power_plant")

    def test_closed_plants_are_recognised_by_any_closure_date(self):
        base = {"dissolved": [], "closed": [], "retired": []}
        self.assertFalse(RES.is_closed(base, "2026-11-27"))
        for k in ("dissolved", "closed", "retired"):
            self.assertTrue(RES.is_closed({**base, k: ["1997-03-26"]}, "2026-11-27"))
        self.assertFalse(RES.is_closed({**base, "closed": ["2030-01-01"]}, "2026-11-27"))  # a planned closure is not a closure yet

    def test_wind_park_families_and_status(self):
        self.assertEqual(RES.family_of("HKZ Kavel II"), "Hollandse Kust Zuid")
        self.assertEqual(RES.family_of("Gemini II"), "Gemini")
        self.assertEqual(RES.family_of("Unknown Park"), "Unknown Park")
        self.assertEqual(RES.turbine_polygon("HKZ_3"), "HKZ Kavel III")
        self.assertEqual(RES.turbine_polygon("HKW_6"), "HKW Kavel VI")
        self.assertEqual(RES.turbine_polygon("Borssele II"), "Borssele Kavel II")
        self.assertEqual(RES.turbine_polygon("Buitengaats / Gemini I"), "Gemini I")
        self.assertEqual(RES.most_advanced(["planned", "under_construction"]), "under_construction")
        self.assertEqual(RES.most_advanced(["planned", "operational", "under_construction"]), "operational")

    def test_gas_field_threshold_and_groningen_closed(self):
        def square(lon, lat, d):  # a field of about d degrees per side
            return [[[lon, lat], [lon + d, lat], [lon + d, lat + d], [lon, lat + d], [lon, lat]]]

        fields = [
            {"id": "GRO", "name": "Groningen", "quantities": {"naturalGas": {"x": [1, 2012]}}, "polygons": [square(6.6, 53.1, 0.3)], "operator": "NAM", "discovered": "1959"},
            {"id": "BIG", "name": "Big", "quantities": {"naturalGas": {"x": [1, 2012]}}, "polygons": [square(5.7, 52.7, 0.12)], "operator": None, "discovered": None},
            {"id": "TINY", "name": "Tiny", "quantities": {"naturalGas": {"x": [1, 2012]}}, "polygons": [square(5.0, 52.0, 0.01)], "operator": None, "discovered": None},
            {"id": "OIL", "name": "Oil only", "quantities": {}, "polygons": [square(5.3, 52.4, 0.3)], "operator": None, "discovered": None},
        ]
        P = S.Placer(world(cols=74, rows=88, land=range(74 * 88)))
        with mock.patch.object(RES, "load_interim", return_value={"fields": fields}):
            items, stats = RES.gas_fields(P)
        names = {it["name"] for it in items}
        self.assertEqual(names, {"Groningen", "Big"})  # tiny is under the area threshold; an oil-only field has no gas
        for it in items:
            self.assertEqual(it["status"], "closed" if it["name"] == "Groningen" else None)
        cells = [it["cell"] for it in items]
        self.assertEqual(len(cells), len(set(cells)))
        g = [it for it in items if it["name"] == "Groningen"]
        self.assertGreater(len(g), 1)
        grid = P.grid
        for a in cells:  # thinning: no two icons of the lattice touch
            self.assertFalse([b for b in grid.neighbours(a) if b in cells and S.on_lattice(grid, a, RES.GAS_LATTICE) and S.on_lattice(grid, b, RES.GAS_LATTICE)])

    def test_summary_does_not_sum_gas_field_areas_and_skips_provinceless_items(self):
        types = [t for t in RES.TYPES if t["id"] in ("gas_field", "gas_plant", "wind_offshore")]
        items = [{"type": "gas_field", "value": 100, "province": "GR"}, {"type": "gas_field", "value": 50, "province": "GR"},
                 {"type": "gas_plant", "value": 1560, "province": "GR"}, {"type": "wind_offshore", "value": 47, "province": None}]
        s = RES.summarize(items, types)
        self.assertIsNone(s["national"]["gas_field"]["value"])
        self.assertEqual(s["national"]["gas_field"]["count"], 2)
        self.assertEqual(s["national"]["gas_plant"]["value"], 1560)
        self.assertEqual(s["national"]["wind_offshore"]["value"], 47)
        self.assertEqual(list(s["provinces"]), ["GR"])
        self.assertNotIn("wind_offshore", s["provinces"]["GR"])


class ResourcesCheckTest(unittest.TestCase):
    def good(self):
        P = S.Placer(world(land=[45]))
        x, y = P.center(45)
        types = [dict(t) for t in RES.TYPES if t["id"] in ("gas_plant", "wind_offshore")]
        items = [{"type": "gas_plant", "name": "Eemscentrale", "x": round(x, 1), "y": round(y, 1), "cell": 45, "value": 2433, "detail": "d",
                  "province": "GR", "gemeente": "GM0001", "city": None},
                 {"type": "wind_offshore", "name": "Gemini", "x": -5.0, "y": -9.0, "cell": None, "offmap": True, "value": 150, "detail": "d",
                  "province": None, "gemeente": None, "city": None}]
        return {"types": types, "items": items}, world(land=[45])

    def test_placeholder_is_a_note(self):
        self.assertEqual(RES.validate({"types": [], "items": []}, None, None)[0][0], "NOTE")

    def test_good_file_has_no_fail(self):
        res, w = self.good()
        self.assertFalse([m for lv, m in RES.validate(res, w, []) if lv == "FAIL"])

    def test_bad_cell_and_missing_offmap_fail(self):
        res, w = self.good()
        res["items"][0]["cell"] = 999
        self.assertTrue(any(lv == "FAIL" for lv, _ in RES.validate(res, w, [])))
        res, w = self.good()
        res["items"][1]["offmap"] = False
        self.assertTrue(any(lv == "FAIL" for lv, _ in RES.validate(res, w, [])))

    def test_military_words_fail(self):
        res, w = self.good()
        res["items"][0]["detail"] = "supplies a military base"
        self.assertTrue(any(lv == "FAIL" and "military" in m for lv, m in RES.validate(res, w, [])))

    def test_missing_file_is_a_note(self):
        with tempfile.TemporaryDirectory() as tmp:
            for chk in (RES.check, I.check, W.check):
                self.assertEqual(chk(Path(tmp))[0][0], "NOTE")


class LineworkTest(unittest.TestCase):
    def test_edges_of_one_key_join_end_to_end_but_keys_stay_apart(self):
        edges = [{"pts": [(0, 0), (1000, 0)], "key": "a"}, {"pts": [(1030, 5), (2000, 0)], "key": "a"}, {"pts": [(2010, 0), (3000, 0)], "key": "b"}]
        L.cluster_nodes(edges, 120.0)
        chains = L.merge_chains(edges)
        self.assertEqual(sorted((c["key"], c["parts"]) for c in chains), [("a", 2), ("b", 1)])
        a = next(c for c in chains if c["key"] == "a")
        xs = sorted([a["pts"][0][0], a["pts"][-1][0]])
        self.assertAlmostEqual(xs[0], 0, delta=1)
        self.assertAlmostEqual(xs[1], 2000, delta=10)  # the end points of the pieces moved to their node's mean
        self.assertEqual(len(a["pts"]), 3)

    def test_a_junction_of_three_is_not_merged(self):
        edges = [{"pts": [(0, 0), (1000, 0)], "key": "a"}, {"pts": [(1000, 0), (2000, 0)], "key": "a"}, {"pts": [(1000, 0), (1000, 1000)], "key": "a"}]
        L.cluster_nodes(edges, 50.0)
        self.assertEqual(len(L.merge_chains(edges)), 3)

    def test_generalise_removes_detail_below_tolerance_and_keeps_ends(self):
        pts = [(0, 0), (500, 100), (1000, -80), (1500, 60), (2000, 0)]
        out = L.generalise(pts, 250.0)
        self.assertEqual(out, [(0, 0), (2000, 0)])
        wiggle = [(0, 0), (1000, 1500), (2000, 0)]
        self.assertEqual(L.generalise(wiggle, 250.0), wiggle)

    def test_leaf_end_snaps_to_a_line_and_inserts_the_vertex(self):
        lines = [{"key": "a", "pts": [(0.0, 0.0), (1000.0, 0.0)]}, {"key": "a", "pts": [(500.0, 400.0), (500.0, 2000.0)]}]
        self.assertEqual(L.snap_leaves(lines, 450.0), 1)
        self.assertEqual(lines[1]["pts"][0], (500.0, 0.0))
        self.assertIn((500.0, 0.0), lines[0]["pts"])

    def test_orphans_are_dropped_unless_connected_or_long(self):
        lines = [{"key": "a", "pts": [(0, 0), (5000, 0)]}, {"key": "a", "pts": [(5000, 0), (9000, 0)]}, {"key": "a", "pts": [(0, 5000), (500, 5000)]}]
        kept, dropped = L.drop_orphans(lines, 2000.0)
        self.assertEqual(len(kept), 2)
        self.assertEqual(len(dropped), 1)

    def test_flat_rounds_and_removes_duplicates(self):
        self.assertEqual(L.flat([(0.04, 0.0), (0.0, 0.01), (1.26, 2.0)]), [0.0, 0.0, 1.3, 2.0])


class RailTest(unittest.TestCase):
    def test_geocode_rules(self):
        self.assertTrue(R.is_excluded(780))  # foreign
        self.assertTrue(R.is_excluded(435))  # heritage
        self.assertTrue(R.is_excluded(850))  # industrial siding
        self.assertTrue(R.is_excluded(920))  # yard
        self.assertFalse(R.is_excluded(950))  # Havenspoorlijn is kept
        self.assertFalse(R.is_excluded(2))
        self.assertEqual(R.base_class(152), "freight")
        self.assertEqual(R.base_class(2), "main")
        self.assertEqual(R.base_class(300), "regional")
        self.assertIsNone(R.base_class(555))  # station area

    def test_station_selection(self):
        def st(name, manager="ProRail", event="Nee"):
            return {"name": name, "manager": manager, "event": event, "abbr": name[:3], "lon": 5.0, "lat": 52.0}

        kept, skipped = R.select_stations([st("Utrecht Centraal"), st("Emmerich (D)"), st("Museumhalte", manager="ZLSM"), st("Event", event="Ja"),
                                           st("Amsterdam Arena")])
        self.assertEqual([s["name"] for s in kept], ["Utrecht Centraal"])
        self.assertEqual(set(skipped), {"foreign", "heritage line (not ProRail)", "event-only", "no regular service (event/museum)"})

    def test_build_rail_merges_sections_and_drops_foreign_and_yard_lines(self):
        def seg(g, x0, x1):  # lon/lat of a straight section along a parallel; about 6.9 km per 0.1 degree
            return {"geocode": g, "name": "t", "pts": [[x0, 52.0], [x1, 52.0]]}

        traces = [seg(2, 5.0, 5.1), seg(2, 5.1, 5.2), seg(2, 5.2, 5.3), seg(780, 5.3, 5.4), seg(920, 5.0, 5.05), seg(300, 5.0, 5.1)]
        traces[-1]["pts"] = [[5.0, 52.05], [5.1, 52.05]]
        from pipeline.core.geo import wgs84_to_rd

        net = R.build_rail(traces, [], simplify_tol=1250.0, project=lambda lo, la: wgs84_to_rd(lo, la))
        classes = sorted((l["class"], round(l["length"] / 1000)) for l in net["lines"])
        self.assertEqual([c for c, _ in classes], ["main", "regional"] if len(classes) == 2 else ["main", "regional"])
        main = next(l for l in net["lines"] if l["class"] == "main")
        self.assertAlmostEqual(main["length"] / 1000, 20.7, delta=1.0)  # three sections joined into one line, the foreign one left out
        self.assertEqual(sum(1 for l in net["lines"] if l["class"] == "main"), 1)
        self.assertEqual(net["log"]["excluded_sections"], 2)


class InfrastructureTest(unittest.TestCase):
    def test_boardings_match_by_name_then_by_distance(self):
        from pipeline.core.geo import wgs84_to_rd

        sts = [{"name": "Amersfoort Centraal", "xy": wgs84_to_rd(5.37, 52.15)}, {"name": "Delft", "xy": wgs84_to_rd(4.356, 52.006)}]
        rows = [{"station": "Amersfoort", "lon": 5.3705, "lat": 52.1501, "boardings_2024": 33180},
                {"station": "Delft", "lon": 4.356, "lat": 52.006, "boardings_2024": 34733},
                {"station": "Nowhere", "lon": 6.0, "lat": 53.0, "boardings_2024": 5}]
        fig, log = I.match_boardings(sts, rows)
        self.assertEqual(fig, {"Amersfoort Centraal": 33180, "Delft": 34733})
        self.assertEqual([m[:2] for m in log], [("Amersfoort", "Amersfoort Centraal")])
        fig, _ = I.match_boardings(sts, [{"station": "Delft", "lon": 4.356, "lat": 52.006, "boardings_2024": None}])
        self.assertEqual(fig, {})  # no 2024 figure stays absent (null in the file), never 0

    def test_busiest_station_per_city_uses_the_gemeente_polygon(self):
        sq = [[0, 0], [10000, 0], [10000, 10000], [0, 10000]]
        gem = {"GM0001": {"rings": [sq]}}
        sts = [{"name": "A", "xy": (1000, 1000), "boardings": 500}, {"name": "B", "xy": (5000, 5000), "boardings": 900},
               {"name": "C", "xy": (50000, 5000), "boardings": 9000}, {"name": "D", "xy": (2000, 2000), "boardings": None}]
        inside, best = I.busiest_per_city(sts, gem, ["GM0001", "GM0002"])
        self.assertEqual(inside, {"A": "GM0001", "B": "GM0001", "D": "GM0001"})
        self.assertEqual(best, {"GM0001": "B"})

    def test_area_position_and_largest_area(self):
        sq = lambda x, d: [[[[x, 0], [x + d, 0], [x + d, d], [x, d]]]]  # noqa: E731  (one polygon of one ring)
        self.assertEqual(I.area_position(sq(0, 10)), (5.0, 5.0))
        areas = [{"name": None, "type": "haven", "polygons": sq(0, 100)}, {"name": "Small", "type": "haven", "polygons": sq(0, 10)},
                 {"name": "Big", "type": "haven", "polygons": sq(0, 50)}, {"name": "Field", "type": "vliegveld, luchthaven", "polygons": sq(0, 5)}]
        self.assertEqual(I.largest_area(areas, "haven")["name"], "Big")  # a named area wins over a bigger unnamed fragment
        self.assertEqual(I.largest_area(areas, "vliegveld, luchthaven")["name"], "Field")
        self.assertIsNone(I.largest_area(areas, "other"))

    def test_validate_checks_ranks_and_cities(self):
        doc = {"rail": [{"class": "main", "pts": [0, 0, 5, 5]}], "rail_classes": [{"id": "main"}], "rules": {},
               "stations": [{"name": "Utrecht Centraal", "cell": 3, "boardings": 175179, "city": "GM0344", "busiest": True},
                            {"name": "Utrecht Zuilen", "cell": 4, "boardings": None, "city": "GM0344", "busiest": False}],
               "ports": [{"name": "Rotterdam", "rank": 1, "tonnes_k": 9, "cell": 1}, {"name": "Amsterdam", "rank": 2, "tonnes_k": 5, "cell": 2}],
               "airports": [{"name": f"A{i}", "passengers": 100 - i, "cell": i} for i in range(5)]}
        out = I.validate(doc, world(), [{"id": "GM0344"}])
        self.assertFalse([m for lv, m in out if lv == "FAIL"], out)
        bad = json.loads(json.dumps(doc))
        bad["ports"][0]["tonnes_k"] = 1
        self.assertTrue(any(lv == "FAIL" and "ports" in m for lv, m in I.validate(bad, world(), [{"id": "GM0344"}])))
        bad = json.loads(json.dumps(doc))
        bad["stations"][1]["busiest"] = True
        self.assertTrue(any(lv == "FAIL" for lv, _ in I.validate(bad, world(), [{"id": "GM0344"}])))
        bad = json.loads(json.dumps(doc))
        bad["airports"][0]["cell"] = None
        self.assertTrue(any(lv == "FAIL" for lv, _ in I.validate(bad, world(), [{"id": "GM0344"}])))
        self.assertEqual(I.validate({"rail": [], "stations": [], "ports": []}, None, None)[0][0], "NOTE")


class WondersTest(unittest.TestCase):
    def test_university_ranking_puts_the_missing_figure_last(self):
        enrol = {"a": 10, "b": 30, "c": None, "d": 20}
        self.assertEqual(W.rank_universities(enrol), ["b", "d", "a", "c"])
        self.assertEqual(W.N_UNIVERSITY_WONDERS, 5)

    def test_validate_counts_and_keys(self):
        def wd(i, rule):
            return {"id": f"{rule}-{i}", "name": "n", "kind": "k", "cell": 1, "rule": rule, "description": "d", "source": "s", "x": 1, "y": 1,
                    "province": None, "gemeente": None, "city": None}

        wonders = [wd(i, r) for r, n in W.EXPECTED.items() for i in range(n)]
        doc = {"rules": [{"id": r, "text": "t"} for r in W.EXPECTED], "wonders": wonders, "minor_sites": [dict(wd(i, "research_university"), id=f"minor-{i}") for i in range(9)]}
        self.assertFalse([m for lv, m in W.validate(doc, world(), None) if lv == "FAIL"])
        doc["wonders"] = wonders[:-1]
        self.assertTrue(any(lv == "FAIL" for lv, _ in W.validate(doc, world(), None)))
        doc["wonders"] = wonders
        doc["wonders"][0]["cell"] = 5000
        self.assertTrue(any(lv == "FAIL" for lv, _ in W.validate(doc, world(), None)))
        self.assertEqual(W.validate({"wonders": []}, None, None)[0][0], "NOTE")


class SourceParsersTest(unittest.TestCase):
    def test_gas_field_record_is_flattened(self):
        p = {"inspireId": {"localId": "GRO"}, "resourceName": {"GeographicalName": {"spelling": {"text": "Groningen"}}}, "dateOfDiscovery": "1959-08-10",
             "exploitationPeriod": {"ExploitationPeriodType": {"beginTime": "1963-01-01T01:00:00Z"}},
             "reportingAuthority": [{"RelatedParty": {"organisationName": {"CharacterString": "Ministry"}, "role": [{"@href": "x/authority"}]}},
                                    {"RelatedParty": {"organisationName": {"CharacterString": "NAM"}, "role": [{"@href": "x/operator"}]}}],
             "resource": [{"typeOfResource": {"@href": "x/naturalGas"}, "quantity": [{"amount": {"value": 8.0e11}, "dateOfDetermination": 2012,
                                                                                      "resourceClass": {"@href": "x/contingentReserves.2C"}}]},
                          {"typeOfResource": {"@href": "x/crudeOil"}}]}
        r = tno_gasvelden.parse_field(p, [[[[0, 0], [1, 0], [1, 1]]]])
        self.assertEqual((r["id"], r["name"], r["operator"], r["production_start"]), ("GRO", "Groningen", "NAM", "1963-01-01"))
        self.assertEqual(r["quantities"], {"naturalGas": {"contingentReserves.2C": [8.0e11, 2012]}})
        self.assertEqual(r["kinds"], ["naturalGas", "crudeOil"])

    def test_salt_well_record(self):
        ft = {"geometry": {"type": "Point", "coordinates": [5.47, 53.2]},
              "properties": {"specification": {"Mine": {"properties": {"mineName": {"mineName": "BARRADEEL SALT-01"}, "status": {"@title": "operating"},
                                                                       "relatedActivity": [{"deposit": {"MineralOccurrence": {"properties": {"name": "Barradeel Zout"}}},
                                                                                            "oreProcessed": {"value": 1.5e9}},
                                                                                           {"oreProcessed": {"value": 5e8}}]}}}}}
        w = tno_zout.parse_well(ft)
        self.assertEqual((w["status"], w["field"], w["cumulative_kg"]), ("operating", "Barradeel Zout", 2e9))
        self.assertIsNone(tno_zout.parse_well({"geometry": None, "properties": {}}))

    def test_duo_enrolment_sums_and_flags_suppressed_cells(self):
        text = ("PROVINCIE;GEMEENTENUMMER;GEMEENTENAAM;SOORT INSTELLING;TYPE HOGER ONDERWIJS;INSTELLINGSCODE ACTUEEL;INSTELLINGSNAAM ACTUEEL;ONDERDEEL;"
                "SUBONDERDEEL;OPLEIDINGSCODE ACTUEEL;OPLEIDINGSNAAM ACTUEEL;OPLEIDINGSVORM;GESLACHT;2021;2022;2023;2024;2025\n"
                "X;1;Y;reguliere inst.;bachelor;1;Universiteit Utrecht;a;b;1;c;v;man;1;2;3;4;10\n"
                "X;1;Y;reguliere inst.;master;1;Universiteit Utrecht;a;b;1;c;v;vrouw;1;2;3;4;<5\n"
                "X;1;Y;reguliere inst.;master;1;Universiteit Utrecht;a;b;1;c;v;vrouw;1;2;3;4;7\n")
        with tempfile.TemporaryDirectory() as tmp:
            f = Path(tmp) / "d.csv"
            f.write_text(text, encoding="utf-8")
            out = duo_wo.parse_enrolment(f)
        self.assertEqual(out["Universiteit Utrecht"]["students"]["2025"], 17)
        self.assertEqual(out["Universiteit Utrecht"]["suppressed_cells"], 1)

    def test_wikidata_rows_are_grouped_per_item(self):
        def row(q, **kw):
            b = {"item": {"value": f"http://www.wikidata.org/entity/{q}"}, "itemLabel": {"value": "Plant"}}
            b.update({k: {"value": v} for k, v in kw.items()})
            return b

        rows = [row("Q1", cap="600", coord="Point(5.1 52.2)", instLabel="Coal-fired power station"), row("Q1", cap="97", instLabel="power station"),
                row("Q1", closed="2020-01-01T00:00:00Z")]
        out = wikidata_centrales.group_rows(rows)
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]["capacities"], [97.0, 600.0])
        self.assertEqual(out[0]["coords"], [[5.1, 52.2]])
        self.assertEqual(out[0]["classes"], ["coal-fired power station", "power station"])
        self.assertEqual(out[0]["closed"], ["2020-01-01"])


class StatesEnergyTest(unittest.TestCase):
    def test_energy_counts_mapped_mw_sites_per_province_and_says_so(self):
        res = {"types": [{"id": "gas_plant", "unit": "MW"}, {"id": "wind_onshore", "unit": "MW"}, {"id": "gas_field", "unit": "km² field area"}],
               "items": [{"type": "gas_plant", "value": 2433, "province": "GR"}, {"type": "wind_onshore", "value": 60.4, "province": "GR"},
                         {"type": "wind_onshore", "value": 80.0, "province": "FL"}, {"type": "gas_field", "value": 969, "province": "GR"},
                         {"type": "wind_onshore", "value": 99.0, "province": None}]}
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "resources.json").write_text(json.dumps(res), encoding="utf-8")
            with mock.patch.object(ST, "WEB_DATA", Path(tmp)):
                e = ST.energy_by_province()
                self.assertEqual(e["GR"]["total"], 2433 + 60)
                self.assertEqual(e["GR"]["by_type"], {"gas_plant": 2433, "wind_onshore": 60})
                self.assertEqual(e["GR"]["sites"], {"gas_plant": 1, "wind_onshore": 1})
                self.assertEqual(e["FL"]["total"], 80)
                self.assertEqual(e[""]["total"], 0)  # a province with nothing mapped: a real zero for the map
                self.assertIn("not the province's total", e["GR"]["note"])
            with mock.patch.object(ST, "WEB_DATA", Path(tmp) / "none"):
                self.assertIsNone(ST.energy_by_province())


if __name__ == "__main__":
    unittest.main()
