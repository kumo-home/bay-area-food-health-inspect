"""Offline testing for deployed API using synthetic data."""

import http.client
import json
import os
import sys
import tempfile
import threading
import time
import unittest
import unittest.mock
from http.server import ThreadingHTTPServer
from pathlib import Path

os.environ.setdefault("HEALTH_MAP_TMP", tempfile.mkdtemp())
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))

import cloud  # noqa: E402


class FakeApp:
    def __init__(self):
        self.recent = {"status": "ok", "refresh_failed": False, "stale": False, "items": [], "saved_at": int(time.time())}

    def get(self, path, q):
        self.asked = q
        if path == "/api/meta":
            return {"demo": False, "counties": [], "local_csv": True}
        return dict(self.recent) if path == "/api/recent" else {"status": "ok"}

    def post(self, path, q, body):
        if path == "/api/geocode":
            return {"status": "ok", "hits": []}
        return {"status": "ok", "name": body["name"]}


class CloudTests(unittest.TestCase):
    def setUp(self):
        self.app = FakeApp()
        cloud.TMP = Path(tempfile.mkdtemp())
        self.cloud = cloud.Cloud(self.app, cloud.Counter(clock=lambda: 1000.0))
        handler = type("H", (cloud.handler,), {"cloud": self.cloud})
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)

    def call(self, path, body=None, **headers):
        conn = http.client.HTTPConnection("127.0.0.1", self.httpd.server_address[1], timeout=5)
        self.addCleanup(conn.close)
        if body is not None:
            headers = {"X-Health-Map": "1", **headers}
        conn.request("GET" if body is None else "POST", path, body, {k.replace("_", "-"): v for k, v in headers.items()})
        r = conn.getresponse()
        return r.status, json.loads(r.read()), r.headers.get("Cache-Control")

    def test_public_answers_are_cached_by_the_cdn(self):
        code, _, cache = self.call("/api/recent?county=marin")
        self.assertEqual(code, 200)
        self.assertRegex(cache, "s-maxage=(3600|359[0-9]), stale-while-revalidate=86400")
        self.assertNotIn("fresh", self.app.asked)

    def test_cdn_time_counts_from_when_the_data_was_fetched(self):
        self.app.recent["saved_at"] -= 3000
        self.assertRegex(self.call("/api/recent?county=marin")[2], "s-maxage=(600|59[0-9]),")
        self.assertRegex(self.call("/api/recent?county=marin&all=1")[2], "s-maxage=(18600|1859[0-9]),")
        # Webpage needs a new one, CDN can't serve expired ones anymore.
        self.assertRegex(self.call("/api/recent?county=marin&fresh=1")[2], "s-maxage=(600|59[0-9])$")

    def test_old_snapshot_is_shown_at_once_but_never_cached(self):
        self.app.recent["stale"] = True
        code, body, cache = self.call("/api/recent?county=marin")
        self.assertEqual((code, body["stale"], cache), (200, True, "no-store"))

    def test_full_list_has_a_tag_and_its_time_comes_apart(self):
        self.app.recent["shops"] = []
        _, shops, cache = self.call("/api/recent?county=king&part=list")
        self.assertNotIn("saved_at", shops)
        self.assertRegex(cache, "s-maxage=(3600|359[0-9]), stale-while-revalidate=86400")
        _, times, _ = self.call("/api/recent?county=king&part=time")
        self.assertEqual((times["tag"], times["saved_at"]), (shops["tag"], self.app.recent["saved_at"]))
        conn = http.client.HTTPConnection("127.0.0.1", self.httpd.server_address[1], timeout=5)
        self.addCleanup(conn.close)
        for part, tag in (("list", f'W/"{shops["tag"]}"'), ("time", None)):
            conn.request("GET", f"/api/recent?county=king&part={part}")
            r = conn.getresponse()
            r.read()
            self.assertEqual(r.headers.get("ETag"), tag)
        self.assertEqual(self.call("/api/recent?county=king&part=x")[0], 400)

    def test_outage_is_not_cached(self):
        self.app.recent = {"status": "source_unavailable"}
        code, _, cache = self.call("/api/recent?county=marin")
        self.assertEqual((code, cache), (503, "no-store"))
        self.app.recent = {"status": "ok", "refresh_failed": True, "stale": True}
        code, body, cache = self.call("/api/recent?county=marin")
        self.assertEqual((code, body["stale"]), (200, False))
        self.assertIn("s-maxage=120,", cache)

    def test_extra_parameters_and_private_list_are_refused(self):
        self.assertEqual(self.call("/api/recent?county=marin&x=1")[0], 400)
        self.assertEqual(self.call("/api/recent?county=marin&fresh=2")[0], 400)
        self.assertEqual(self.call("/api/warm?x=1")[0], 400)
        self.assertEqual(self.call("/api/recent?county=marin&v=999")[0], 400)
        self.assertEqual(self.call(f"/api/recent?county=marin&v={cloud.server.API_VERSION}")[0], 200)
        self.assertEqual(self.call("/api/visited")[0], 404)
        self.assertFalse(self.call("/api/meta")[1]["local_csv"])

    def test_never_uses_the_owners_google_key(self):
        secret = "SECRET-KEY-VALUE"
        with unittest.mock.patch.dict(os.environ, {"GOOGLE_MAPS_API_KEY": secret}):
            self.cloud.app = cloud.server.App()
            code, meta, _ = self.call("/api/meta")
            self.assertEqual((code, meta["has_key"]), (200, False))
            self.assertNotIn(secret, json.dumps(meta))
            with unittest.mock.patch.object(cloud.server.timeline, "fetch_place", side_effect=AssertionError):
                self.assertEqual(self.call("/api/places", json.dumps({"ids": ["P1"], "resolve": True}))[0], 404)

    def test_request_limits(self):
        self.assertEqual(self.call("/api/timeline", b"[]")[0], 404)
        self.assertEqual(self.call("/api/lookup", b"")[0], 413)
        self.assertEqual(self.call("/api/lookup", b"1", Content_Length=str(cloud.MAX_BODY + 1))[0], 413)
        self.assertEqual(self.call("/api/lookup", b"junk")[0], 400)
        self.assertEqual(self.call("/api/lookup", b"{}", X_Health_Map="0")[0], 403)

    def test_address_is_posted_never_cached_and_limited(self):
        body = json.dumps({"address": "1 Example St, San Jose"})
        self.assertEqual(self.call("/api/geocode", body), (200, {"status": "ok", "hits": []}, "no-store"))
        self.assertEqual(self.call("/api/geocode?address=1")[0], 400)
        self.assertEqual([self.call("/api/geocode", body)[0] for _ in range(60)][-1], 429)

    def test_each_ip_has_its_own_limit(self):
        codes = [self.call("/api/geocode", b"{}", x_real_ip="1.1.1.1")[0] for _ in range(61)]
        self.assertEqual((codes[59], codes[60]), (200, 429))
        self.assertEqual(self.call("/api/geocode", b"{}", x_real_ip="2.2.2.2")[0], 200)

    def test_warm_reports_failures_without_stopping(self):
        def get(county, fresh):
            self.assertTrue(fresh)
            if county == "marin":
                raise OSError
            return {"status": "ok", "refresh_failed": county == "alameda"}
        self.app.store = unittest.mock.Mock(get=get)
        self.app.store.name, self.app.store.counties = "recent", cloud.server.regions.RECENT
        self.app.archive = unittest.mock.Mock(get=lambda *a, **k: {"status": "ok", "refresh_failed": False})
        self.app.archive.name, self.app.archive.counties = "history", cloud.server.regions.RECENT
        self.app.names = unittest.mock.Mock(get=self.app.archive.get, counties=["marin"])
        self.app.names.name = "directory"
        code, body, cache = self.call("/api/warm")
        self.assertEqual((code, body["ok"], sorted(body["failed"]), cache), (200, 11, ["recent_alameda", "recent_marin"], "no-store"))

    def test_details_are_never_served_after_they_expire(self):
        self.assertEqual(self.call("/api/health?id=scc:PR1&point=1")[2], "public, max-age=0, s-maxage=60")
        self.assertEqual(self.call("/api/health?id=scc:PR1&point=2")[0], 400)
        self.assertEqual(self.call("/api/health?id=cc:x")[2], "public, max-age=0, s-maxage=3600")
        self.app.get = lambda *_: {"status": "ok", "stale": True}
        self.assertEqual(self.call("/api/health?id=scc:PR1")[2], "no-store")

    def test_directory_is_cached_but_an_outage_is_not(self):
        self.app.get = lambda *_: {"status": "ok", "rows": []}
        self.assertEqual(self.call("/api/directory?county=marin")[2], "public, max-age=0, s-maxage=21600, stale-while-revalidate=86400")
        def ask(tag):
            conn = http.client.HTTPConnection("127.0.0.1", self.httpd.server_address[1], timeout=5)
            self.addCleanup(conn.close)
            conn.request("GET", "/api/directory?county=marin", headers={"If-None-Match": tag})
            r = conn.getresponse()
            return r.status, r.headers["ETag"]
        tag = ask("")[1]
        # Only return placards, don't return 304: CDN can't store the content.
        self.assertTrue(tag)
        self.assertEqual(ask(tag), (200, tag))
        self.app.get = lambda *_: {"status": "source_unavailable", "rows": []}
        self.assertEqual(self.call("/api/directory?county=marin")[::2], (503, "no-store"))

    def test_contra_costa_has_its_own_limit_for_search_and_details(self):
        self.app.post = lambda *_: {"status": "ok"}
        find = lambda county: self.call("/api/find", json.dumps({"text": "pho", "county": county}))  # noqa: E731
        with unittest.mock.patch.object(cloud, "CC_PER_IP", (2, 600)):
            self.assertEqual(find("contra_costa")[::2], (200, "no-store"))
            self.assertEqual(self.call("/api/health?id=cc:x")[0], 200)
            self.assertEqual((find("contra_costa")[0], self.call("/api/health?id=cc:x")[0]), (429, 429))
            self.assertEqual((find("marin")[0], self.call("/api/health?id=scc:PR1")[0]), (200, 200))
            look = lambda **more: self.call("/api/lookup", json.dumps({"name": "X", "city": "Walnut Creek", **more}))[0]  # noqa: E731
            self.assertEqual((look(one=True), look(), look(one=True, city="San Jose")), (429, 200, 200))

    def test_vercel_json_uses_the_same_csp(self):
        config = json.loads((Path(__file__).resolve().parents[2] / "vercel.json").read_text(encoding="utf-8"))
        headers = {h["key"]: h["value"] for h in config["headers"][0]["headers"]}
        self.assertEqual(headers["Content-Security-Policy"], cloud.server.CSP)

    def test_the_map_path_is_the_same_everywhere(self):
        repo = Path(__file__).resolve().parents[2]
        page = (repo / "webapp/src/regions/list.ts").read_text(encoding="utf-8")
        cached = [h["source"] for h in json.loads((repo / "vercel.json").read_text(encoding="utf-8"))["headers"]]
        for region in cloud.server.regions.REGIONS.values():
            self.assertIn(f"path: '{region.path}'", page)
            self.assertIn(f"{region.path}assets/(.*)", cached)
        # Old links at the root are sent on by the homepage.
        home = (repo / "forkcheck-home/public/theme.js").read_text(encoding="utf-8")
        self.assertIn(f"location.replace('{cloud.server.regions.DEFAULT.path}'", home)


