"""部署版接口的离线测试，全部用合成数据。"""

import gzip
import http.client
import json
import os
import sys
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

os.environ.setdefault("HEALTH_MAP_TMP", tempfile.mkdtemp())
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))

import cloud  # noqa: E402

VISITS = [{"startTime": "2026-11-01T12:00:00-08:00", "endTime": "2026-11-01T13:00:00-08:00",
           "visit": {"topCandidate": {"placeID": pid, "semanticType": "Unknown", "placeLocation": "geo:37.3,-121.9"}}}
          for pid in ("P1", "P2", "P3")]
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

    def upload(self, query="", data=VISITS, **headers):
        return self.call(f"/api/timeline{query}", gzip.compress(json.dumps(data).encode()),
                         Content_Type="application/gzip", **headers)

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
        self.assertEqual(self.call("/api/visited")[0], 404)
        self.assertFalse(self.call("/api/meta")[1]["local_csv"])

    def test_import_and_resolve(self):
        code, out, cache = self.upload()
        self.assertEqual((code, out["places"], out["unresolved"], cache), (200, [], 3, "no-store"))
        out = self.upload("?resolve=1&min_minutes=15&near_work=0")[1]
        self.assertEqual((len(out["places"]), out["unresolved"], out["note"]), (3, 0, ""))

    def test_google_daily_limit(self):
        old, cloud.GOOGLE_PER_IP = cloud.GOOGLE_PER_IP, 1
        self.addCleanup(setattr, cloud, "GOOGLE_PER_IP", old)
        out = self.upload("?resolve=1")[1]
        self.assertEqual((len(out["places"]), out["unresolved"]), (1, 2))
        self.assertIn("明天", out["note"])

    def test_upload_limits(self):
        self.assertEqual(self.call("/api/timeline", b"")[0], 413)
        self.assertEqual(self.call("/api/timeline", b"1", Content_Length=str(cloud.MAX_BODY + 1))[0], 413)
        old, cloud.MAX_UNZIPPED = cloud.MAX_UNZIPPED, 100
        self.addCleanup(setattr, cloud, "MAX_UNZIPPED", old)
        self.assertEqual(self.upload()[0], 413)
        self.assertEqual(self.call("/api/timeline", b"junk", Content_Type="application/gzip")[0], 400)
        self.assertEqual(self.call("/api/lookup", b"{}", X_Health_Map="0")[0], 403)

    def test_each_ip_has_its_own_limit(self):
        codes = [self.upload(x_real_ip="1.1.1.1")[0] for _ in range(21)]
        self.assertEqual((codes[19], codes[20]), (200, 429))
        self.assertEqual(self.upload(x_real_ip="2.2.2.2")[0], 200)

    def test_vercel_json_uses_the_same_csp(self):
        config = json.loads((Path(__file__).resolve().parents[2] / "vercel.json").read_text(encoding="utf-8"))
        headers = {h["key"]: h["value"] for h in config["headers"][0]["headers"]}
        self.assertEqual(headers["Content-Security-Policy"], cloud.server.CSP)


if __name__ == "__main__":
    unittest.main()
