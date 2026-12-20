"""Offline tests with synthetic timelines. Run: python3 -m unittest discover -s tools/timeline-restaurants/tests"""

from __future__ import annotations

import asyncio
import csv
import json
import sys
import tempfile
import unittest
from datetime import date, timezone
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

import query_with_skill  # noqa: E402
import report  # noqa: E402
import timeline_restaurants as tr  # noqa: E402

IOS = [
    {"startTime": "2026-11-01T12:00:00.000-07:00", "endTime": "2026-11-01T13:00:00.000-07:00",
     "visit": {"hierarchyLevel": "0", "probability": "0.9",
               "topCandidate": {"placeID": "P_NOODLE", "semanticType": "Unknown",
                                "placeLocation": "geo:37.300000,-121.900000"}}},
    {"startTime": "2026-11-01T12:00:00.000-07:00", "endTime": "2026-11-01T13:00:00.000-07:00",
     "visit": {"hierarchyLevel": "1",
               "topCandidate": {"placeID": "P_MALL", "placeLocation": "geo:37.3001,-121.9001"}}},
    {"startTime": "2026-11-02T08:00:00.000-07:00", "endTime": "2026-11-02T18:00:00.000-07:00",
     "visit": {"hierarchyLevel": "0",
               "topCandidate": {"placeID": "P_WORK", "semanticType": "Inferred Work",
                                "placeLocation": "geo:37.400000,-122.000000"}}},
    {"startTime": "2026-11-02T12:00:00.000-07:00", "endTime": "2026-11-02T12:40:00.000-07:00",
     "visit": {"hierarchyLevel": "0",
               "topCandidate": {"placeID": "P_CAFETERIA", "semanticType": "Unknown",
                                "placeLocation": "geo:37.400500,-122.000500"}}},
    {"startTime": "2026-11-03T12:00:00.000-07:00", "endTime": "2026-11-03T12:05:00.000-07:00",
     "visit": {"hierarchyLevel": "0",
               "topCandidate": {"placeID": "P_GAS", "placeLocation": "geo:37.31,-121.91"}}},
    {"startTime": "2026-11-04T19:00:00.000-07:00", "endTime": "2026-11-04T20:30:00.000-07:00",
     "visit": {"hierarchyLevel": "0",
               "topCandidate": {"placeID": "P_LA", "placeLocation": "geo:34.05,-118.24"}}},
    {"startTime": "2026-11-05T19:00:00.000-08:00", "endTime": "2026-11-05T20:00:00.000-08:00",
     "visit": {"hierarchyLevel": "0",
               "topCandidate": {"placeID": "P_NOODLE", "placeLocation": "geo:37.300000,-121.900000"}}},
    {"startTime": "2026-11-05T20:00:00.000-08:00", "endTime": "2026-11-05T20:30:00.000-08:00",
     "activity": {"topCandidate": {"type": "in passenger vehicle"}}},
]
ANDROID = {"semanticSegments": [
    {"startTime": "2026-10-01T18:00:00.000-07:00", "endTime": "2026-10-01T19:10:00.000-07:00",
     "visit": {"hierarchyLevel": 0, "probability": 0.8,
               "topCandidate": {"placeId": "P_NOODLE", "semanticType": "UNKNOWN",
                                "placeLocation": {"latLng": "37.3000000°, -121.9000000°"}}}},
    {"startTime": "2026-10-02T00:00:00.000-07:00", "endTime": "2026-10-02T08:00:00.000-07:00",
     "visit": {"hierarchyLevel": 0,
               "topCandidate": {"placeId": "P_HOME", "semanticType": "INFERRED_HOME",
                                "placeLocation": {"latLng": "37.35°, -121.95°"}}}},
    {"startTime": "2026-10-02T08:00:00.000-07:00", "endTime": "2026-10-02T08:30:00.000-07:00",
     "timelinePath": [{"point": "37.35°, -121.95°", "time": "2026-10-02T08:00:00.000-07:00"}]},
], "rawSignals": [], "userLocationProfile": {}}
TAKEOUT = {"timelineObjects": [
    {"placeVisit": {"location": {"latitudeE7": 377946000, "longitudeE7": -1224194000, "placeId": "P_SF",
                                 "address": "199 Gough St\nSan Francisco, CA 94102\nUSA",
                                 "name": "Rich Table", "locationConfidence": 90},
                    "duration": {"startTimestamp": "2022-05-01T02:00:00Z", "endTimestamp": "2022-05-01T03:30:00Z"}}},
    {"placeVisit": {"location": {"latitudeE7": 377000000, "longitudeE7": -1224000000, "placeId": "P_TH",
                                 "semanticType": "TYPE_HOME", "name": "Home"},
                    "duration": {"startTimestampMs": "1651370400000", "endTimestampMs": "1651413600000"}}},
    {"activitySegment": {"distance": 100}},
]}

