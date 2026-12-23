"""Vercel 上的接口：和本机的 server.py 用同一套逻辑，只换掉外面这层 HTTP。

和本机版的区别：
- 网页由 Vercel 的 CDN 提供，公开数据的回答也缓存在 CDN 里，多数请求到不了这里。
- 没有“用已整理好的餐厅表”，访客只能看到自己导入的内容；时间线只在内存里解析。
- 上传有大小上限，每个 IP 有次数上限，Google 查询另有每日上限。
  计数在内存里，实例重启就清零，所以只能防误用；真正的上限要在 Google Cloud 里设每日配额。
"""

from __future__ import annotations

import gzip
import json
import os
import sys
import threading
import time
import zlib
from collections import defaultdict
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, urlparse

TMP = Path(os.environ.get("HEALTH_MAP_TMP", "/tmp/health-map"))  # Vercel 上只有 /tmp 能写
os.environ.setdefault("FOOD_HEALTH_INSPECT_CACHE_PATH", str(TMP / "cache.sqlite3"))

import server  # noqa: E402

MAX_BODY = 4_300_000  # Vercel 的硬上限是 4.5 MB
MAX_UNZIPPED = 40 * 1024 * 1024
DAY = 86400
# 路径 -> (每个 IP 的次数, 秒)
IP_LIMITS = {"/api/timeline": (20, 600), "/api/lookup": (1500, 600), "/api/health": (600, 600), "/api/recent": (120, 600)}
GOOGLE_PER_IP = int(os.environ.get("GOOGLE_DAILY_PER_IP", "500"))
GOOGLE_TOTAL = int(os.environ.get("GOOGLE_DAILY_TOTAL", "1500"))
# 只认这些参数。多余的参数会绕开 CDN 缓存，直接拒绝
PARAMS = {"/api/meta": set(), "/api/recent": {"county", "all"}, "/api/health": {"id"},
          "/api/lookup": set(), "/api/timeline": {"min_minutes", "near_work", "resolve"}}


def cdn(fresh: int, stale: int) -> str:
    return f"public, max-age=0, s-maxage={fresh}, stale-while-revalidate={stale}"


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


def unpack(raw: bytes, zipped: bool):
    if zipped:
        try:
            d = zlib.decompressobj(16 + zlib.MAX_WBITS)
            raw = d.decompress(raw, MAX_UNZIPPED)
        except zlib.error as exc:
            raise Refused(400, "文件传输时损坏了，请再试一次。") from exc
        if d.unconsumed_tail:
            raise Refused(413, "时间线太大了。")
    try:
        return json.loads(raw)
    except ValueError as exc:
        raise Refused(400, "不是有效的 JSON 文件。") from exc


class Cloud:
    def __init__(self, app: server.App | None = None, counter: Counter | None = None, fetch=None) -> None:
        self.app = app or server.App()
        self.counter = counter or Counter()
        self.fetch = fetch or server.timeline.fetch_place

    def get(self, path: str, q: dict) -> tuple[int, dict, str]:
        """(状态码, 内容, Cache-Control)"""
        if path == "/api/meta":
            return 200, {**self.app.meta(), "local_csv": False}, cdn(3600, DAY)
        if path == "/api/recent":
            if q.get("all", "1") != "1":
                raise Refused(400, "参数不对。")
            out = self.app.get(path, {**q, "fresh": "1"})
            if out["status"] != "ok":
                # 不是 200 就不会进 CDN，也不会顶掉里面旧的好名单
                return 503, {"error": "县里的网站暂时没有回应，请稍后再试。"}, "no-store"
            failed = out["refresh_failed"] or not out.get("later_checked", True)
            # 网页不用再要一次新的，过期由 CDN 在后台更新
            hours = 6 if q.get("all") else 1
            return 200, {**out, "stale": False}, cdn(120, 600) if failed else cdn(hours * 3600, DAY)
        if path == "/api/health":
            out = self.app.get(path, q)
            return 200, out, cdn(3600, DAY) if out["status"] == "ok" else "no-store"
        raise KeyError(path)

    def post(self, path: str, q: dict, body, ip: str) -> dict:
        if path != "/api/timeline":
            return self.app.post(path, q, body)
        full = []

        def fetch(pid: str, key: str, lang: str) -> dict:
            if full or not self.counter.take(f"google:{ip}", GOOGLE_PER_IP, DAY) or not self.counter.take(
                    "google", GOOGLE_TOTAL, DAY):
                full.append(pid)
                return {"_error": 429}  # 不会被缓存，明天可以接着查
            return self.fetch(pid, key, lang)

        try:
            minutes, near = float(q.get("min_minutes", "15")), float(q.get("near_work", "300"))
        except ValueError as exc:
            raise Refused(400, "筛选条件必须是数字。") from exc
        out = server.import_timeline(body, min_minutes=minutes, near_work_m=near, resolve=q.get("resolve") == "1",
                                     cache_path=TMP / "places_cache.json", key=server.api_key(), fetch=fetch)
        return {**out, "note": "今天查店名的次数用完了，剩下的地点明天可以接着查。" if full else ""}


CLOUD = Cloud()


class handler(BaseHTTPRequestHandler):  # noqa: N801 - Vercel 按这个名字找
    cloud = CLOUD

    def log_message(self, *args) -> None:
        pass

    def _json(self, code: int, data: dict, cache: str = "no-store") -> None:
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        if len(body) > 1024 and "gzip" in self.headers.get("Accept-Encoding", ""):
            body = gzip.compress(body, 6)
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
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
            self._json(*call(url.path, q, ip))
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
        self._run(lambda path, q, ip: self.cloud.get(path, q))

    def do_POST(self) -> None:
        def call(path: str, q: dict, ip: str) -> tuple[int, dict]:
            # 别的网站发不出这个自定义头（会被浏览器的跨域检查拦下）
            if self.headers.get("X-Health-Map") != "1":
                raise Refused(403, "请从本页面操作。")
            try:
                size = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                size = 0
            if not 0 < size <= MAX_BODY:
                raise Refused(413, "文件太大或是空的。")
            body = unpack(self.rfile.read(size), self.headers.get("Content-Type") == "application/gzip")
            return 200, self.cloud.post(path, q, body, ip)
        self._run(call)
