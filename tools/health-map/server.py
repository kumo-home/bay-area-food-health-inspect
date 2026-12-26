#!/usr/bin/env python3
"""Serve the local inspection map at http://127.0.0.1:8765.

Run python3 tools/health-map/server.py with --demo for fictional offline data.
The two views show recent yellow and red inspections and previously visited restaurants.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import mimetypes
import os
import re
import sys
import threading
import webbrowser
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlparse

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
for extra in (HERE, REPO / "skills/restaurant-health-inspection/scripts", REPO / "tools/timeline-restaurants"):
    sys.path.insert(0, str(extra))

import demo  # noqa: E402
import estimate  # noqa: E402
import report  # noqa: E402
import timeline_restaurants as timeline  # noqa: E402
from bayarea_health import service  # noqa: E402
from bayarea_health.common import CachedFetcher, Settings, SourceError, date_value, number  # noqa: E402

STATIC = HERE / "static"
DATA = REPO / "data"
MAX_UPLOAD = 200 * 1024 * 1024
HISTORY = 5
SEVERITY = {"closure": 3, "conditional_pass": 2, "pass": 1}
TZ = timeline.ZoneInfo("America/Los_Angeles") if timeline.ZoneInfo else None

# County notes for the map. Keep estimates from estimate.py distinct from official scores.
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

CSP = ("default-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; "
       "connect-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; "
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
    """Geocode public county addresses with the Census API and cache for six months. Never send Timeline
    locations.
    """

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
    """One pin per restaurant: its newest problem inspection, plus how many in the window."""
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
            "link": top.get("report_url") or top.get("facility_url") or "",
            "lat": lat if ok else None, "lng": lng if ok else None, "approx": False, "passed_on": None,
        })
    out.sort(key=lambda r: r["date"] or "", reverse=True)
    return out


def later_visits(county: str, ids: list[str], since: str, instances: dict | None = None) -> dict:
    """Map restaurant IDs to pass dates and coordinates for the same facilities in the selected period."""
    adapter = service.make(county, instances)
    prefix = f"{adapter.id_prefix}:"
    official = [i[len(prefix):] for i in ids]
    out: dict = {i: {"passes": [], "point": None} for i in ids}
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
                  "$where": f"{id_field} in({chunk}) AND {date_field}>='{start}'", "$limit": 5000}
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


def recent(county: str, days: int, geocoder: Geocoder, instances: dict | None = None) -> dict:
    if county not in service.RECENT_COUNTIES:
        raise BadRequest("这个县不能按日期列出名单。")
    out = service.recent_window(county=county, days=days, instances=instances)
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
            # Within-day order is unknown. Count only passes on later dates.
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
    if info.get("status") == "ok" and not rows:
        # Check the latest date to distinguish an empty result from a stalled feed.
        latest = service.coverage(county, instances).get("latest_inspection_date")
    return {"county": county, "status": info.get("status", out["status"]), "message": info.get("message"),
            "truncated": info.get("truncated", False), "since": out.get("since"), "until": out.get("until"),
            "latest_inspection_date": latest, "later_checked": checked, "items": rows}


# ---------- inspection details ----------

EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")


def redact(value):
    """Hide owner email addresses that occasionally appear in inspector notes."""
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
    out = service.health(rid, HISTORY, instances, region="bay_area")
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
    """Check the local cache first. Contact Google only when the user explicitly requests resolution."""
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
                # Cache hits and permanent removals. Allow retries after quota, network or key errors.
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
    """Look up the latest inspection using the batch script's facility matching rules."""
    row = {k: str(row.get(k) or "")[:200] for k in ("name", "city", "street")}
    if not row["name"]:
        raise BadRequest("缺少店名。")
    skipped = report.batch_skip(row)
    if skipped:
        cc = report.is_contra_costa(row)
        return {"status": "skipped", "county": "contra_costa" if cc else "", "note": skipped["note"],
                "link": skipped["link"]}
    result = service.lookup_place(row["name"], row["city"], row["street"] or None, max_facilities=3,
                                  history=HISTORY, instances=instances, region="bay_area")
    base = {"status": result.get("status"), "county": result.get("county") or "", "note": "", "link": ""}
    if result["status"] not in ("ok", "partial"):
        base["note"] = result.get("where_to_look") or result.get("message") or ""
        return base
    facility, note = report.pick_facility(result.get("facilities") or [], row["street"])
    base["note"] = note
    if facility is None:
        return {**base, "status": "ambiguous"}
    rest = facility.get("restaurant") or {}
    base.update(id=rest.get("restaurant_id"), official_name=rest.get("name"), official_address=rest.get("address"),
                county=facility.get("county") or base["county"])
    links = facility.get("source_links") or []
    base["link"] = links[0]["url"] if links else ""
    inspections = facility.get("inspections") or []
    if not inspections:
        return {**base, "status": facility.get("status") or "no_inspections"}
    # Some follow-ups lack placards or scores. Find the latest scored inspection separately.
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
                 geocoder: Geocoder | None = None) -> None:
        self.demo, self.instances = demo_mode, instances
        self.geocoder = geocoder or Geocoder()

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
            try:
                days = int(q.get("days", "30"))
            except ValueError as exc:
                raise BadRequest("days 必须是数字。") from exc
            county = q.get("county", "")
            return demo.recent(county, days) if self.demo else recent(county, days, self.geocoder, self.instances)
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


