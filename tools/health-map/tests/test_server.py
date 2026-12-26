"""Offline tests with synthetic data. Run python3 -m unittest discover -s tools/health-map/tests."""

import json
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import server  # noqa: E402
import estimate  # noqa: E402


def item(rid, day, result, **extra):
    return {"restaurant_id": rid, "county": "santa_clara", "name": rid, "address": "1 Example St",
            "city": "San Jose", "date": day, "result": result, "latitude": 37.3, "longitude": -121.9, **extra}


class FakeAdapter:
    county = "santa_clara"
    id_prefix = "scc"

    def __init__(self, items=(), latest=None):
        self.items, self.latest, self.searches = list(items), latest, []

    def recent(self, since, until, city, problems_only):
        return {"status": "ok", "items": [dict(i, key=str(n)) for n, i in enumerate(self.items)], "sources": [], "warnings": []}

    def coverage(self):
        return {"status": "ok", "latest_inspection_date": self.latest}

    def search(self, name, city, address, limit):
        self.searches.append((name, city, address))
        return {"status": "ok", "candidates": [{"restaurant_id": "scc:PR1", "name": "EXAMPLE", "address": "1 EXAMPLE ST"}],
                "sources": [], "warnings": []}

    def health(self, official_id, history):
        return {"status": "ok", "restaurant": {"restaurant_id": "scc:PR1", "name": "EXAMPLE", "address": "1 EXAMPLE ST"},
                "inspections": [
                    {"date": "2026-12-05", "result": "pass", "score": None, "comment": "Email owner@example.com", "violations": []},
                    {"date": "2026-12-01", "result": "conditional_pass", "score": 74, "violations": []}],
                "sources": [], "warnings": []}


class FakeGeocoder:
    def __init__(self):
        self.asked = []

    def locate(self, address, city):
        self.asked.append((address, city))
        return 37.4, -122.0


TIMELINE = [
    {"startTime": "2026-11-01T12:00:00-08:00", "endTime": "2026-11-01T13:00:00-08:00",
     "visit": {"hierarchyLevel": "0", "topCandidate": {"placeID": pid, "semanticType": "Unknown", "placeLocation": "geo:37.3,-121.9"}}}
    for pid in ("P_KNOWN", "P_NEW", "P_SHOP")
]
PLACE = {"displayName": {"text": "Example Noodle"}, "primaryType": "chinese_restaurant",
         "formattedAddress": "1 Example St, San Jose, CA 95129, USA"}


class RecentTests(unittest.TestCase):
    def test_groups_by_restaurant_and_keeps_newest(self):
        fake = FakeAdapter([item("scc:A", "2026-12-01", "closure"), item("scc:A", "2026-12-04", "conditional_pass", score=70)])
        geo = FakeGeocoder()
        out = server.recent("santa_clara", 30, geo, {"santa_clara": fake})
        self.assertEqual(len(out["items"]), 1)
        row = out["items"][0]
        self.assertEqual((row["result"], row["worst"], row["count"], row["score"]), ("conditional_pass", "closure", 2, 70))
        self.assertEqual(geo.asked, [])

    def test_later_pass_is_marked(self):
        fake = FakeAdapter([item("scc:A", "2026-12-01", "closure"), item("scc:B", "2026-12-01", "closure")])
        fake._query = lambda dataset, params, *_: [
            {"business_id": "A", "date": "20261203", "result": "G"},
            {"business_id": "B", "date": "20261201", "result": "G"}]  # No known order within the same day.
        rows = {r["id"]: r for r in server.recent("santa_clara", 30, FakeGeocoder(), {"santa_clara": fake})["items"]}
        self.assertEqual((rows["scc:A"]["passed_on"], rows["scc:B"]["passed_on"]), ("2026-12-03", None))

    def test_bad_coordinates_are_geocoded_and_marked(self):
        fake = FakeAdapter([item("scc:A", "2026-12-01", "closure", latitude=0, longitude=0)])
        row = server.recent("santa_clara", 30, FakeGeocoder(), {"santa_clara": fake})["items"][0]
        self.assertEqual((row["lat"], row["approx"]), (37.4, True))

    def test_empty_list_reports_newest_date(self):
        out = server.recent("santa_clara", 30, FakeGeocoder(), {"santa_clara": FakeAdapter(latest="2026-07-02")})
        self.assertEqual(out["latest_inspection_date"], "2026-07-02")

    def test_contra_costa_is_never_queried(self):
        with self.assertRaises(server.BadRequest):
            server.recent("contra_costa", 30, FakeGeocoder())
        with self.assertRaises(server.BadRequest):
            server.health("cc:abc")
        out = server.lookup({"name": "X", "city": "Walnut Creek", "street": "1 Main St"})
        self.assertEqual((out["status"], out["county"]), ("skipped", "contra_costa"))


class LookupTests(unittest.TestCase):
    def test_score_comes_from_the_scored_inspection(self):
        fake = FakeAdapter()
        out = server.lookup({"name": "Example", "city": "San Jose", "street": "1 Example St", "last_visit": "2026-11-01"},
                            {"santa_clara": fake})
        self.assertEqual((out["result"], out["date"]), ("pass", "2026-12-05"))
        self.assertEqual((out["score"], out["score_date"], out["problems"]), (74, "2026-12-01", 1))
        self.assertEqual(fake.searches, [(None, "San Jose", "1 Example St")])  # by address, names compared locally

    def test_emails_are_hidden(self):
        out = server.health("scc:PR1", {"santa_clara": FakeAdapter()})
        self.assertNotIn("@", json.dumps(out))


