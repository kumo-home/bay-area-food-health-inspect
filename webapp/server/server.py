#!/usr/bin/env python3
"""餐厅卫生检查地图的本机服务：提供 dist/ 里的网页和 /api。

  python3 webapp/server/server.py          # 打开 http://127.0.0.1:8765
  python3 webapp/server/server.py --demo   # 虚构数据，不联网查询，适合截图或演示
  python3 webapp/server/server.py --lan    # 同一 Wi-Fi 下的手机和 iPad 也能打开，需要访问码

只用标准库。查询逻辑全部来自 skill 的 bayarea_health，时间线解析来自 tools/timeline-restaurants。
隐私：默认只监听 127.0.0.1；时间线只在内存里处理，不写入磁盘。什么会发到外网见 README.md。
"""

from __future__ import annotations

import argparse
import csv
import gzip
import hmac
import ipaddress
import json
import math
import mimetypes
import os
import re
import secrets
import socket
import subprocess
import sys
import threading
import time
import webbrowser
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlparse

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
for extra in (HERE, REPO / "skills/restaurant-health-inspection/scripts", REPO / "tools/timeline-restaurants"):
    sys.path.insert(0, str(extra))

import demo  # noqa: E402
import estimate  # noqa: E402
import matching  # noqa: E402
import report  # noqa: E402
import timeline_restaurants as timeline  # noqa: E402
from bayarea_health import service  # noqa: E402
from bayarea_health.adapters import alameda  # noqa: E402
from bayarea_health.common import CachedFetcher, Settings, SourceError, date_value, number  # noqa: E402

STATIC = HERE.parent / "dist"
DATA = REPO / "data"
MAX_UPLOAD = 200 * 1024 * 1024
HISTORY = 5
WINDOW_DAYS = 90  # 一次取满 90 天，网页在本地切换 7 / 30 / 90 天
SNAPSHOT_TTL = 3600
ARCHIVE_TTL = 24 * 3600  # “不限”的全部历史一天更新一次；最近 90 天的部分由网页用上面的名单补上
SEVERITY = {"closure": 3, "conditional_pass": 2, "pass": 1}
TZ = timeline.ZoneInfo("America/Los_Angeles") if timeline.ZoneInfo else None

# 页面上逐县显示的说明。估算分只在 estimate.py 里算，始终和官方分数分开显示。
COUNTY_NOTES = {
    "santa_clara": "唯一有百分制分数的县。牌色只看严重违规，和分数是两回事。只保留最近两年。",
    "san_francisco": "没有官方分数，只有通过 / 有条件通过 / 关停；≈ 是估算分。2025 年 7 月后公开记录明显变少，近期名单可能不全。",
    "san_mateo": "没有官方分数；≈ 是估算分。只能列出“最新结果仍是黄/红牌”的店，已复查通过的不会出现。",
    "marin": "没有官方分数；≈ 是按严重违规标记算的估算分。常缺现场描述。",
    "alameda": "没有分数，信息太少也不估算。只收录有违规的检查，所以查不到不代表没检查过。不含 Berkeley。",
    "contra_costa": "没有分数。县网站不允许批量查询，这里只给官方查询链接。",
}
COUNTY_BY_PREFIX = {"sf": "san_francisco", "smc": "san_mateo", "marin": "marin"}
PORTALS = {"contra_costa": report.CONTRA_COSTA_PORTAL}

# 构建后的网页不需要内联脚本；地图底图只允许 OpenFreeMap
CSP = ("default-src 'self'; img-src 'self' data: blob: https://tiles.openfreemap.org; "
       "connect-src 'self' https://tiles.openfreemap.org; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; "
       "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")


class BadRequest(Exception):
    pass


# ---------- coordinates ----------

BBOX = timeline.REGIONS["bay"]
GEOCODER = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress"


def in_bay(lat, lng) -> bool:
    a, b, c, d = BBOX
    return lat is not None and lng is not None and a <= lat <= b and c <= lng <= d


