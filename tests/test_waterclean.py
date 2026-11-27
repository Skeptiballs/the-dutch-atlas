"""The water clean-up rules A, B and C (pipeline/build/waterclean.py) on small synthetic grids, and the attribute inheritance in world.py."""

import math
import unittest

from pipeline.build import waterclean as WC
from pipeline.build import world as W
from pipeline.core.hexgrid import HexGrid

WATER, FOREIGN, LAND = WC.WATER, WC.FOREIGN, WC.LAND


class Grid:
    """A grid of land (province 0, gemeente 0) with helpers to carve water and other land into it."""

    def __init__(self, cols=12, rows=7, province=0, gemeente=0):
        self.g = HexGrid(W.HEX_RADIUS_KM, cols, rows)
        n = self.g.size
        self.owner, self.county, self.water = [province] * n, [gemeente] * n, [LAND] * n

    def at(self, col, row):
        return self.g.index(col, row)

    def sea(self, *cells):
        for c in cells:
            i = self.at(*c)
            self.owner[i], self.county[i], self.water[i] = WATER, -1, 1

    def land(self, owner, county, *cells):
        for c in cells:
            i = self.at(*c)
            self.owner[i], self.county[i], self.water[i] = owner, county, LAND


class ConstantsTest(unittest.TestCase):
    def test_codes_follow_the_world_builder(self):
        self.assertEqual((WC.LAND, WC.LAKE, WC.ESTUARY, WC.WATER, WC.FOREIGN), (W.LAND, W.LAKE, W.ESTUARY, W.WATER, W.FOREIGN))

    def test_rules_are_documented_in_the_tables(self):
        self.assertEqual([r["id"] for r in W.WATER_CLEANUP_TABLE], ["A", "B", "C"])
        self.assertTrue(all(r["rule"] and r["name"] for r in W.WATER_CLEANUP_TABLE))
        self.assertTrue(W.WATER_CLEANUP_NOTE)
        names = {n for chain in WC.CHAINS for n in chain["waters"]}
        for must in ("Veluwemeer", "Nuldernauw", "Ketelmeer", "Gooimeer", "Haringvliet", "Hollandsch Diep", "Volkerak", "Grevelingenmeer", "Lauwersmeer"):
            self.assertIn(must, names)


class RuleATest(unittest.TestCase):
    def setUp(self):
        self.t = Grid()
        t = self.t
        t.sea(*[(0, r) for r in range(7)], *[(1, r) for r in range(7)])  # the open sea on the left
        t.land(1, 7, *[(c, r) for c in range(4, 9) for r in range(2, 5)])  # province 1, gemeente 7 inland
        self.covered = [False] * t.g.size

    def run_a(self):
        t = self.t
        return WC.close_border_gaps(t.g, t.owner, t.county, t.water, self.covered)

    def test_an_uncovered_single_water_cell_becomes_land_of_its_neighbours(self):
        t = self.t
        t.sea((6, 3))
        done = self.run_a()
        i = t.at(6, 3)
        self.assertEqual(done, [i])
        self.assertEqual((t.owner[i], t.county[i], t.water[i]), (1, 7, LAND), "province and gemeente of the surrounding land")

    def test_the_open_sea_is_never_touched_even_if_nothing_covers_it(self):
        t = self.t
        before = list(t.owner)
        self.assertEqual(self.run_a(), [])
        self.assertEqual(t.owner, before)

    def test_a_cell_covered_by_a_top10nl_water_stays(self):
        t = self.t
        t.sea((6, 3))
        self.covered[t.at(6, 3)] = True
        self.assertEqual(self.run_a(), [])
        self.assertEqual(t.owner[t.at(6, 3)], WATER)

    def test_a_component_with_one_covered_cell_is_kept_whole(self):
        t = self.t
        t.sea((6, 3), (7, 3))
        self.covered[t.at(7, 3)] = True
        self.assertEqual(self.run_a(), [])

    def test_majority_of_land_neighbours_decides_province_and_gemeente(self):
        t = self.t
        t.sea((6, 3))
        i = t.at(6, 3)
        nb = t.g.neighbours(i)
        for j in nb[:2]:  # two neighbours of another gemeente in the same province, the other four stay gemeente 7
            t.county[j] = 9
        t.county[nb[2]] = 9  # three of six: ties go to the one seen first, but the rest (3) are 7 so it is a real tie
        t.owner[nb[3]], t.county[nb[3]] = 2, 4  # a different province with one neighbour: loses the vote
        self.run_a()
        self.assertEqual(t.owner[i], 1)
        self.assertIn(t.county[i], (7, 9))

    def test_foreign_neighbours_make_foreign_land(self):
        t = self.t
        t.sea((6, 3))
        for j in t.g.neighbours(t.at(6, 3)):
            t.owner[j], t.county[j] = FOREIGN, -1
        self.run_a()
        self.assertEqual((t.owner[t.at(6, 3)], t.county[t.at(6, 3)], t.water[t.at(6, 3)]), (FOREIGN, -1, LAND))

    def test_a_tie_between_dutch_and_foreign_goes_to_dutch(self):
        t = self.t
        t.sea((6, 3))
        nb = t.g.neighbours(t.at(6, 3))
        for j in nb[:3]:
            t.owner[j], t.county[j] = FOREIGN, -1
        self.run_a()
        self.assertEqual(t.owner[t.at(6, 3)], 1)

    def test_a_two_cell_gap_is_filled_from_its_edge(self):
        t = self.t
        t.sea((5, 3), (6, 3))
        for j in t.g.neighbours(t.at(5, 3)):  # (5, 3) touches foreign land too
            if t.owner[j] == 1 and j != t.at(4, 3):
                t.owner[j], t.county[j] = FOREIGN, -1
        done = self.run_a()
        self.assertEqual(sorted(done), sorted([t.at(5, 3), t.at(6, 3)]))
        self.assertTrue(all(t.owner[i] != WATER and t.water[i] == LAND for i in done))


