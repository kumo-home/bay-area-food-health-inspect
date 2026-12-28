"""Offline tests for the county whose doors carry a rating, using synthetic rows."""

import json
import sys
import unittest
import unittest.mock
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))

import server  # noqa: E402  Adds the shared lookup core to the path.
import demo  # noqa: E402
import events  # noqa: E402
import finder  # noqa: E402
import kinds  # noqa: E402
import points  # noqa: E402
import ratings  # noqa: E402
import regions  # noqa: E402
from bayarea_health.common import SourceError  # noqa: E402

ROUTINE, RETURN = "Routine Inspection/Field Review", "Return Inspection"


def row(serial, day, result="Satisfactory", score="0", kind=ROUTINE, item=None, closed=False, oid="PR1", **more):
    out = {"business_id": oid, "name": "EXAMPLE CAFE", "address": "500 9TH AVE N", "city": "SEATTLE", "zip_code": "98109", "grade": "1",
           "inspection_serial_num": serial, "inspection_date": f"{day}T00:00:00.000", "inspection_type": kind, "inspection_result": result,
           "inspection_score": score, "inspection_closed_business": closed, **more}
    if item:
        out["violation_type"], out["violation_description"] = item
    return out


RED = ("RED", "2110 - Proper cold holding temperatures; greater than 45")
BLUE = ("BLUE", "3400 - Wiping cloths properly used, stored; sanitizer concentration")


def items(*codes):
    """Numbers up to 2700 are RED."""
    return [{"code": c, "critical": c <= "2700"} for c in codes]


class KingTypeTests(unittest.TestCase):
    def test_items_become_types_in_order_of_severity(self):
        self.assertEqual(events.king_types("unsatisfactory", items("2110", "0600", "0400", "4500", "3400")), ["sewage", "hands", "cold", "sink"])
        self.assertEqual(events.king_types("pass", items("3200")), ["pest"])
        self.assertIsNone(events.king_types("pass", items("3400")))
        self.assertIsNone(events.king_types("pass", []))

    def test_every_red_item_counts_even_without_a_type(self):
        self.assertEqual(events.king_types("unsatisfactory", items("2700")), ["other"])
        self.assertEqual(events.king_types("unsatisfactory", items("2700", "4200")), ["dishes", "other"])
        self.assertEqual(events.king_types("unsatisfactory", items("2700", "1600")), ["cooling"])

    def test_paperwork_shows_only_when_nothing_serious_was_found(self):
        self.assertEqual(events.king_types("unsatisfactory", items("0200")), ["permit"])
        self.assertEqual(events.king_types("unsatisfactory", items("0200", "0400")), ["hands"])

    def test_light_findings_leave_a_pass(self):
        light = events.king_types("pass", items("4200", "4400"))
        self.assertEqual(light, ["plumbing", "dishes"])
        self.assertTrue(events.is_clean({"result": "pass", "types": light}))
        self.assertTrue(events.is_clean({"result": "pass", "types": None}))
        self.assertFalse(events.is_clean({"result": "pass", "types": ["dishes", "pest"]}))
        self.assertFalse(events.is_clean({"result": "unsatisfactory", "types": light}))

    def test_a_failure_that_the_items_do_not_explain(self):
        self.assertEqual(events.king_types("closure", []), ["unstated"])
        self.assertEqual(events.king_types("unsatisfactory", None), ["unstated"])
        self.assertEqual(events.king_types("unsatisfactory", items("4200")), ["dishes", "other"])
        self.assertEqual(events.king_types("closure", items("4500", "4200")), ["sewage", "dishes"])