class Geocoder:
    """公开餐厅地址 -> 坐标，用美国人口普查局的免费接口（不需要 key），结果缓存半年。
    只用于县里没给坐标的公开名单，从不发送时间线里的地点。"""

    def __init__(self, fetcher: CachedFetcher | None = None) -> None:
        if fetcher is None:
            settings = Settings()
            settings.cache_ttl = settings.max_stale = 180 * 86400
            fetcher = CachedFetcher(settings)
        self.fetcher = fetcher

    def locate(self, address: str, city: str) -> tuple[float, float] | None:
        if not address or not city:
            return None
        query = urlencode({"address": f"{address}, {city}, CA", "benchmark": "Public_AR_Current", "format": "json"})
        try:
            payload, _, _ = self.fetcher.get(f"{GEOCODER}?{query}", "census.geocoder")
            point = payload["result"]["addressMatches"][0]["coordinates"]
            lat, lng = float(point["y"]), float(point["x"])
        except (SourceError, KeyError, IndexError, TypeError, ValueError):
            return None
        return (lat, lng) if in_bay(lat, lng) else None


# ---------- view 1: recent problems ----------


def group_recent(items: list[dict]) -> list[dict]:
    """One pin per restaurant: its newest problem inspection, plus every one in the window (`events`)."""
    by_id: dict[str, list[dict]] = defaultdict(list)
    for it in items:
        by_id[it["restaurant_id"]].append(it)
    out = []
    for rid, group in by_id.items():
        group.sort(key=lambda i: (i.get("date") or "", SEVERITY.get(i.get("result"), 0)), reverse=True)
        top = group[0]
        lat, lng = top.get("latitude"), top.get("longitude")
        ok = in_bay(lat, lng)
        out.append({
            "id": rid, "county": top["county"], "name": top.get("name"), "address": top.get("address"),
            "city": top.get("city"), "date": top.get("date"), "result": top.get("result"),
            "worst": max((i.get("result") for i in group), key=lambda r: SEVERITY.get(r, 0)),
            "score": top.get("score"), "count": len(group),
            "events": [{"date": i.get("date"), "result": i.get("result"), "score": i.get("score")} for i in group],
            "link": top.get("report_url") or top.get("facility_url") or "",
            "lat": lat if ok else None, "lng": lng if ok else None, "approx": False, "passed_on": None,
        })
    out.sort(key=lambda r: r["date"] or "", reverse=True)
    return out


def later_visits(county: str, ids: list[str], since: str, instances: dict | None = None) -> dict:
    """{restaurant_id: {"passes": [日期], "point": (lat, lng) | None}}。

    近期名单只列黄/红牌，这里补查同一批店在期间内的通过记录，免得把已经复查通过的店画成
    仍有问题。Marin 顺便取官方坐标（名单查询里没有）。San Mateo 名单本来就是最新结果，不用查。
    Alameda 只公布有违规的检查，所以只能认出“有违规但仍是绿牌”的那些通过。"""
    adapter = service.make(county, instances)
    prefix = f"{adapter.id_prefix}:"
    official = [i[len(prefix):] for i in ids]
    out: dict = {i: {"passes": [], "point": None} for i in ids}
    if county == "alameda" and hasattr(adapter, "_features"):
        offset = 0
        while True:
            rows, more_rows = adapter._features(
                {"where": f"Grade='G' AND Activity_Date >= DATE '{since}'", "groupByFieldsForStatistics": "Facility_ID",
                 "outStatistics": json.dumps([{"statisticType": "max", "onStatisticField": "Activity_Date",
                                               "outStatisticFieldName": "last_pass"}]),
                 "orderByFields": "Facility_ID", "resultOffset": offset, "resultRecordCount": 2000,
                 "returnGeometry": "false"}, "later_visits", [], [])
            for r in rows:
                slot = out.get(prefix + str(r.get("Facility_ID")))
                if slot is not None:
                    slot["passes"].append(alameda.epoch_or_date(r.get("last_pass")) or "")
            offset += len(rows)
            if not rows or not more_rows:
                return out
    spec = {
        "santa_clara": ("business_id", "date", "result", since.replace("-", ""), ""),
        "san_francisco": ("permit_number", "inspection_date", "facility_rating_status", since, ""),
        "marin": ("business_id", "inspection_date", "placard", since, ",businessaddress"),
    }.get(county)
    if spec is None or not hasattr(adapter, "_query"):
        return out
    id_field, date_field, result_field, start, more = spec
    for n in range(0, len(official), 80):
        chunk = ",".join("'" + i.replace("'", "''") + "'" for i in official[n:n + 80])
        params = {"$select": f"{id_field},{date_field},{result_field}{more}",
                  "$where": f"{id_field} in({chunk}) AND {date_field}>='{start}'",
                  # Marin 每条违规一行，合并后才是每次检查一行
                  "$group": f"{id_field},{date_field},{result_field}{more}", "$limit": 50000}
        rows = (adapter._query("inspections", params, [], []) if county == "santa_clara"
                else adapter._query(params, "later_visits", [], []))
        for r in rows:
            slot = out.get(prefix + str(r.get(id_field)))
            if slot is None:
                continue
            if str(r.get(result_field) or "").strip().upper() in ("G", "PASS", "GREEN"):
                slot["passes"].append(date_value(r.get(date_field)) or "")
            place = r.get("businessaddress")
            if isinstance(place, dict):
                lat, lng = number(place.get("latitude")), number(place.get("longitude"))
                if in_bay(lat, lng):
                    slot["point"] = (lat, lng)
    return out


