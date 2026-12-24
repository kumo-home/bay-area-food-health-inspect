"""部署版接口的离线测试，全部用合成数据。"""

import http.client
import json
import os
import sys
import tempfile
import threading
import unittest
import unittest.mock
from http.server import ThreadingHTTPServer
from pathlib import Path

os.environ.setdefault("HEALTH_MAP_TMP", tempfile.mkdtemp())
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))

import cloud  # noqa: E402

IDS = ["P1", "P2", "P3"]
PLACE = {"displayName": {"text": "Example Noodle"}, "primaryType": "chinese_restaurant",
         "formattedAddress": "1 Example St, San Jose, CA 95129, USA"}


class FakeApp:
    def __init__(self):
        self.recent = {"status": "ok", "refresh_failed": False, "stale": False, "items": []}

    def meta(self):
        return {"demo": False, "counties": [], "local_csv": True}

    def get(self, path, q):
        self.asked = q
        return dict(self.recent) if path == "/api/recent" else {"status": "ok"}

    def post(self, path, q, body):
        if path == "/api/geocode":
            return {"status": "ok", "hits": []}
        return {"status": "ok", "name": body["name"]}


class CloudTests(unittest.TestCase):
    def setUp(self):
        self.app = FakeApp()
        cloud.TMP = Path(tempfile.mkdtemp())
        os.environ["GOOGLE_MAPS_API_KEY"] = "test"
        self.cloud = cloud.Cloud(self.app, cloud.Counter(clock=lambda: 1000.0), fetch=lambda *_: PLACE)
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

    def ask(self, ids=IDS, resolve=False, **headers):
        return self.call("/api/places", json.dumps({"ids": ids, "resolve": resolve}), **headers)

    def test_public_answers_are_cached_by_the_cdn(self):
        code, _, cache = self.call("/api/recent?county=marin")
        self.assertEqual(code, 200)
        self.assertIn("s-maxage=3600", cache)
        self.assertEqual(self.app.asked["fresh"], "1")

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
        self.assertEqual(self.call("/api/recent?county=marin&fresh=1")[0], 400)
        self.assertEqual(self.call("/api/recent?county=marin&v=999")[0], 400)
        self.assertEqual(self.call(f"/api/recent?county=marin&v={cloud.server.API_VERSION}")[0], 200)
        self.assertEqual(self.call("/api/visited")[0], 404)
        self.assertFalse(self.call("/api/meta")[1]["local_csv"])

    def test_names(self):
        code, out, cache = self.ask()
        self.assertEqual((code, out["names"], cache), (200, {}, "no-store"))
        out = self.ask(resolve=True)[1]
        self.assertEqual((len(out["names"]), out["errors"], out["note"]), (3, 0, ""))
        self.assertEqual(self.ask(ids=["a/b"])[0], 400)

    def test_google_daily_limit(self):
        old, cloud.GOOGLE_PER_IP = cloud.GOOGLE_PER_IP, 1
        self.addCleanup(setattr, cloud, "GOOGLE_PER_IP", old)
        out = self.ask(resolve=True)[1]
        self.assertEqual(len(out["names"]), 1)
        self.assertIn("明天", out["note"])

    def test_key_never_reaches_the_browser(self):
        secret = "SECRET-KEY-VALUE"
        with unittest.mock.patch.dict(os.environ, {"GOOGLE_MAPS_API_KEY": secret}):
            self.cloud.app = cloud.server.App()
            self.assertIs(self.call("/api/meta")[1]["has_key"], True)
            seen = []
            for answer in (PLACE, {"_error": 403, "_body": f"bad key {secret}"}, {"_error": 404, "_body": secret}):
                self.cloud.fetch = lambda pid, key, lang: seen.append(key) or answer
                cloud.TMP = Path(tempfile.mkdtemp())
                self.assertNotIn(secret, json.dumps(self.ask(resolve=True)[1]))
            self.assertEqual(set(seen), {secret})
            self.assertNotIn(secret, json.dumps(self.call("/api/meta")[1]))

    def test_request_limits(self):
        self.assertEqual(self.call("/api/timeline", b"[]")[0], 404)
        self.assertEqual(self.call("/api/places", b"")[0], 413)
        self.assertEqual(self.call("/api/places", b"1", Content_Length=str(cloud.MAX_BODY + 1))[0], 413)
        self.assertEqual(self.call("/api/places", b"junk")[0], 400)
        self.assertEqual(self.call("/api/lookup", b"{}", X_Health_Map="0")[0], 403)

    def test_address_is_posted_never_cached_and_limited(self):
        body = json.dumps({"address": "1 Example St, San Jose"})
        self.assertEqual(self.call("/api/geocode", body), (200, {"status": "ok", "hits": []}, "no-store"))
        self.assertEqual(self.call("/api/geocode?address=1")[0], 400)
        self.assertEqual([self.call("/api/geocode", body)[0] for _ in range(60)][-1], 429)

    def test_each_ip_has_its_own_limit(self):
        codes = [self.ask(x_real_ip="1.1.1.1")[0] for _ in range(61)]
        self.assertEqual((codes[59], codes[60]), (200, 429))
        self.assertEqual(self.ask(x_real_ip="2.2.2.2")[0], 200)

    def test_vercel_json_uses_the_same_csp(self):
        config = json.loads((Path(__file__).resolve().parents[2] / "vercel.json").read_text(encoding="utf-8"))
        headers = {h["key"]: h["value"] for h in config["headers"][0]["headers"]}
        self.assertEqual(headers["Content-Security-Policy"], cloud.server.CSP)


if __name__ == "__main__":
    unittest.main()
