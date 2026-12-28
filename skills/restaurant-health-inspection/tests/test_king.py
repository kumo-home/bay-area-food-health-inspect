"""Offline tests for King County, Washington. Synthetic rows in the county's shape."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

from bayarea_health import match, service  # noqa: E402
from bayarea_health.adapters import king  # noqa: E402
from bayarea_health.common import CachedFetcher, Settings  # noqa: E402

FISH = {"business_id": "PFE-PR-1", "name": "EXAMPLE FISH CORP", "program_identifier": "EXAMPLE FISH CORP",
        "address": "500 9TH AVE N", "city": "SEATTLE", "zip_code": "98109", "grade": "Good"}


def visit(serial, day, result="Satisfactory", closed="No", score="0", **violation):
    return {**FISH, "inspection_serial_num": serial, "inspection_date": f"{day}T00:00:00.000", "inspection_score": score,
            "inspection_type": "Routine Inspection/Field Review", "inspection_result": result,
            "inspection_closed_business": closed, "violation_points": "0", **violation}


RED = {"violation_type": "RED", "violation_description": "0600 - Adequate handwashing facilities", "violation_points": "10"}
BLUE = {"violation_type": "BLUE", "violation_description": "3000 - Proper thawing methods used", "violation_points": "3"}
HISTORY = [
    visit("D9", "2099-01-01"),
    visit("D3", "2026-11-19", "Unsatisfactory", "Yes", "13", **RED),
    visit("D3", "2026-11-19", "Unsatisfactory", "Yes", "13", **BLUE),
    visit("D2", "2026-03-01", "Unsatisfactory", "No", "10", **RED),
    visit("D1", "2025-09-19"),
]


class KingTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.asked = []

    def adapter(self, rows):
        settings = Settings()
        settings.cache_path = Path(self.tmp.name) / "c.sqlite3"

        def fetch(url):
            self.asked.append({k: v[0] for k, v in parse_qs(urlparse(url).query).items()})
            return rows

        return king.Adapter(CachedFetcher(settings, fetch=fetch))

    def test_history_groups_rows_and_never_calls_penalties_a_score(self):
        out = service.health("king:PFE-PR-1", 5, {"king": self.adapter(HISTORY)})
        self.assertEqual(out["status"], "ok")
        self.assertEqual([i["result"] for i in out["inspections"]], ["closure", "unsatisfactory", "pass"])
        first = out["inspections"][0]
        self.assertEqual((first["score"], first["penalty_points"], first["red_points"], first["blue_points"]), (None, 13, 10, 3))
        self.assertEqual((first["violations"][0]["code"], first["violations"][0]["critical"], first["violations"][1]["critical"]),
                         ("0600", True, False))
        self.assertEqual(out["inspections"][2]["violations"], [])
        self.assertEqual(out["restaurant"]["rating"], "Good")
        self.assertIsNone(out["restaurant"]["also_listed_as"])
        self.assertTrue(any("future" in w for w in out["warnings"]))
        self.assertEqual(out["latest"]["placard"]["date"], "2026-11-19")
        self.assertEqual([x["kind"] for x in out["source_links"]], ["facility_map", "records_table"])
        for link in out["source_links"]:  # pages for people, never the raw API
            self.assertIn("PFE-PR-1%2", link["url"])
            self.assertNotIn(".json", link["url"])
            self.assertNotIn("dlg=", link["url"])

    def test_bad_ids_are_not_sent(self):
        self.assertEqual(service.health("king:PFE-PR-1' OR 1=1", 5, {"king": self.adapter([])})["status"], "invalid_argument")
        self.assertEqual(self.asked, [])

    def test_the_direction_after_the_street_matters(self):
        rows = [{**FISH, "last_inspection": "2026-11-19T00:00:00.000"},
                {**FISH, "business_id": "PFE-PR-2", "address": "500 9TH AVE S", "last_inspection": "2026-11-19T00:00:00.000"}]
        out = service.find("Example Fish", None, "500 9th Avenue North #3, Seattle, WA 98109", instances={"king": self.adapter(rows)})
        self.assertEqual((out["status"], out["match_level"], out["county"]), ("ok", "confirmed", "king"))
        self.assertEqual(out["candidates"][0]["official_id"], "PFE-PR-1")
        self.assertIn("contains(upper(address),'9TH')", self.asked[0]["$where"])

    def test_the_permit_label_counts_as_a_name(self):
        rows = [{**FISH, "name": "EXAMPLE STADIUM", "program_identifier": "137 STAND - TUTTA BELLA"}]
        out = service.find("Tutta Bella", "Seattle", instances={"king": self.adapter(rows)})
        self.assertEqual(out["match_level"], "named")
        self.assertFalse(any("rename" in w for w in out["warnings"]))

    def test_seatac_is_written_two_ways(self):
        self.adapter([]).search("Pho", "SeaTac", None, 5)
        self.assertIn("SEA TAC", self.asked[0]["$where"])

    def test_recent_normalizes_city_before_filtering(self):
        for city in ("Seattle", "Seattle, WA", "West Seattle"):
            out = service.recent_window(city=city, instances={"king": self.adapter([])}, region="seattle")
            self.assertEqual(out["city"], "Seattle")
            self.assertIn("'SEATTLE'", self.asked[-1]["$where"])
        self.assertEqual(len(self.asked), 1)

    def test_milton_keeps_supported_and_unsupported_counties(self):
        out = service.recent_window(city="Milton", instances={"king": self.adapter([])}, region="seattle")
        self.assertEqual(out["status"], "partial")
        self.assertEqual(out["counties"]["king"]["status"], "ok")
        self.assertEqual(out["counties"]["pierce"]["status"], "not_supported")

    def test_search_filters_future_rows_before_grouping(self):
        self.adapter([]).search("Tea", "Seattle", None, 10)
        self.assertIn("inspection_date<=", self.asked[0]["$where"])

    def test_recent_lists_closures_and_high_red_points(self):
        rows = [{**visit("D3", "2026-11-19", "Unsatisfactory", "Yes", "60"), "red_points": "50"},
                {**visit("D4", "2026-11-18", "Unsatisfactory", "No", "45"), "red_points": "40"}]
        out = service.recent_window("king", since="2026-11-01", until="2026-11-20", instances={"king": self.adapter(rows)})
        self.assertEqual([(i["result"], i["red_points"]) for i in out["items"]], [("closure", 50), ("unsatisfactory", 40)])
        self.assertIn("red_points>=35", self.asked[0]["$having"])


class RegionTests(unittest.TestCase):
    def test_king_answers_only_when_asked_for(self):
        self.assertNotIn("king", service.ADAPTERS)
        self.assertNotIn("king", service.RECENT_COUNTIES)
        self.assertIn("king", service.counties()["supported"])

    def test_border_cities_route_to_both_counties(self):
        for city in ("Auburn", "Pacific", "Enumclaw", "Milton"):
            self.assertCountEqual(service.route_city(city)["counties"], ["king", "pierce"])
        self.assertEqual(service.route_city("Bothell")["counties"], ["king", "snohomish"])

    def test_the_state_decides(self):
        for city, county in [("Seattle", "king"), ("Bellevue, WA 98004", "king"), ("Auburn", "king"), ("Fremont", "alameda"),
                             ("Fremont, CA", "alameda"), ("Everett", "snohomish"), ("Tacoma, WA", "pierce")]:
            self.assertEqual(service.route_city(city).get("county"), county, city)
        for city in ("Auburn, CA 95603", "Fremont, WA", "Napa, WA"):
            self.assertEqual(service.route_city(city)["status"], "unknown_city", city)
        self.assertEqual(service.split_address("1 Main St, Auburn, CA 95603")[1], None)
        self.assertEqual(service.split_address("1 Fremont Ave N, Seattle, WA 98103")[1], "SEATTLE")

    def test_streets(self):
        def same(a, b):
            return match.same_street(match.street(a, True), match.street(b, True))

        for a, b in [("2746 Northeast 45th Street", "2746 NE 45TH ST"), ("500 9th Ave N", "500 9TH AVE N"),
                     ("1 First Ave S", "1 1ST AVE S"), ("9 Broadway East", "9 BROADWAY E"), ("500 9th Ave", "500 9TH AVE N")]:
            self.assertTrue(same(a, b), (a, b))
        for a, b in [("500 9th Ave N", "500 9TH AVE S"), ("9 Broadway E", "9 BROADWAY N"), ("1 NE 8th St", "1 NW 8TH ST")]:
            self.assertFalse(same(a, b), (a, b))
        self.assertEqual((match.unit("500 9th Ave N", True), match.unit("500 9th Ave N #3", True), match.unit("5 B ST A", True)),
                         ("", "3", "A"))


if __name__ == "__main__":
    unittest.main()