def all_time(county: str, instances: dict | None = None) -> dict:
    """这个县公开数据里的全部黄/红牌检查。一次查询有条数上限，被截断的时间段就对半再查。"""
    today = date.today()
    cuts = [date(2000, 1, 1)] + [today - timedelta(days=n) for n in (730, 547, 365, 182)]
    spans = [(a, b - timedelta(days=1)) for a, b in zip(cuts, cuts[1:])] + [(cuts[-1], today)]
    items: list[dict] = []
    truncated = failed = False
    while spans:
        start, end = spans.pop()
        out = service.recent([county], start.isoformat(), end.isoformat(), None, True, False, instances=instances)
        info = out["counties"][county]
        if info["status"] != "ok":
            if failed:
                return out
            failed = True  # 要查好几段，偶尔一次超时就再试一次
            spans.append((start, end))
            continue
        if info.get("truncated") and start < end:
            middle = start + (end - start) // 2
            spans += [(start, middle), (middle + timedelta(days=1), end)]
            continue
        truncated = truncated or info.get("truncated", False)
        items += out["items"]
    since = min((i["date"] for i in items if i.get("date")), default=today.isoformat())
    return {"status": "ok", "since": since, "until": today.isoformat(), "items": items,
            "counties": {county: {"status": "ok", "truncated": truncated}}}


def recent(county: str, days: int | None, geocoder: Geocoder, instances: dict | None = None) -> dict:
    """days 为 None 时不限时间。"""
    if county not in service.RECENT_COUNTIES:
        raise BadRequest("这个县不能按日期列出名单。")
    out = (all_time(county, instances) if days is None
           else service.recent_window(county=county, days=days, instances=instances))
    if out["status"] == "invalid_argument":
        raise BadRequest(out.get("message", ""))
    info = (out.get("counties") or {}).get(county, {})
    rows = group_recent(out.get("items") or [])
    checked = True
    if rows:
        try:
            later = later_visits(county, [r["id"] for r in rows], out["since"], instances)
        except SourceError:
            later, checked = {}, False
        for r in rows:
            extra = later.get(r["id"]) or {"passes": [], "point": None}
            # 同一天的先后顺序不明，只认之后日期的通过
            r["passed_on"] = max((d for d in extra["passes"] if d > (r["date"] or "9999")), default=None)
            if r["lat"] is None and extra["point"]:
                r["lat"], r["lng"] = extra["point"]
    missing = [r for r in rows if r["lat"] is None]
    if missing:
        with ThreadPoolExecutor(4) as pool:
            points = pool.map(lambda r: geocoder.locate(r["address"], r["city"]), missing)
            for r, point in zip(missing, points):
                if point:
                    r["lat"], r["lng"], r["approx"] = point[0], point[1], True
    latest = None
    newest = max((r["date"] or "" for r in rows), default="")
    if info.get("status") == "ok" and newest < (date.today() - timedelta(days=6)).isoformat():
        # 最近一周没有名单，可能是“没有问题”，也可能是“数据停更”，所以查一下最新日期
        latest = service.coverage(county, instances).get("latest_inspection_date")
    return {"county": county, "status": info.get("status", out["status"]), "message": info.get("message"),
            "truncated": info.get("truncated", False), "since": out.get("since"), "until": out.get("until"),
            "latest_inspection_date": latest, "later_checked": checked, "items": rows}