class RuleBTest(unittest.TestCase):
    """A water body along row 3 of a 14 x 7 grid: fragments at both ends, land between them."""

    def setUp(self):
        self.t = Grid(14, 7)
        t = self.t
        self.reach = 3.0
        t.sea((2, 3), (11, 3))  # the two fragments (a lake in two pieces)
        self.zone = {t.at(c, 3): 0.3 for c in range(1, 13)}
        self.zone.update({t.at(c, 2): 2.0 for c in range(1, 13)})  # land beside the water, near the edge of the reach
        self.zone.update({t.at(c, 4): 2.0 for c in range(1, 13)})
        self.seeds = {t.at(2, 3), t.at(11, 3)}

    def run_b(self, **kw):
        t = self.t
        return WC.connect_water(t.g, t.owner, t.county, t.water, WC.LAKE, self.zone, self.reach, self.seeds, **kw)

    def test_two_fragments_become_one_chain_along_the_polygon(self):
        t = self.t
        res = self.run_b()
        self.assertTrue(res["joined"])
        self.assertEqual(res["fragments"], 2)
        self.assertEqual(sorted(res["cells"]), sorted(t.at(c, 3) for c in range(3, 11)), "the cells nearest the polygon, nothing else")
        for i in res["cells"]:
            self.assertEqual((t.owner[i], t.county[i], t.water[i]), (WATER, -1, WC.LAKE))
        self.assertEqual(len(WC.water_components(t.g, t.owner)), 1)

    def test_nothing_to_do_when_the_water_is_in_one_piece(self):
        t = self.t
        t.sea(*[(c, 3) for c in range(3, 11)])
        before = list(t.owner)
        res = self.run_b()
        self.assertEqual((res["cells"], res["fragments"], res["joined"]), ([], 1, True))
        self.assertEqual(t.owner, before)

    def test_cells_beyond_the_reach_are_never_used(self):
        t = self.t
        del self.zone[t.at(6, 3)]  # a hole in the corridor: the path must go round through the near edge
        res = self.run_b()
        self.assertTrue(res["joined"])
        self.assertNotIn(t.at(6, 3), res["cells"])
        self.assertTrue(any(i in res["cells"] for i in (t.at(5, 2), t.at(5, 4), t.at(6, 2), t.at(6, 4), t.at(7, 2), t.at(7, 4))))

    def test_no_corridor_no_join(self):
        t = self.t
        for c in range(5, 8):
            for r in range(7):
                self.zone.pop(t.at(c, r), None)
        res = self.run_b()
        self.assertFalse(res["joined"])
        self.assertEqual(res["cells"], [])

    def test_foreign_land_and_city_hexes_are_not_taken(self):
        t = self.t
        t.land(FOREIGN, -1, (6, 3))
        city = t.at(7, 3)
        res = self.run_b(protected={city})
        self.assertTrue(res["joined"])
        self.assertNotIn(t.at(6, 3), res["cells"])
        self.assertNotIn(city, res["cells"])
        self.assertEqual(t.owner[t.at(6, 3)], FOREIGN)
        self.assertEqual(t.owner[city], 0)

    def test_the_last_hex_of_a_gemeente_is_refused_and_the_chain_goes_round(self):
        t = self.t
        t.land(0, 5, (6, 3))  # gemeente 5 has exactly this hex
        res = self.run_b()
        self.assertTrue(res["joined"])
        self.assertEqual(t.county[t.at(6, 3)], 5)
        self.assertEqual(t.owner[t.at(6, 3)], 0)
        self.assertIn((t.at(6, 3), 5), res["refused"])

    def test_the_last_hex_of_a_gemeente_that_blocks_every_way_is_reported(self):
        t = self.t
        for r in range(7):
            t.land(0, 5, (6, r))  # one gemeente, one column: every way across takes some of it, but never all of it
        res = self.run_b()
        self.assertTrue(res["joined"])
        self.assertGreaterEqual(sum(1 for i in range(t.g.size) if t.owner[i] >= 0 and t.county[i] == 5), 1)

    def test_attaching_to_the_open_water_needs_a_short_gap(self):
        def run(lake_cell, attach):
            t = Grid(14, 7)
            t.sea(*[(c, r) for c in (0, 1) for r in range(7)], (lake_cell, 3), (11, 3))  # the open sea (the largest water) on the left
            zone = {t.at(c, 3): 0.3 for c in range(2, 13)}
            res = WC.connect_water(t.g, t.owner, t.county, t.water, WC.LAKE, zone, 3.0, {t.at(lake_cell, 3), t.at(11, 3)}, attach=attach)
            return t, res

        t, res = run(4, 2)
        self.assertEqual(len(WC.water_components(t.g, t.owner)), 1, "two land hexes join the lake to the sea")
        self.assertIn(t.at(2, 3), res["cells"])
        t, _ = run(4, 1)
        self.assertEqual(len(WC.water_components(t.g, t.owner)), 2, "two land hexes are more than attach=1 allows")
        t, _ = run(7, 2)
        self.assertEqual(len(WC.water_components(t.g, t.owner)), 2, "five land hexes to the sea are more than attach allows")

    def test_a_far_shore_hex_that_touches_the_wrong_province_is_sealed(self):
        t = self.t
        # province 0 north of row 3, province 1 south of it; a hex of province 0 sits on the south shore, touching province 1
        for c in range(14):
            for r in range(4, 7):
                t.land(1, 8, (c, r))
        t.land(0, 0, (7, 4))  # on the far shore, beside the water but of the other province
        res = self.run_b(separate=[(0, 1)])
        self.assertTrue(res["joined"])
        self.assertEqual(t.owner[t.at(7, 4)], WATER, "the far-shore hex is sealed")
        self.assertIn(t.at(7, 4), res["sealed"])
        for i in self.zone:
            if t.owner[i] == 0:
                self.assertFalse(any(t.owner[j] == 1 for j in t.g.neighbours(i)), f"cell {i} still touches province 1")

    def test_geometry_helpers(self):
        square = [[(0, 0), (4, 0), (4, 4), (0, 4)]]
        inside = lambda x, y: 0 <= x <= 4 and 0 <= y <= 4  # noqa: E731
        self.assertEqual(WC.distance_to_rings(2, 2, square, inside), 0.0)
        self.assertAlmostEqual(WC.distance_to_rings(7, 2, square, inside), 3.0)
        self.assertAlmostEqual(WC.distance_to_rings(7, 8, square, inside), 5.0)
        far = [[(10, 0), (12, 0), (12, 2), (10, 2)]]
        link = WC.bridge(square, far, 15.0)
        self.assertEqual(sorted(link), [(4, 0), (10, 0)])
        self.assertIsNone(WC.bridge(square, far, 5.0))


