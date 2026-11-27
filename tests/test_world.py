"""The world builder's rules: hex size, water classes, relief, the islands rule (pure functions of pipeline/build/world.py)."""

import math
import unittest

from pipeline.build import world as W
from pipeline.core.hexgrid import HexGrid

LAND, SEA, COAST, LAKE, ESTUARY = W.LAND, W.SEA, W.COAST, W.LAKE, W.ESTUARY


class HexSizeTest(unittest.TestCase):
    def test_4_6_km_across_the_flats(self):
        self.assertAlmostEqual(W.HEX_RADIUS_KM, 4.6 / math.sqrt(3))
        g = HexGrid(W.HEX_RADIUS_KM, 4, 4)
        # neighbouring centres in a row are one hex width (flat to flat) apart
        self.assertAlmostEqual(g.center(1, 0)[0] - g.center(0, 0)[0], 4.6)
        # and the hexes tile the plane: a point 2.2 km east of a centre still belongs to it
        self.assertEqual(g.cell_at(g.center(2, 2)[0] + 2.2, g.center(2, 2)[1]), g.index(2, 2))

    def test_seven_sample_points(self):
        pts = W.hex_offsets(W.HEX_RADIUS_KM)
        self.assertEqual(len(pts), 7)
        self.assertEqual(pts[0], (0.0, 0.0))
        for dx, dy in pts[1:]:
            self.assertAlmostEqual(math.hypot(dx, dy), 0.6 * W.HEX_RADIUS_KM)


class WaterRulesTest(unittest.TestCase):
    def test_table_ids_and_the_dutch_coast_threshold(self):
        self.assertEqual([t["id"] for t in W.WATER_TABLE], [0, 1, 2, 3, 4])
        self.assertEqual(W.COAST_DEPTH_M, -20, "usaciv's 200 m would make the whole North Sea coast")
        self.assertIn("20 m", W.WATER_TABLE[SEA]["rule"] + W.WATER_TABLE[COAST]["rule"])

    def test_water_id(self):
        self.assertEqual(W.water_id("lake", -3.5, False), LAKE)
        self.assertEqual(W.water_id("estuary", 0, True), ESTUARY)
        self.assertEqual(W.water_id("sea", -30, False), SEA, "deep and away from land: open sea")
        self.assertEqual(W.water_id("sea", -30, True), COAST, "next to land: coast, however deep")
        self.assertEqual(W.water_id("sea", -12, False), COAST, "shallower than 20 m: coast")
        self.assertEqual(W.water_id("sea", -20, False), SEA, "exactly 20 m is not shallower")
        self.assertEqual(W.water_id("sea", None, False), SEA, "no depth known: only the land decides")

    def test_sea_classes_from_land_and_depth(self):
        g = HexGrid(W.HEX_RADIUS_KM, 8, 3)
        water = [SEA] * g.size
        elev = [-35] * g.size
        has_depth = [True] * g.size
        land = g.index(0, 1)
        water[land], elev[land] = LAND, 5
        lake, tidal = g.index(7, 0), g.index(7, 2)
        water[lake], water[tidal] = LAKE, ESTUARY
        shallow = g.index(4, 2)
        elev[shallow] = -8
        unknown = g.index(5, 0)
        has_depth[unknown] = False
        W.assign_sea_classes(g, water, elev, has_depth)
        self.assertEqual(water[land], LAND)
        for j in g.neighbours(land):
            self.assertEqual(water[j], COAST, "sea next to land is coast")
        self.assertEqual(water[g.index(3, 1)], SEA, "two hexes from land and deep")
        self.assertEqual(water[shallow], COAST)
        self.assertEqual(water[unknown], SEA)
        self.assertEqual((water[lake], water[tidal]), (LAKE, ESTUARY), "lakes and tidal water keep their class")