class RecentStore:
    """各县名单的快照（只有公开数据），存在 ~/.cache 里，让网页一打开就有内容。

    有快照就马上返回；过期的标 stale，网页随后用 fresh=1 再取一次新的。县网站连不上时继续用旧快照。"""

    def __init__(self, folder: Path, load, clock=time.time, name: str = "recent", ttl: float = SNAPSHOT_TTL) -> None:
        self.folder, self.load, self.clock, self.name, self.ttl = folder, load, clock, name, ttl
        self.locks: dict[str, threading.Lock] = defaultdict(threading.Lock)

    def _path(self, county: str) -> Path:
        return self.folder / f"{self.name}_{county}.json"

    def _read(self, county: str) -> dict | None:
        try:
            snap = json.loads(self._path(county).read_text(encoding="utf-8"))
            return snap if isinstance(snap["saved_at"], (int, float)) and isinstance(snap["data"], dict) else None
        except (OSError, ValueError, KeyError, TypeError):
            return None

    def _write(self, county: str, data: dict) -> None:
        try:
            self.folder.mkdir(parents=True, exist_ok=True)
            path = self._path(county)
            tmp = path.with_suffix(".tmp")
            tmp.write_text(json.dumps({"saved_at": self.clock(), "data": data}, ensure_ascii=False), encoding="utf-8")
            tmp.replace(path)
        except OSError:
            pass  # 存不了快照只是下次慢一点

    def _wrap(self, snap: dict, failed: bool = False) -> dict:
        age = self.clock() - snap["saved_at"]
        return {**snap["data"], "saved_at": int(snap["saved_at"]),
                "stale": not 0 <= age < self.ttl or not snap["data"].get("later_checked", True),
                "refresh_failed": failed}

    def get(self, county: str, fresh: bool = False) -> dict:
        if county not in service.RECENT_COUNTIES:
            raise BadRequest("这个县不能按日期列出名单。")
        snap = self._read(county)
        if snap and (not fresh or not self._wrap(snap)["stale"]):
            return self._wrap(snap)
        with self.locks[county]:
            snap = self._read(county)  # 等锁的时候别的请求可能刚取完
            if snap and not self._wrap(snap)["stale"]:
                return self._wrap(snap)
            data = self.load(county)
            if data["status"] == "ok":
                self._write(county, data)
                return {**data, "saved_at": int(self.clock()), "stale": False, "refresh_failed": False}
            if snap:
                return self._wrap(snap, failed=True)
            return {**data, "saved_at": None, "stale": False, "refresh_failed": True}

    def warm_one(self, county: str, only_saved: bool = False) -> None:
        """在后台刷新一个县。only_saved：没存过快照就不取。"""
        if only_saved and self._read(county) is None:
            return
        try:
            self.get(county, fresh=True)
        except Exception as exc:  # noqa: BLE001 - 预取失败时，网页自己的请求会再报一次
            print(f"{county}: {type(exc).__name__}: {exc}", file=sys.stderr)


# ---------- inspection details ----------

EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")


def redact(value):
    """检查员备注里偶尔有店主邮箱，页面上不显示。"""
    if isinstance(value, str):
        return EMAIL.sub("[邮箱已隐藏]", value)
    if isinstance(value, list):
        return [redact(v) for v in value]
    if isinstance(value, dict):
        return {k: redact(v) for k, v in value.items()}
    return value


def health(rid: str, instances: dict | None = None) -> dict:
    if rid.startswith("cc:"):
        raise BadRequest("Contra Costa 请到官方网站查询。")
    out = service.health(rid, HISTORY, instances)
    if out["status"] == "invalid_argument":
        raise BadRequest(out.get("message", ""))
    inspections = out.get("inspections") or []
    county = (out.get("restaurant") or {}).get("county") or COUNTY_BY_PREFIX.get(rid.split(":")[0], "")
    estimate.annotate(county, inspections, bool(out.get("has_more_history")))
    keep = ("inspection_id", "date", "type", "result", "score", "estimate", "comment", "violations", "report_url")
    return {
        "status": out["status"], "message": out.get("message"), "restaurant": out.get("restaurant"),
        "inspections": [redact({k: i.get(k) for k in keep}) for i in inspections],
        "source_links": out.get("source_links") or [],
    }


# ---------- view 2: my timeline ----------


