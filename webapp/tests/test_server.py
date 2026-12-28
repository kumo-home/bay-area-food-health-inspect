"""Offline testing using synthetic data. python3 -m unittest discover -s webapp/tests"""

import gzip
import http.client
import io
import json
import sys
import tempfile
import threading
import unittest
import unittest.mock
from unittest import mock
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))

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

    def locate(self, address, city, region):
        self.asked.append((address, city))
        return 37.4, -122.0


PLACE = {"displayName": {"text": "Example Noodle"}, "primaryType": "chinese_restaurant",
         "formattedAddress": "1 Example St, San Jose, CA 95129, USA"}


class RecentTests(unittest.TestCase):
    def test_groups_by_restaurant_and_keeps_newest(self):
        fake = FakeAdapter([item("scc:A", "2026-12-01", "closure"), item("scc:A", "2026-12-04", "conditional_pass", score=70)])
        geo = FakeGeocoder()
        out = server.recent("santa_clara", 30, geo, {"santa_clara": fake})
        self.assertEqual(len(out["items"]), 1)
        row = out["items"][0]
        self.assertEqual([e["date"] for e in row["events"]], ["2026-12-04", "2026-12-01"])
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

    def test_old_list_also_reports_newest_date(self):
        fake = FakeAdapter([item("scc:A", "2020-01-02", "closure")], latest="2020-01-03")
        out = server.recent("santa_clara", 30, FakeGeocoder(), {"santa_clara": fake})
        self.assertEqual((len(out["items"]), out["latest_inspection_date"]), (1, "2020-01-03"))

    def test_all_time_splits_truncated_spans(self):
        days = [f"20{y}-{m:02d}-15" for y in range(15, 26) for m in range(1, 13)]
        fake = FakeAdapter([item(f"scc:{d}", d, "closure") for d in days], latest="2025-12-15")

        def recent(since, until, city, problems_only):
            hits = [dict(i, key=i["date"]) for i in fake.items if since <= i["date"] <= until]
            return {"status": "ok", "items": hits[:20], "truncated": len(hits) > 20, "sources": [], "warnings": []}
        fake.recent = recent
        out = server.recent("santa_clara", None, FakeGeocoder(), {"santa_clara": fake})
        self.assertEqual(sorted(r["date"] for r in out["items"]), days)
        self.assertEqual((out["since"], out["truncated"]), ("2015-01-15", False))

    def test_all_time_reports_an_outage(self):
        fake = FakeAdapter()
        fake.recent = lambda *_: {"status": "source_unavailable", "message": "x"}
        self.assertEqual(server.recent("santa_clara", None, FakeGeocoder(), {"santa_clara": fake})["status"],
                         "source_unavailable")

    def test_alameda_green_with_violations_counts_as_a_pass(self):
        rows = [item(r, "2026-03-01", "closure", county="alameda") for r in ("ala:A", "ala:B")]
        fake = FakeAdapter(rows, latest="2026-07-02")
        fake.id_prefix = "ala"
        pages = [([{"Facility_ID": "A", "last_pass": "2026-04-01"}], True), ([{"Facility_ID": "Z", "last_pass": "2026-04-01"}], False)]
        fake._features = lambda params, *_: pages[params["resultOffset"]]
        out = server.recent("alameda", 30, FakeGeocoder(), {"alameda": fake})
        self.assertEqual({r["id"]: r["passed_on"] for r in out["items"]}, {"ala:A": "2026-04-01", "ala:B": None})

    def test_response_says_whether_it_is_everything(self):
        app = server.App(demo_mode=True)
        self.assertEqual([app.get("/api/recent", {"county": "alameda", **q})["all"] for q in ({}, {"all": "1"})],
                         [False, True])

    def test_contra_costa_is_never_queried_in_bulk(self):
        with self.assertRaises(server.BadRequest):
            server.recent("contra_costa", 30, FakeGeocoder())
        # Unstructured entries won't query the official website; bulk queries are skipped.
        with self.assertRaises(server.BadRequest):
            server.health("cc:abc")
        with self.assertRaises(server.BadRequest):
            server.lookup({"name": "X", "city": "San Jose", "street": "", "id": "cc:abc"})
        out = server.lookup({"name": "X", "city": "Walnut Creek", "street": "1 Main St"})
        self.assertEqual((out["status"], out["county"]), ("skipped", "contra_costa"))