class FakeCache(dict):
    def set(self, key, value, options):
        json.dumps(value)
        self.ttl = options["ttl"]
        self[key] = value


class SharedStoreTests(unittest.TestCase):
    def setUp(self):
        self.now, self.calls, self.status, self.shared = 1_000_000.0, 0, "ok", FakeCache()

    def load(self, county):
        self.calls += 1
        return {"county": county, "status": self.status, "items": [self.calls]}

    def instance(self, shared=None):
        """New instance or deployment: temporary directory is empty."""
        return cloud.SharedStore(Path(tempfile.mkdtemp()), self.load, clock=lambda: self.now, ttl=3600,
                                 max_age=3600 + cloud.DAY, shared=self.shared if shared is None else shared)

    def test_a_new_instance_starts_from_the_shared_snapshot(self):
        self.instance().get("marin")
        self.assertEqual(self.shared.ttl, 3600 + cloud.DAY)
        out = self.instance().get("marin")
        self.assertEqual((out["items"], out["stale"], self.calls), ([1], False, 1))

    def test_expired_snapshot_is_replaced_from_the_source(self):
        self.instance().get("marin")
        self.now += 3601
        b = self.instance()
        self.assertEqual((b.get("marin")["stale"], self.calls), (True, 1))
        self.assertEqual((b.get("marin", fresh=True)["items"], self.calls), ([2], 2))
        self.assertEqual(self.instance().get("marin", fresh=True)["items"], [2])

    def test_newer_shared_snapshot_beats_the_local_one(self):
        a, b = self.instance(), self.instance()
        a.get("marin")
        b.get("marin")
        self.now += 3601
        b.get("marin", fresh=True)
        self.assertEqual((a.get("marin", fresh=True)["items"], self.calls), ([2], 2))

    def test_snapshot_older_than_the_limit_is_not_shown(self):
        a = self.instance()
        a.get("marin")
        self.now += 3601 + cloud.DAY
        self.status = "source_unavailable"
        self.assertEqual(a.get("marin")["status"], "source_unavailable")

    def test_changed_query_code_ignores_old_snapshots(self):
        self.instance().get("marin")
        with unittest.mock.patch.object(cloud, "code_id", return_value="other"):
            self.assertEqual(self.instance().get("marin")["items"], [2])

    def test_works_when_the_shared_cache_is_down(self):
        down = unittest.mock.Mock()
        down.get.side_effect = down.set.side_effect = OSError
        store = self.instance(down)
        self.assertEqual(store.get("marin")["items"], [1])
        self.now += 3601
        self.assertEqual(store.get("marin", fresh=True)["items"], [2])
        self.shared["bad"] = "x"
        with unittest.mock.patch.object(cloud.SharedStore, "_key", return_value="bad"):
            self.assertEqual(self.instance().get("marin")["status"], "ok")

    def test_online_lifetimes(self):
        app = cloud.make_app()
        self.assertEqual([(s.ttl, s.max_age) for s in (app.store, app.archive)], [(3600, 25 * 3600), (6 * 3600, 30 * 3600)])


if __name__ == "__main__":
    unittest.main()
