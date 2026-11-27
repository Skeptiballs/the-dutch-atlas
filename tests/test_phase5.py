"""Phase 5 data: the citizens rows (largest remainder, suppressed groups, specialists, the standout rule) and the districts (location
quotients, thresholds, one owner of the transport jobs, lower bounds, badges)."""

import json
import tempfile
import unittest
from pathlib import Path

from pipeline.build import citizens as C
from pipeline.build import districts as D

NAT_JOBS = {"total": 1000000, "A": 10000, "B-E": 90000, "B-F": 130000, "G-I": 250000, "H": 40000, "J": 30000, "K": 25000, "L": 8000,
            "M": 70000, "M-N": 160000, "N": 90000, "O": 60000, "P": 60000, "Q": 170000, "R": 17000, "S": 14000}


class LargestRemainderTest(unittest.TestCase):
    def test_adds_up_exactly_and_is_proportional(self):
        self.assertEqual(C.largest_remainder({"a": 50, "b": 30, "c": 20}, 10), {"a": 5, "b": 3, "c": 2})
        out = C.largest_remainder({"a": 1, "b": 1, "c": 1}, 10)
        self.assertEqual(sum(out.values()), 10)
        self.assertEqual(C.largest_remainder({"a": 0, "b": 0}, 10), {"a": 0, "b": 0})


class RowTest(unittest.TestCase):
    def test_work_groups_sum_their_parts_and_a_suppressed_part_makes_the_group_null(self):
        rd = C.ROW_BY_ID["work"]
        rec = {"total": 100, "A": 1, "B-F": 10, "G-I": 20, "J": 5, "K": 5, "L": 2, "M-N": 13, "O": 5, "P": 6, "Q": 20, "R": 3, "S": 10}
        counts = C.group_counts(rd, rec)
        self.assertEqual(counts["business"], 25)
        self.assertEqual(counts["public"], 11)
        row = C.make_row(rd, counts, C.row_total(rd, rec, counts))
        self.assertTrue(row["complete"])
        self.assertEqual(sum(row["figures"].values()), 20)
        rec["O"] = None
        counts = C.group_counts(rd, rec)
        self.assertIsNone(counts["public"])
        row = C.make_row(rd, counts, 100)
        self.assertFalse(row["complete"])
        self.assertEqual(row["withheld"], ["public"])
        self.assertIsNone(row["figures"])
        self.assertIsNone(row["shares"]["public"])

    def test_a_row_without_total_is_null_and_education_total_needs_all_levels(self):
        rd = C.ROW_BY_ID["education"]
        counts = C.group_counts(rd, {"low": 10, "mid": None, "high": 5})
        self.assertIsNone(C.row_total(rd, {}, counts))
        self.assertIsNone(C.make_row(rd, counts, None))
        counts = C.group_counts(rd, {"low": 10, "mid": 20, "high": 10})
        self.assertEqual(C.row_total(rd, {}, counts), 40)

    def test_origin_born_in_the_netherlands_adds_the_three_lines(self):
        rd = C.ROW_BY_ID["origin"]
        rec = {"population": 100, "born_nl_origin_nl": 60, "born_nl_origin_europe": 5, "born_nl_origin_outside": 10,
               "born_europe": 10, "born_outside_europe": 15}
        row = C.make_row(rd, C.group_counts(rd, rec), 100)
        self.assertEqual(row["counts"]["born_nl"], 75)
        self.assertAlmostEqual(sum(row["shares"].values()), 1.0)


