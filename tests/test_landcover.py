"""Land cover rules (pipeline/build/landcover.py), the NBBG GeoPackage reader and the Top10NL probe list."""

import math
import sqlite3
import struct
import unittest

from pipeline.build import landcover as lc
from pipeline.core.geo import MapProjection
from pipeline.core.hexgrid import HexGrid
from pipeline.sources import nbbg, rce_droogmakerijen, top10nl_terrein


class ClassifyTests(unittest.TestCase):
    def test_largest_group_wins(self):
        self.assertEqual(lc.classify({lc.GRASSLAND: 20, lc.ARABLE: 10, lc.WOODS: 2}, 0), lc.GRASSLAND)
        self.assertEqual(lc.classify({lc.WOODS: 14, lc.HEATH: 12, lc.GRASSLAND: 6}, 0), lc.WOODS)

    def test_no_land_samples_is_none(self):
        self.assertEqual(lc.classify({}, 0), lc.NONE)
        self.assertEqual(lc.classify({lc.NONE: 9}, 0), lc.NONE)

    def test_urban_override_at_30_percent_of_land_samples(self):
        counts = {lc.URBAN: 9, lc.GRASSLAND: 21}  # 9 of 30 = 30%: urban although grassland has more samples
        self.assertEqual(lc.classify(counts, 9), lc.URBAN)
        counts = {lc.URBAN: 8, lc.GRASSLAND: 22}  # 8 of 30 = 26.7%
        self.assertEqual(lc.classify(counts, 8), lc.GRASSLAND)

    def test_traffic_land_does_not_trigger_the_override_but_still_counts_as_urban(self):
        # 40% roads and rail (urban samples, none of them built-up): no override, but urban is the largest class
        self.assertEqual(lc.classify({lc.URBAN: 12, lc.GRASSLAND: 10, lc.ARABLE: 8}, 0), lc.URBAN)
        self.assertEqual(lc.classify({lc.URBAN: 9, lc.GRASSLAND: 11, lc.ARABLE: 10}, 0), lc.GRASSLAND)

    def test_ties_are_broken_by_a_fixed_order(self):
        self.assertEqual(lc.classify({lc.GRASSLAND: 5, lc.ARABLE: 5}, 0), lc.ARABLE)
        self.assertEqual(lc.classify({lc.WOODS: 5, lc.HEATH: 5}, 0), lc.WOODS)
        self.assertEqual(lc.classify({lc.GLASSHOUSES: 5, lc.GRASSLAND: 5}, 0), lc.GLASSHOUSES)

    def test_glasshouses_beat_the_urban_override_when_at_least_as_common_as_built_up_land(self):
        # 30 samples: 14 glass, 10 built-up (33%): not urban. 9 glass, 10 built-up: urban. Equal counts: glass.
        self.assertEqual(lc.classify({lc.GLASSHOUSES: 14, lc.URBAN: 11, lc.GRASSLAND: 5}, 10), lc.GLASSHOUSES)
        self.assertEqual(lc.classify({lc.GLASSHOUSES: 9, lc.URBAN: 11, lc.GRASSLAND: 10}, 10), lc.URBAN)
        self.assertEqual(lc.classify({lc.GLASSHOUSES: 10, lc.URBAN: 10, lc.GRASSLAND: 10}, 10), lc.GLASSHOUSES)
        # ...and then the normal rule still applies: grassland has more samples than glass
        self.assertEqual(lc.classify({lc.GLASSHOUSES: 10, lc.URBAN: 10, lc.GRASSLAND: 12}, 10), lc.GRASSLAND)