def make_handler(app: App):
    class Handler(BaseHTTPRequestHandler):
        server_version = "health-map"

        def log_message(self, *args) -> None:  # Keep restaurant names out of terminal logs.
            pass

        def _send(self, code: int, body: bytes, ctype: str) -> None:
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy", CSP)
            self.end_headers()
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass

        def _json(self, code: int, data: dict) -> None:
            self._send(code, json.dumps(data, ensure_ascii=False).encode(), "application/json; charset=utf-8")

        def _local(self) -> bool:
            """Accept only local hostnames to prevent DNS rebinding."""
            port = self.server.server_address[1]
            if self.headers.get("Host") in (f"127.0.0.1:{port}", f"localhost:{port}"):
                return True
            self._json(403, {"error": "只能从本机打开。"})
            return False

        def _run(self, call) -> None:
            try:
                self._json(200, call())
            except BadRequest as exc:
                self._json(400, {"error": str(exc)})
            except KeyError:
                self._json(404, {"error": "没有这个地址。"})
            except Exception as exc:  # noqa: BLE001 - Isolate failures to the current request.
                print(f"{type(exc).__name__}: {exc}", file=sys.stderr)
                self._json(500, {"error": "内部错误，详情见终端。"})

        def do_GET(self) -> None:
            if not self._local():
                return
            url = urlparse(self.path)
            if url.path.startswith("/api/"):
                q = {k: v[-1] for k, v in parse_qs(url.query).items()}
                self._run(lambda: app.get(url.path, q))
                return
            target = (STATIC / (url.path.lstrip("/") or "index.html")).resolve()
            if STATIC not in target.parents or not target.is_file():
                self._json(404, {"error": "没有这个文件。"})
                return
            ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            if ctype.startswith("text/") or ctype.endswith("javascript"):
                ctype += "; charset=utf-8"
            self._send(200, target.read_bytes(), ctype)

        def do_POST(self) -> None:
            if not self._local():
                return
            # Browsers require CORS approval to send this header from another origin.
            if self.headers.get("X-Health-Map") != "1":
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
    ap.add_argument("--no-open", action="store_true", help="不自动打开浏览器")
    args = ap.parse_args(argv)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(App(args.demo)))
    url = f"http://127.0.0.1:{server.server_address[1]}"
    print(f"{'演示模式：' if args.demo else ''}{url}  （Ctrl+C 停止）")
    if not args.no_open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
