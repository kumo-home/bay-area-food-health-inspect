"""Offline test for finding restaurants by name and address, using synthetic data."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))

import server  # noqa: E402
import finder  # noqa: E402
from bayarea_health.common import SourceError  # noqa: E402


def same(a, b):
    return finder.same_street(finder.street(a), finder.street(b))


class StreetTests(unittest.TestCase):
    def test_spellings_of_one_address(self):
        for typed, official in [("10123 North Wolfe Road", "10123 N WOLFE RD 2074"), ("112 S B St", "112 S B ST"), ("112 B St", "112 S B ST"),
                                ("2855 Stevens Creek Blvd", "2855 STEVENS CREEK BL # 2160"), ("60 Third Ave", "60 03RD AVE"),
                                ("1929 Broadway", "1929 BROADWAY A"), ("1 Embarcadero", "1 THE EMBARCADERO"), ("180 El Camino Real", "180 EL CAMINO REAL"),
                                ("1240 Norie", "1240 NORIEGA ST"), ("101 Main St", "101-105 MAIN ST"), ("517 O'Farrell St", "517 O FARRELL ST")]:
            with self.subTest(typed):
                self.assertTrue(same(typed, official))

    def test_different_addresses(self):
        for typed, official in [("112 S B St", "112 N B ST"), ("112 B St", "1125 B ST"), ("10 Main St", "10 MAIN AV"), ("112 S B St", "112 S BAY ST")]:
            with self.subTest(typed):
                self.assertFalse(same(typed, official))

    def test_trailing_city(self):
        for text, out in [("112 S B St, San Mateo, CA 94401", ("112 S B St", "SAN MATEO")), ("10123 N Wolfe Rd Cupertino", ("10123 N Wolfe Rd", "CUPERTINO")),
                          ("Kajiken San Mateo", ("Kajiken", "SAN MATEO")), ("900 The Alameda", ("900 The Alameda", "")),
                          ("345 W San Carlos", ("345 W San Carlos", "")), ("1 Mission St South San Francisco", ("1 Mission St", "SOUTH SAN FRANCISCO"))]:
            with self.subTest(text):
                self.assertEqual(finder.split_city(text), out)


class Table:
    """Fake Santa Clara store table"""
    ROWS = [("PR1", "HAI DI LAO", "19409 STEVENS CREEK BL", "CUPERTINO"), ("PR2", "7 LEAVES CAFE", "11111 N WOLFE RD", "CUPERTINO"),
            ("PR3", "MC DONALD'S-1060", "1060 RENGSTORFF AV", "MOUNTAIN VIEW"), ("PR4", "TASTE OF FREMONT", "7 MAIN ST", "SAN JOSE")]

    def __init__(self, down=False):
        self.down, self.asked = down, []

    def _query(self, table, params, sources, warnings):
        self.asked.append(params["$where"])
        if self.down:
            raise SourceError("down")
        return [dict(zip(("business_id", "name", "address", "city"), r)) for r in self.ROWS]


class Portal:
    def __init__(self):
        self.asked = []

    def search(self, name, city, address, limit):
        self.asked.append((name, address))
        rows = [("1", "KAJIKEN USA", "112 S B ST", "Permitted"), ("2", "TOWADA SUSHI", "112 S B ST", "Closed"), ("3", "OTHER", "112 N ELM ST", "Permitted")]
        return {"status": "ambiguous", "has_more": False, "candidates": [
            {"official_id": i, "name": n, "address": a, "city": "SAN MATEO", "permit_status": s} for i, n, a, s in rows]}


class FindTests(unittest.TestCase):
    def names(self, text, table=None, **kw):
        out = finder.find(text, "santa_clara", instances={"santa_clara": table or Table()}, **kw)
        return [i["name"] for i in out["items"]], out["near"]

    def test_typed_city_leaves_out_the_same_address_elsewhere(self):
        table = Table()
        table.ROWS = [("PR1", "EYLAN", "500 EL CAMINO REAL", "SAN JOSE"), ("PR2", "SHELL", "500 EL CAMINO REAL", "SUNNYVALE")]
        self.assertEqual(self.names("500 El Camino Real, San Jose", table)[0], ["EYLAN"])
        self.assertEqual(self.names("500 El Camino Real", table)[0], ["EYLAN", "SHELL"])
        self.assertEqual(self.names("500 El Camino Real, Santa Clara", table)[0], ["EYLAN", "SHELL"])

    def test_highway_spellings(self):
        for text in ("11180 CA-1", "11180 Highway 1", "11180 Hwy 1", "11180 SR 1"):
            self.assertTrue(finder.same_street(finder.street(text), finder.street("11180 STATE ROUTE 1")), text)
        self.assertFalse(finder.same_street(finder.street("11180 CA-12"), finder.street("11180 STATE ROUTE 1")))
        self.assertEqual(finder.street("270 Cabrillo Hwy S").core, "CABRILLO")

    def test_near_names_ask_for_the_word_that_is_not_a_kind(self):
        table = Table()
        table.ROWS = [("PR9", "RINTARO", "82 14TH ST", "SAN JOSE")]
        self.assertEqual(self.names("Izakaya Rintaro", table), (["RINTARO"], True))
        self.assertIn("R%I%N%T%A%R%O", table.asked[-1])
        self.assertNotIn("I%Z%A%K%A%Y%A", table.asked[-1])

    def test_names_ignore_spaces_and_punctuation(self):
        self.assertEqual(self.names("haidilao"), (["HAI DI LAO"], False))
        self.assertEqual(self.names("McDonald’s"), (["MC DONALD'S-1060"], False))
        self.assertEqual(self.names("Haidilao Hot Pot"), (["HAI DI LAO"], True))
        self.assertEqual(self.names("Taste of Fremont"), (["TASTE OF FREMONT"], False))
        self.assertEqual(self.names("no such place"), ([], False))
        self.assertEqual(self.names("Fremont Yacht Club"), ([], False))  # Same city name doesn't count as similar

    def test_name_starting_with_a_number(self):
        self.assertEqual(self.names("7 Leaves"), (["7 LEAVES CAFE"], False))
        self.assertEqual(self.names("7 Main"), (["TASTE OF FREMONT"], False))

    def test_city_limits_the_search(self):
        table = Table()
        self.assertEqual(self.names("112 S B St, San Mateo", table), ([], False))
        self.assertEqual(table.asked, [])
        self.assertEqual(self.names("7 Leaves Cupertino")[0], ["7 LEAVES CAFE"])
        self.assertEqual(self.names("haidilao san jose")[0], [])

    def test_typed_text_cannot_break_out_of_the_query(self):
        table = Table()
        finder.find("x' OR 1=1 --", "santa_clara", instances={"santa_clara": table})
        self.assertTrue(table.asked)
        for where in table.asked:
            self.assertEqual((where.count("'"), "1=1" in where), (2, False))

    def test_outage_and_chinese_are_not_reported_as_missing(self):
        out = finder.find("haidilao", "santa_clara", instances={"santa_clara": Table(down=True)})
        self.assertEqual(out["status"], "source_unavailable")
        self.assertEqual(finder.find("海底捞", "santa_clara", instances={})["status"], "need_english")

    def test_portal_address_puts_closed_permits_last_and_marks_the_same_name(self):
        portal = Portal()
        out = finder.find("112 South B Street", "san_mateo", "Kajiken", instances={"san_mateo": portal})
        self.assertEqual([(i["name"], i["closed"], i["same"]) for i in out["items"]], [("KAJIKEN USA", False, True), ("TOWADA SUSHI", True, False)])
        self.assertEqual(portal.asked, [(None, "112")])

    def test_short_numbers_ask_contra_costa_by_street(self):
        portal = Portal()
        finder.find("1 Broadway Plaza", "contra_costa", instances={"contra_costa": portal})
        self.assertEqual(portal.asked[0], (None, "BROADWAY"))

    def test_request_is_checked(self):
        for body in (None, {}, {"text": " ", "county": "marin"}, {"text": "x" * 151, "county": "marin"}, {"text": "pho", "county": "napa"}):
            with self.subTest(str(body)[:30]), self.assertRaises(server.BadRequest):
                server.find_place(body)

    def test_non_food_permits_are_left_out(self):
        for kind, food in [("H31 - TOBACCO SALES - ANNUAL LICENSE FEE", False), ("H67 - MASSAGE ESTABLISHMENT", False), ("H42 - PET SHOP - OVERNIGHT", False),
                           ("H25 - RESTAURANT 1,000 - 2,000 SQFT", True), ("H07 - RETAIL MKTS W/FOOD PREP (UNDER 5001)", True)]:
            self.assertEqual(not finder.NOT_FOOD.search(kind), food)


if __name__ == "__main__":
    unittest.main()