class MappingTests(unittest.TestCase):
    def test_nbbg_categories(self):
        expect = {60: lc.WOODS, 62: lc.WETLAND, 52: lc.ARABLE, 53: lc.GRASSLAND, 51: lc.GRASSLAND, 50: lc.GLASSHOUSES, 20: lc.URBAN,
                  24: lc.URBAN, 11: lc.URBAN, 40: lc.GRASSLAND, 41: lc.GRASSLAND, 44: lc.URBAN, 32: lc.URBAN,
                  70: lc.NONE, 72: lc.NONE, 83: lc.NONE, 90: lc.NONE, 999: lc.NONE}
        for code, cls in expect.items():
            self.assertEqual(lc.nbbg_class(code), cls, code)

    def test_open_dry_nature_is_split_into_heath_and_dunes(self):
        self.assertEqual(lc.nbbg_class(61), lc.HEATH)
        self.assertEqual(lc.nbbg_class(61, dunes=True), lc.DUNES)
        self.assertTrue(lc.split_open_dry("duin", coastal=False))      # Top10NL duin is always dunes
        self.assertFalse(lc.split_open_dry("heide", coastal=True))     # and heide always heath
        self.assertTrue(lc.split_open_dry("zand", coastal=True))       # beach
        self.assertFalse(lc.split_open_dry("zand", coastal=False))     # drift sand inland is heath
        self.assertTrue(lc.split_open_dry(None, coastal=True))
        self.assertFalse(lc.split_open_dry(None, coastal=False))

    def test_every_category_in_the_table_is_known_and_land_codes_exclude_water(self):
        self.assertTrue(all(c in nbbg.CATEGORIES for c in lc.LAND_CODES))
        self.assertTrue(lc.BUILT_UP <= lc.LAND_CODES)
        self.assertTrue(all(c not in lc.LAND_CODES for c in range(70, 91)))

    def test_table_and_keys(self):
        self.assertEqual([e["id"] for e in lc.COVER_TABLE], list(range(9)))
        self.assertEqual(lc.KEYS, ["none", "woods", "heath", "dunes", "grassland", "arable", "glasshouses", "wetland", "urban"])
        self.assertEqual(lc.PCT_KEYS, lc.KEYS[1:])
        for e in lc.COVER_TABLE[1:]:
            self.assertTrue(e["color"].startswith("#") and e["sources"] and e["rule"] and e["name"])

    def test_every_source_category_in_the_table_maps_to_its_own_class(self):
        for e in lc.COVER_TABLE[1:]:
            for s in e["sources"]:
                code = int(s.split()[0])
                if code == 61:
                    continue
                self.assertEqual(lc.nbbg_class(code), e["id"], s)


class SharesTests(unittest.TestCase):
    def test_shares_sum_to_100(self):
        for counts in ({1: 1, 2: 1, 3: 1}, {4: 7, 5: 3}, {8: 31, 4: 1, 6: 5, 1: 1}, {7: 1}):
            s = lc.shares(counts)
            self.assertEqual(sum(s.values()), 100, counts)
            self.assertEqual(set(s), set(lc.PCT_KEYS))

    def test_values(self):
        self.assertEqual(lc.shares({lc.GRASSLAND: 3, lc.ARABLE: 1})["grassland"], 75)
        self.assertEqual(lc.shares({}), {k: 0 for k in lc.PCT_KEYS})


class ReclaimedTests(unittest.TestCase):
    def test_hex_lattice_has_19_points_inside_the_hex(self):
        pts = lc.hex_lattice(2.6, 2)
        self.assertEqual(len(pts), 19)
        self.assertEqual(pts[0], (0.0, 0.0))
        self.assertTrue(all(math.hypot(x, y) < 2.6 for x, y in pts))
        self.assertEqual(len(lc.hex_lattice(2.6, 3)), 37)

    def test_half_of_the_points_make_a_reclaimed_hex(self):
        self.assertEqual(lc.is_reclaimed(10, 19), 1)  # 52.6%
        self.assertEqual(lc.is_reclaimed(9, 19), 0)   # 47.4%
        self.assertEqual(lc.is_reclaimed(0, 19), 0)
        self.assertEqual(lc.is_reclaimed(19, 19), 1)


def square(x, y, s):
    return [(x, y), (x + s, y), (x + s, y + s), (x, y + s)]