class RuleCTest(unittest.TestCase):
    def setUp(self):
        self.t = Grid()
        t = self.t
        t.sea(*[(0, r) for r in range(7)], *[(1, r) for r in range(7)])

    def test_a_single_inland_cell_becomes_land(self):
        t = self.t
        t.sea((6, 3))
        done = WC.remove_specks(t.g, t.owner, t.county, t.water)
        self.assertEqual(done, [t.at(6, 3)])
        self.assertEqual((t.owner[t.at(6, 3)], t.county[t.at(6, 3)], t.water[t.at(6, 3)]), (0, 0, LAND))

    def test_a_kept_water_stays(self):
        t = self.t
        t.sea((6, 3))
        self.assertEqual(WC.remove_specks(t.g, t.owner, t.county, t.water, keep={t.at(6, 3)}), [])
        self.assertEqual(t.owner[t.at(6, 3)], WATER)

    def test_two_cells_are_not_a_speck_and_the_open_sea_is_not_inland(self):
        t = self.t
        t.sea((6, 3), (7, 3))
        before = list(t.owner)
        self.assertEqual(WC.remove_specks(t.g, t.owner, t.county, t.water), [])
        self.assertEqual(t.owner, before)

    def test_an_island_of_water_left_after_b_is_cleaned(self):
        """A, B and C in order on a grid with a border gap, a two-piece lake and a lone pond."""
        t = Grid(14, 7)
        t.sea(*[(0, r) for r in range(7)])
        t.sea((4, 5))  # a border gap, not covered: rule A
        t.sea((2, 3), (11, 3))  # lake fragments: rule B joins them
        t.sea((8, 1))  # a lone pond that no polygon covers and B does not touch
        covered = [False] * t.g.size
        covered[t.at(2, 3)] = covered[t.at(11, 3)] = True
        a = WC.close_border_gaps(t.g, t.owner, t.county, t.water, covered)
        self.assertEqual(sorted(a), sorted([t.at(4, 5), t.at(8, 1)]), "the pond is a gap too: nothing covers it")
        zone = {t.at(c, 3): 0.3 for c in range(1, 13)}
        res = WC.connect_water(t.g, t.owner, t.county, t.water, WC.LAKE, zone, 3.0, {t.at(2, 3), t.at(11, 3)})
        self.assertTrue(res["joined"])
        t.sea((12, 6))  # a pond left over after B: rule C
        c = WC.remove_specks(t.g, t.owner, t.county, t.water, set(res["cells"]))
        self.assertEqual(c, [t.at(12, 6)])
        singles = [x for x in WC.inland_components(t.g, t.owner) if len(x) == 1]
        self.assertEqual(singles, [], "no single-cell inland water component is left")