class PostalCodeTests(unittest.TestCase):
    def test_san_francisco_codes_come_from_the_city_list(self):
        sf = {"county": "san_francisco", "address": "670   BROADWAY ST #2", "postal_code": None}
        self.assertEqual(server.postal_code(sf), "94133")
        self.assertIsNone(server.postal_code({**sf, "address": "PIER 47"}))  # Not in the list, so none is shown
        self.assertIsNone(server.postal_code({**sf, "county": "marin"}))
        self.assertEqual(server.postal_code({**sf, "postal_code": "94111"}), "94111")
        self.assertNotEqual(server.sf_zips.key("400 18TH ST"), server.sf_zips.key("400 18TH AVE"))

    def test_the_list_shows_them(self):
        rows = server.group_recent([item("sf:1", "2026-12-01", "closure", county="san_francisco", address="670 BROADWAY ST")])
        self.assertEqual(rows[0]["postal_code"], "94133")


class AddressTests(unittest.TestCase):
    def match(self, address, x=-122.03, y=37.32):
        return {"matchedAddress": address, "coordinates": {"x": x, "y": y}}

    def find(self, text, *matches):
        return server.find_address(text, lambda url: {"result": {"addressMatches": list(matches)}})

    def test_label_is_readable(self):
        out = self.find("3288 21st st, sf", self.match("3288 21ST ST, SAN FRANCISCO, CA, 94110"))
        self.assertEqual(out["hits"], [{"label": "3288 21st St, San Francisco", "zip": "94110", "lat": 37.32, "lng": -122.03}])

    def test_wrong_number_and_far_away_are_dropped(self):
        out = self.find("10 Main St", self.match("12 MAIN ST, CUPERTINO, CA, 95014"),
                        self.match("10 MAIN ST, FRESNO, CA, 93701", x=-119.8, y=36.7))
        self.assertEqual(out, {"status": "ok", "hits": []})

    def test_needs_a_house_number(self):
        for bad in ("Castro St", "95014", "", None, 5, "1 " + "a" * 200):
            with self.assertRaises(server.BadRequest):
                self.find(bad)

    def test_outage_is_not_reported_as_not_found(self):
        def down(url):
            raise server.SourceError("x")
        self.assertEqual(server.find_address("10 Main St", down)["status"], "unavailable")


