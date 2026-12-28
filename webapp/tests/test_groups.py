"""Offline tests for putting the permits of one place together. Names follow the patterns of the county's data."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))

import server  # noqa: E402, F401  Adds the shared lookup core to the path.
import groups  # noqa: E402
import ratings  # noqa: E402


def permits(*rows, spot=(47.6, -122.3)):
    """(name, label of the permit, type, food truck)"""
    out = []
    for n, r in enumerate(rows):
        name, unit, kind, mobile = (*r, *("", "eat", False)[len(r) - 1:])
        out.append({"id": f"P{n}", "spot": spot, "name": name, "unit": unit, "title": ratings.title(name, unit), "type": kind, "mobile": mobile})
    return out


def found(*rows):
    """[(name of the place, type, its units)]"""
    places, member = groups.find(permits(*rows))
    return [(name, kind, [unit for at, unit in (member[k] for k in sorted(member)) if at == n]) for n, (name, kind) in enumerate(places)]


class GroupTests(unittest.TestCase):
    def test_departments_and_counters_of_a_supermarket(self):
        self.assertEqual(found(("SAFEWAY STORE #1477", "SAFEWAY #1477 - DELI", "market"), ("SAFEWAY STORE #1477", "MEAT/SEA FOOD", "market"),
                               ("STARBUCKS @ SAFEWAY #01477", "", "market"), ("AFC SUSHI @ SAFEWAY #1477", "", "market"), ("SAFEWAY STORE #1477", "", "market"),
                               ("CANTEEN VENDING @ SAFEWAY", "", "other")),
                         [("Safeway #1477", "market", ["@deli", "@meatfish", "@starbucks", "@sushi", "", "@vending"])])
        self.assertEqual(found(("FRED MEYER #608", "BAKERY", "market"), ("SNOWFOX - FM608", "", "eat")), [("Fred Meyer #608", "market", ["@bakery", "@sushi"])])

    def test_neighbors_stay_apart(self):
        self.assertEqual(found(("THAI HOUSE",), ("PHO HOUSE",), ("CANTEEN VENDING",), ("SAFEWAY #1", "DELI", "market")), [])
        self.assertEqual(groups.find([*permits(("SUBWAY",)), *({**p, "id": "Q"} for p in permits(("SUBWAY",), spot=(47.7, -122.3)))]), ([], {}))
        self.assertEqual(groups.find(permits(("SUBWAY",), ("SUBWAY",), spot=None)), ([], {}))

    def test_offices_and_vending_rooms(self):
        self.assertEqual(found(("AVANTI MARKETS NW @ AMAZON BFI4", "", "other"), ("AVANTI MARKETS NW @ AMAZON BFI4", "2ND FLOOR", "other"), ("AVANTI MARKETS NW @ AMAZON BF14", "", "other")),
                         [("AMAZON BFI4", "other", ["@vending", "@vending 2ND FLOOR", "@vending AMAZON BF14"])])
        self.assertEqual(found(("CANTEEN VENDING @ BOEING 4-82", "", "other"), ("CANTEEN VENDING @ BOEING 4-21", "", "other")), [("BOEING", "other", ["@vending 4-82", "@vending 4-21"])])
        self.assertEqual(found(("BUILDING 6", "FOOD HALL 6", "canteen"), ("BUILDING 6", "CRAFT 75", "canteen"), ("MS BUILDING 6", "PINKABELLA", "canteen")),
                         [("BUILDING 6", "canteen", ["FOOD HALL 6", "CRAFT 75", "PINKABELLA"])])

    def test_a_food_truck_is_a_place_of_its_own_but_a_stadium_cart_is_not(self):
        self.assertEqual(found(("DOCK AND DRINK",), ("DOCK AND DRINK", "KC996", "eat", True)), [])
        self.assertEqual(found(("PIONEER GRILL@VARAMINI COMMISSARY", "", "eat", True), ("BURGER@VARAMINI COMMISSARY", "", "eat", True)), [])
        self.assertEqual(found(("LEVY @ LUMEN FIELD", "STAND 1"), ("LEVY @ LUMEN FIELD", "BAR CART (KC1322)", "eat", True))[0][:2], ("LUMEN FIELD", "eat"))

    def test_a_place_has_one_type_and_keeps_the_spelling(self):
        self.assertEqual(found(("CENTRAL CO-OP", "", "market"), ("CENTRAL CO-OP", "DELI", "market"), ("CENTRAL CO-OP", "CAFE", "eat")), [("CENTRAL CO-OP", "market", ["", "@deli", "CAFE"])])
        self.assertEqual(found(("COURTYARD BY MARRIOTT",), ("COURTYARD BY MARRIOTT", "GROCERY", "market")), [("COURTYARD BY MARRIOTT", "eat", ["", "GROCERY"])])

    def test_what_every_stand_repeats_is_left_out(self):
        self.assertEqual(found(*(("LEVY @ LUMEN FIELD", f"LUMEN FIELD - STAND {n}") for n in range(3)))[0][2], ["STAND 0", "STAND 1", "STAND 2"])

    def test_order_does_not_matter(self):
        rows = permits(("QFC #1", "DELI", "market"), ("QFC #1", "BAKERY", "market"), ("GOOGLE", "CAFE A", "canteen"), ("GOOGLE", "CAFE B", "canteen"))
        self.assertEqual(groups.find(rows), groups.find(rows[::-1]))


if __name__ == "__main__":
    unittest.main()
