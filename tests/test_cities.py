"""Phase 2 data: the Gold rule, the growth-null rule, ranks and peers, positions, and the validators of cities/states/nation."""

import copy
import json
import math
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from pipeline.build import cities as C
from pipeline.build import growth as G
from pipeline.build import nation as N
from pipeline.build import placement as P
from pipeline.build import ranking as R
from pipeline.build import states as S
from pipeline.build import yields as Y
from pipeline.core import odata
from pipeline.core.geo import Shape, multipolygon_centroid, ring_centroid
from pipeline.core.hexgrid import HexGrid
from pipeline.sources import BY_ID, cbs_banen, cbs_bbp_regio, cbs_indeling
from pipeline.sources.cbs_kerncijfers import largest


class GoldRuleTest(unittest.TestCase):
    GDP = {
        "CP2311": {"name": "Amsterdam", "type": "CP", "gdp_eur": 123},
        "CR36": {"name": "Zuidoost-Noord-Brabant", "type": "CR", "gdp_eur": 63},
        "CR15": {"name": "Arnhem/Nijmegen", "type": "CR", "gdp_eur": 50},
        "CP1500": {"name": "(not published)", "type": "CP", "gdp_eur": None},
    }

    def test_the_coroplus_area_wins_when_cbs_publishes_it(self):
        r = R.smallest_region({"cp": "CP2311", "corop": "CR23"}, self.GDP)
        self.assertEqual((r["code"], r["type"], r["gdp"]), ("CP2311", "CP", 123))

    def test_a_coroplus_code_without_a_gdp_row_falls_back_to_the_corop(self):
        # Eindhoven: CBS lists CP3600 for the gemeente, but 85924NED has no CP3600
        r = R.smallest_region({"cp": "CP3600", "corop": "CR36"}, self.GDP)
        self.assertEqual((r["code"], r["type"], r["gdp"]), ("CR36", "CR", 63))

    def test_a_coroplus_row_with_no_published_value_does_not_count(self):
        r = R.smallest_region({"cp": "CP1500", "corop": "CR15"}, self.GDP)
        self.assertEqual(r["code"], "CR15")

    def test_no_published_region_is_none_not_zero(self):
        self.assertIsNone(R.smallest_region({"cp": "CP9", "corop": "CR9"}, self.GDP))

    def test_the_most_populous_city_of_a_region_carries_it(self):
        cities = [{"id": "A"}, {"id": "B"}, {"id": "C"}, {"id": "D"}]  # largest first
        eindhoven = {"code": "CR36", "name": "x", "type": "CR", "gdp": 63}
        arnhem = {"code": "CR15", "name": "y", "type": "CR", "gdp": 50}
        out = R.assign_gold(cities, [eindhoven, arnhem, eindhoven, None])
        self.assertEqual([(o["gold"], o["carried_by"]) for o in out[:3]], [(63, "A"), (50, "B"), (None, "A")])
        self.assertIsNone(out[3])
        carriers = [c["id"] for c, o in zip(cities, out) if o and o["gold"] is not None]
        self.assertEqual(carriers, ["A", "B"], "exactly one carrier per region")

    def test_the_carried_city_still_names_the_region_and_its_gdp(self):
        out = R.assign_gold([{"id": "A"}, {"id": "B"}], [{"code": "R", "name": "n", "type": "CR", "gdp": 7}] * 2)
        self.assertEqual(out[1]["region"]["gdp"], 7)
        self.assertIsNone(out[1]["gold"])