class ArcgisTests(unittest.TestCase):
    def fake(self, **answers):
        self.asked = []

        def fetch(path, params, key):
            self.asked.append((path, params))
            answer = answers[path]
            if isinstance(answer, Exception):
                raise answer
            return answer
        return fetch

    def candidate(self, number="10123", score=100, x=-122.01):
        return {"score": score, "location": {"x": x, "y": 37.33},
                "attributes": {"ShortLabel": f"{number} N Wolfe Rd", "City": "Cupertino", "Postal": "95014", "AddNum": number}}

    def test_suggestions_keep_only_that_house_number(self):
        fetch = self.fake(suggest={"suggestions": [
            {"text": "10123 N Wolfe Rd, Cupertino, CA, 95014, USA", "magicKey": "k", "isCollection": False},
            {"text": "N Wolfe Rd, Cupertino, CA, USA", "magicKey": "k2", "isCollection": False},
            {"text": "10123 Coffee", "magicKey": "k3", "isCollection": True}]})
        out = server.suggest_address(" 10123  N Wol", "secret", fetch)
        self.assertEqual(out, {"status": "ok", "items": [{"text": "10123 N Wolfe Rd, Cupertino, CA, 95014, USA", "key": "k"}]})
        self.assertEqual(self.asked[0][1]["text"], "10123 N Wol")

    def test_no_key_or_outage_gives_no_suggestions(self):
        self.assertEqual(server.suggest_address("10 Main", None)["status"], "unavailable")
        self.assertEqual(server.suggest_address("10 Main", "k", self.fake(suggest=server.ArcgisError()))["items"], [])
        with self.assertRaises(server.BadRequest):
            server.suggest_address("7leaves", "k")

    def test_picked_suggestion_skips_the_census(self):
        fetch = self.fake(findAddressCandidates={"candidates": [self.candidate()]})
        out = server.geocode({"address": "10123 N Wolfe Rd, Cupertino", "key": "magic"}, "secret", census=self.fail, fetch=fetch)
        self.assertEqual(out["hits"], [{"label": "10123 N Wolfe Rd, Cupertino", "zip": "95014", "lat": 37.33, "lng": -122.01}])
        self.assertEqual(self.asked[0][1]["magicKey"], "magic")

    def test_typed_address_asks_esri_only_when_the_census_has_nothing(self):
        hit, none = {"status": "ok", "hits": [{"label": "a"}]}, {"status": "ok", "hits": []}
        fetch = self.fake(findAddressCandidates={"candidates": [self.candidate()]})
        body = {"address": "10123 N Wolfe Rd, Cupertino"}
        self.assertEqual(server.geocode(body, "secret", lambda t: hit, fetch), hit)
        self.assertEqual(server.geocode(body, None, lambda t: none, fetch), none)
        self.assertEqual(self.asked, [])
        self.assertEqual(len(server.geocode(body, "secret", lambda t: none, fetch)["hits"]), 1)

    def test_esri_failure_is_not_reported_as_not_found(self):
        body, none = {"address": "10123 N Wolfe Rd"}, {"status": "ok", "hits": []}
        for code, status in ((498, "refused"), (403, "refused"), (500, "unavailable"), (0, "unavailable")):
            fetch = self.fake(findAddressCandidates=server.ArcgisError(code), suggest=server.ArcgisError(code))
            self.assertEqual(server.geocode(body, "secret", lambda t: none, fetch), {"status": status, "hits": []})
            self.assertEqual(server.suggest_address("10 Main", "secret", fetch)["status"], status)

    def test_weak_or_far_matches_are_dropped(self):
        for bad in (self.candidate("10125"), self.candidate(score=80), self.candidate(x=-119)):
            out = server.arcgis_address("10123 N Wolfe Rd", "k", fetch=self.fake(findAddressCandidates={"candidates": [bad]}))
            self.assertEqual(out["hits"], [])

    def test_key_travels_in_a_header_and_errors_are_caught(self):
        for reply, ok in ((b'{"suggestions": []}', True), (b'{"error": {"code": 498}}', False)):
            with mock.patch.object(server, "urlopen", return_value=io.BytesIO(reply)) as opened:
                out = server.suggest_address("10 Main", "secret")
            request = opened.call_args[0][0]
            self.assertNotIn("secret", request.full_url)
            self.assertEqual(request.get_header("X-esri-authorization"), "Bearer secret")
            self.assertEqual(out["status"], "ok" if ok else "refused")


class StoreTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.now, self.calls, self.status = 1_000_000.0, 0, "ok"
        self.store = server.RecentStore(Path(tmp.name), self.load, clock=lambda: self.now)

    def load(self, county):
        self.calls += 1
        return {"county": county, "status": self.status, "items": [self.calls]}

    def test_snapshot_is_served_at_once_and_refreshed_on_request(self):
        self.assertEqual(self.store.get("marin")["items"], [1])
        self.now += 60
        self.assertEqual((self.store.get("marin", fresh=True)["items"], self.calls), ([1], 1))
        self.now += server.SNAPSHOT_TTL
        old = self.store.get("marin")
        self.assertEqual((old["items"], old["stale"], self.calls), ([1], True, 1))
        new = self.store.get("marin", fresh=True)
        self.assertEqual((new["items"], new["stale"]), ([2], False))

    def test_old_snapshot_survives_an_outage(self):
        self.store.get("marin")
        self.now += server.SNAPSHOT_TTL + 1
        self.status = "source_unavailable"
        out = self.store.get("marin", fresh=True)
        self.assertEqual((out["status"], out["items"], out["refresh_failed"]), ("ok", [1], True))
        self.assertEqual(self.store.get("san_francisco")["status"], "source_unavailable")

    def test_archive_is_separate_and_only_warmed_once_used(self):
        archive = server.RecentStore(self.store.folder, self.load, clock=lambda: self.now, name="all", ttl=1e9)
        archive.warm_one("marin", only_saved=True)
        self.assertEqual(self.calls, 0)
        self.assertEqual((archive.get("marin")["items"], self.store.get("marin")["items"]), ([1], [2]))
        self.now += server.SNAPSHOT_TTL + 1
        self.assertEqual((archive.get("marin")["stale"], self.store.get("marin")["stale"]), (False, True))

    def test_snapshot_from_an_older_version_is_refreshed(self):
        path = self.store.folder / "recent_marin.json"
        path.write_text(json.dumps({"saved_at": self.now, "data": {"county": "marin", "status": "ok", "items": ["old"]}}))
        old = self.store.get("marin")
        self.assertEqual((old["items"], old["stale"], self.calls), (["old"], True, 0))
        new = self.store.get("marin", fresh=True)
        self.assertEqual((new["items"], new["stale"]), ([1], False))
        self.assertFalse(self.store.get("marin")["stale"])

    def test_full_list_saved_by_an_older_version_is_not_read(self):
        path = self.store.folder / "recent_king.json"
        path.write_text(json.dumps({"version": server.API_VERSION - 1, "saved_at": self.now, "data": {"county": "king", "status": "ok", "items": [], "shops": [["short row"]]}}))
        self.assertEqual((self.store.get("king")["items"], self.calls), ([1], 1))

    def test_page_and_server_agree_on_the_version(self):
        source = Path(server.__file__).parents[1] / "src" / "lib" / "version.ts"
        self.assertIn(f"API_VERSION = {server.API_VERSION};", source.read_text(encoding="utf-8"))

    def test_contra_costa_has_no_list(self):
        with self.assertRaises(server.BadRequest):
            self.store.get("contra_costa")