class ReliefTest(unittest.TestCase):
    def test_dutch_classes_have_no_mountains(self):
        self.assertEqual([t["name"] for t in W.RELIEF_TABLE], ["Flat", "Hills", "High hills"])

    def test_thresholds_in_metres(self):
        self.assertEqual(W.classify_relief(-2.0, 0.4), W.FLAT, "a polder")
        self.assertEqual(W.classify_relief(6.0, 3.0), W.FLAT, "river clay or dunes")
        self.assertEqual(W.classify_relief(40.0, 12.0), W.HILLS, "Veluwe")
        self.assertEqual(W.classify_relief(25.0, 8.0), W.HILLS, "Utrechtse Heuvelrug")
        self.assertEqual(W.classify_relief(140.0, 30.0), W.HIGH_HILLS, "South Limburg")
        self.assertEqual(W.classify_relief(120.0, 5.0), W.HIGH_HILLS, "a high plateau")


class IslandsTest(unittest.TestCase):
    def setUp(self):
        self.g = HexGrid(W.HEX_RADIUS_KM, 6, 4)
        n = self.g.size
        self.owner = [W.WATER] * n
        self.county = [-1] * n
        self.water = [SEA] * n
        self.samples = [[-1] * 7 for _ in range(n)]
        self.prov = {0: 7, 1: 7, 2: 3}  # gemeente -> province

    def island(self, cell, gem, n_samples, centre=False):
        """Cell `cell` has `n_samples` of its 7 sample points inside gemeente `gem` (not enough to make it land)."""
        for k in range(n_samples):
            self.samples[cell][k if centre else 6 - k] = gem

    def run_rule(self, islands, labels=None):
        return W.ensure_islands(self.g, self.owner, self.county, self.water, self.samples, islands, self.prov, labels or {})

    def test_a_dropped_island_gets_the_hex_with_most_of_its_samples(self):
        self.island(5, 0, 2)
        self.island(9, 0, 3)  # the best candidate
        fixed = self.run_rule([0])
        self.assertEqual(fixed, [(9, 0)])
        self.assertEqual((self.owner[9], self.county[9], self.water[9]), (7, 0, LAND))
        self.assertEqual(self.water[5], SEA)

    def test_centre_sample_breaks_a_tie(self):
        self.island(5, 1, 3)
        self.island(9, 1, 3, centre=True)
        self.assertEqual(self.run_rule([1]), [(9, 1)])

    def test_an_island_that_already_has_a_land_hex_is_left_alone(self):
        self.owner[4], self.county[4], self.water[4] = 7, 0, LAND
        self.island(9, 0, 3)
        self.assertEqual(self.run_rule([0]), [])
        self.assertEqual(self.water[9], SEA)

    def test_label_point_when_no_sample_hits(self):
        x, y = self.g.center(3, 2)
        self.assertEqual(self.run_rule([2], {2: (x + 0.3, y - 0.2)}), [(self.g.index(3, 2), 2)])
        self.assertEqual((self.owner[self.g.index(3, 2)], self.county[self.g.index(3, 2)]), (3, 2))

    def test_never_overwrites_land_and_gives_up_quietly(self):
        self.water[self.g.index(3, 2)] = LAND  # the label's hex is someone else's land
        x, y = self.g.center(3, 2)
        self.assertEqual(self.run_rule([2], {2: (x, y)}), [])
        self.assertEqual(self.run_rule([2]), [])

    def test_the_real_island_list(self):
        names = set(W.ISLANDS.values())
        for n in ("Texel", "Vlieland", "Terschelling", "Ameland", "Schiermonnikoog"):
            self.assertIn(n, names)
        self.assertTrue(all(c.startswith("GM") for c in W.ISLANDS))


class MajorityTest(unittest.TestCase):
    def test_majority_and_centre_tie_break(self):
        self.assertEqual(W.majority([1, 2, 2], 1), 2)
        self.assertEqual(W.majority([1, 1, 2, 2], 2), 2)
        self.assertEqual(W.majority([3, 4], None), 3)


if __name__ == "__main__":
    unittest.main()