class ShopTests(unittest.TestCase):
    def test_score_comes_from_the_routine_inspection_and_a_later_pass_is_noted(self):
        s = ratings.shop([row("A", "2026-11-01", "Unsatisfactory", "45", item=RED), row("A", "2026-11-01", "Unsatisfactory", "45", item=BLUE),
                          row("B", "2026-11-15", kind=RETURN)])
        self.assertEqual((s["last"]["type"], s["last"]["result"]), (RETURN, "pass"))
        self.assertEqual(s["routine"]["points"], 45)
        self.assertEqual([(v["date"], v["types"]) for v in s["found"]], [("2026-11-01", ["cold"])])
        self.assertEqual(s["passed_on"], "2026-11-15")

    def test_no_later_pass_is_never_claimed(self):
        s = ratings.shop([row("A", "2026-11-01"), row("B", "2026-11-15", "Unsatisfactory", "25", item=RED)])
        self.assertIsNone(s["passed_on"])
        same_day = ratings.shop([row("A", "2026-11-01", "Unsatisfactory", "25", item=RED), row("B", "2026-11-01", kind=RETURN)])
        self.assertIsNone(same_day["passed_on"])

    def test_a_pass_with_light_findings_is_a_pass(self):
        light = ("BLUE", "4200 - Food contact surfaces maintained, cleaned, sanitized")
        s = ratings.shop([row("A", "2026-11-01", "Unsatisfactory", "10", item=RED), row("B", "2026-11-15", item=light)])
        self.assertEqual([v["types"] for v in s["found"]], [["dishes"], ["cold"]])
        self.assertEqual(s["passed_on"], "2026-11-15")
        self.assertIsNone(ratings.shop([row("B", "2026-11-15", item=light)])["passed_on"])

    def test_educational_visits_do_not_hide_the_result(self):
        s = ratings.shop([row("A", "2026-11-01", "Unsatisfactory", "25", item=RED), row("B", "2026-11-20", "Complete", "0", "Educational Inspection")])
        self.assertEqual(s["last"]["date"], "2026-11-01")

    def test_a_failure_without_items_is_not_a_perfect_score(self):
        s = ratings.shop([row("A", "2026-11-01", score="5"), row("B", "2026-11-15", "Unsatisfactory", "0")])
        self.assertEqual((s["last"]["result"], s["routine"]["date"], s["routine"]["points"]), ("unsatisfactory", "2026-11-01", 5))
        self.assertIsNone(ratings.shop([row("B", "2026-11-15", "Unsatisfactory", "0")])["routine"])
        self.assertFalse(ratings.unstated("pass", 0))
        self.assertFalse(ratings.unstated("unsatisfactory", None))

    def test_unit_labels_tell_departments_apart(self):
        self.assertEqual(ratings.title("COSTCO", "BAKERY"), "COSTCO - BAKERY")
        self.assertEqual(ratings.title("COSTCO", "COSTCO - DELI"), "COSTCO - DELI")
        self.assertEqual(ratings.title("TACO TRUCK", "206-555-0100"), "TACO TRUCK")

    def test_snapshot_lists_every_shop_or_reports_the_failure(self):
        adapter = unittest.mock.Mock()
        adapter._query.side_effect = [[row("A", "2026-11-01")]] + [[]] * 20
        out = ratings.snapshot("king", adapter, None, regions.SEATTLE)
        self.assertEqual((out["status"], len(out["shops"]), out["truncated"]), ("ok", 1, False))
        self.assertEqual(len(out["shops"][0]), len(demo.rated("king")["shops"][0]))
        adapter._query.side_effect = SourceError("source_unavailable", "down")
        self.assertEqual(ratings.snapshot("king", adapter, None, regions.SEATTLE)["status"], "source_unavailable")