class LookupTests(unittest.TestCase):
    def test_bay_map_rejects_seattle_search_and_ids(self):
        with self.assertRaises(server.BadRequest):
            server.health("kitsap:1")  # No map covers it.
        with self.assertRaises(server.BadRequest):
            server.lookup({"name": "Example", "city": "San Jose", "id": "king:PFE-PR-1"})
        result = server.matching.find("Example", "Seattle", "123 Pine St")
        self.assertEqual(result["status"], "unsupported_county")

    def test_score_comes_from_the_scored_inspection(self):
        fake = FakeAdapter()
        out = server.lookup({"name": "Example", "city": "San Jose", "street": "1 Example St", "last_visit": "2026-11-01"},
                            {"santa_clara": fake})
        self.assertEqual((out["result"], out["date"]), ("pass", "2026-12-05"))
        self.assertEqual((out["score"], out["score_date"], out["problems"]), (74, "2026-12-01", 1))
        self.assertEqual(fake.searches, [(None, "San Jose", "1 Example St")])

    def test_address_with_another_name_asks_the_user(self):
        fake = FakeAdapter()
        row = {"name": "Other Bistro", "city": "San Jose", "street": "1 Example St"}
        out = server.lookup(row, {"santa_clara": fake})
        self.assertEqual((out["status"], out["candidates"][0]["name"]), ("ambiguous", "EXAMPLE"))
        self.assertNotIn("result", out)
        self.assertEqual(server.lookup({**row, "id": "scc:PR1"}, {"santa_clara": fake})["status"], "ok")

    def test_contra_costa_is_asked_only_for_one_place_at_a_time(self):
        fake = FakeAdapter()
        row = {"name": "Example", "city": "Walnut Creek", "street": "1 Example St"}
        for more in ({}, {"one": 1}, {"one": "true"}):
            self.assertEqual(server.lookup({**row, **more}, {"contra_costa": fake})["status"], "skipped")
        self.assertEqual(fake.searches, [])
        server.lookup({**row, "one": True}, {"contra_costa": fake})
        self.assertEqual(fake.searches[0], (None, "Walnut Creek", "1 Example St"))
        # Without cities, individual lookup can't be expanded to cover all six counties.
        self.assertEqual(server.lookup({**row, "city": "", "one": True}, {"contra_costa": fake})["status"], "skipped")

    def test_emails_are_hidden(self):
        out = server.health("scc:PR1", {"santa_clara": FakeAdapter()})
        self.assertNotIn("@", json.dumps(out))


def visit(result, items, day="2026-12-01", kind="Routine", **extra):
    return {"date": day, "type": kind, "result": result, "score": None,
            "violations": [{"form_item": {"item": n}} for n in items], **extra}


