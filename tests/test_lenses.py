"""lenses.json and counties.json: spreading, percentile domains, gemeente values, quake counting and the builder check."""

import copy
import json
import tempfile
import unittest
from pathlib import Path

from pipeline.build import lenses as L
from pipeline.core.geo import MapProjection
from pipeline.sources import BY_ID, knmi_aardbevingen

from test_check import dataset


class NumbersTest(unittest.TestCase):
    def test_nice_rounds_outward_to_two_significant_digits(self):
        self.assertEqual(L.nice(1234, True), 1300)
        self.assertEqual(L.nice(1234, False), 1200)
        self.assertEqual(L.nice(0.0471, False), 0.047)
        self.assertEqual(L.nice(0.0471, True), 0.048)
        self.assertEqual(L.nice(-4.2, False), -4.2)
        self.assertEqual(L.nice(0, True), 0)

    def test_percentile_domain_uses_the_2nd_to_98th_percentile_and_skips_nulls(self):
        vals = list(range(101)) + [None] * 50  # 0..100
        self.assertEqual(L.percentile_domain(vals), [2, 98])
        self.assertEqual(L.percentile_domain([None, None]), None)
        self.assertEqual(L.percentile_domain([]), None)

    def test_an_outlier_does_not_stretch_the_domain(self):
        vals = [10.0] * 49 + [12.0] * 49 + [1.0, 5000.0]
        lo, hi = L.percentile_domain(vals)
        self.assertEqual((lo, hi), (10, 12))

    def test_log_domain_takes_positive_values_only(self):
        self.assertEqual(L.percentile_domain([0, 0, 0, 5, 50, 500], log=True)[0], 5)
        self.assertEqual(L.percentile_domain([0, 0], log=True), None)

    def test_a_constant_lens_still_has_a_domain_with_lo_below_hi(self):
        lo, hi = L.percentile_domain([7, 7, 7])
        self.assertLess(lo, hi)

    def test_diverging_domain_spans_zero_and_the_stops_follow_it(self):
        vals = [-5] * 10 + [0] * 40 + list(range(1, 51)) + [None] * 7
        domain, stops = L.diverging_domain(vals)
        self.assertLess(domain[0], 0)
        self.assertGreater(domain[1], 0)
        self.assertEqual(len(stops), 6)
        self.assertEqual(stops, sorted(stops))
        self.assertEqual((stops[0], stops[2], stops[-1]), (domain[0], 0, domain[1]))

    def test_diverging_domain_is_forced_across_zero_when_all_values_are_positive(self):
        domain, stops = L.diverging_domain([3, 4, 5, 6])
        self.assertEqual(domain[0], -1)
        self.assertEqual(stops[2], 0)
        self.assertIsNone(L.diverging_domain([None]))

    def test_share_and_percent_never_turn_missing_into_zero(self):
        self.assertIsNone(L.share(None, 100))
        self.assertIsNone(L.share(5, None))
        self.assertIsNone(L.share(5, 0))
        self.assertEqual(L.share(0, 100), 0)  # a published zero is a zero
        self.assertEqual(L.share(1, 3), 0.3333)
        self.assertIsNone(L.percent_to_fraction(None))
        self.assertEqual(L.percent_to_fraction(7.25), 0.0725)


class SpreadTest(unittest.TestCase):
    def test_every_land_hex_gets_its_gemeentes_value(self):
        county = [0, 0, 1, 1, 2, -1, 0]
        owner = [5, 5, 6, 6, 6, -1, -2]
        out = L.spread([10, 20, 30], county, owner)
        self.assertEqual(out, [10, 10, 20, 20, 30, None, None])  # water (owner -1) and foreign land (-2) stay null

    def test_a_gemeente_without_a_value_stays_null_not_zero(self):
        out = L.spread([None, 4], [0, 1, 0], [1, 1, 1])
        self.assertEqual(out, [None, 4, None])

    def test_a_cell_without_a_gemeente_is_null(self):
        self.assertEqual(L.spread([1], [-1, 0], [3, 3]), [None, 1])

    def test_count_events_counts_land_cells_and_reports_the_rest(self):
        owner = [3, 3, -1, -2, 3]
        where = {(1.0, 1.0): 0, (1.1, 1.1): 0, (2.0, 2.0): 1, (3.0, 3.0): 2, (4.0, 4.0): 3, (5.0, 5.0): -1}
        counts, rep = L.count_events(list(where), lambda lon, lat: where[(lon, lat)], owner)
        self.assertEqual(counts, [2, 1, None, None, 0])  # a land hex with no quakes is a real 0; water and foreign are null
        self.assertEqual(rep, {"land": 3, "water": 1, "foreign": 1, "outside": 1})