CACHE = {
    "P_NOODLE": {"displayName": {"text": "Example Noodle House"}, "primaryType": "chinese_restaurant",
                 "formattedAddress": "1234 Example Ave #5, San Jose, CA 95129, USA", "types": ["restaurant"]},
    "P_CAFETERIA": {"displayName": {"text": "Office Cafe"}, "primaryType": "cafe",
                    "formattedAddress": "1 Office Way, Sunnyvale, CA 94089, USA"},
    "P_MALL": {"displayName": {"text": "Example Mall"}, "primaryType": "shopping_mall",
               "types": ["shopping_mall", "food"], "formattedAddress": "2 Mall Rd, San Jose, CA 95128, USA"},
    "P_GONE": {"_error": 404},
}


def write(tmp: Path, name: str, data) -> Path:
    path = tmp / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data), encoding="utf-8")
    return path


class ParseTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)

    def test_three_formats_are_detected(self):
        fmt, visits = tr.load_visits(write(self.dir, "ios.json", IOS))
        self.assertEqual(fmt, "ios")
        self.assertNotIn("P_MALL", {v.place_id for v in visits})  # level-1 container skipped
        fmt, visits = tr.load_visits(write(self.dir, "android.json", ANDROID))
        self.assertEqual((fmt, len(visits)), ("android", 2))
        self.assertEqual((visits[0].lat, visits[0].lng), (37.3, -121.9))
        self.assertEqual(visits[1].semantic, "home")
        folder = self.dir / "Semantic Location History"
        write(folder / "2022", "2022_MAY.json", TAKEOUT)
        fmt, visits = tr.load_visits(folder)
        self.assertEqual(fmt, "takeout")
        self.assertEqual((visits[0].name, visits[0].address), ("Rich Table", "199 Gough St, San Francisco, CA 94102, USA"))
        self.assertEqual(visits[1].semantic, "home")
        self.assertEqual(visits[1].start.tzinfo, timezone.utc)

    def test_unknown_file_is_rejected(self):
        with self.assertRaises(ValueError):
            tr.load_visits(write(self.dir, "x.json", {"foo": 1}))

    def test_filters(self):
        _, visits = tr.load_visits(write(self.dir, "ios.json", IOS))
        places, stats = tr.select_places(visits, min_minutes=15, region="bay", since=None, until=None,
                                         near_work_m=300, tz=None)
        self.assertEqual(set(places), {"P_NOODLE"})
        self.assertEqual(len(places["P_NOODLE"].visits), 2)
        self.assertEqual((stats["skip_home_work"], stats["skip_short"], stats["skip_region"],
                          stats["skip_near_work"]), (1, 1, 1, 1))
        places, _ = tr.select_places(visits, min_minutes=15, region="all", since=date(2026, 11, 5),
                                     until=None, near_work_m=0, tz=None)
        self.assertEqual(set(places), {"P_NOODLE"})

    def test_split_address(self):
        self.assertEqual(tr.split_address("898 S Bascom Ave, San Jose, CA 95128, USA"), ("898 S Bascom Ave", "San Jose"))
        self.assertEqual(tr.split_address("Westfield, 2855 Stevens Creek Blvd #1096, Santa Clara, CA 95050, USA"),
                         ("Westfield, 2855 Stevens Creek Blvd #1096", "Santa Clara"))
        self.assertEqual(tr.split_address(""), ("", ""))

    def test_food_classification_prefers_primary_type(self):
        self.assertTrue(tr.is_food(CACHE["P_NOODLE"]))
        self.assertFalse(tr.is_food(CACHE["P_MALL"]))
        self.assertIsNone(tr.is_food(CACHE["P_GONE"]))


class CliTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)
        self.cache = write(self.dir, "cache.json", CACHE)

    def run_cli(self, *args) -> int:
        with mock.patch.object(tr, "fetch_place", side_effect=AssertionError("no network in tests")):
            return tr.main([*map(str, args), "--cache", str(self.cache)])

    def test_cached_run_writes_restaurants_only(self):
        out = self.dir / "out.csv"
        timeline = write(self.dir, "ios.json", IOS)
        self.assertEqual(self.run_cli(timeline, "--out", out, "--no-api", "--region", "all", "--exclude-near-work", "300"), 0)
        with out.open() as f:
            rows = list(csv.DictReader(f))
        self.assertEqual([r["name"] for r in rows], ["Example Noodle House"])
        self.assertEqual((rows[0]["street"], rows[0]["city"], rows[0]["visits"]), ("1234 Example Ave #5", "San Jose", "2"))

    def test_public_output_has_no_visit_data(self):
        out = self.dir / "pub.csv"
        self.run_cli(write(self.dir, "ios.json", IOS), "--out", out, "--no-api", "--public")
        with out.open() as f:
            header = next(csv.reader(f))
        self.assertFalse({"visits", "first_visit", "last_visit", "lat", "lng"} & set(header))

    def test_missing_key_stops_for_formats_without_names(self):
        timeline = write(self.dir, "android.json", {"semanticSegments": [{
            "startTime": "2026-10-01T18:00:00-07:00", "endTime": "2026-10-01T19:00:00-07:00",
            "visit": {"hierarchyLevel": 0, "topCandidate": {"placeId": "P_NEW",
                                                             "placeLocation": {"latLng": "37.3°, -121.9°"}}}}]})
        with mock.patch.dict("os.environ", {}, clear=True), mock.patch.object(tr, "load_dotenv"):
            self.assertEqual(self.run_cli(timeline, "--out", self.dir / "o.csv"), 2)

    def test_takeout_without_key_uses_its_own_names(self):
        out = self.dir / "t.csv"
        timeline = write(self.dir, "t.json", TAKEOUT)
        with mock.patch.dict("os.environ", {}, clear=True), mock.patch.object(tr, "load_dotenv"):
            self.assertEqual(self.run_cli(timeline, "--out", out), 0)
        with out.open() as f:
            rows = list(csv.DictReader(f))
        self.assertEqual([(r["name"], r["city"]) for r in rows], [("Rich Table", "San Francisco")])


class BatchTests(unittest.TestCase):
    ROWS = [
        {"name": "Missing", "street": "1 Example Ave"},
        {"name": "Empty", "city": ""},
        {"name": "Blank", "city": "  \t "},
        {"name": "Single only", "city": "Walnut  Creek"},
        {"name": "Allowed", "city": "San Jose"},
    ]

    def check_summary(self, rows):
        self.assertEqual([r["name"] for r in rows], [r["name"] for r in self.ROWS])
        self.assertEqual([r["status"] for r in rows], ["skipped"] * 4 + ["not_found"])
        for r in rows[:3]:
            self.assertIn("补齐 city", r["note"])
        self.assertEqual(rows[3]["link"], report.CONTRA_COSTA_PORTAL)

    def test_skill_batch_never_runs_cityless_or_contra_costa_lookup(self):
        with mock.patch.object(report, "read_restaurants", return_value=self.ROWS), \
                mock.patch.object(report, "write") as write_summary, \
                mock.patch.object(query_with_skill.subprocess, "run") as run:
            run.return_value.stdout = '{"status":"not_found"}'
            query_with_skill.main(["synthetic.csv", "--delay", "0"])
            run.assert_called_once()
            cmd = run.call_args.args[0]
            self.assertEqual(cmd[cmd.index("--city") + 1], "San Jose")
            self.check_summary(write_summary.call_args.args[0])

    def test_mcp_batch_never_calls_cityless_or_contra_costa_lookup(self):
        # Keep this suite usable with the standard library alone.
        mcp = mock.MagicMock()
        client = mcp.Client.return_value.__aenter__.return_value
        client.list_tools = mock.AsyncMock(return_value=mock.Mock(tools=[]))
        client.call_tool = mock.AsyncMock(return_value=mock.Mock(structured_content={"status": "not_found"}))
        with mock.patch.dict(sys.modules, {"mcp": mcp}):
            import query_with_mcp

            rows = asyncio.run(query_with_mcp.run(self.ROWS, history=5, delay=0))
        client.call_tool.assert_awaited_once_with("lookup_restaurant", {
            "name": "Allowed", "city": "San Jose", "max_facilities": 3, "history_limit": 5,
        })
        self.check_summary(rows)