class DetailTests(unittest.TestCase):
    def adapter(self, inspections, sources, **place):
        fake = FakeAdapter()
        fake.health = lambda *_: {"status": "ok", "inspections": inspections, "sources": sources, "warnings": [],
                                  "restaurant": {"name": "EXAMPLE", "address": "1 EXAMPLE ST", "city": "San Mateo", **place}}
        return {"santa_clara": fake}

    def test_older_problems_are_sent_for_counting_only(self):
        rows = [visit("closure" if n % 2 else "pass", [23], f"2026-{12 - n:02}-01") for n in range(9)]
        out = server.health("ala:FA1", {"alameda": self.adapter(rows, [])["santa_clara"]})
        self.assertEqual(len(out["inspections"]), server.HISTORY)
        self.assertEqual([e["date"] for e in out["events"]], ["2026-11-01", "2026-09-01", "2026-07-01", "2026-05-01"])
        self.assertEqual(out["events"][-1], {"date": "2026-05-01", "result": "closure", "types": ["pest"]})

    def test_says_when_the_county_was_asked(self):
        old = {"retrieved_at": "2026-12-20T00:00:00+00:00", "cache_status": "stale"}
        new = {"retrieved_at": "2026-12-24T00:00:00+00:00", "cache_status": "live"}
        out = server.health("scc:PR1", self.adapter([], [new]))
        self.assertEqual((out["fetched_at"], out["stale"]), (new["retrieved_at"], False))
        out = server.health("scc:PR1", self.adapter([], [new, old]))
        self.assertEqual((out["fetched_at"], out["stale"]), (old["retrieved_at"], True))

    def test_future_dates_never_become_the_latest(self):
        rows = [{"inspection_id": "7:" + d, "date": d, "result": "pass"} for d in ("2999-01-01", "2026-01-05", "2026-01-05", "2025-02-01")]
        got = server.health("scc:PR1", self.adapter(rows, []))["inspections"]
        self.assertEqual([i["inspection_id"] for i in got], ["7:2026-01-05", "7:2026-01-05~2", "7:2025-02-01"])

    def test_missing_coordinates_are_estimated_only_when_asked(self):
        geocoder = FakeGeocoder()
        out = server.health("scc:PR1", self.adapter([], []))
        self.assertNotIn("latitude", out["restaurant"])
        out = server.health("scc:PR1", self.adapter([], []), geocoder)
        self.assertEqual((out["restaurant"]["latitude"], out["approx"]), (37.4, True))
        server.health("scc:PR1", self.adapter([], [], latitude=37.3, longitude=-121.9), geocoder)
        self.assertEqual(len(geocoder.asked), 1)

    def test_santa_clara_asks_two_tables_at_once_and_each_only_once(self):
        both, asked = threading.Barrier(2, timeout=5), []

        def fetch(url, timeout=None):
            asked.append(url)
            if "wkaa-4ccv" in url:
                return []
            both.wait()  # Timeout occurs if we don't ask questions simultaneously here.
            return [{"business_id": "PR1", "name": "A"}] if "vuw7-jmjk" in url else [{"inpsection_id": "D1", "date": "20260105", "result": "G"}]
        with tempfile.TemporaryDirectory() as tmp, unittest.mock.patch("bayarea_health.common.http_get_json", fetch), \
                unittest.mock.patch.dict("os.environ", {"FOOD_HEALTH_INSPECT_CACHE_PATH": f"{tmp}/c.sqlite3"}):
            out = server.health("scc:PR1")
        self.assertEqual((out["status"], len(out["inspections"]), len(asked)), ("ok", 1, 3))

    def test_details_are_asked_again_after_a_minute(self):
        ttl = {c: a.fetcher.settings.cache_ttl for c, a in server.detail_adapters().items()}
        self.assertEqual((ttl["santa_clara"], ttl["contra_costa"]), (60, 3600))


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

    def ask(self, ids=("P_KNOWN", "P_NEW", "P_SHOP"), resolve=False, **kw):
        return server.place_names({"ids": list(ids), "resolve": resolve}, **{"cache_path": self.cache, "key": "k", **kw})

    def test_does_not_call_google_until_asked(self):
        def fetch(*_):
            raise AssertionError("no network expected")
        out = self.ask(fetch=fetch)
        self.assertEqual(out["names"]["P_KNOWN"], {"name": "Example Noodle", "address": PLACE["formattedAddress"], "food": True})
        self.assertEqual((set(out["names"]), out["names"]["P_SHOP"]["food"]), ({"P_KNOWN", "P_SHOP"}, False))

    def test_resolve_asks_only_for_unknown_places(self):
        asked = []
        out = self.ask(resolve=True, fetch=lambda pid, key, lang: asked.append(pid) or PLACE)
        self.assertEqual((asked, len(out["names"]), out["errors"]), (["P_NEW"], 3, 0))
        self.assertIn("P_NEW", json.loads(self.cache.read_text()))

    def test_temporary_errors_are_not_cached(self):
        for error in ({"_error": 429}, {"_error": 400, "_body": "API key not valid. Please pass a valid API key."}):
            out = self.ask(resolve=True, fetch=lambda *_: error)
            self.assertEqual((out["errors"], "P_NEW" in out["names"]), (1, False))
            self.assertNotIn("P_NEW", json.loads(self.cache.read_text()))

    def test_stops_after_repeated_errors(self):
        asked = []
        out = self.ask(ids=[f"X{i}" for i in range(20)], resolve=True, fetch=lambda pid, *_: asked.append(pid) or {"_error": 500})
        self.assertEqual((len(asked), out["errors"], out["names"]), (server.NAME_WORKERS, server.NAME_WORKERS, {}))

    def test_closed_place_is_remembered(self):
        out = self.ask(resolve=True, fetch=lambda *_: {"_error": 404, "_body": "gone"})
        self.assertEqual((out["errors"], out["names"]["P_NEW"]), (0, {"name": "", "address": "", "food": None}))

    def test_only_place_ids_are_accepted(self):
        for bad in ([], {}, {"ids": "P"}, {"ids": [1]}, {"ids": ["../x?y"]}, {"ids": ["P"] * (server.MAX_PLACES + 1)}):
            with self.assertRaises(server.BadRequest):
                server.place_names(bad, cache_path=self.cache)

    def test_browser_and_command_line_rules_agree(self):
        """Same sample, web side run by src/lib/timeline.test.ts."""
        for case in json.loads((Path(__file__).parent / "visit_cases.json").read_text(encoding="utf-8")):
            with self.subTest(case["name"]):
                tool = server.timeline
                places, _ = tool.select_places(tool.parse_export(case["data"])[1], min_minutes=case["min_minutes"],
                                               region="bay", since=None, until=None, near_work_m=case["near_work"],
                                               tz=tool.ZoneInfo("America/Los_Angeles"))
                self.assertEqual([{"id": p.place_id, "visits": len(p.visits), "last_visit": max(p.visits).date().isoformat(),
                                   "lat": p.lat, "lng": p.lng, "name": p.name, "address": p.address}
                                  for p in places.values()], case["expected"])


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
        code, body = self.call("/api/recent?county=santa_clara")
        self.assertEqual((code, len(json.loads(body)["items"])), (200, 3))
        self.assertEqual(self.call("/../server.py")[0], 404)
        self.assertEqual(self.call("/%2e%2e/server.py")[0], 404)

    def test_every_county_has_an_official_page(self):
        counties = json.loads(self.call("/api/meta")[1])["counties"]
        self.assertEqual(len(counties), 6)
        for c in counties:
            self.assertTrue(c["portal"].startswith("https://"), c["id"])

    def test_static_files_and_cache_headers(self):
        with tempfile.TemporaryDirectory() as tmp, unittest.mock.patch.object(server, "STATIC", Path(tmp)):
            self.assertIn("npm run build", self.call("/")[1].decode())
            (Path(tmp) / "index.html").write_text("<p>moved")
            self.assertIn("npm run build", self.call("/sf-bay-area/")[1].decode())  # Before updating the path, build the dist/ directory.
            page = Path(tmp) / "sf-bay-area"
            (page / "assets").mkdir(parents=True)
            (page / "index.html").write_text("<p>hi")
            (page / "assets" / "a-1.js").write_text("1;" * 2000)
            self.assertEqual([self.call(p)[1] for p in ("/", "/sf-bay-area", "/sf-bay-area/", "/sf-bay-area/?shop=scc:A")],
                             [b"<p>moved", b"<p>hi", b"<p>hi", b"<p>hi"])
            self.assertEqual(self.call("/sf-bay-area/assets/")[0], 404)
            req = urllib.request.Request(self.base + "/sf-bay-area/assets/a-1.js", headers={"Accept-Encoding": "gzip"})
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req, timeout=5) as r:
                self.assertEqual((r.headers["Content-Encoding"], r.headers["Content-Type"].split(";")[0]),
                                 ("gzip", "text/javascript"))
                self.assertIn("immutable", r.headers["Cache-Control"])
                self.assertEqual(len(gzip.decompress(r.read())), 4000)

    def test_static_files_behind_a_link(self):
        with tempfile.TemporaryDirectory() as tmp:
            real, link = Path(tmp) / "real", Path(tmp) / "link"
            real.mkdir()
            (real / "index.html").write_text("<p>hi")
            (Path(tmp) / "secret").write_text("no")
            link.symlink_to(real)
            with unittest.mock.patch.object(server, "STATIC", link):
                self.assertEqual(self.call("/")[1], b"<p>hi")
                self.assertEqual(self.call("/../secret")[0], 404)

    def test_unchanged_directory_is_not_sent_again(self):
        def ask(tag=""):
            conn = http.client.HTTPConnection("127.0.0.1", self.httpd.server_address[1], timeout=5)
            self.addCleanup(conn.close)
            conn.request("GET", "/api/directory?county=marin", headers={"If-None-Match": tag})
            r = conn.getresponse()
            return r.status, r.headers["ETag"], len(r.read())
        code, tag, size = ask()
        self.assertEqual((code, size > 0), (200, True))
        self.assertEqual(ask(tag), (304, tag, 0))
        self.assertEqual(ask('W/"old"'), (200, tag, size))

    def test_other_sites_are_refused(self):
        self.assertEqual(self.call("/api/visited", headers={"Host": "evil.example"})[0], 403)
        self.assertEqual(self.call("/api/lookup", data=b"{}")[0], 403)