class GemeenteRowTest(unittest.TestCase):
    def ctx(self):
        k26 = {"population": 1000, "density": 123.456, "born_abroad_europe": 50, "born_abroad_outside_europe": 100, "age_65_79": 150,
               "age_80_plus": 50, "woz_k": 400}
        return {"kern": {"GM1": {"2026": k26, "2025": {"owner_occupied_pct": 55, "gp_km": 1.234}}},
                "income": {"GM1": 35000}, "poverty": {"GM1": 4.5}, "edu": {"GM1": {"low": 100, "mid": 100, "high": 200}},
                "health": {"GM1": 76.4}, "solar": {"GM1": 3500}}

    def test_every_lens_value_is_computed_from_the_published_figures(self):
        r = L.gemeente_row("GM1", self.ctx())
        self.assertEqual(r["density"], 123.5)
        self.assertEqual(r["aged65"], 0.2)
        self.assertEqual(r["born_abroad"], 0.15)
        self.assertEqual(r["income"], 35000)
        self.assertEqual(r["home_value"], 400000)
        self.assertEqual(r["low_income"], 0.045)
        self.assertEqual(r["homeowners"], 0.55)
        self.assertEqual(r["degrees"], 0.5)
        self.assertEqual(r["wellbeing"], 0.764)
        self.assertEqual(r["gp_distance"], 1.2)
        self.assertEqual(r["solar"], 3.5)
        self.assertEqual(list(r), L.GEMEENTE_IDS)

    def test_unknown_gemeente_and_unpublished_values_are_null(self):
        r = L.gemeente_row("GM404", self.ctx())
        self.assertTrue(all(v is None for v in r.values()))
        c = self.ctx()
        c["kern"]["GM1"]["2026"]["born_abroad_outside_europe"] = None
        c["income"]["GM1"] = None
        c["health"].pop("GM1")
        r = L.gemeente_row("GM1", c)
        self.assertIsNone(r["born_abroad"])
        self.assertIsNone(r["income"])
        self.assertIsNone(r["wellbeing"])
        self.assertEqual(r["aged65"], 0.2)


def synthetic():
    """The 20x20 test world with a value for the 12 land gemeenten (cells 0-11), plus the ctx and three quakes."""
    world = copy.deepcopy(dataset()[0]["world.json"])
    world["pct"]["woods"] = [50 if i < 6 else 0 for i in range(400)]
    world["pct"]["grassland"] = [50 if i < 6 else 100 if i < 12 else 0 for i in range(400)]
    kern, names = {}, {}
    for k, c in enumerate(world["counties"]):
        names[c["code"]] = c["name"]
        if k < 12:
            kern[c["code"]] = {"2026": {"population": 1000 + k, "density": 100.0 + k, "born_abroad_europe": 10, "born_abroad_outside_europe": 10 + k,
                                        "age_65_79": 100, "age_80_plus": 50, "woz_k": 300 + k},
                               "2025": {"owner_occupied_pct": 50 + k, "gp_km": 1.0 + k / 10}}
    codes = [c["code"] for c in world["counties"][:12]]
    ctx = {"kern": kern, "names": names,
           "income": {c: 30000 + 100 * k for k, c in enumerate(codes)}, "poverty": {c: 5.0 + k / 10 for k, c in enumerate(codes)},
           "edu": {c: {"low": 100, "mid": 100, "high": 100 + k} for k, c in enumerate(codes)},
           "health": {c: 70.0 + k for k, c in enumerate(codes)}, "solar": {c: 2000 + k for k, c in enumerate(codes)},
           "province_of": {c["code"]: world["states"][k % 12]["code"] for k, c in enumerate(world["counties"])}}
    return world, ctx