class StandoutTest(unittest.TestCase):
    def rows(self, work_shares):
        out = {}
        for rd in C.ROWS:
            n = len(rd["groups"])
            out[rd["id"]] = {"shares": {g["key"]: round(1 / n, 4) for g in rd["groups"]}}
        out["work"] = {"shares": work_shares}
        return out

    def even(self):
        keys = [g["key"] for g in C.ROW_BY_ID["work"]["groups"]]
        return {k: 1 / len(keys) for k in keys}

    def test_picks_the_highest_ratio_above_the_minimum_share_and_ratio(self):
        nat = self.rows(self.even())
        city = self.rows(self.even())
        city["work"]["shares"]["business"] = 0.40  # 2.8x the national 1/7
        city["work"]["shares"]["agriculture"] = 0.06  # 0.42x
        s = C.standout(city, nat, "Testdam")
        self.assertEqual((s["row"], s["key"]), ("work", "business"))
        self.assertAlmostEqual(s["ratio"], 2.8, places=1)
        self.assertIn("Testdam", s["text"])
        self.assertIn("4 in 10", s["text"])

    def test_none_when_nothing_reaches_the_minimum_ratio(self):
        nat = self.rows(self.even())
        self.assertIsNone(C.standout(nat, nat, "Testdam"))

    def test_a_small_group_never_stands_out(self):
        nat = self.rows(self.even())
        city = self.rows(self.even())
        nat["work"]["shares"]["agriculture"] = 0.01
        city["work"]["shares"]["agriculture"] = 0.04  # 4x but under the 5% minimum share
        self.assertIsNone(C.standout(city, nat, "Testdam"))

    def test_specialists_split_high_and_low(self):
        nat = self.rows(self.even())
        city = self.rows(self.even())
        city["work"]["shares"]["business"] = 0.40
        city["work"]["shares"]["health"] = 0.05
        sp = C.specialists(city, nat)
        self.assertEqual(sp[0]["key"], "business")
        self.assertEqual(sp[-1]["key"], "health")
        self.assertLess(sp[-1]["ratio"], C.SPECIALIST_LOW)

    def test_one_in(self):
        self.assertEqual(C.one_in(0.25)["text"], "1 in 4")
        self.assertEqual(C.one_in(0.4), {"text": "4 in 10", "plural": True})
        self.assertIsNone(C.one_in(None))


class LocationQuotientTest(unittest.TestCase):
    def city(self, **over):
        jobs = {"total": 100000, "A": 1000, "B-E": 9000, "B-F": 13000, "G-I": 25000, "H": 4000, "J": 3000, "K": 2500, "L": 800,
                "M": 7000, "M-N": 16000, "N": 9000, "O": 6000, "P": 6000, "Q": 17000, "R": 1700, "S": 1400}
        jobs.update(over)
        return jobs

    def flags(self, **over):
        return {"sea_port": False, "port_name": None, "airport": None, "universities": [], **over}

    def ids(self, dists):
        return [d["id"] for d in dists]

    def test_lq_and_excess(self):
        self.assertAlmostEqual(D.lq(2000, 100000, 10000, 1000000), 2.0)
        self.assertIsNone(D.lq(None, 100000, 10000, 1000000))
        self.assertAlmostEqual(D.excess(2000, 2.0), 1000.0)
        self.assertEqual(D.excess(2000, 0.9), 0.0)

    def test_an_average_city_has_no_district(self):
        self.assertEqual(D.evaluate(self.city(), NAT_JOBS, self.flags()), ([], []))

    def test_threshold_needs_both_the_quotient_and_the_jobs(self):
        dists, _ = D.evaluate(self.city(O=12000), NAT_JOBS, self.flags())  # LQ 2.0, 12,000 jobs
        self.assertEqual(self.ids(dists), ["government_plaza"])
        self.assertEqual(dists[0]["strength"], 6000)
        dists, _ = D.evaluate(self.city(O=900, total=10000), NAT_JOBS, self.flags())  # LQ 1.5 but under 1,000 jobs
        self.assertNotIn("government_plaza", self.ids(dists))
        dists, _ = D.evaluate(self.city(O=7400), NAT_JOBS, self.flags())  # LQ 1.23: under 1.25
        self.assertNotIn("government_plaza", self.ids(dists))

    def test_transport_jobs_belong_to_one_district(self):
        big_h = self.city(H=12000)
        d, _ = D.evaluate(big_h, NAT_JOBS, self.flags())
        self.assertEqual(self.ids(d), ["logistics_hub"])
        d, _ = D.evaluate(big_h, NAT_JOBS, self.flags(sea_port=True, port_name="P"))
        self.assertEqual(self.ids(d), ["harbour"])
        d, _ = D.evaluate(big_h, NAT_JOBS, self.flags(airport={"name": "Air", "passengers": 5}))
        self.assertEqual(self.ids(d), ["aerodrome"])
        self.assertEqual(d[0]["via"], "airport")
        d, _ = D.evaluate(big_h, NAT_JOBS, self.flags(sea_port=True, airport={"name": "Air", "passengers": 5}))
        self.assertEqual(self.ids(d), ["harbour", "aerodrome"])
        self.assertIsNone(d[1]["emp"])  # the aerodrome of a port city is not measured: its jobs are the harbour's
        d, _ = D.evaluate(self.city(), NAT_JOBS, self.flags(sea_port=True))
        self.assertEqual(d, [])  # a port alone, with few transport jobs, is no harbour

    def test_a_university_makes_a_campus_even_below_the_norm(self):
        d, _ = D.evaluate(self.city(), NAT_JOBS, self.flags(universities=["Uni"]))
        self.assertEqual(self.ids(d), ["campus"])
        self.assertEqual(d[0]["via"], "university")
        self.assertEqual(d[0]["strength"], 0)

    def test_commercial_hub_is_finance_plus_specialist_services_without_agencies(self):
        d, _ = D.evaluate(self.city(K=6000, M=14000), NAT_JOBS, self.flags())
        self.assertEqual(self.ids(d), ["commercial_hub"])
        d, _ = D.evaluate(self.city(N=60000), NAT_JOBS, self.flags())
        self.assertEqual(d, [])

    def test_lower_bound_and_unmeasured(self):
        d, _ = D.evaluate(self.city(K=None, M=20000), NAT_JOBS, self.flags())
        hub = next(x for x in d if x["id"] == "commercial_hub")
        self.assertTrue(hub["lower_bound"])
        self.assertEqual(hub["suppressed"], 1)
        d, un = D.evaluate(self.city(O=None, P=None, A=None), NAT_JOBS, self.flags())
        self.assertEqual(sorted(un), ["campus", "government_plaza", "market_garden"])
        self.assertEqual(d, [])
        d, _ = D.evaluate(self.city(P=None), NAT_JOBS, self.flags(universities=["Uni"]))
        self.assertEqual(self.ids(d), ["campus"])  # the university still counts; its jobs are unknown, not 0
        self.assertIsNone(d[0]["emp"])

    def test_ranking_by_jobs_above_the_norm_and_cap(self):
        d, _ = D.evaluate(self.city(O=20000, Q=40000, R=5000, J=9000, A=3000, P=15000), NAT_JOBS, self.flags())
        self.assertEqual(len(d), D.MAX_PER_CITY)
        strengths = [x["strength"] or 0 for x in d]
        self.assertEqual(strengths, sorted(strengths, reverse=True))


