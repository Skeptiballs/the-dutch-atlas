"""The Dutch sources' pure parts (no network): the land outline, water kinds, tile and probe layouts, river strings."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from pipeline.build import waterways
from pipeline.core import fetch
from pipeline.sources import BY_ID, SOURCES, ahn, cbs_gebieden, emodnet_bathymetry, top10nl_water


class RegistryTest(unittest.TestCase):
    def test_the_dutch_sources_are_registered_with_provenance_info(self):
        for sid in ("cbs_gebieden", "top10nl_water", "nwb_vaarwegen", "ahn", "emodnet_bathymetry", "natural_earth", "cbs_kerncijfers",
                    "cbs_banen", "cbs_bbp_regio", "cbs_inkomen", "cbs_opleiding", "cbs_indeling", "top10nl_plaatsen", "cbs_zonnestroom", "rivm_gezondheid", "knmi_aardbevingen",
                    *PHASE4):
            info = BY_ID[sid].info
            for field in ("title", "publisher", "homepage", "license", "description"):
                self.assertTrue(getattr(info, field), f"{sid}.{field}")
            self.assertTrue(info.used_for, sid)
        self.assertEqual(len(SOURCES), 36, "the Dutch sources: 9 for the geography, 7 for the cities, provinces and nation, 3 for the lenses, 15 for phase 4, 2 for phase 5")
        for sid in ("rws_windparken", "tno_gasvelden", "tno_zout", "wikidata_centrales", "wikidata_locaties", "prorail_spoor", "zh_instappers", "rvo_nationale_parken", "duo_wo"):
            self.assertIn("CC0", BY_ID[sid].info.license, sid)
        for sid in ("cbs_zeevaart", "cbs_luchtvaart", "rce_werelderfgoed", "top10nl_havens_luchthavens"):
            self.assertEqual(BY_ID[sid].info.license, "CC BY 4.0", sid)
        for sid in ("cbs_kerncijfers", "cbs_banen", "cbs_bbp_regio", "cbs_inkomen", "cbs_opleiding", "cbs_indeling", "top10nl_plaatsen"):
            self.assertEqual(BY_ID[sid].info.license, "CC BY 4.0", sid)
        self.assertEqual(BY_ID["ahn"].info.license, "CC0 1.0")
        self.assertEqual(BY_ID["cbs_gebieden"].info.license, "CC BY 4.0")


PHASE4 = ("rws_windparken", "rivm_windturbines", "tno_gasvelden", "tno_zout", "rce_molens", "rce_werelderfgoed", "rvo_nationale_parken", "wikidata_centrales",
          "wikidata_locaties", "duo_wo", "cbs_zeevaart", "cbs_luchtvaart", "prorail_spoor", "zh_instappers", "top10nl_havens_luchthavens")


class OutlineTest(unittest.TestCase):
    def test_shared_edges_cancel(self):
        a = [(0, 0), (10, 0), (10, 10), (0, 10)]
        b = [(10, 0), (20, 0), (20, 10), (10, 10)]
        out = cbs_gebieden.union_outline([[a], [b]])
        self.assertEqual(len(out), 1)
        self.assertEqual(set(out[0]), {(0, 0), (10, 0), (20, 0), (20, 10), (10, 10), (0, 10)})

    def test_a_hole_stays_as_its_own_ring(self):
        outer = [(0, 0), (30, 0), (30, 30), (0, 30)]
        tile_a = [(0, 0), (10, 0), (10, 30), (0, 30)]
        tile_b = [(10, 0), (30, 0), (30, 30), (10, 30)]
        island = [(15, 15), (20, 15), (20, 20), (15, 20)]
        out = cbs_gebieden.union_outline([[tile_a], [tile_b, island]])
        self.assertEqual(sorted(len(r) for r in out), [4, 6])  # the island, and the outer boundary (with the two tile seams' ends)
        self.assertEqual(sum(1 for r in out if outer[0] in r), 1)

    def test_province_abbreviations_cover_all_twelve(self):
        self.assertEqual(len(set(cbs_gebieden.PROVINCE_ABBR.values())), 12)
        self.assertEqual(sorted(cbs_gebieden.PROVINCE_ABBR), [f"PV{k}" for k in range(20, 32)])


class WaterKindTest(unittest.TestCase):
    def test_kinds(self):
        c = top10nl_water.classify
        self.assertEqual(c("Noordzee", "zee"), "sea")
        self.assertEqual(c("Noordzee", "droogvallend"), "sea")
        self.assertEqual(c("Waddenzee", "zee"), "estuary")
        self.assertEqual(c("Waddenzee", "droogvallend (LAT)"), "estuary")
        self.assertEqual(c("Westerschelde", "zee"), "estuary")
        self.assertEqual(c("Oosterschelde", "droogvallend"), "estuary")
        self.assertEqual(c("Haringvliet", "waterloop"), "estuary")
        self.assertEqual(c("Hollandsch Diep", "waterloop"), "estuary")
        self.assertEqual(c("IJsselmeer", "meer, plas"), "lake")
        self.assertEqual(c("Grevelingenmeer", "meer, plas"), "lake")
        self.assertEqual(c("Oude Maas", "waterloop"), "lake")
        self.assertEqual(c(None, "zee"), "sea")

    def test_probe_lattice_covers_the_delta_wadden_sea_and_the_ijsselmeer(self):
        pts = top10nl_water.probe_points()
        self.assertEqual(len(pts), len(set(pts)))
        self.assertTrue(1000 < len(pts) < 3000)

        def near(lon, lat, d=0.07):
            return any(abs(p[0] - lon) < d and abs(p[1] - lat) < d for p in pts)

        for name, lon, lat in [("Oosterschelde", 3.9, 51.6), ("Haringvliet", 4.1, 51.83), ("IJsselmeer", 5.4, 52.8), ("Markermeer", 5.2, 52.55),
                               ("Waddenzee", 5.3, 53.2), ("Dollard", 7.15, 53.3), ("Lauwersmeer", 6.2, 53.37), ("Maasplassen", 5.85, 51.15)]:
            self.assertTrue(near(lon, lat), name)

    def test_slim_keeps_big_waters_and_drops_ditches(self):
        def feat(name, typ, w):
            ring = [[0, 0], [w, 0], [w, w], [0, w], [0, 0]]
            return {"type": "Feature", "properties": {"lokaal_id": "1", "naamnl": name, "typewater": typ, "getijdeinvloed": "nee", "x": 1},
                    "geometry": {"type": "Polygon", "coordinates": [ring]}}

        self.assertIsNotNone(top10nl_water._slim(feat("IJmeer", "meer, plas", 3000)))
        self.assertEqual(top10nl_water._slim(feat("IJmeer", "meer, plas", 3000))["properties"].keys(), {"lokaal_id", "naamnl", "typewater", "getijdeinvloed"})
        self.assertIsNone(top10nl_water._slim(feat("Sloot", "waterloop", 3000)), "a ditch is not a large water")
        self.assertIsNone(top10nl_water._slim(feat("Vijver", "meer, plas", 300)), "too small")
        self.assertIsNotNone(top10nl_water._slim(feat("Haringvliet", "waterloop", 3000)))


class TileLayoutTest(unittest.TestCase):
    def test_ahn_tiles_cover_the_coverage_extent(self):
        # DescribeCoverage: x 10,000-280,000, y 306,250-618,750
        self.assertLessEqual(ahn.X0, 10_000)
        self.assertGreaterEqual(ahn.X0 + ahn.NX * ahn.TILE_M, 280_000)
        self.assertGreaterEqual(ahn.Y_TOP, 618_750)
        self.assertLessEqual(ahn.Y_TOP - ahn.NY * ahn.TILE_M, 306_250)
        self.assertEqual(ahn.TILE_M % ahn.CELL_M, 0)
        url = ahn._url(0, 0)
        self.assertIn("COVERAGEID=dtm_05m", url)
        self.assertIn("FORMAT=image/tiff", url)
        self.assertIn(f"SCALESIZE=x({ahn.PX}),y({ahn.PX})", url)
        self.assertEqual(len({ahn._name(i, j) for i in range(ahn.NX) for j in range(ahn.NY)}), ahn.NX * ahn.NY)

    def test_emodnet_blocks_cover_the_frame(self):
        lons = [b[0] for b in emodnet_bathymetry.BLOCKS] + [b[0] for b in emodnet_bathymetry.BLOCKS]
        self.assertLessEqual(min(l[0] for l in lons), 2.7)
        self.assertGreaterEqual(max(l[1] for l in lons), 7.4)
        lats = [b[1] for b in emodnet_bathymetry.BLOCKS]
        self.assertLessEqual(min(l[0] for l in lats), 50.7)
        self.assertGreaterEqual(max(l[1] for l in lats), 53.75)


class DownloadFeaturesTest(unittest.TestCase):
    def test_merges_queries_dedupes_filters_and_records_provenance(self):
        docs = {
            "u1": {"features": [{"id": "a", "properties": {"k": 1}}, {"id": "b", "properties": {"k": 2}}], "links": []},
            "u2": {"features": [{"id": "c", "properties": {"k": 2}}, {"id": "d", "properties": {"k": 3}}], "links": []},
        }
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(fetch, "RAW", Path(tmp)), mock.patch.object(fetch, "_get_json", side_effect=lambda u, t, h=None: docs[u]), \
                mock.patch("builtins.print"):
            keep = lambda f: None if f["properties"]["k"] == 3 else f  # noqa: E731
            for workers in (1, 4):
                p = fetch.download_features("demo", ["u1", "u2"], f"merged{workers}.json", keep=keep, key="k", workers=workers)
                got = json.loads(p.read_text())["features"]
                self.assertEqual([f["properties"]["k"] for f in got], [1, 2], "k=2 appears once, k=3 is dropped")
            m = fetch.read_manifest("demo")["merged1.json"]
            self.assertEqual(m["url"], "u1")
            self.assertEqual(m["requests"], 2)
            self.assertEqual(m["bytes"], len(p.read_bytes()))
            # cached: no second round of requests
            with mock.patch.object(fetch, "_get_json", side_effect=AssertionError("cached")):
                fetch.download_features("demo", ["u1", "u2"], "merged1.json")

    def test_follows_next_links(self):
        pages = {"p1": {"features": [{"id": 1}], "links": [{"rel": "next", "href": "p2"}]}, "p2": {"features": [{"id": 2}], "links": []}}
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(fetch, "RAW", Path(tmp)), mock.patch.object(fetch, "_get_json", side_effect=lambda u, t, h=None: pages[u]), \
                mock.patch("builtins.print"):
            p = fetch.download_features("demo", ["p1"], "paged.json", follow_next=True)
            self.assertEqual([f["id"] for f in json.loads(p.read_text())["features"]], [1, 2])


def stretch(i, name, route, *pts):
    return {"id": i, "name": name, "route": route, "lines": [[tuple(p) for p in pts]]}


class WaterwaysTest(unittest.TestCase):
    """Strings stretches into upstream-to-downstream lines whose branch points are exact shared vertices."""

    def setUp(self):
        # a river A running west-east along y = 0 (RD metres) and a branch B leaving it at x = 1500, between A's vertices
        self.stretches = [
            stretch(1, "A", "A", (0, 0), (1000, 0)),
            stretch(2, "A", "A", (1000, 0), (2000, 0)),
            stretch(3, "A", "A", (2000, 0), (3000, 0)),
            stretch(4, "B", "B", (1500, 10), (1500, 1010), (1500, 2010)),
        ]
        self.spec = [
            ("A", "river", 1.4, 1, dict(names={"A"}), (0, 0), (3000, 0)),
            ("B", "river", 0.6, 2, dict(names={"B"}), (1500, 10), (1500, 2010)),
        ]
        self.joins = [("B", "start", "A", 50)]
        # the spec takes lon/lat; the test passes RD directly by patching the converter
        self.patch = mock.patch.object(waterways, "_rd", side_effect=lambda p: (round(p[0]), round(p[1])))
        self.patch.start()
        self.addCleanup(self.patch.stop)
        self.project = lambda x, y: (x / 1000.0, (5000 - y) / 1000.0)

    def run_rivers(self, **kw):
        return waterways.rivers(self.stretches, self.project, kw.get("spec", self.spec), kw.get("joins", self.joins))

    def test_chains_in_the_given_direction(self):
        out, problems = self.run_rivers()
        self.assertEqual(problems, [])
        a = next(r for r in out if r["name"] == "A")
        self.assertEqual(a["pts"][0:2], [0.0, 5.0])
        self.assertEqual(a["pts"][-2:], [3.0, 5.0])
        self.assertEqual((a["kind"], a["w"], a["prio"]), ("river", 1.4, 1))
        # reversed spec runs the other way
        rev = [("A", "river", 1.4, 1, dict(names={"A"}), (3000, 0), (0, 0))]
        out, _ = self.run_rivers(spec=rev, joins=[])
        self.assertEqual(out[0]["pts"][0:2], [3.0, 5.0])

    def test_the_branch_starts_on_an_exact_vertex_of_its_parent(self):
        out, problems = self.run_rivers()
        self.assertEqual(problems, [])
        a = next(r for r in out if r["name"] == "A")
        b = next(r for r in out if r["name"] == "B")
        verts = set(zip(a["pts"][::2], a["pts"][1::2]))
        self.assertIn((b["pts"][0], b["pts"][1]), verts, "the join vertex was inserted into A and kept by the simplification")
        self.assertEqual((b["pts"][0], b["pts"][1]), (1.5, 5.0))

    def test_a_join_too_far_away_is_reported_not_forced(self):
        out, problems = self.run_rivers(joins=[("B", "start", "A", 5)])
        self.assertEqual(len(problems), 1)
        self.assertIn("B.start", problems[0])

    def test_simplification_drops_straight_vertices_but_keeps_pins(self):
        pts = [(0, 0), (500, 3), (1000, 0), (1500, 0), (2000, 2000)]
        out = waterways.simplify_keep(pts, 120.0, {(1000, 0)})
        self.assertEqual(out, [(0, 0), (1000, 0), (1500, 0), (2000, 2000)])

    def test_the_real_spec_is_consistent(self):
        names = [s[0] for s in waterways.SPEC]
        self.assertEqual(len(names), len(set(names)))
        for child, end, parent, tol in waterways.JOINS:
            self.assertIn(child, names)
            self.assertIn(parent, names)
            self.assertIn(end, ("start", "end"))
        for s in waterways.SPEC:
            self.assertIn(s[1], ("river", "canal", "estuary"))
            self.assertIn(s[3], (1, 2))


if __name__ == "__main__":
    unittest.main()
