"""Adapt the local server to Vercel. Cache public lists on the CDN and single-facility details for one minute.

Visitors import their own data. The browser parses Timeline files and contacts Google directly
with the visitor's own key. Runtime Cache preserves public lists across instances and deployments.
Refresh expired snapshots from official sources. Limit request size and apply per-IP counters
that reset when the instance restarts.
"""

from __future__ import annotations

import base64
import contextvars
import gzip
import hashlib
import json
import os
import sys
import threading
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, urlparse

TMP = Path(os.environ.get("HEALTH_MAP_TMP", "/tmp/health-map"))  # Only /tmp is writable on Vercel.
os.environ.setdefault("FOOD_HEALTH_INSPECT_CACHE_PATH", str(TMP / "cache.sqlite3"))

os.environ.setdefault("VERCEL_TELEMETRY_DISABLED", "1")

import server  # noqa: E402

try:
    from vercel.cache import get_cache  # Vercel-only dependency listed in api/requirements.txt.
except ImportError:
    get_cache = None

MAX_BODY = 500_000  # Names and addresses take little space.
DAY = 86400
RECENT_TTL = server.SNAPSHOT_TTL
ARCHIVE_TTL = 6 * 3600  # Shorter than the local one-day TTL.
# Path to (requests per IP, window in seconds).
IP_LIMITS = {"/api/lookup": (1500, 600), "/api/health": (600, 600), "/api/recent": (120, 600), "/api/warm": (10, 600),
             "/api/geocode": (60, 600), "/api/suggest": (400, 600), "/api/directory": (60, 600), "/api/find": (240, 600)}
# Restrict Contra Costa to individual visits with tighter limits. Count search and detail separately.
CC_PER_IP = (20, 600)
CC_TOTAL = (400, DAY)
# Reject extra parameters that could bypass the CDN cache.
PARAMS = {"/api/meta": {"region"}, "/api/recent": {"county", "all", "v", "fresh", "part"}, "/api/warm": set(), "/api/health": {"id", "point"}, "/api/directory": {"county"}, "/api/find": set(),
          "/api/lookup": set(), "/api/geocode": set(), "/api/suggest": set()}


def cdn(fresh: int, stale: int = 0) -> str:
    return f"public, max-age=0, s-maxage={fresh}" + (f", stale-while-revalidate={stale}" if stale else "")


def code_id() -> str:
    """Fingerprint data retrieval and processing so UI-only changes preserve snapshots."""
    files = [Path(server.__file__), Path(server.regions.__file__), Path(server.events.__file__), Path(server.estimate.__file__),
             Path(server.ratings.__file__), Path(server.points.__file__), server.points.FILE,
             Path(server.sf_zips.__file__), server.sf_zips.FILE, Path(server.ratings.kinds.__file__), server.ratings.kinds.FILE, Path(server.ratings.groups.__file__), *Path(server.service.__file__).parent.rglob("*.py")]
    digest = hashlib.sha256()
    for f in sorted(files):
        digest.update(f.read_bytes())
    return digest.hexdigest()[:12]