class GrowthTest(unittest.TestCase):
    @staticmethod
    def series(p2021, p2026, **over):
        rec = {str(y): {"population": p, "dec31": None, "change": None} for y, p in zip(range(2021, 2027), [p2021, 0, 0, 0, 0, p2026])}
        # a consistent run of 1 Jan populations with 31 Dec figures that match and yearly changes that add up
        pops = [p2021 + (p2026 - p2021) * i // 5 for i in range(6)]
        for i, y in enumerate(range(2021, 2027)):
            rec[str(y)]["population"] = pops[i]
            if y < 2025:
                rec[str(y)]["dec31"] = pops[i + 1]
                rec[str(y)]["change"] = pops[i + 1] - pops[i]
        for y, patch in over.items():
            rec[y[1:]].update(patch)
        return rec

    def test_growth_is_the_five_year_change_as_a_fraction(self):
        g, why = G.growth(self.series(100000, 105000))
        self.assertEqual((g, why), (0.05, None))

    def test_a_merger_or_border_change_in_the_window_leaves_growth_out(self):
        for note in (["2022-01-01"], ["2022-03-24"], ["2023-01-01"], ["2026-01-01"]):
            g, why = G.growth(self.series(100000, 105000), note)
            self.assertIsNone(g, note)
            self.assertIn("borders changed", why)

    def test_changes_before_the_window_do_not(self):
        for note in ([], ["2019-01-01"], ["2005-01-01", "2021-01-01"]):
            self.assertEqual(G.growth(self.series(100000, 105000), note)[0], 0.05, note)

    def test_a_gemeente_that_did_not_exist_in_2021_has_no_growth(self):
        rec = self.series(100000, 105000)
        rec["2021"] = {"population": None, "dec31": None, "change": None}
        g, why = G.growth(rec)
        self.assertIsNone(g)
        self.assertIn("2021", why)

    def test_no_population_in_2026_means_no_growth(self):
        rec = self.series(100000, 105000)
        rec["2026"]["population"] = None
        self.assertIsNone(G.growth(rec)[0])

    def test_a_break_between_31_december_and_1_january_is_caught_without_a_note(self):
        # Purmerend: 31 Dec 2021 was 81,537, 1 Jan 2022 was 92,240 (Beemster joined on 1 Jan 2022)
        rec = self.series(100000, 105000, y2021={"dec31": 81537})
        g, why = G.growth(rec)
        self.assertIsNone(g)
        self.assertIn("31 Dec 2021", why)

    def test_a_change_during_the_year_that_does_not_add_up_is_caught_without_a_note(self):
        # Amsterdam: Weesp joined on 24 March 2022, so 1 Jan + change != 31 Dec
        rec = self.series(100000, 105000, y2022={"change": rec_change(self.series(100000, 105000), "2022") - 20766})
        g, why = G.growth(rec)
        self.assertIsNone(g)
        self.assertIn("2022", why)

    def test_a_missing_value_is_never_a_zero(self):
        self.assertIsNone(G.growth(None)[0])
        self.assertIsNone(G.growth({})[0])


def rec_change(rec, y):
    return rec[y]["change"]


class RankTest(unittest.TestCase):
    def test_ranks_are_a_permutation_with_ties_broken_by_population(self):
        r = R.rank([5, 9, 5, 1], [100, 50, 300, 10])
        self.assertEqual(r, [3, 1, 2, 4])  # the two 5s: the more populous (300) first
        self.assertEqual(sorted(r), [1, 2, 3, 4])

    def test_null_values_have_null_ranks_and_the_rest_stay_a_permutation(self):
        r = R.rank([None, 3, None, 8, 3], [90, 20, 80, 10, 30])
        self.assertEqual(r, [None, 3, None, 1, 2])
        self.assertEqual(sorted(x for x in r if x is not None), [1, 2, 3])

    def test_a_zero_is_a_value_not_a_null(self):
        self.assertEqual(R.rank([0, 1], [5, 5]), [2, 1])

    def test_add_ranks_covers_every_key(self):
        rows = [{"population": 30, "g": 0.1, "yields": {"food": None}}, {"population": 20, "g": 0.3, "yields": {"food": 5}}]
        R.add_ranks(rows, lambda r, k: r["population"] if k == "population" else (r["g"] if k == "growth" else r["yields"].get(k)))
        self.assertEqual(list(rows[0]["ranks"]), R.RANK_KEYS)
        self.assertEqual((rows[0]["ranks"]["population"], rows[0]["ranks"]["growth"], rows[0]["ranks"]["food"]), (1, 2, None))
        self.assertEqual(rows[1]["ranks"]["food"], 1)

    def test_peers_are_the_five_nearest_in_population_by_ratio(self):
        pops = [1000, 800, 600, 500, 400, 300, 100]
        self.assertEqual(R.peers(pops, 3), [2, 4, 1, 5, 0])  # 600, 400, 800, 300, 1000 around 500
        self.assertEqual(len(R.peers(pops, 0)), 5)
        self.assertNotIn(0, R.peers(pops, 0))

    def test_ratio_not_difference(self):
        # 100 vs 200 (ratio 2) is further apart than 1000 vs 1300 (ratio 1.3)
        self.assertEqual(R.peers([1000, 1300, 200, 100], 3, n=1), [2])
        self.assertEqual(R.peers([1000, 1300, 700], 0, n=1), [1])


class YieldTest(unittest.TestCase):
    def test_the_four_job_yields(self):
        y = Y.job_yields({"A": 300, "B-F": 37500, "J": 66800, "M": 94700, "R": 18900, "total": 732500})
        self.assertEqual(y, {"food": 300, "production": 37500, "science": 161500, "culture": 18900})

    def test_a_missing_or_rounded_to_zero_value_is_null_never_zero(self):
        y = Y.job_yields({"A": 0, "B-F": None, "J": 5000, "M": None, "R": 100})
        self.assertEqual(y, {"food": None, "production": None, "science": None, "culture": 100})
        self.assertIsNone(Y.job_yields(None)["food"])

    def test_economy_has_all_five_keys_and_the_gold_it_is_given(self):
        e = Y.economy({"A": 1, "B-F": 2, "J": 3, "M": 4, "R": 5, "total": 99}, 7.5)
        self.assertEqual(list(e["yields"]), ["food", "production", "gold", "science", "culture"])
        self.assertEqual((e["yields"]["gold"], e["jobs_total"]), (7.5, 99))
        self.assertIsNone(Y.economy({}, None)["yields"]["gold"])

    def test_the_five_yields_are_described_with_their_caveats(self):
        self.assertEqual([y["key"] for y in Y.YIELDS], Y.KEYS)
        self.assertEqual({y["unit"] for y in Y.YIELDS}, {"jobs", "eur"})
        by = {y["key"]: y for y in Y.YIELDS}
        self.assertIn("Self-employed", by["food"]["description"])
        self.assertIn("not residents", by["production"]["description"])
        self.assertIn("carried by the largest", by["gold"]["description"])


class CityFieldTest(unittest.TestCase):
    def test_share_65plus(self):
        self.assertEqual(C.share_65plus({"age_65_79": 120, "age_80_plus": 30, "population": 1000}), 0.15)
        self.assertIsNone(C.share_65plus({"age_65_79": None, "age_80_plus": 30, "population": 1000}))
        self.assertIsNone(C.share_65plus({}))

    def test_higher_education_counts_only_persons_with_a_known_level(self):
        self.assertEqual(C.higher_education({"low": 100, "mid": 300, "high": 600}), 0.6)
        self.assertIsNone(C.higher_education({"low": 100, "mid": None, "high": 600}))
        self.assertIsNone(C.higher_education(None))

    def test_woz_is_published_in_thousands(self):
        self.assertEqual(C.home_value({"woz_k": 575}), 575000)
        self.assertIsNone(C.home_value({"woz_k": None}))

    def test_largest_ranks_on_the_latest_population_and_skips_unpublished(self):
        regions = {c: {"2026": {"population": p}} for c, p in {"GM1": 50, "GM2": 90, "GM3": None, "GM4": 70}.items()}
        regions["GM5"] = {"2021": {"population": 10**9}}  # no 2026 value
        self.assertEqual(largest(regions, ["GM1", "GM2", "GM3", "GM4", "GM5", "GM6"], n=2), ["GM2", "GM4"])


class PlacementTest(unittest.TestCase):
    SQUARE = Shape([[(0, 0), (1000, 0), (1000, 1000), (0, 1000)]])

    def places(self):
        return [
            {"id": "1", "name": "Hoogeveen", "official": None, "type": "woonkern", "inhabitants": 40000, "centroid": [500, 500]},
            {"id": "2", "name": "Hoogeveen", "official": None, "type": "woonkern", "inhabitants": 9000, "centroid": [5000, 5000]},
            {"id": "3", "name": "Hoogeveen", "official": None, "type": "wijk", "inhabitants": 99999, "centroid": [400, 400]},
        ]

    def test_the_woonkern_with_the_name_inside_the_gemeente_is_found(self):
        self.assertEqual(P.find_place("Hoogeveen", self.places(), self.SQUARE)["id"], "1")

    def test_a_place_outside_the_gemeente_or_of_another_type_is_not(self):
        self.assertIsNone(P.find_place("Hoogeveen", self.places()[1:], self.SQUARE))
        self.assertIsNone(P.find_place("Emmen", self.places(), self.SQUARE))

    def test_names_compare_without_accents_apostrophes_or_case(self):
        self.assertEqual(P.norm("'s-Hertogenbosch"), P.norm("’S-Hertogenbosch"))
        self.assertEqual(P.norm("Fryslân"), P.norm("frYslan"))
        place = [{"id": "9", "name": "Den Haag", "official": None, "type": "woonkern", "inhabitants": 1, "centroid": [1, 1]}]
        self.assertEqual(P.find_place("'s-Gravenhage", place, self.SQUARE)["id"], "9", "Top10NL says Den Haag, CBS says 's-Gravenhage")

    def test_the_banner_hex_is_the_hex_under_the_position_if_it_is_the_gemeentes(self):
        grid = HexGrid(2.0, 6, 6)
        county = [-1] * grid.size
        cover = [4] * grid.size
        x, y = grid.center(2, 2)
        here = grid.index(2, 2)
        county[here] = 7
        self.assertEqual(P.banner_cell(grid, county, cover, [here], 7, x, y), (here, False))

    def test_otherwise_it_is_the_nearest_urban_hex_of_the_gemeente(self):
        grid = HexGrid(2.0, 8, 8)
        county = [-1] * grid.size
        cover = [4] * grid.size
        mine = [grid.index(c, 3) for c in (1, 2, 3)] + [grid.index(6, 3)]
        for c in mine:
            county[c] = 7
        county[grid.index(4, 3)] = 8  # a neighbour owns the hex under the position
        cover[grid.index(1, 3)] = P.URBAN
        cover[grid.index(6, 3)] = P.URBAN
        x, y = grid.center(4, 3)
        cell, nudged = P.banner_cell(grid, county, cover, mine, 7, x, y)
        self.assertTrue(nudged)
        self.assertIn(cell, (grid.index(1, 3), grid.index(6, 3)))
        self.assertEqual(cell, grid.index(6, 3), "the nearer urban hex (2 hexes away, not 3)")
        cover[grid.index(1, 3)] = cover[grid.index(6, 3)] = 4  # no urban hex at all: any hex of the gemeente
        self.assertEqual(P.banner_cell(grid, county, cover, mine, 7, x, y)[0], grid.index(3, 3))

    def test_the_fallback_position_is_the_mean_of_the_urban_hex_centres(self):
        grid = HexGrid(2.0, 8, 8)
        cells = [grid.index(1, 2), grid.index(3, 2)]
        x, y = P.centroid_of_cells(grid, cells)
        self.assertAlmostEqual(x, grid.center(2, 2)[0])
        self.assertAlmostEqual(y, grid.center(2, 2)[1])


class GeometryTest(unittest.TestCase):
    def test_centroid_of_a_square_and_a_square_with_a_hole(self):
        sq = [(0, 0), (10, 0), (10, 10), (0, 10)]
        self.assertEqual(ring_centroid(sq), (5.0, 5.0, 100.0))
        hole = [(0, 0), (0, 5), (5, 5), (5, 0)]  # the lower-left quarter, opposite winding
        x, y, a = multipolygon_centroid([[sq, hole]])
        self.assertAlmostEqual(a, 75.0)
        self.assertAlmostEqual(x, (100 * 5 - 25 * 2.5) / 75)
        self.assertAlmostEqual(y, (100 * 5 - 25 * 2.5) / 75)

    def test_two_polygons_weigh_by_area(self):
        a = [(0, 0), (2, 0), (2, 2), (0, 2)]
        b = [(10, 0), (16, 0), (16, 6), (10, 6)]
        x, _, area = multipolygon_centroid([[a], [b]])
        self.assertAlmostEqual(area, 40.0)
        self.assertAlmostEqual(x, (4 * 1 + 36 * 13) / 40)


class OdataTest(unittest.TestCase):
    def test_urls_are_filtered_and_encoded(self):
        u = odata.url("83582NED", filter="startswith(RegioS,'GM') and Perioden eq '2025JJ00'", select=["RegioS", "X_1"])
        self.assertTrue(u.startswith("https://opendata.cbs.nl/ODataApi/OData/83582NED/TypedDataSet?$filter="))
        self.assertIn("startswith%28RegioS%2C%27GM%27%29", u)
        self.assertTrue(u.endswith("&$select=RegioS,X_1"))
        self.assertEqual(odata.url("86247NED", "RegioS"), "https://opendata.cbs.nl/ODataApi/OData/86247NED/RegioS")

    def test_padded_keys_and_numbers(self):
        self.assertEqual(odata.code("PV20  "), "PV20")
        self.assertIsNone(odata.code(None))
        self.assertEqual(odata.number(300.0), 300)
        self.assertEqual(odata.number(0.5), 0.5)
        self.assertIsNone(odata.number(None), "an unpublished value stays None, not 0")

    def test_a_truncated_response_is_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "x.json"
            p.write_text(json.dumps({"value": [], "odata.nextLink": "https://example.org/next"}))
            with self.assertRaises(ValueError):
                odata.rows(p)
            p.write_text(json.dumps({"value": [{"a": 1}]}))
            self.assertEqual(odata.rows(p), [{"a": 1}])


class SourceProcessTest(unittest.TestCase):
    """The CBS sources' process() on tiny raw files (no network)."""

    def run_source(self, sid, files):
        with tempfile.TemporaryDirectory() as tmp:
            raw = Path(tmp) / sid
            raw.mkdir()
            for name, doc in files.items():
                (raw / name).write_text(json.dumps(doc), encoding="utf-8")
            with mock.patch("pipeline.core.source.RAW", Path(tmp)):
                return BY_ID[sid].process()

    INFO = {"value": [{"Title": "T", "Identifier": "x", "Modified": "2026-10-02T02:00:00"}]}

    def test_jobs_are_converted_from_thousands_and_suppressed_stays_null(self):
        data = {"value": [
            {"RegioS": "GM0363", "BedrijfstakkenBranchesSBI2008": "301000 ", "BanenVanWerknemersInDecember_1": 0.3},
            {"RegioS": "GM0363", "BedrijfstakkenBranchesSBI2008": "T001081", "BanenVanWerknemersInDecember_1": 732.5},
            {"RegioS": "GM0202", "BedrijfstakkenBranchesSBI2008": "300003 ", "BanenVanWerknemersInDecember_1": None},
            {"RegioS": "PV20  ", "BedrijfstakkenBranchesSBI2008": "428100 ", "BanenVanWerknemersInDecember_1": 7.9},
        ]}
        perioden = {"value": [{"Key": "2025JJ00", "Title": "2025 december", "Status": "Voorlopig"}]}
        out = self.run_source("cbs_banen", {cbs_banen.DATA: data, cbs_banen.PERIODEN: perioden, cbs_banen.INFO: self.INFO})
        self.assertEqual(out["regions"]["GM0363"], {"A": 300, "total": 732500})
        self.assertEqual(out["regions"]["GM0202"], {"B-F": None})
        self.assertEqual(out["regions"]["PV20"], {"R": 7900})
        self.assertTrue(out["provisional"])
        self.assertIn("provisional", out["vintage"])

    def test_gdp_is_converted_from_million_euro_and_the_type_suffix_is_dropped(self):
        data = {"value": [{"RegioS": "CP2311  ", "BbpMarktprijzen_1": 123274}, {"RegioS": "NL01    ", "BbpMarktprijzen_1": 1122459}]}
        regios = {"value": [{"Key": "CP2311  ", "Title": "Amsterdam (CP)"}, {"Key": "NL01    ", "Title": "Nederland"}]}
        perioden = {"value": [{"Key": "2024JJ00", "Title": "2024", "Status": "Voorlopig"}]}
        out = self.run_source("cbs_bbp_regio", {cbs_bbp_regio.DATA: data, cbs_bbp_regio.REGIOS: regios,
                                                cbs_bbp_regio.PERIODEN: perioden, cbs_bbp_regio.INFO: self.INFO})
        self.assertEqual(out["regions"]["CP2311"], {"name": "Amsterdam", "type": "CP", "gdp_eur": 123274000000})
        self.assertEqual(out["regions"]["NL01"]["gdp_eur"], 1122459000000)
        self.assertEqual((out["year"], out["status"], out["provisional"]), (2024, "Voorlopig", True))
        self.assertEqual(cbs_bbp_regio.region_name("Aggl.'s-Gravenhage excl. Zoetermeer (CP)"), "Aggl.'s-Gravenhage excl. Zoetermeer")

    def test_merger_notes_become_iso_dates(self):
        self.assertEqual(cbs_indeling.event_dates("Gemeentelijke herindeling per 01-01-2022; Begindatum voor 1830"), ["2022-01-01"])
        self.assertEqual(cbs_indeling.event_dates("Ontstaan per 01-01-2023"), ["2023-01-01"])
        self.assertEqual(cbs_indeling.event_dates("Gemeentelijke herindeling per 24-03-2022"), ["2022-03-24"])
        self.assertEqual(cbs_indeling.event_dates(None), [])


# ---------------------------------------------------------------- validators


def make_world(n_gem=6):
    """A 10 x 4 grid; hexes 0-5 are land of gemeente 0-5 (province = gemeente // 3), the rest water."""
    size = 40
    county = [-1] * size
    owner = [-1] * size
    for k in range(n_gem):
        county[k], owner[k] = k, k // 3
    return {
        "width": 100.0, "height": 100.0, "county": county, "owner": owner,
        "counties": [{"code": f"GM{k:04d}", "name": f"G{k}"} for k in range(n_gem)],
        "states": [{"code": "PV20", "abbr": "AA", "name": "North"}, {"code": "PV21", "abbr": "BB", "name": "South"}],
    }


def make_cities(n=6):
    """n cities, population descending; cities 0 and 1 share a Gold region (0 carries it)."""
    cities = []
    for k in range(n):
        carrier = "GM0000" if k < 2 else f"GM{k:04d}"
        cities.append({
            "id": f"GM{k:04d}", "name": f"G{k}", "province": k // 3, "province_name": "North" if k < 3 else "South",
            "capital": k == 0, "seat_of_government": k == 1, "x": 10.0 + k, "y": 20.0, "cell": k, "footprint": [k],
            "population": 1000 - 100 * k, "population_date": C.POPULATION_DATE,
            "yields": {"food": None if k == 2 else 10 * (n - k), "production": 100 + k, "gold": 5000 if k == 0 else (None if k == 1 else 100 * k),
                       "science": 7 * (n - k), "culture": 3 * (n - k)},
            "jobs_total": 500 - k, "jobs_period": C.JOBS_PERIOD,
            "gold_region": {"code": "CP1" if k < 2 else f"CR{k}", "name": "r", "type": "CP" if k < 2 else "CR",
                            "gdp": 5000 if k < 2 else 100 * k, "year": 2024, "provisional": True, "carried_by": carrier},
            "income_per_inhabitant": 30000, "woz": 400000, "share_65plus": 0.2, "higher_education": 0.4,
            "growth": None if k == 3 else round(0.1 - 0.01 * k, 4), "growth_years": [2021, 2026], "ranks": {}, "peers": [],
        })
    pops = [c["population"] for c in cities]
    for i, c in enumerate(cities):
        c["peers"] = [cities[j]["id"] for j in R.peers(pops, i)]
    R.add_ranks(cities, lambda c, key: c["yields"][key] if key in Y.KEYS else c[key])
    return [{k: c[k] for k in C.CITY_KEYS} for c in cities]


class CityValidatorTest(unittest.TestCase):
    def setUp(self):
        self.world = make_world()
        self.cities = make_cities()
        for name, value in (("N_CITIES", 6), ("CAPITAL", "GM0000"), ("SEAT_OF_GOVERNMENT", "GM0001")):
            patch = mock.patch.object(C, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    def levels(self, cities=None):
        out = C.validate(self.cities if cities is None else cities, self.world)
        return {lv: [m for l2, m in out if l2 == lv] for lv in ("PASS", "NOTE", "WARN", "FAIL")}

    def test_a_good_dataset_has_no_fail_and_reports_the_nulls(self):
        lv = self.levels()
        self.assertEqual(lv["FAIL"], [], lv["FAIL"])
        notes = " ".join(lv["NOTE"])
        self.assertIn("yields.food 1", notes)
        self.assertIn("yields.gold 1 (carried by a larger city)", notes)
        self.assertIn("growth 1", notes)

    def test_an_empty_list_is_a_note_not_a_fail(self):
        self.assertEqual(C.validate([], self.world)[0][0], "NOTE")

    def test_the_expected_gold_split_is_reported_as_a_note_when_it_differs(self):
        self.assertTrue(any("Gold: 5 cities carry" in m and "expects 34 and 6" in m for m in self.levels()["NOTE"]))

    def test_a_cell_outside_the_gemeente_fails(self):
        bad = copy.deepcopy(self.cities)
        bad[2]["cell"] = 4
        bad[2]["footprint"] = [2, 4]
        self.assertTrue(any("cell not in the gemeente" in m or "bad footprint" in m for m in self.levels(bad)["FAIL"]))

    def test_shared_cells_fail(self):
        bad = copy.deepcopy(self.cities)
        bad[1]["cell"] = 0
        self.assertTrue(any("cells are not unique" in m for m in self.levels(bad)["FAIL"]))

    def test_two_carriers_in_one_region_fail(self):
        bad = copy.deepcopy(self.cities)
        bad[1]["yields"]["gold"] = 5000
        self.assertTrue(any("Gold rule broken" in m for m in self.levels(bad)["FAIL"]))

    def test_the_carrier_must_be_the_most_populous(self):
        bad = copy.deepcopy(self.cities)
        bad[0]["yields"]["gold"], bad[1]["yields"]["gold"] = None, 5000
        for c in bad[:2]:
            c["gold_region"]["carried_by"] = "GM0001"
        self.assertTrue(any("Gold rule broken" in m for m in self.levels(bad)["FAIL"]))

    def test_a_null_value_must_have_a_null_rank_and_ranks_must_follow_values(self):
        bad = copy.deepcopy(self.cities)
        bad[2]["ranks"]["food"] = 1  # food is null for city 2
        self.assertTrue(any("bad ranks" in m for m in self.levels(bad)["FAIL"]))
        bad = copy.deepcopy(self.cities)
        bad[0]["ranks"]["production"], bad[1]["ranks"]["production"] = bad[1]["ranks"]["production"], bad[0]["ranks"]["production"]
        self.assertTrue(any("bad ranks" in m for m in self.levels(bad)["FAIL"]))

    def test_peers_and_flags_are_checked(self):
        bad = copy.deepcopy(self.cities)
        bad[0]["peers"][0] = bad[0]["id"]
        self.assertTrue(any("bad peers" in m for m in self.levels(bad)["FAIL"]))
        bad = copy.deepcopy(self.cities)
        bad[2]["capital"] = True
        self.assertTrue(any("capital" in m for m in self.levels(bad)["FAIL"]))

    def test_other_keys_than_the_contract_fail(self):
        bad = copy.deepcopy(self.cities)
        bad[0]["extra"] = 1
        self.assertTrue(self.levels(bad)["FAIL"])


class StateAndNationValidatorTest(unittest.TestCase):
    def provinces(self):
        world = make_world()
        land = {k: 0.125 for k in S.PCT_KEYS}
        rows = []
        for k, (code, pop) in enumerate([("PV20", 600), ("PV21", 400)]):
            rows.append({"code": code, "abbr": "AB"[k] * 2, "name": f"P{k}", "population": pop,
                         "yields": {"food": 5 + k, "production": 50 - k, "gold": 900 - 100 * k, "science": 7, "culture": 3 + k},
                         "jobs_total": 300, "growth": 0.05 - 0.01 * k, "growth_years": [2021, 2026], "ranks": {}, "land": dict(land),
                         "energy": None, "cities": [], "gemeenten": 3})
        cities = make_cities()
        for c in cities:
            rows[c["province"]]["cities"].append(c["id"])
        R.add_ranks(rows, lambda s, key: s["yields"][key] if key in Y.KEYS else s[key])
        return world, [{k: s[k] for k in S.STATE_KEYS} for s in rows], cities

    def nation(self, states):
        return {"name": "Nederland", "year": 2026, "vintage": "v", "gdp_vintage": "g",
                "nation": {"population": sum(s["population"] for s in states),
                           "yields": {"food": 11, "production": 99, "gold": 1800, "science": 14, "culture": 7},
                           "jobs_total": 600, "growth": 0.04, "growth_years": [2021, 2026]},
                "yields": [dict(y) for y in Y.YIELDS]}

    def test_states_pass_and_fail(self):
        world, states, cities = self.provinces()
        world["counties"] = world["counties"][:6]
        out = S.validate(states, world, cities)
        self.assertEqual([m for lv, m in out if lv == "FAIL"], [])
        bad = copy.deepcopy(states)
        bad[0]["ranks"]["population"] = 2
        self.assertTrue(any(lv == "FAIL" and "bad ranks" in m for lv, m in S.validate(bad, world, cities)))
        bad = copy.deepcopy(states)
        bad[1]["land"]["urban"] = 0.9
        self.assertTrue(any(lv == "FAIL" and "land shares" in m for lv, m in S.validate(bad, world, cities)))
        bad = copy.deepcopy(states)
        bad[0]["cities"].pop()
        self.assertTrue(any(lv == "FAIL" and "cities" in m for lv, m in S.validate(bad, world, cities)))

    def test_nation_population_must_match_the_provinces(self):
        _, states, _ = self.provinces()
        nation = self.nation(states)
        out = N.validate(nation, states)
        self.assertEqual([m for lv, m in out if lv == "FAIL"], [])
        self.assertTrue(any("equals the sum" in m for lv, m in out if lv == "PASS"))
        self.assertTrue(any(lv == "NOTE" and "Extra-Regio" in m for lv, m in out))
        nation["nation"]["population"] += 5000
        self.assertTrue(any(lv == "FAIL" for lv, _ in N.validate(nation, states)))

    def test_the_placeholder_is_a_note(self):
        self.assertEqual(N.validate({"nation": None, "yields": []}, None)[0][0], "NOTE")

    def test_nation_needs_all_five_yields_with_units(self):
        _, states, _ = self.provinces()
        nation = self.nation(states)
        nation["yields"][0]["unit"] = "workers"
        self.assertTrue(any(lv == "FAIL" for lv, _ in N.validate(nation, states)))

    def test_nation_vintage_strings_follow_the_contract(self):
        # the builder writes "CBS StatLine, population 1 Jan 2026; jobs Dec 2025 (provisional)" from the interims
        with mock.patch.object(N, "load_interim") as li:
            li.side_effect = lambda name: {
                "cbs_kerncijfers": {"regions": {"NL01": {"2021": {"population": 100, "dec31": 101, "change": 1}, "2026": {"population": 110}}}},
                "cbs_banen": {"regions": {"NL01": {"A": 1000, "B-F": 2000, "J": 3000, "M": 4000, "R": 500, "total": 99000}},
                              "period_label": "December 2025", "provisional": True},
                "cbs_bbp_regio": {"regions": {"NL01": {"gdp_eur": 5}}, "table": "85924NED", "year": 2024, "provisional": True},
            }[name]
            n = N.build_nation()
        self.assertEqual(n["vintage"], "CBS StatLine, population 1 Jan 2026; jobs Dec 2025 (provisional)")
        self.assertEqual(n["gdp_vintage"], "CBS 85924NED, 2024 (provisional)")
        self.assertEqual(list(n), N.NATION_KEYS)
        self.assertEqual(n["nation"]["yields"]["science"], 7000)


class BuiltFilesTest(unittest.TestCase):
    """The real web/data files, when they have been built: the numbers the contract promises."""

    DATA = Path(__file__).resolve().parents[1] / "web" / "data"

    def load(self, name):
        p = self.DATA / name
        if not p.exists():
            self.skipTest(f"{name} missing")
        doc = json.loads(p.read_text(encoding="utf-8"))
        if not doc or (isinstance(doc, dict) and not doc.get("nation", True)):
            self.skipTest(f"{name} is still a placeholder")
        return doc

    def test_the_real_cities_pass_their_own_validator(self):
        world = self.load("world.json")
        out = C.validate(self.load("cities.json"), world)
        self.assertEqual([m for lv, m in out if lv == "FAIL"], [])

    def test_amsterdam_is_first_and_the_gold_split_is_34_and_6(self):
        cities = self.load("cities.json")
        self.assertEqual((cities[0]["name"], cities[0]["population"], cities[0]["capital"]), ("Amsterdam", 941927, True))
        self.assertEqual(sum(c["yields"]["gold"] is not None for c in cities), 34)
        self.assertEqual(sum(c["yields"]["gold"] is None for c in cities), 6)

    def test_growth_is_left_out_where_borders_changed(self):
        by = {c["name"]: c for c in self.load("cities.json")}
        for name in ("Purmerend", "Land van Cuijk", "Amsterdam"):
            self.assertIsNone(by[name]["growth"], name)
            self.assertIsNone(by[name]["ranks"]["growth"], name)
        self.assertIsNotNone(by["Utrecht"]["growth"])

    def test_nation_gdp_is_the_national_total_not_the_sum_of_provinces(self):
        nation, states = self.load("nation.json"), self.load("states.json")
        self.assertGreater(nation["nation"]["yields"]["gold"], sum(s["yields"]["gold"] for s in states))
        self.assertTrue(math.isclose(nation["nation"]["population"], sum(s["population"] for s in states), rel_tol=1e-3))


if __name__ == "__main__":
    unittest.main()