def visit(result, items, day="2026-12-01", kind="Routine", **extra):
    return {"date": day, "type": kind, "result": result, "score": None,
            "violations": [{"form_item": {"item": n}} for n in items], **extra}


class EstimateTests(unittest.TestCase):
    def one(self, county, insp):
        estimate.annotate(county, [insp])
        return insp["estimate"]

    def test_marked_majors_follow_the_rule(self):
        insp = visit("conditional_pass", [5, 7, 14, 45], major_violation_found=True)
        insp["violations"][0]["critical"] = insp["violations"][1]["critical"] = True
        self.assertEqual(self.one("marin", insp), {"score": 79, "low": 79, "high": 79, "basis": "marked"})

    def test_marked_yellow_with_one_major_has_no_number(self):
        insp = visit("conditional_pass", [7], major_violation_found=True)
        insp["violations"][0]["critical"] = True
        self.assertIsNone(self.one("marin", insp)["score"])

    def test_same_item_twice_is_deducted_once(self):
        self.assertEqual(self.one("san_francisco", visit("pass", [45, 45, 35]))["score"], 96)

    def test_placard_limits_the_range(self):
        green = self.one("san_francisco", visit("pass", [5, 6, 7, 23]))
        yellow = self.one("san_francisco", visit("conditional_pass", [5, 6, 7, 23]))
        self.assertGreaterEqual(green["low"], 83)
        self.assertLessEqual(yellow["high"], 78)
        self.assertLessEqual(green["low"], green["score"])

    def test_no_number_when_it_would_mislead(self):
        for insp in (visit("closure", [7]), visit("pass", [], kind="Reinspection"), visit("conditional_pass", [45]),
                     visit("unknown", []), {**visit("pass", []), "violations": None}, visit("pass", [], kind=None)):
            self.assertIsNone(self.one("san_francisco", insp)["score"])

    def test_untyped_visit_soon_after_another_is_skipped(self):
        visits = [visit("pass", [45], "2026-12-10", None), visit("conditional_pass", [5, 7], "2026-12-01", None),
                  visit("pass", [45], "2026-03-01", None)]
        estimate.annotate("san_francisco", visits)
        self.assertEqual([v["estimate"]["score"] is not None for v in visits], [False, True, True])

    def test_official_scores_and_other_counties_are_untouched(self):
        for county in ("santa_clara", "alameda", "contra_costa"):
            insp = visit("pass", [45])
            estimate.annotate(county, [insp])
            self.assertNotIn("estimate", insp)

    def test_san_mateo_text_and_major_mark(self):
        insp = visit("pass", [], kind="ROUTINE")
        insp["violations"] = [{"description": "Potentially hazardous food shall be rapidly cooled", "comment": "#9M: soup 60F"},
                              {"description": "Floors/walls/ceilings surfaces", "comment": "45. grease"}]
        self.assertEqual(self.one("san_mateo", insp), {"score": 90, "low": 90, "high": 90, "basis": "marked"})


class TimelineTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.cache = Path(tmp.name) / "places_cache.json"
        shop = {"displayName": {"text": "Shoes"}, "primaryType": "shoe_store"}
        self.cache.write_text(json.dumps({"P_KNOWN": PLACE, "P_SHOP": shop}))

    def run_import(self, **kw):
        args = {"min_minutes": 15, "near_work_m": 0, "resolve": False, "cache_path": self.cache, "key": "k", **kw}
        return server.import_timeline(TIMELINE, **args)

    def test_import_does_not_call_google_until_asked(self):
        def fetch(*_):
            raise AssertionError("no network expected")
        out = self.run_import(fetch=fetch)
        self.assertEqual([p["name"] for p in out["places"]], ["Example Noodle"])
        self.assertEqual(out["unresolved"], 1)

    def test_resolve_asks_only_for_unknown_places(self):
        asked = []
        out = self.run_import(resolve=True, fetch=lambda pid, key, lang: asked.append(pid) or PLACE)
        self.assertEqual((asked, len(out["places"]), out["unresolved"]), (["P_NEW"], 2, 0))
        self.assertIn("P_NEW", json.loads(self.cache.read_text()))

    def test_quota_errors_are_not_cached(self):
        out = self.run_import(resolve=True, fetch=lambda *_: {"_error": 429})
        self.assertEqual((out["resolve_errors"], out["unresolved"]), (1, 1))
        self.assertNotIn("P_NEW", json.loads(self.cache.read_text()))

    def test_other_json_is_rejected(self):
        for bad in ({"foo": 1}, 3, "x"):
            with self.assertRaises(server.BadRequest):
                server.import_timeline(bad, min_minutes=15, near_work_m=0, resolve=False, cache_path=self.cache)


class HttpTests(unittest.TestCase):
    def setUp(self):
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(server.App(demo_mode=True)))
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)
        self.base = f"http://127.0.0.1:{self.httpd.server_address[1]}"

    def call(self, path, data=None, headers=None):
        req = urllib.request.Request(self.base + path, data=data, headers=headers or {})
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        try:
            with opener.open(req, timeout=5) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            with e:
                return e.code, e.read()

    def test_pages_and_demo_api(self):
        self.assertEqual(self.call("/")[0], 200)
        code, body = self.call("/api/recent?county=santa_clara&days=30")
        self.assertEqual((code, len(json.loads(body)["items"])), (200, 3))
        self.assertEqual(self.call("/../server.py")[0], 404)
        self.assertEqual(self.call("/%2e%2e/server.py")[0], 404)

    def test_other_sites_are_refused(self):
        self.assertEqual(self.call("/api/visited", headers={"Host": "evil.example"})[0], 403)
        self.assertEqual(self.call("/api/lookup", data=b"{}")[0], 403)


if __name__ == "__main__":
    unittest.main()