class CoverCellsTests(unittest.TestCase):
    """A 4x4 grid of 1 km-radius hexes (1.73 km across) on a 750 m lattice."""

    def setUp(self):
        self.grid = HexGrid(1.0, 4, 4)
        self.proj = MapProjection(0.0, 10_000.0)  # map km = RD km from the top-left corner; y down
        self.n = self.grid.size
        rows, cols = 14, 10
        self.nbbg = {"x0": 0, "y0": 10_000, "step": 750, "codes": [[53] * cols for _ in range(rows)]}

    def run_cells(self, owner=None, water=None, terrain=(), polders=()):
        owner = owner or [0] * self.n
        water = water or [0] * self.n
        return lc.cover_cells(self.grid, self.proj, owner, water, self.nbbg, list(terrain), list(polders))

    def test_grassland_everywhere_and_shares(self):
        cover, pct, reclaimed, stats = self.run_cells()
        self.assertTrue(all(c == lc.GRASSLAND for c in cover))
        self.assertTrue(all(v == 100 for v in pct["grassland"]))
        self.assertEqual(stats["unsampled"], 0)
        self.assertEqual(sum(reclaimed), 0)

    def test_only_dutch_land_cells_get_values(self):
        owner = [0] * self.n
        owner[0], owner[1] = -1, -2
        cover, pct, reclaimed, _ = self.run_cells(owner=owner)
        self.assertEqual((cover[0], cover[1]), (0, 0))
        self.assertEqual((pct["grassland"][0], pct["grassland"][1]), (0, 0))

    def test_a_built_up_block_makes_urban_hexes(self):
        for r in range(14):
            for c in range(10):
                if c < 5:
                    self.nbbg["codes"][r][c] = 20
        cover, *_ = self.run_cells()
        cx = [self.grid.center(*self.grid.col_row(i))[0] for i in range(self.n)]
        for i in range(self.n):
            if cx[i] < 2.5:
                self.assertEqual(cover[i], lc.URBAN, i)
            if cx[i] > 6.0:
                self.assertEqual(cover[i], lc.GRASSLAND, i)

    def test_water_samples_do_not_count_and_a_water_only_hex_borrows(self):
        self.nbbg["codes"] = [[83] * 10 for _ in range(14)]  # all water in the lattice...
        self.nbbg["codes"][5][5] = 60  # ...except one wood sample
        cover, pct, _, stats = self.run_cells()
        self.assertGreaterEqual(stats["borrowed"] + stats["unsampled"], 1)
        i = self.grid.cell_at(*self.proj.rd(0 + 5.5 * 750, 10_000 - 5.5 * 750))
        self.assertEqual(cover[i], lc.WOODS)
        self.assertEqual(pct["woods"][i], 100)

    def test_open_dry_nature_is_dunes_with_a_duin_polygon_or_on_the_coast(self):
        self.nbbg["codes"] = [[61] * 10 for _ in range(14)]
        cover, *_ = self.run_cells()
        self.assertTrue(all(c == lc.HEATH for c in cover))  # inland and no Top10NL: drift sand and heath
        sea = self.grid.index(1, 1)  # a sea hex: its land neighbours are coastal
        owner, water = [0] * self.n, [0] * self.n
        owner[sea], water[sea] = -1, 1
        cover, *_ = self.run_cells(owner=owner, water=water)
        for i in range(self.n):
            if i != sea:
                self.assertEqual(cover[i], lc.DUNES if i in self.grid.neighbours(sea) else lc.HEATH, i)
        duin = {"id": "t", "type": "duin", "rings": [[(0, 10000), (20000, 10000), (20000, 0), (0, 0)]]}
        cover, *_ = self.run_cells(terrain=[duin])
        self.assertTrue(all(c == lc.DUNES for c in cover))
        heide = dict(duin, type="heide")
        cover, *_ = self.run_cells(owner=owner, water=water, terrain=[heide])
        self.assertTrue(all(c == lc.HEATH for i, c in enumerate(cover) if i != sea))  # heide wins even on the coast

    def test_a_droogmakerij_marks_the_hexes_it_covers_as_reclaimed(self):
        polder = {"id": "p", "name": "P", "period": "x", "year": 1900, "rings": [[(-5000, 15000), (3500, 15000), (3500, -5000), (-5000, -5000)]]}
        cover, pct, reclaimed, _ = self.run_cells(polders=[polder])
        cx = [self.grid.center(*self.grid.col_row(i))[0] for i in range(self.n)]
        for i in range(self.n):
            if cx[i] < 2.2:
                self.assertEqual(reclaimed[i], 1, i)
            if cx[i] > 5.0:
                self.assertEqual(reclaimed[i], 0, i)


def gp_blob(wkb, envelope=0):
    return b"GP" + bytes([0, (envelope << 1) | 1]) + struct.pack("<i", 28992) + b"\0" * {0: 0, 1: 32}[envelope] + wkb


def wkb_polygon(rings, order="<"):
    out = bytes([1 if order == "<" else 0]) + struct.pack(order + "II", 3, len(rings))
    for r in rings:
        out += struct.pack(order + "I", len(r)) + b"".join(struct.pack(order + "dd", x, y) for x, y in r)
    return out