class ColumnTests(unittest.TestCase):
    CASE = json.loads((Path(__file__).parent / "columns_case.json").read_text(encoding="utf-8"))  # Also in columns.test.ts

    def data(self, **more):
        return {"status": "ok", "since": "2025-12-26", "until": "2026-12-26", "saved_at": 1, "stale": False, "refresh_failed": False, "message": None,
                "truncated": False, "shops": self.CASE["rows"], **more}

    def test_rows_become_columns(self):
        self.assertEqual(ratings.columns(self.CASE["rows"][::-1]), self.CASE["columns"])
        self.assertEqual(ratings.columns([]), {"count": 0})

    def test_tag_changes_with_the_shops_and_not_with_the_time(self):
        before, later = (ratings.split(self.data(**more), "list") for more in ({}, {"saved_at": 9, "since": "2025-12-27", "stale": True}))
        self.assertEqual(before, later)
        self.assertFalse({"saved_at", "stale", "shops"} & set(before))
        times = ratings.split(self.data(saved_at=9), "time")
        self.assertEqual((times["tag"], times["saved_at"]), (before["tag"], 9))
        self.assertNotEqual(ratings.split(self.data(shops=self.CASE["rows"][1:]), "list")["tag"], before["tag"])

    def test_only_full_lists_come_in_parts(self):
        self.assertEqual(server.part(self.data(), {}), self.data())
        for out, part in ((self.data(), "x"), ({"status": "ok", "items": []}, "list")):
            with self.assertRaises(server.BadRequest):
                server.part(out, {"part": part})


class KindTests(unittest.TestCase):
    GENERAL = "General Food Services"

    def check(self, classification, **names):
        for want, group in names.items():
            for name in group:
                with self.subTest(name):
                    self.assertEqual(kinds.kind_of(name, classification)[0], want)

    def test_names_tell_apart_what_the_county_files_as_food_service(self):
        self.check(self.GENERAL,
                   canteen=["GOOGLE CAFE ROOT", "Sodexo @ META Redmond", "BUILDING 7", "MS BUILDING 4 - JACKS BBQ", "CROWNE PLAZA SEATTLE-EMPLOYEE CAFETERIA"],
                   corner=["7-ELEVEN STORE #2361-14463E", "ARCO AM/PM", "BALLARD 76", "BOEING FIELD CHEVRON"],
                   market=["AFC ZENSHI @ SAFEWAY #1551", "QFC #881", "RAIN CITY MARKET"],
                   other=["AMC THEATRES FACTORIA 8", "CANTEEN VENDING @ BOEING"])

    def test_misleading_names_stay_places_to_eat(self):
        self.check(self.GENERAL, eat=["CHURCH'S CHICKEN", "T-MOBILE PARK", "Sodexo Live @ Benaroya Hall", "UNIVERSITY INN", "SUBWAY SANDWICHES #53761", "PIZZA HUT 076",
                                      "MARKET DINER", "BUTCHER'S TABLE, THE", "BON APPETIT BAKERY", "FROGLEGS COOKING SCHOOL", "The Breakroom", "EXAMPLE CAFE"])

    def test_the_county_class_decides_schools_trucks_and_stores(self):
        self.assertEqual(kinds.kind_of("EXAMPLE", "School Lunch Program"), ("canteen", "county"))
        self.assertEqual(kinds.kind_of("SAFEWAY TACOS", "Mobile Food Unit"), ("eat", "county"))
        self.assertEqual(kinds.kind_of("EXAMPLE", "Grocery Store"), ("market", "county"))
        self.assertEqual(kinds.kind_of("EXAMPLE", None), ("eat", "county"))

    def test_federal_list_needs_the_same_address_and_name(self):
        table = {"98109": {kinds.key("500 9th Ave N"): [["Example Mart 12", "C"], ["Bakery Example", "M"]]}}
        with unittest.mock.patch.object(kinds, "_stores", lambda: table):
            self.assertEqual(kinds.kind_of("EXAMPLE MART", "Grocery Store", "500 9TH AVE N #2", "98109"), ("corner", "snap"))
            self.assertEqual(kinds.kind_of("OTHER PLACE", "Grocery Store", "500 9TH AVE N", "98109"), ("market", "county"))
            self.assertEqual(kinds.kind_of("EXAMPLE MART", "Grocery Store", "502 9TH AVE N", "98109"), ("market", "county"))
            self.assertEqual(kinds.kind_of("BAKERY EXAMPLE", self.GENERAL, "500 9TH AVE N", "98109"), ("eat", "county"))

    def test_the_label_of_a_permit_can_reveal_a_cafeteria_but_not_split_a_store(self):
        def kind(name, unit):
            return kinds.kind_of(name, self.GENERAL, title=f"{name} - {unit}")[0]
        self.assertEqual(kind("EXAMPLE HOTEL", "EMPLOYEE CAFETERIA"), "canteen")
        self.assertEqual(kind("EXAMPLE MARKET", "DELI"), "market")
        self.assertEqual(kind("T-MOBILE PARK", "Walk Off Market"), "eat")
        self.assertEqual(kind("EXAMPLE HOTEL", "L2 MARKET"), "eat")
        self.assertEqual(kind("EXAMPLE SUSHI", "AT SAFEWAY #519"), "market")

    def test_airport_lounges_are_not_the_bars_beside_them(self):
        def kind(name, code="98158", title=""):
            return kinds.kind_of(name, self.GENERAL, "17801 INTERNATIONAL BLVD", code, title)[0]
        for name in ("ALASKA AIRLINES BOARD ROOM", "ALASKA AIRLINES LOUNGE", "AmEx Centurion Studio @ Seattle Tacoma Airport", "CLUB at SEA", "DELTA SKY CLUB",
                     "Delta Airlines Delta One Lounge (Level 4)", "SODEXO @ UNITED CLUB SEA", "So. SATELITE-BRITISH AIRWAYS TERRACE LOUNGE"):
            self.assertEqual(kind(name), "lounge", name)
        self.assertEqual(kind("Delta Airlines", title="Delta Airlines - DELTA SKY CLUB (LEVEL 3)"), "lounge")
        for name in ("REL'LISH BURGER LOUNGE", "MOUNTAIN ROOM BAR", "VILLAGE PUB"):
            self.assertEqual(kind(name), "eat", name)
        self.assertEqual(kind("STAR BRASS LOUNGE", "98108"), "eat")

    def test_store_list_is_complete(self):
        stores = [s for area in kinds._stores().values() for found in area.values() for s in found]
        self.assertGreater(len(stores), 700)
        self.assertEqual({k for _, k in stores}, set(kinds.FEDERAL))