class BadgeTest(unittest.TestCase):
    def dist(self, id, lq=2.0, **kw):
        return {"id": id, "lq": lq, "emp": 5000, "share": 0.1, "strength": 2500, "via": "jobs", "suppressed": 0, "lower_bound": False, **kw}

    def test_status_badges_and_the_strongest_district(self):
        self.assertEqual(D.city_badge({"capital": True}, [self.dist("commercial_hub")])["label"], "Capital")
        self.assertEqual(D.city_badge({"seat_of_government": True}, [self.dist("government_plaza")])["label"], "Seat of government")
        b = D.city_badge({}, [self.dist("harbour"), self.dist("campus")])
        self.assertEqual((b["label"], b["district"], b["basis"]), ("Port city", "harbour", "jobs"))
        self.assertIn("2.0×", b["text"])

    def test_diversified_and_lower_bound_text(self):
        b = D.city_badge({}, [])
        self.assertEqual((b["label"], b["district"]), ("Diversified", None))
        b = D.city_badge({}, [self.dist("commercial_hub", lower_bound=True, suppressed=1)])
        self.assertIn("≥2.0×", b["text"])

    def test_flags_from_infrastructure_and_wonders(self):
        cities = [{"id": "GM1"}, {"id": "GM2"}]
        infra = {"ports": [{"type": "sea", "city": "GM1", "name": "P"}, {"type": "sea", "city": None, "name": "Q"}],
                 "airports": [{"city": "GM2", "name": "A", "passengers": 3}]}
        wonders = {"wonders": [{"kind": "university", "city": "GM2", "name": "U1"}],
                   "minor_sites": [{"kind": "university", "city": "GM2", "name": "U2"}, {"kind": "heritage", "city": "GM1", "name": "H"}]}
        f = D.flags_for(cities, infra, wonders)
        self.assertTrue(f["GM1"]["sea_port"])
        self.assertEqual(f["GM2"]["airport"]["name"], "A")
        self.assertEqual(f["GM2"]["universities"], ["U1", "U2"])
        self.assertEqual(f["GM1"]["universities"], [])


class BuiltFilesTest(unittest.TestCase):
    def test_check_functions_report_no_fail_on_the_built_files(self):
        web = Path(__file__).resolve().parents[1] / "web" / "data"
        if not (web / "citizens.json").exists() or not (web / "districts.json").exists():
            self.skipTest("run: python -m pipeline build citizens districts")
        for mod in (C, D):
            self.assertEqual([m for lv, m in mod.check(web) if lv == "FAIL"], [])

    def test_checks_catch_a_broken_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            web = Path(tmp)
            (web / "citizens.json").write_text(json.dumps({"version": 1}))
            self.assertTrue(any(lv == "FAIL" for lv, _ in C.check(web)))
            (web / "districts.json").write_text(json.dumps({"version": 1}))
            self.assertTrue(any(lv == "FAIL" for lv, _ in D.check(web)))


if __name__ == "__main__":
    unittest.main()