class AssembleTest(unittest.TestCase):
    def build(self):
        world, ctx = synthetic()
        # two quakes at the centre of cell 0 (map km 0, 0) and one far outside the grid
        proj = MapProjection(world["projection"]["origin_x"], world["projection"]["origin_y"])
        lon, lat = proj.inverse(0.0, 0.0)
        events = [[lon, lat], [lon, lat], [30.0, 40.0]]
        lenses, counties, report = L.assemble(world, ctx, events, {"solar_status": "second provisional figures"})
        return world, lenses, counties, report

    def test_all_lenses_in_contract_order_with_one_value_per_cell(self):
        world, lenses, counties, _ = self.build()
        self.assertEqual([x["id"] for x in lenses["lenses"]], L.LENS_IDS)
        self.assertTrue(all(len(x["values"]) == 400 for x in lenses["lenses"]))
        self.assertEqual([g["id"] for g in lenses["groups"]], ["people", "prosperity", "knowledge", "life", "hazards", "land"])
        for x in lenses["lenses"]:
            self.assertIn(x["group"], {g["id"] for g in lenses["groups"]})
            self.assertTrue(x["source"] and x["description"] and x["ramp"])

    def test_values_exist_only_on_dutch_land(self):
        world, lenses, _, _ = self.build()
        for x in lenses["lenses"]:
            for i, v in enumerate(x["values"]):
                if world["owner"][i] < 0:
                    self.assertIsNone(v, (x["id"], i))

    def test_land_lenses_come_from_the_hex_shares_as_fractions(self):
        world, lenses, _, _ = self.build()
        by = {x["id"]: x for x in lenses["lenses"]}
        self.assertEqual(by["woods"]["values"][0], 0.5)
        self.assertEqual(by["farmland"]["values"][0], 0.5)
        self.assertEqual(by["farmland"]["values"][8], 1.0)
        self.assertEqual(by["height"]["values"][1], world["elev"][1])  # -1 m: below NAP
        self.assertLess(by["height"]["values"][1], 0)
        self.assertEqual(by["height"]["scale"], "diverging")
        self.assertEqual(by["height"]["center"], 0)

    def test_the_counties_table_matches_the_lenses(self):
        world, lenses, counties, _ = self.build()
        cols = counties["columns"]
        self.assertEqual(cols[:5], ["code", "name", "province", "population", "cells"])
        self.assertEqual(cols[5:], L.GEMEENTE_IDS)
        self.assertEqual(len(counties["rows"]), 342)
        self.assertEqual([f["key"] for f in counties["fields"]], cols)
        row0 = counties["rows"][0]
        self.assertEqual(row0[:5], ["GM0001", "Gemeente 0", 0, 1000, 1])
        self.assertEqual(counties["rows"][12][3:], [None, 0] + [None] * (len(cols) - 5))  # no data: null, but its hex count (0) is real
        by = {x["id"]: x for x in lenses["lenses"]}
        for lid in L.GEMEENTE_IDS:
            j = cols.index(lid)
            for i in range(12):
                self.assertEqual(by[lid]["values"][i], counties["rows"][i][j])

    def test_quakes_are_counted_and_domain_is_a_percentile(self):
        _, lenses, _, report = self.build()
        by = {x["id"]: x for x in lenses["lenses"]}
        self.assertEqual(by["earthquakes"]["values"][0], 2)
        self.assertEqual(report["quakes"].get("outside"), 1)
        lo, hi = by["density"]["domain"]
        self.assertLess(lo, hi)
        self.assertTrue(by["density"]["description"].endswith("end colours."))
        self.assertNotIn("2nd-98th", by["height"]["description"])  # height has its own fixed, diverging domain

    def test_the_check_passes_on_the_synthetic_build(self):
        world, lenses, counties, _ = self.build()
        with tempfile.TemporaryDirectory() as tmp:
            for name, doc in (("world.json", world), ("lenses.json", lenses), ("counties.json", counties)):
                (Path(tmp) / name).write_text(json.dumps(doc))
            out = L.check(Path(tmp))
        self.assertEqual([m for lv, m in out if lv == "FAIL"], [])
        self.assertTrue(any(lv == "PASS" and "all 16 lenses present" in m for lv, m in out))

    def test_the_check_catches_a_short_lens_a_stray_value_and_a_missing_lens(self):
        world, lenses, counties, _ = self.build()
        bad = copy.deepcopy(lenses)
        by = {x["id"]: x for x in bad["lenses"]}
        by["income"]["values"].pop()
        by["woods"]["values"][30] = 0.5  # a water cell
        bad["lenses"] = [x for x in bad["lenses"] if x["id"] != "solar"]
        with tempfile.TemporaryDirectory() as tmp:
            for name, doc in (("world.json", world), ("lenses.json", bad), ("counties.json", counties)):
                (Path(tmp) / name).write_text(json.dumps(doc))
            fails = [m for lv, m in L.check(Path(tmp)) if lv == "FAIL"]
        self.assertTrue(any("income" in m and "values" in m for m in fails))
        self.assertTrue(any("woods" in m and "water" in m for m in fails))
        self.assertTrue(any("missing" in m and "solar" in m for m in fails))

    def test_missing_or_placeholder_files_are_notes(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(L.check(Path(tmp))[0][0], "NOTE")
            (Path(tmp) / "lenses.json").write_text(json.dumps({"vintage": None, "groups": [], "lenses": []}))
            self.assertEqual(L.check(Path(tmp))[0][0], "NOTE")


class SourcesTest(unittest.TestCase):
    def test_new_sources_are_registered_with_open_licences(self):
        for sid in ("cbs_zonnestroom", "rivm_gezondheid", "knmi_aardbevingen"):
            self.assertEqual(BY_ID[sid].info.license, "CC BY 4.0")
        self.assertIn("dataderden.cbs.nl", BY_ID["rivm_gezondheid"].info.description)

    def test_knmi_text_is_parsed_and_induced_events_are_told_apart(self):
        text = ("#EventID|Time|Latitude|Longitude|Depth/km|Author|Catalog|Contributor|ContributorID|MagType|Magnitude|MagAuthor|EventLocationName|EventType\n"
                "a|2012-08-16T20:30:33.0|53.33|6.67|3.0|||KNMI|a|ML|3.6||Huizinge|induced or triggered event\n"
                "b|1986-01-06T05:42:15.4|50.88|5.93|2.3|||KNMI|b|MLnq|2.4||Voerendaal|earthquake\n"
                "c|1990-01-01T00:00:00|53.1|6.5|1.0|||KNMI|c|ML||x|induced or triggered event\n")
        events = knmi_aardbevingen.parse_events(text)
        self.assertEqual(len(events), 2)  # a row without a magnitude is skipped
        self.assertEqual([e["kind"] for e in events], [knmi_aardbevingen.INDUCED, "earthquake"])
        self.assertEqual(events[0]["mag"], 3.6)


if __name__ == "__main__":
    unittest.main()
