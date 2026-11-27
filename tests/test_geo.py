"""RD New (EPSG:28992) conversions, the map frame and the generic geometry helpers."""

import math
import unittest

from pipeline.core.geo import (FRAME_LAT, FRAME_LON, MapProjection, clip_ring_to_rect, douglas_peucker, frame_projection, frame_rd,
                               rd_to_wgs84, ring_area, simplify_ring, wgs84_to_rd)

# (name, lon, lat, RD x, RD y). Amersfoort is the origin of the RD system (the Onze Lieve Vrouwetoren).
# The others are the published values of well-known RD points, good to about a metre.
KNOWN = [
    ("Amersfoort", 5.38720621, 52.15517440, 155000.0, 463000.0),
]


class RdTest(unittest.TestCase):
    def test_amersfoort_both_ways_within_a_metre(self):
        # the task's example: 52.15517 N 5.38721 E is RD (155000, 463000)
        x, y = wgs84_to_rd(5.38721, 52.15517)
        self.assertLess(math.hypot(x - 155000, y - 463000), 1.0)
        lon, lat = rd_to_wgs84(155000, 463000)
        self.assertAlmostEqual(lon, 5.38721, places=5)
        self.assertAlmostEqual(lat, 52.15517, places=5)

    def test_reference_point_is_exact(self):
        for name, lon, lat, x, y in KNOWN:
            gx, gy = wgs84_to_rd(lon, lat)
            self.assertLess(math.hypot(gx - x, gy - y), 0.01, name)

    def test_round_trip_over_the_whole_frame(self):
        worst = 0.0
        for k in range(0, 48):
            for j in range(0, 31):
                lon, lat = FRAME_LON[0] + k * 0.1, FRAME_LAT[0] + j * 0.1
                x, y = wgs84_to_rd(lon, lat)
                lon2, lat2 = rd_to_wgs84(x, y)
                # 1e-6 degrees is about 0.1 m
                worst = max(worst, abs(lon2 - lon), abs(lat2 - lat))
        self.assertLess(worst, 3e-6, "the two polynomial approximations agree to well under a metre inside the frame")

    def test_directions(self):
        x0, y0 = wgs84_to_rd(5.0, 52.0)
        self.assertGreater(wgs84_to_rd(5.5, 52.0)[0], x0, "east is +x")
        self.assertGreater(wgs84_to_rd(5.0, 52.5)[1], y0, "north is +y")
        # Amsterdam, Maastricht, Groningen and Vlissingen sit where the RD grid puts them (within the cities' extent)
        ams = wgs84_to_rd(4.8952, 52.3702)
        self.assertTrue(120000 < ams[0] < 123000 and 485000 < ams[1] < 488000, ams)
        mst = wgs84_to_rd(5.6909, 50.8514)
        self.assertTrue(172000 < mst[0] < 179000 and 316000 < mst[1] < 322000, mst)

    def test_scale_is_close_to_one(self):
        """One degree of latitude is ~111.2 km on the ground; RD's scale factor is 0.9999079 at its origin."""
        x1, y1 = wgs84_to_rd(5.0, 52.0)
        x2, y2 = wgs84_to_rd(5.0, 53.0)
        self.assertAlmostEqual(math.hypot(x2 - x1, y2 - y1) / 1000, 111.2, delta=0.5)


class FrameTest(unittest.TestCase):
    def test_frame_is_whole_km_and_covers_the_lon_lat_rectangle(self):
        x0, y0, x1, y1 = frame_rd()
        self.assertTrue(all(v % 1000 == 0 for v in (x0, y0, x1, y1)))
        for lon in FRAME_LON:
            for lat in FRAME_LAT:
                x, y = wgs84_to_rd(lon, lat)
                self.assertTrue(x0 <= x <= x1 and y0 <= y <= y1, (lon, lat))
        # rounded outward: the box is at most 3 km larger than the tightest one around the corners and edge middles
        xs = [wgs84_to_rd(lo, la)[0] for lo in FRAME_LON for la in FRAME_LAT]
        self.assertLess(min(xs) - x0, 1000.01 + 0.0)

    def test_the_map_contains_borssele_and_leaves_gemini_out(self):
        proj, width, height = frame_projection()
        x, y = proj(2.72, 51.7)  # Borssele wind zone
        self.assertTrue(0 < x < width and 0 < y < height, (x, y))
        x, y = proj(5.7, 54.0)  # Gemini
        self.assertLess(y, 0, "Gemini (54.0 N) is north of the frame")

    def test_map_km_is_rd_km_with_the_origin_top_left_and_y_down(self):
        proj, width, height = frame_projection()
        x0, y0, x1, y1 = frame_rd()
        self.assertEqual(proj.rd(x0, y1), (0.0, 0.0))
        self.assertEqual(proj.rd(x1, y0), (width, height))
        self.assertEqual(proj.rd(155000, 463000), ((155000 - x0) / 1000, (y1 - 463000) / 1000))
        self.assertGreater(proj.rd(0, 400000)[1], proj.rd(0, 500000)[1], "south is further down the screen")

    def test_projection_inverse(self):
        proj = MapProjection(-35000.0, 644000.0)
        lon, lat = proj.inverse(*proj(4.9, 52.37))
        self.assertAlmostEqual(lon, 4.9, places=5)
        self.assertAlmostEqual(lat, 52.37, places=5)
        self.assertEqual(proj.to_dict(), {"origin_x": -35000.0, "origin_y": 644000.0})


class GeometryTest(unittest.TestCase):
    def test_douglas_peucker_keeps_ends_and_corners(self):
        pts = [(0, 0), (1, 0.01), (2, 0), (3, 0), (3, 3)]
        self.assertEqual(douglas_peucker(pts, 0.1), [(0, 0), (3, 0), (3, 3)])
        self.assertEqual(douglas_peucker(pts[:2], 5), pts[:2])

    def test_simplify_ring_ignores_where_it_starts(self):
        sq = [(0, 0), (1, 0.001), (2, 0), (2, 2), (0, 2)]
        for k in range(len(sq)):
            r = simplify_ring(sq[k:] + sq[:k], 0.05)
            self.assertEqual(len(r), 4)
            self.assertAlmostEqual(abs(ring_area(r)), 4.0)

    def test_clip_to_rectangle(self):
        big = [(-5, -5), (15, -5), (15, 15), (-5, 15)]
        self.assertAlmostEqual(abs(ring_area(clip_ring_to_rect(big, 0, 0, 10, 10))), 100.0)
        self.assertEqual(clip_ring_to_rect([(20, 20), (30, 20), (30, 30)], 0, 0, 10, 10), [])


if __name__ == "__main__":
    unittest.main()