def load_places_cache(path: Path) -> dict:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def api_key() -> str | None:
    timeline.load_dotenv(REPO / ".env")
    return os.environ.get("GOOGLE_MAPS_API_KEY")


_places_lock = threading.Lock()


def import_timeline(data, *, min_minutes: float, near_work_m: float, resolve: bool,
                    cache_path: Path | None = None, key: str | None = None, fetch=None) -> dict:
    """时间线 -> 餐厅。店名先查本机缓存；resolve=True（用户点了按钮）才会问 Google。"""
    cache_path = cache_path or DATA / "places_cache.json"
    fetch = fetch or timeline.fetch_place
    try:
        fmt, visits = timeline.parse_export(data)
    except (ValueError, TypeError, AttributeError) as exc:
        raise BadRequest("看不懂这个文件：需要 Google Maps 时间线导出的 JSON。") from exc
    places, stats = timeline.select_places(visits, min_minutes=min_minutes, region="bay", since=None,
                                           until=None, near_work_m=near_work_m, tz=TZ)
    cache = load_places_cache(cache_path)
    todo = [p for p in places if p not in cache and not places[p].name]
    errors = 0
    if resolve and todo:
        if not key:
            raise BadRequest("没有找到 GOOGLE_MAPS_API_KEY，请先写进仓库根目录的 .env。")
        with _places_lock:
            cache = load_places_cache(cache_path)
            for pid in todo:
                try:
                    got = fetch(pid, key, "en")
                except OSError:
                    got = {"_error": "network"}
                # 只缓存“查到了”和“地点已不存在”；额度、网络、key 的错误下次可以重试
                if "_error" not in got or got["_error"] in (400, 404):
                    cache[pid] = got
                else:
                    errors += 1
                    if errors >= 3:
                        break
            cache_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = cache_path.with_suffix(".tmp")
            tmp.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")
            tmp.replace(cache_path)
        todo = [p for p in places if p not in cache and not places[p].name]
    rows = timeline.build_rows(places, cache, public=False)
    if any(r["is_food"] is not None for r in rows):
        food = [r for r in rows if r["is_food"] is True]
    else:
        food = [r for r in rows if r["name"]]
    return {"format": fmt, "stats": stats, "unresolved": len(todo), "resolve_errors": errors,
            "has_key": bool(key), "places": [visited_row(r) for r in food]}


def visited_row(r: dict) -> dict:
    def num(v):
        try:
            f = float(v)
        except (TypeError, ValueError):
            return None
        return f if math.isfinite(f) else None
    return {"key": r.get("place_id") or f"{r.get('name')}|{r.get('address')}", "name": r.get("name"),
            "street": r.get("street", ""), "city": r.get("city", ""), "address": r.get("address", ""),
            "lat": num(r.get("lat")), "lng": num(r.get("lng")), "visits": int(num(r.get("visits")) or 0),
            "last_visit": (r.get("last_visit") or "")[:10]}


def local_csv(path: Path | None = None) -> dict:
    path = path or DATA / "timeline_restaurants.csv"
    if not path.exists():
        raise BadRequest("没有找到 data/timeline_restaurants.csv。")
    with path.open(encoding="utf-8") as f:
        rows = [visited_row(r) for r in csv.DictReader(f) if r.get("name")]
    return {"format": "csv", "stats": {}, "unresolved": 0, "resolve_errors": 0, "has_key": False, "places": rows}