class PointTests(unittest.TestCase):
    def test_units_share_the_position_of_the_building(self):
        self.assertEqual(points.key("500 9th Ave N, Suite 2", "98109-1234"), ("500 9TH AVE N", "98109"))

    def test_table_is_inside_the_map(self):
        spots = [at for area in points._table().values() for at in area.values() if at]
        self.assertGreater(len(spots), 5000)
        self.assertTrue(all(regions.SEATTLE.contains(*at) for at in spots))


class QuadrantTests(unittest.TestCase):
    def test_direction_after_the_street_name(self):
        def same(a, b):
            return finder.same_street(finder.street(a, True), finder.street(b, True))
        for a, b in [("500 9th Ave N", "500 9TH AVE N #101"), ("4500 NE 45th Street", "4500 NE 45TH ST"),
                     ("1 Bellevue Way Northeast", "1 BELLEVUE WAY NE"), ("500 Broadway E", "500 BROADWAY E")]:
            with self.subTest(a):
                self.assertTrue(same(a, b))
        for a, b in [("500 9th Ave N", "500 9TH AVE S"), ("100 NE 45th St", "100 NW 45TH ST"), ("500 Broadway E", "500 E MADISON ST")]:
            with self.subTest(a):
                self.assertFalse(same(a, b))


class DemoTests(unittest.TestCase):
    def test_fictional_shops_have_the_real_shape(self):
        out = demo.recent("king", 90)
        self.assertEqual({r[7] for r in out["shops"]}, {"Excellent", "Good", "Okay", "Needs To Improve", "Not Rated"})
        for r in out["shops"]:
            seen = demo.health(f"king:{r[0]}")
            self.assertEqual(seen["inspections"][0]["date"], r[10])
        self.assertEqual(demo.find({"county": "king", "text": "1 demo st"})["items"][0]["id"], "king:DEMO1")


if __name__ == "__main__":
    unittest.main()