def facility(rid, name, address, inspections, links=("https://example.org/r.pdf",)):
    return {"status": "ok", "county": "santa_clara",
            "restaurant": {"restaurant_id": rid, "name": name, "address": address, "county": "santa_clara"},
            "inspections": inspections,
            "source_links": [{"date": None, "kind": "official_pdf", "url": u} for u in links]}


class ReportTests(unittest.TestCase):
    ROW = {"name": "Example Noodle House", "street": "1234 Example Ave #5", "city": "San Jose"}

    def test_picks_branch_by_street_number_and_summarizes(self):
        result = {"status": "ok", "county": "santa_clara", "facilities": [
            facility("scc:1", "EXAMPLE NOODLE", "99 OTHER ST", [{"date": "2026-12-01", "result": "pass", "score": 99}]),
            facility("scc:2", "EXAMPLE NOODLE", "1234 EXAMPLE AV", [
                {"date": "2026-12-03", "result": "pass", "score": None},
                {"date": "2026-11-20", "result": "closure", "score": 70.0},
                {"date": "2025-11-01", "result": "conditional_pass", "score": 80}]),
        ]}
        s = report.summarize(self.ROW, result)
        self.assertEqual((s["official_address"], s["latest_placard"], s["latest_score"]),
                         ("1234 EXAMPLE AV", "🟢 绿牌", ""))
        self.assertEqual((s["problem_inspections"], s["last_problem_date"]), (2, "2026-11-20"))
        self.assertEqual(s["link"], "https://example.org/r.pdf")

    def test_google_dropped_leading_digit_still_matches(self):
        row = {"name": "Mrs. Fields", "street": "855 Stevens Creek Blvd Ste 1096", "city": "Santa Clara"}
        result = {"status": "ok", "facilities": [
            facility("scc:3", "MRS FIELDS", "2855 STEVENS CREEK BL # 1096", [{"date": "2026-10-13", "result": "pass"}])]}
        self.assertEqual(report.summarize(row, result)["official_name"], "MRS FIELDS")

    def test_ambiguous_and_unsupported(self):
        two = {"status": "ok", "facilities": [facility("a", "X", "1 A ST", [{}]), facility("b", "X", "2 B ST", [{}])]}
        self.assertEqual(report.summarize(self.ROW, two)["status"], "ambiguous")
        napa = {"status": "unsupported_county", "where_to_look": "Napa County Environmental Health"}
        self.assertIn("Napa", report.summarize(self.ROW, napa)["note"])

    def test_contra_costa_is_skipped(self):
        self.assertTrue(report.is_contra_costa({"city": "Walnut  creek"}))
        self.assertFalse(report.is_contra_costa({"city": "San Jose"}))

    def test_write_csv_and_markdown(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "summary"
            report.write([{"name": "A", "city": "B", "status": "ok", "latest_placard": "🟢 绿牌",
                           "link": "https://x"}], out)
            self.assertIn("[链接](https://x)", out.with_suffix(".md").read_text())
            with out.with_suffix(".csv").open() as f:
                self.assertEqual(next(csv.DictReader(f))["name"], "A")


if __name__ == "__main__":
    unittest.main()