class WkbTests(unittest.TestCase):
    def test_polygon_and_multipolygon(self):
        outer = [(0, 0), (10, 0), (10, 10), (0, 10), (0, 0)]
        hole = [(4, 4), (6, 4), (6, 6), (4, 6), (4, 4)]
        polys = nbbg.gpkg_polygons(gp_blob(wkb_polygon([outer, hole])))
        self.assertEqual(len(polys), 1)
        self.assertTrue(nbbg.point_in_polygon(polys[0], 1, 1))
        self.assertFalse(nbbg.point_in_polygon(polys[0], 5, 5))  # in the hole
        self.assertFalse(nbbg.point_in_polygon(polys[0], 11, 5))
        multi = bytes([1]) + struct.pack("<II", 6, 2) + wkb_polygon([outer]) + wkb_polygon([[(20, 0), (30, 0), (30, 10), (20, 0)]], ">")
        polys = nbbg.gpkg_polygons(gp_blob(multi, envelope=1))
        self.assertEqual(len(polys), 2)
        self.assertTrue(nbbg.point_in_polygon(polys[1], 28, 5))

    def test_not_a_geopackage_blob(self):
        with self.assertRaises(ValueError):
            nbbg.gpkg_polygons(b"XX" + b"\0" * 30)

    def test_fill_polygon_sets_the_cells_whose_centre_is_inside(self):
        codes = [[255] * 10 for _ in range(10)]  # 10 x 10 cells of 10 m from (0, 100) downwards
        outer = [(15, 95), (75, 95), (75, 35), (15, 35)]
        hole = [(35, 75), (55, 75), (55, 55), (35, 55)]
        n = nbbg.fill_polygon([outer, hole], 60, codes, 0, 100, 10)
        inside = {(r, c) for r in range(10) for c in range(10) if codes[r][c] == 60}
        # cell centres x = 5, 15, ... (column c) and y = 95, 85, ... (row r); an edge belongs to the cell on its right / below it
        want = {(r, c) for r in range(10) for c in range(10)
                if 15 <= 5 + 10 * c < 75 and 35 <= 95 - 10 * r < 95 and not (35 <= 5 + 10 * c < 55 and 55 <= 95 - 10 * r < 75)}
        self.assertEqual(inside, want)
        self.assertEqual(n, len(want))

    def test_fill_polygon_handles_concave_shapes_and_clips_to_the_lattice(self):
        codes = [[255] * 6 for _ in range(6)]
        u = [(-50, 200), (20, 200), (20, 20), (40, 20), (40, 200), (110, 200), (110, -50), (-50, -50)]  # a U that spills over the edge
        n = nbbg.fill_polygon([u], 53, codes, 0, 60, 10)
        self.assertEqual(n, 28)  # 36 cells minus the 2 columns x 4 rows of the notch (centres x 25 and 35, y above 20)
        self.assertEqual(sum(row.count(53) for row in codes), 28)
        self.assertEqual((codes[0][1], codes[0][2], codes[0][3], codes[0][4]), (53, 255, 255, 53))
        self.assertEqual(codes[5][2], 53)


class SourceTests(unittest.TestCase):
    def test_lattice_covers_the_map_frame(self):
        from pipeline.core.geo import frame_rd

        x0, y0, x1, y1 = frame_rd()
        self.assertEqual((nbbg.X0, nbbg.Y_TOP), (x0, y1))
        self.assertGreaterEqual(nbbg.X0 + nbbg.COLS * nbbg.STEP_M, x1)
        self.assertLessEqual(nbbg.Y_TOP - nbbg.ROWS * nbbg.STEP_M, y0)

    def test_probes_are_placed_on_open_dry_lattice_points_only(self):
        codes = [[53] * nbbg.COLS for _ in range(nbbg.ROWS)]
        codes[150][200] = nbbg.OPEN_DRY
        pts = top10nl_terrein.probe_points(codes)
        self.assertEqual(len(pts), 1)
        lon, lat = pts[0]
        self.assertTrue(3 < lon < 8 and 50 < lat < 54)
        self.assertIn("bbox=", top10nl_terrein._url(lon, lat))
        self.assertEqual(top10nl_terrein.Top10NLTerrein.fetch_needs, ("nbbg",))

    def test_terrein_keeps_only_dune_sand_heath(self):
        f = lambda t: {"properties": {"lokaal_id": "1", "typelandgebruik": t}, "geometry": {"type": "Polygon", "coordinates": []}}  # noqa: E731
        self.assertIsNotNone(top10nl_terrein._slim(f("duin")))
        self.assertIsNone(top10nl_terrein._slim(f("grasland")))

    def test_new_sources_are_registered_with_open_licences(self):
        from pipeline.sources import BY_ID

        for sid in ("nbbg", "top10nl_terrein", "rce_droogmakerijen"):
            self.assertIn(sid, BY_ID)
            self.assertTrue(BY_ID[sid].info.license and BY_ID[sid].info.used_for)
        self.assertEqual(BY_ID["nbbg"].info.license, "CC BY 4.0")
        self.assertTrue(rce_droogmakerijen.WFS.startswith("https://services.rce.geovoorziening.nl/"))


if __name__ == "__main__":
    unittest.main()