def lookup(row: dict, instances: dict | None = None) -> dict:
    """一家去过的店 -> 最近的检查。带 id 表示用户已经从候选里选定了门店，不再匹配。"""
    row = {k: str(row.get(k) or "")[:200] for k in ("name", "city", "street", "id")}
    if not row["name"]:
        raise BadRequest("缺少店名。")
    skipped = report.batch_skip(row)
    if skipped:
        cc = report.is_contra_costa(row)
        return {"status": "skipped", "county": "contra_costa" if cc else "", "note": skipped["note"],
                "link": skipped["link"]}
    if row["id"].startswith("cc:"):
        raise BadRequest("Contra Costa 只能到官方网站查。")
    found = {"status": "ok", "restaurant_id": row["id"], "note": "这是你选的登记门店"} if row["id"] else \
        matching.find(row["name"], row["city"], row["street"], instances)
    base = {"status": found["status"], "county": found.get("county") or "", "link": "",
            "note": found.get("note") or found.get("where_to_look") or found.get("message") or ""}
    if found["status"] != "ok":
        return {**base, "candidates": found.get("candidates") or []}
    facility = service.health(found["restaurant_id"], HISTORY, instances=instances)
    if facility["status"] == "invalid_argument":
        raise BadRequest("门店编号不对。")
    if facility["status"] == "source_unavailable":
        return {**base, "status": "source_unavailable"}
    rest = facility.get("restaurant") or {}
    base.update(id=rest.get("restaurant_id"), official_name=rest.get("name"), official_address=rest.get("address"),
                county=facility.get("county") or base["county"])
    links = facility.get("source_links") or []
    base["link"] = links[0]["url"] if links else ""
    inspections = facility.get("inspections") or []
    if not inspections:
        return {**base, "status": facility.get("status") or "no_inspections"}
    # 投诉回访等可能没有牌色；Santa Clara 的复查没有分数，所以分数单独取最近一次有分的
    judged = next((i for i in inspections if i.get("result") in SEVERITY), inspections[0])
    scored = next((i for i in inspections if i.get("score") is not None), None)
    estimate.annotate(base["county"], inspections, bool(facility.get("has_more_history")))
    guessed = next((i for i in inspections if (i.get("estimate") or {}).get("score") is not None), None)
    problems = [i for i in inspections if i.get("result") in ("conditional_pass", "closure")]
    return {**base, "status": "ok", "date": judged.get("date"), "result": judged.get("result"),
            "score": scored["score"] if scored else None, "score_date": scored["date"] if scored else None,
            "estimate": guessed["estimate"] if guessed else None, "estimate_date": guessed["date"] if guessed else None,
            "checked": len(inspections), "problems": len(problems),
            "last_problem_date": problems[0].get("date") if problems else None}


# ---------- http ----------


class App:
    def __init__(self, demo_mode: bool = False, instances: dict | None = None,
                 geocoder: Geocoder | None = None, store: RecentStore | None = None,
                 archive: RecentStore | None = None) -> None:
        self.demo, self.instances = demo_mode, instances
        self.geocoder = geocoder or Geocoder()
        self.store = store or RecentStore(
            Settings().cache_path.parent / "webapp",
            lambda county: recent(county, WINDOW_DAYS, self.geocoder, self.instances))
        self.archive = archive or RecentStore(
            Settings().cache_path.parent / "webapp",
            lambda county: recent(county, None, self.geocoder, self.instances), name="history", ttl=ARCHIVE_TTL)

    def warm(self) -> None:
        """启动时在后台刷新各县名单。全部历史要查得久一些，选过“不限”的人才需要，所以只更新已有的。"""
        def one(county: str) -> None:
            self.store.warm_one(county)
            self.archive.warm_one(county, only_saved=True)
        for county in service.RECENT_COUNTIES:
            threading.Thread(target=one, args=(county,), daemon=True).start()

    def meta(self) -> dict:
        counties = [{"id": c, "name": a.display_name, "has_score": a.capabilities["has_score"],
                     "recent": c in service.RECENT_COUNTIES, "note": COUNTY_NOTES.get(c, ""),
                     "portal": PORTALS.get(c, "")} for c, a in service.ADAPTERS.items()]
        counties.sort(key=lambda c: list(COUNTY_NOTES).index(c["id"]) if c["id"] in COUNTY_NOTES else 99)
        return {"demo": self.demo, "counties": counties,
                "local_csv": not self.demo and (DATA / "timeline_restaurants.csv").exists()}

    def get(self, path: str, q: dict) -> dict:
        if path == "/api/meta":
            return self.meta()
        if path == "/api/recent":
            county = q.get("county", "")
            everything = q.get("all") == "1"
            if self.demo:
                out = demo.recent(county, 3650 if everything else WINDOW_DAYS)
            else:
                out = (self.archive if everything else self.store).get(county, fresh=q.get("fresh") == "1")
            # 网页靠 all 认出旧版服务：旧版会忽略这个参数，只给 90 天
            return {**out, "all": everything}
        if path == "/api/health":
            return demo.health(q.get("id", "")) if self.demo else health(q.get("id", ""), self.instances)
        if path == "/api/visited":
            return demo.visited() if self.demo else local_csv()
        raise KeyError(path)

    def post(self, path: str, q: dict, body) -> dict:
        if path == "/api/lookup":
            if not isinstance(body, dict):
                raise BadRequest("格式不对。")
            return demo.lookup(body) if self.demo else lookup(body, self.instances)
        if path == "/api/timeline":
            if self.demo:
                raise BadRequest("演示模式不读取真实时间线，请去掉 --demo 再导入。")
            try:
                minutes, near = float(q.get("min_minutes", "15")), float(q.get("near_work", "300"))
            except ValueError as exc:
                raise BadRequest("筛选条件必须是数字。") from exc
            return import_timeline(body, min_minutes=minutes, near_work_m=near,
                                   resolve=q.get("resolve") == "1", key=api_key())
        raise KeyError(path)


