"""Vercel 上的接口：和本机的 server.py 用同一套逻辑，只换掉外面这层 HTTP。

和本机版的区别：
- 网页由 Vercel 的 CDN 提供，公开名单的回答也缓存在 CDN 里，多数请求到不了这里；单店明细只缓存一分钟。
- 没有“用已整理好的餐厅表”，访客只能看到自己导入的内容；时间线在浏览器里解析，这里只收到 place ID。
- 名单快照另存一份在 Vercel 的 Runtime Cache，部署新版本或换实例后不用从头去县网站取。
  快照过期就去官方来源更新，它只用来避免空等。
- 请求有大小上限，每个 IP 有次数上限，Google 查询另有每日上限。
  计数在内存里，实例重启就清零，所以只能防误用；真正的上限要在 Google Cloud 里设每日配额。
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

TMP = Path(os.environ.get("HEALTH_MAP_TMP", "/tmp/health-map"))  # Vercel 上只有 /tmp 能写
os.environ.setdefault("FOOD_HEALTH_INSPECT_CACHE_PATH", str(TMP / "cache.sqlite3"))

os.environ.setdefault("VERCEL_TELEMETRY_DISABLED", "1")

import server  # noqa: E402

try:
    from vercel.cache import get_cache  # 只在 Vercel 上安装，见 api/requirements.txt
except ImportError:
    get_cache = None

MAX_BODY = 500_000  # 只有店名和 place ID，用不了多少
DAY = 86400
RECENT_TTL = server.SNAPSHOT_TTL
ARCHIVE_TTL = 6 * 3600  # 比本机版的一天短
# 路径 -> (每个 IP 的次数, 秒)
IP_LIMITS = {"/api/places": (60, 600), "/api/lookup": (1500, 600), "/api/health": (600, 600), "/api/recent": (120, 600), "/api/warm": (10, 600),
             "/api/geocode": (60, 600), "/api/suggest": (400, 600), "/api/directory": (60, 600), "/api/find": (240, 600)}
# Contra Costa 的网站不欢迎程序，只替访客一家一家查，另外限得更紧。搜索和看明细各算一次
CC_PER_IP = (20, 600)
CC_TOTAL = (400, DAY)
GOOGLE_PER_IP = int(os.environ.get("GOOGLE_DAILY_PER_IP", "500"))
GOOGLE_TOTAL = int(os.environ.get("GOOGLE_DAILY_TOTAL", "1500"))
# 只认这些参数。多余的参数会绕开 CDN 缓存，直接拒绝
PARAMS = {"/api/meta": set(), "/api/recent": {"county", "all", "v", "fresh"}, "/api/warm": set(), "/api/health": {"id", "point"}, "/api/directory": {"county"}, "/api/find": set(),
          "/api/lookup": set(), "/api/places": set(), "/api/geocode": set(), "/api/suggest": set()}


def cdn(fresh: int, stale: int = 0) -> str:
    return f"public, max-age=0, s-maxage={fresh}" + (f", stale-while-revalidate={stale}" if stale else "")


def code_id() -> str:
    """查询和整理名单的代码的指纹。代码改了就不用旧快照，只改网页时快照照常沿用。"""
    files = [Path(server.__file__), *Path(server.service.__file__).parent.rglob("*.py")]
    digest = hashlib.sha256()
    for f in sorted(files):
        digest.update(f.read_bytes())
    return digest.hexdigest()[:12]


class SharedStore(server.RecentStore):
    """临时目录之外再存一份到 Runtime Cache。它不可用时和只有临时目录一样。"""

    def __init__(self, *args, shared=None, counties=server.service.RECENT_COUNTIES, **kwargs) -> None:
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
        except Exception as exc:  # noqa: BLE001 - 读不到就当没有
            print(f"shared snapshot: {type(exc).__name__}", file=sys.stderr)
            other = None
        return max((s for s in (snap, other) if s), key=lambda s: s["saved_at"], default=None)

    def _save(self, county: str, snap: dict) -> None:
        super()._save(county, snap)
        if self.shared is None:
            return
        try:
            # 压缩后离单条 2 MB 的上限很远，也省免费额度
            packed = base64.b64encode(gzip.compress(json.dumps(snap, ensure_ascii=False).encode(), 6)).decode()
            self.shared.set(self._key(county), packed, {"ttl": int(self.max_age), "name": f"{self.name}_{county}"})
        except Exception as exc:  # noqa: BLE001 - 存不了只是下次慢一点
            print(f"shared snapshot: {type(exc).__name__}", file=sys.stderr)


def make_app() -> server.App:
    geocoder = server.Geocoder()
    shared = get_cache(namespace="health-map") if get_cache else None

    def store(name: str, days: int | None, ttl: int) -> SharedStore:
        # 最多留到过期后一天，和 CDN 里旧名单能留的时间一样
        return SharedStore(TMP / "webapp", lambda county: server.recent(county, days, geocoder),
                           name=name, ttl=ttl, max_age=ttl + DAY, shared=shared)

    return server.App(geocoder=geocoder, store=store("recent", server.WINDOW_DAYS, RECENT_TTL),
                      archive=store("history", None, ARCHIVE_TTL),
                      names=SharedStore(TMP / "webapp", server.finder.directory, name="directory", ttl=DAY, max_age=7 * DAY,
                                        shared=shared, counties=server.finder.DIRECTORY))


class Refused(Exception):
    def __init__(self, code: int, text: str) -> None:
        super().__init__(text)
        self.code = code


class Counter:
    """每个 key 在一段时间内最多 limit 次。"""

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
    def __init__(self, app: server.App | None = None, counter: Counter | None = None, fetch=None) -> None:
        self.app = app or make_app()
        self.counter = counter or Counter()
        self.fetch = fetch or server.timeline.fetch_place

    def spare_portal(self, ip: str) -> None:
        if not self.counter.take(f"cc:{ip}", *CC_PER_IP):
            raise Refused(429, "操作太频繁，请过十分钟再试。")
        if not self.counter.take("cc", *CC_TOTAL):
            raise Refused(429, "今天查 Contra Costa 的次数用完了，请到官方网站查。")

    def get(self, path: str, q: dict, ip: str = "") -> tuple[int, dict, str]:
        """(状态码, 内容, Cache-Control)"""
        if path == "/api/meta":
            return 200, {**self.app.meta(), "local_csv": False}, cdn(3600, DAY)
        if path == "/api/recent":
            # 参数只收固定的值，不然随便改一个数就能绕过 CDN
            if q.get("all", "1") != "1" or q.get("fresh", "1") != "1" or q.get("v", str(server.API_VERSION)) != str(server.API_VERSION):
                raise Refused(400, "参数不对。")
            out = self.app.get(path, q)
            if out["status"] != "ok":
                # 不是 200 就不会进 CDN，也不会顶掉里面旧的好名单
                return 503, {"error": "县里的网站暂时没有回应，请稍后再试。"}, "no-store"
            if out["stale"] and not out["refresh_failed"]:
                # 先给旧快照，网页马上会带 fresh=1 再要新的
                return 200, out, "no-store"
            out = {**out, "stale": False}
            if out["refresh_failed"] or not out.get("later_checked", True):
                return 200, out, cdn(120, 600)
            # 从取到数据那一刻算起，不从进 CDN 的时候算起
            ttl = ARCHIVE_TTL if q.get("all") else RECENT_TTL
            left = max(1, min(ttl, int(out["saved_at"] + ttl - time.time())))
            return 200, out, cdn(left) if q.get("fresh") else cdn(left, DAY)
        if path == "/api/warm":
            return 200, self.warm(), "no-store"
        if path == "/api/health":
            if q.get("point", "1") != "1":
                raise Refused(400, "参数不对。")
            slow = q.get("id", "").startswith("cc:")
            if slow:
                self.spare_portal(ip)
            out = self.app.get(path, q)
            # 不给过期的：宁可多等一秒，也要点开就是官方现在的记录
            good = out["status"] == "ok" and not out.get("stale")
            return 200, out, cdn(server.PORTAL_TTL if slow else server.DETAIL_TTL) if good else "no-store"
        if path == "/api/directory":
            out = self.app.get(path, q)
            if out["status"] != "ok":
                return 503, {"error": "县里的网站暂时没有回应，请稍后再试。"}, "no-store"
            return 200, out, cdn(6 * 3600, DAY)
        raise KeyError(path)

    def warm(self) -> dict:
        """每天由 vercel.json 里的定时任务调用。没过期的不会重取，所以别人调用也没有影响。"""
        jobs = [(s, c) for s in (self.app.store, self.app.archive, self.app.names) for c in s.counties]

        def one(job) -> bool:
            store, county = job
            try:
                out = store.get(county, fresh=True)
                return out["status"] == "ok" and not out["refresh_failed"]
            except Exception as exc:  # noqa: BLE001 - 一个县失败不影响别的县
                print(f"warm {county}: {type(exc).__name__}", file=sys.stderr)
                return False

        # Runtime Cache 的连接信息跟着请求的 context 走，要带进线程
        with ThreadPoolExecutor(len(jobs)) as pool:
            done = [pool.submit(contextvars.copy_context().run, one, job) for job in jobs]
            ok = [f.result() for f in done]
        return {"ok": sum(ok), "failed": [f"{s.name}_{c}" for (s, c), good in zip(jobs, ok) if not good]}

    def post(self, path: str, q: dict, body, ip: str) -> dict:
        if path == "/api/find" and isinstance(body, dict) and body.get("county") == "contra_costa":
            self.spare_portal(ip)
        if path != "/api/places":
            return self.app.post(path, q, body)
        full = []

        def fetch(pid: str, key: str, lang: str) -> dict:
            if full or not self.counter.take(f"google:{ip}", GOOGLE_PER_IP, DAY) or not self.counter.take(
                    "google", GOOGLE_TOTAL, DAY):
                full.append(pid)
                return {"_error": 429}  # 不会被缓存，明天可以接着查
            return self.fetch(pid, key, lang)

        out = server.place_names(body, cache_path=TMP / "places_cache.json", key=server.api_key(), fetch=fetch)
        return {**out, "note": "今天查店名的次数用完了，剩下的地点明天可以接着查。" if full else ""}


CLOUD = Cloud()


class handler(BaseHTTPRequestHandler):  # noqa: N801 - Vercel 按这个名字找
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
            self.send_header("ETag", tag)  # 比对由 CDN 做。这里回 304 的话，CDN 就存不下内容了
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
            # Vercel 自己写入 x-real-ip，访客改不了
            ip = self.headers.get("x-real-ip") or self.client_address[0]
            if url.path in IP_LIMITS and not self.cloud.counter.take(f"{url.path}:{ip}", *IP_LIMITS[url.path]):
                raise Refused(429, "操作太频繁，请过十分钟再试。")
            code, out, cache = call(url.path, q, ip)
            self._json(code, out, cache, server.etag(out) if code == 200 and url.path == "/api/directory" else "")
        except Refused as exc:
            self._json(exc.code, {"error": str(exc)})
        except server.BadRequest as exc:
            self._json(400, {"error": str(exc)})
        except KeyError:
            self._json(404, {"error": "没有这个地址。"})
        except Exception as exc:  # noqa: BLE001
            print(f"{type(exc).__name__} at {urlparse(self.path).path}", file=sys.stderr)  # 不记店名
            self._json(500, {"error": "服务器出错了，请稍后再试。"})

    def do_GET(self) -> None:
        self._run(lambda path, q, ip: self.cloud.get(path, q, ip))

    def do_POST(self) -> None:
        def call(path: str, q: dict, ip: str) -> tuple[int, dict, str]:
            # 别的网站发不出这个自定义头（会被浏览器的跨域检查拦下）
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