class InheritTest(unittest.TestCase):
    def test_land_made_by_a_and_c_inherits_elevation_relief_and_cover(self):
        g = HexGrid(W.HEX_RADIUS_KM, 5, 5)
        n = g.size
        owner, water = [0] * n, [W.LAND] * n
        elev, elev_max, relief = [10] * n, [14] * n, [W.HILLS] * n
        cover, reclaimed = [5] * n, [0] * n
        pct = {k: [0] * n for k in W.PCT_KEYS}
        for i in range(n):
            pct["arable"][i] = 100
        centre = g.index(2, 2)
        nb = g.neighbours(centre)
        cover[nb[0]], pct["arable"][nb[0]], pct["woods"][nb[0]] = 1, 0, 100  # one wooded neighbour
        for j in nb[1:3]:
            elev[j] = 20
        owner[centre], water[centre], elev[centre], elev_max[centre], relief[centre], cover[centre] = -1, 2, 0, 0, W.FLAT, 0
        for k in pct:
            pct[k][centre] = 0
        owner[centre], water[centre] = 0, W.LAND  # made land by rule A
        W.inherit_cells(g, owner, water, relief, elev, elev_max, {centre})
        W.inherit_cover(g, owner, water, cover, pct, reclaimed, {centre})
        self.assertEqual(elev[centre], round((10 * 4 + 20 * 2) / 6))
        self.assertEqual(elev_max[centre], 14)
        self.assertEqual(relief[centre], W.HILLS)
        self.assertEqual(cover[centre], 5, "arable is the most common cover around it")
        self.assertEqual(sum(pct[k][centre] for k in pct), 100)
        self.assertEqual(pct["arable"][centre], 100)

    def test_foreign_land_gets_no_cover(self):
        g = HexGrid(W.HEX_RADIUS_KM, 3, 3)
        n = g.size
        owner, water = [0] * n, [W.LAND] * n
        c = g.index(1, 1)
        owner[c] = FOREIGN
        cover, reclaimed = [4] * n, [0] * n
        cover[c] = 0
        pct = {k: [0] * n for k in W.PCT_KEYS}
        W.inherit_cover(g, owner, water, cover, pct, reclaimed, {c})
        self.assertEqual((cover[c], sum(pct[k][c] for k in pct)), (0, 0))


if __name__ == "__main__":
    unittest.main()