TYPES = {".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".woff2": "font/woff2",
         ".svg": "image/svg+xml"}


COOKIE = "health_map_code"


def access_code(path: Path) -> str:
    """其他设备用的访问码。存在本机，重启后不变，手机上的书签可以一直用；删掉文件就换新的。"""
    try:
        code = path.read_text(encoding="utf-8").strip()
        if len(code) >= 10:
            return code
    except OSError:
        pass
    code = "".join(secrets.choice("abcdefghjkmnpqrstuvwxyz23456789") for _ in range(10))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.unlink(missing_ok=True)
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8") as f:
        f.write(code)
    return code


def is_loopback(address: str) -> bool:
    try:
        return ipaddress.ip_address(address).is_loopback
    except ValueError:
        return False


def lan_hosts() -> list[str]:
    """这台电脑在局域网里的名字和 IP。名字不随 IP 变，排在前面。"""
    hosts = []
    try:
        name = subprocess.run(["scutil", "--get", "LocalHostName"], capture_output=True, text=True,
                              timeout=3).stdout.strip()
        if name:
            hosts.append(f"{name}.local")
    except (OSError, subprocess.SubprocessError):
        pass  # 不是 macOS
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("192.0.2.1", 9))  # UDP 的 connect 不发包，只用来选出网卡
            ip = s.getsockname()[0]
        if not is_loopback(ip):
            hosts.append(ip)
    except OSError:
        pass
    return hosts