class SharedStore(server.RecentStore):
    """Keep a second copy in Runtime Cache and fall back to temporary storage if unavailable."""

    def __init__(self, *args, shared=None, counties=server.regions.RECENT, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self.counties = counties
        self.shared, self.code = shared, code_id()

    def _key(self, county: str) -> str:
        return f"{self.name}:{county}:{self.code}"

    def _read(self, county: str) -> dict | None:
        snap = super()._read(county)
        if self.shared is None or (snap and self.clock() - snap["saved_at"] < self.ttl):
            return snap
        try:
            packed = self.shared.get(self._key(county))
            other = self._usable(json.loads(gzip.decompress(base64.b64decode(packed)))) if packed else None
        except Exception as exc:  # noqa: BLE001 - Treat failed reads as cache misses.
            print(f"shared snapshot: {type(exc).__name__}", file=sys.stderr)
            other = None
        return max((s for s in (snap, other) if s), key=lambda s: s["saved_at"], default=None)

    def _save(self, county: str, snap: dict) -> None:
        super()._save(county, snap)
        if self.shared is None:
            return
        try:
            # Compression saves quota and keeps entries well under 2 MB.
            packed = base64.b64encode(gzip.compress(json.dumps(snap, ensure_ascii=False).encode(), 6)).decode()
            self.shared.set(self._key(county), packed, {"ttl": int(self.max_age), "name": f"{self.name}_{county}"})
        except Exception as exc:  # noqa: BLE001 - Failed writes only slow down the next request.
            print(f"shared snapshot: {type(exc).__name__}", file=sys.stderr)


def make_app() -> server.App:
    geocoder = server.Geocoder()
    shared = get_cache(namespace="health-map") if get_cache else None

    def store(name: str, days: int | None, ttl: int, counties: list[str]) -> SharedStore:
        # Keep expired entries for one extra day, matching the CDN stale window.
        return SharedStore(TMP / "webapp", lambda county: server.recent(county, days, geocoder),
                           name=name, ttl=ttl, max_age=ttl + DAY, shared=shared, counties=counties)

    return server.App(geocoder=geocoder, store=store("recent", server.WINDOW_DAYS, RECENT_TTL, server.regions.RECENT),
                      archive=store("history", None, ARCHIVE_TTL, server.regions.ARCHIVE),
                      names=SharedStore(TMP / "webapp", server.finder.directory, name="directory", ttl=DAY, max_age=7 * DAY,
                                        shared=shared, counties=server.regions.DIRECTORY))


class Refused(Exception):
    def __init__(self, code: int, text: str) -> None:
        super().__init__(text)
        self.code = code


class Counter:
    """Allow at most limit requests per key in each time window."""

    def __init__(self, clock=time.time) -> None:
        self.clock, self.lock = clock, threading.Lock()
        self.used: dict[tuple, int] = defaultdict(int)

    def take(self, key: str, limit: int, seconds: int) -> bool:
        window = int(self.clock() // seconds)
        slot = (key, seconds, window)
        with self.lock:
            if len(self.used) > 20000:
                self.used = defaultdict(int, {k: n for k, n in self.used.items() if k[2] >= int(self.clock() // k[1])})
            if self.used[slot] >= limit:
                return False
            self.used[slot] += 1
            return True


class Cloud:
    def __init__(self, app: server.App | None = None, counter: Counter | None = None) -> None:
        self.app = app or make_app()
        self.counter = counter or Counter()

    def spare_portal(self, ip: str) -> None:
        if not self.counter.take(f"cc:{ip}", *CC_PER_IP):
            raise Refused(429, "操作太频繁，请过十分钟再试。")
        if not self.counter.take("cc", *CC_TOTAL):
            raise Refused(429, "今天查 Contra Costa 的次数用完了，请到官方网站查。")

    def get(self, path: str, q: dict, ip: str = "") -> tuple[int, dict, str]:
        """HTTP status, body and Cache-Control header."""
        if path == "/api/meta":
            return 200, {**self.app.get(path, q), "local_csv": False, "has_key": False}, cdn(3600, DAY)
        if path == "/api/recent":
            # Allow only fixed values to prevent cache bypass through arbitrary parameters.
            if q.get("all", "1") != "1" or q.get("fresh", "1") != "1" or q.get("v", str(server.API_VERSION)) != str(server.API_VERSION):
                raise Refused(400, "参数不对。")
            out = self.app.get(path, q)
            if out["status"] != "ok":
                # A non-200 response leaves the previous successful list in the CDN.
                return 503, {"error": "县里的网站暂时没有回应，请稍后再试。"}, "no-store"
            if out["stale"] and not out["refresh_failed"]:
                # Serve the snapshot first. The client follows up with fresh=1.
                return 200, server.part(out, q), "no-store"
            out = {**out, "stale": False}
            if out["refresh_failed"] or server.incomplete(out):
                return 200, server.part(out, q), cdn(120, 600)
            # Measure age from retrieval, including time before the CDN cached the response.
            ttl = ARCHIVE_TTL if q.get("all") else RECENT_TTL
            left = max(1, min(ttl, int(out["saved_at"] + ttl - time.time())))
            return 200, server.part(out, q), cdn(left) if q.get("fresh") else cdn(left, DAY)
        if path == "/api/warm":
            return 200, self.warm(), "no-store"
        if path == "/api/health":
            if q.get("point", "1") != "1":
                raise Refused(400, "参数不对。")
            slow = q.get("id", "").startswith("cc:")
            if slow:
                self.spare_portal(ip)
            out = self.app.get(path, q)
            # Wait for current official details rather than serving a stale record.
            good = out["status"] == "ok" and not out.get("stale")
            return 200, out, cdn(server.PORTAL_TTL if slow else server.DETAIL_TTL) if good else "no-store"
        if path == "/api/directory":
            out = self.app.get(path, q)
            if out["status"] != "ok":
                return 503, {"error": "县里的网站暂时没有回应，请稍后再试。"}, "no-store"
            return 200, out, cdn(6 * 3600, DAY)
        raise KeyError(path)

    def warm(self) -> dict:
        """Scheduled daily in vercel.json. Extra calls skip unexpired entries."""
        jobs = [(s, c) for s in (self.app.store, self.app.archive, self.app.names) for c in s.counties]

        def one(job) -> bool:
            store, county = job
            try:
                out = store.get(county, fresh=True)
                return out["status"] == "ok" and not out["refresh_failed"]
            except Exception as exc:  # noqa: BLE001 - Isolate failures by county.
                print(f"warm {county}: {type(exc).__name__}", file=sys.stderr)
                return False

        # Propagate the request context to worker threads for Runtime Cache access.
        with ThreadPoolExecutor(len(jobs)) as pool:
            done = [pool.submit(contextvars.copy_context().run, one, job) for job in jobs]
            ok = [f.result() for f in done]
        return {"ok": sum(ok), "failed": [f"{s.name}_{c}" for (s, c), good in zip(jobs, ok) if not good]}

    def post(self, path: str, q: dict, body, ip: str) -> dict:
        if path == "/api/find" and isinstance(body, dict) and body.get("county") == "contra_costa":
            self.spare_portal(ip)
        if path == "/api/lookup" and isinstance(body, dict) and server.asks_portal(body):
            self.spare_portal(ip)
        return self.app.post(path, q, body)


CLOUD = Cloud()


class handler(BaseHTTPRequestHandler):  # noqa: N801 - Vercel discovers this class by name.
    cloud = CLOUD

    def log_message(self, *args) -> None:
        pass

    def _json(self, code: int, data: dict, cache: str = "no-store", tag: str = "") -> None:
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        if len(body) > 1024 and "gzip" in self.headers.get("Accept-Encoding", ""):
            body = gzip.compress(body, 6)
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        if tag:
            self.send_header("ETag", tag)  # Let the CDN validate responses. A 304 here would leave it without a body to cache.
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def _run(self, call) -> None:
        try:
            url = urlparse(self.path)
            if url.path not in PARAMS:
                raise KeyError(url.path)
            q = {k: v[-1] for k, v in parse_qs(url.query, keep_blank_values=True).items()}
            if set(q) - PARAMS[url.path]:
                raise Refused(400, "参数不对。")
            # Vercel sets x-real-ip independently of client headers.
            ip = self.headers.get("x-real-ip") or self.client_address[0]
            if url.path in IP_LIMITS and not self.cloud.counter.take(f"{url.path}:{ip}", *IP_LIMITS[url.path]):
                raise Refused(429, "操作太频繁，请过十分钟再试。")
            code, out, cache = call(url.path, q, ip)
            self._json(code, out, cache, server.etag(url.path, out) if code == 200 else "")
        except Refused as exc:
            self._json(exc.code, {"error": str(exc)})
        except server.BadRequest as exc:
            self._json(400, {"error": str(exc)})
        except KeyError:
            self._json(404, {"error": "没有这个地址。"})
        except Exception as exc:  # noqa: BLE001
            print(f"{type(exc).__name__} at {urlparse(self.path).path}", file=sys.stderr)  # Keep restaurant names out of logs.
            self._json(500, {"error": "服务器出错了，请稍后再试。"})

    def do_GET(self) -> None:
        self._run(lambda path, q, ip: self.cloud.get(path, q, ip))

    def do_POST(self) -> None:
        def call(path: str, q: dict, ip: str) -> tuple[int, dict, str]:
            # Browsers require CORS approval to send this header from another origin.
            if self.headers.get("X-Health-Map") != "1":
                raise Refused(403, "请从本页面操作。")
            try:
                size = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                size = 0
            if not 0 < size <= MAX_BODY:
                raise Refused(413, "请求太大或是空的。")
            try:
                body = json.loads(self.rfile.read(size))
            except ValueError as exc:
                raise Refused(400, "格式不对。") from exc
            return 200, self.cloud.post(path, q, body, ip), "no-store"
        self._run(call)