class LanTests(unittest.TestCase):
    CODE = "testcode23"

    def setUp(self):
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(server.App(demo_mode=True), code=self.CODE))
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)

    def call(self, path, method="GET", **headers):
        port = self.httpd.server_address[1]
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
        self.addCleanup(conn.close)
        conn.request(method, path, headers={"Host": f"192.168.1.5:{port}", **headers})
        r = conn.getresponse()
        r.read()
        return r

    def test_other_device_needs_the_code(self):
        self.assertEqual(self.call("/api/visited").status, 403)
        self.assertEqual(self.call("/").status, 403)
        self.assertEqual(self.call("/?k=wrong").status, 403)
        self.assertEqual(self.call("/?k=%E9%94%99").status, 403)
        self.assertEqual(self.call("/api/visited", Cookie=f"{server.COOKIE}=wrong").status, 403)
        self.assertEqual(self.call("/api/lookup", "POST", **{"X-Health-Map": "1"}).status, 403)

    def test_link_with_code_sets_a_cookie_that_works(self):
        r = self.call(f"/sf-bay-area/?k={self.CODE}")
        self.assertEqual((r.status, r.headers["Location"]), (303, "/sf-bay-area/"))
        self.assertEqual(self.call(f"/?k={self.CODE}").status, 303)  # Previous saved bookmarks
        self.assertIn("HttpOnly", r.headers["Set-Cookie"])
        cookie = r.headers["Set-Cookie"].split(";")[0]
        self.assertEqual(self.call("/api/visited", Cookie=cookie).status, 200)

    def test_this_computer_needs_no_code_but_a_forged_host_does(self):
        local = f"localhost:{self.httpd.server_address[1]}"
        self.assertEqual(self.call("/api/visited", Host=local).status, 200)
        with unittest.mock.patch.object(server, "is_loopback", lambda address: False):  # Treat as coming from another device
            self.assertEqual(self.call("/api/visited", Host=local).status, 403)

    def test_code_is_kept_between_runs(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "x" / "access_code"
            first = server.access_code(path)
            self.assertEqual((server.access_code(path), len(first), path.stat().st_mode & 0o777), (first, 10, 0o600))


if __name__ == "__main__":
    unittest.main()