def make_handler(app: App, dev_port: int | None = None, code: str | None = None):
    """code 不为空时，其他设备带着访问码也能打开；为空时只接受本机。"""
    class Handler(BaseHTTPRequestHandler):
        server_version = "health-map"
        protocol_version = "HTTP/1.1"  # 保持连接，少几次握手
        timeout = 60

        def log_message(self, *args) -> None:  # 店名不进终端日志
            pass

        def _send(self, code: int, body: bytes, ctype: str, cache: str = "no-store") -> None:
            zipped = len(body) > 1024 and not ctype.startswith("font/") and "gzip" in self.headers.get(
                "Accept-Encoding", "")
            if zipped:
                body = gzip.compress(body, 5)
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            if zipped:
                self.send_header("Content-Encoding", "gzip")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", cache)
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy", CSP)
            self.end_headers()
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass

        def _json(self, code: int, data: dict) -> None:
            self._send(code, json.dumps(data, ensure_ascii=False).encode(), "application/json; charset=utf-8")

        def _allowed(self) -> bool:
            """本机直接放行；其他设备要有访问码。Host 可以伪造，所以本机还要看连接来自哪里。"""
            ports = {self.server.server_address[1], dev_port}
            local = {f"{host}:{p}" for host in ("127.0.0.1", "localhost") for p in ports if p}  # 防 DNS rebinding
            if is_loopback(self.client_address[0]) and self.headers.get("Host") in local:
                return True
            if code and self._has_code(self._cookie()):
                return True
            self.close_connection = True
            if code and self.command == "GET":
                url = urlparse(self.path)
                if self._has_code(parse_qs(url.query).get("k", [""])[-1]):
                    # 访问码换成 cookie，并从地址栏去掉。Lax：从信息或备忘录里点开链接时也要能带上
                    self.send_response(303)
                    self.send_header("Location", "/")
                    self.send_header("Set-Cookie", f"{COOKIE}={code}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax")
                    self.send_header("Cache-Control", "no-store")
                    self.send_header("Referrer-Policy", "no-referrer")
                    self.send_header("Content-Length", "0")
                    self.send_header("Connection", "close")
                    self.end_headers()
                    return False
                if not url.path.startswith("/api/"):
                    self._send(403, "请用电脑终端里显示的完整地址打开（带 ?k= 的那个）。".encode(), "text/plain; charset=utf-8")
                    return False
            self._json(403, {"error": "访问码不对，请用电脑终端里显示的完整地址重新打开。" if code else "只能从本机打开。"})
            return False

        def _cookie(self) -> str:
            try:
                got = SimpleCookie(self.headers.get("Cookie", "")).get(COOKIE)
            except CookieError:
                return ""
            return got.value if got else ""

        def _has_code(self, given: str) -> bool:
            return hmac.compare_digest(given.encode("utf-8", "replace"), (code or "").encode())

        def _run(self, call) -> None:
            try:
                self._json(200, call())
            except BadRequest as exc:
                self._json(400, {"error": str(exc)})
            except KeyError:
                self._json(404, {"error": "没有这个地址。"})
            except Exception as exc:  # noqa: BLE001 - 单个请求出错不影响页面其他部分
                print(f"{type(exc).__name__}: {exc}", file=sys.stderr)
                self._json(500, {"error": "内部错误，详情见终端。"})

        def do_GET(self) -> None:
            if not self._allowed():
                return
            url = urlparse(self.path)
            if url.path.startswith("/api/"):
                q = {k: v[-1] for k, v in parse_qs(url.query).items()}
                self._run(lambda: app.get(url.path, q))
                return
            target = (STATIC / (url.path.lstrip("/") or "index.html")).resolve()
            if STATIC not in target.parents or not target.is_file():
                missing = not (STATIC / "index.html").is_file()
                self._json(404, {"error": "网页还没有构建：在 webapp/ 里运行 npm install && npm run build。" if missing
                                 else "没有这个文件。"})
                return
            ctype = TYPES.get(target.suffix) or mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            if ctype.startswith("text/") or ctype.endswith("javascript"):
                ctype += "; charset=utf-8"
            # 构建产物的文件名带内容哈希，可以一直缓存
            hashed = target.parent.name == "assets"
            self._send(200, target.read_bytes(), ctype,
                       "public, max-age=31536000, immutable" if hashed else "no-cache")

        def do_POST(self) -> None:
            if not self._allowed():
                return
            # 别的网站发不出这个自定义头（会被浏览器的跨域检查拦下）
            if self.headers.get("X-Health-Map") != "1":
                self.close_connection = True  # 请求体没读，不能复用连接
                self._json(403, {"error": "请从本页面操作。"})
                return
            try:
                size = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                size = -1
            if not 0 < size <= MAX_UPLOAD:
                self.close_connection = True
                self._json(413, {"error": "文件太大或是空的。"})
                return
            raw = self.rfile.read(size)
            url = urlparse(self.path)
            q = {k: v[-1] for k, v in parse_qs(url.query).items()}
            try:
                body = json.loads(raw)
            except ValueError:
                self._json(400, {"error": "不是有效的 JSON 文件。"})
                return
            self._run(lambda: app.post(url.path, q, body))

    return Handler


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--demo", action="store_true", help="用虚构数据，不查询任何县网站")
    ap.add_argument("--dev-port", type=int, help="允许 Vite 开发服务器（npm run dev）转发请求的端口")
    ap.add_argument("--lan", action="store_true", help="让同一 Wi-Fi 下的手机和 iPad 也能打开（需要访问码）")
    ap.add_argument("--no-open", action="store_true", help="不自动打开浏览器")
    args = ap.parse_args(argv)
    app = App(args.demo)
    if not args.demo:
        app.warm()
    code = access_code(Settings().cache_path.parent / "webapp" / "access_code") if args.lan else None
    server = ThreadingHTTPServer(("0.0.0.0" if args.lan else "127.0.0.1", args.port),
                                 make_handler(app, args.dev_port, code))
    url = f"http://127.0.0.1:{server.server_address[1]}"
    print(f"{'演示模式：' if args.demo else ''}{url}  （Ctrl+C 停止）")
    if code:
        print("手机和 iPad 连同一个 Wi-Fi，打开下面任意一个地址（带访问码，不要发给别人）：")
        for host in lan_hosts():
            print(f"  http://{host}:{server.server_address[1]}/?k={code}")
    if not args.no_open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
