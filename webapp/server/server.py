#!/usr/bin/env python3
"""Serve dist/ and /api locally with the standard library.

Run python3 webapp/server/server.py and open http://127.0.0.1:8765/sf-bay-area/.
Use --demo for fictional data or --lan for access from another device with a code.
The default listener is 127.0.0.1. The browser parses Timeline files locally.
See README.md for the data sent to external services.
"""

from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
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
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlencode, urlparse
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
for extra in (HERE, REPO / "skills/restaurant-health-inspection/scripts", REPO / "tools/timeline-restaurants"):
    sys.path.insert(0, str(extra))

import demo  # noqa: E402
import estimate  # noqa: E402
import events  # noqa: E402
import finder  # noqa: E402
import matching  # noqa: E402
import points  # noqa: E402
import ratings  # noqa: E402
import regions  # noqa: E402
import sf_zips  # noqa: E402
import report  # noqa: E402
import timeline_restaurants as timeline  # noqa: E402
from bayarea_health import service  # noqa: E402
from bayarea_health.adapters import alameda, santa_clara  # noqa: E402
from bayarea_health.common import CachedFetcher, Settings, SourceError, date_value, http_get_json, number  # noqa: E402
from regions import Region  # noqa: E402

STATIC = HERE.parent / "dist"
DATA = REPO / "data"
MAX_BODY = 2 * 1024 * 1024
HISTORY = 5
DEPTH = service.HISTORY_MAX  # Count recurring issues across a longer history than the detail view displays.
WINDOW_DAYS = 90  # Fetch 90 days once and switch between 7, 30 and 90 days in the browser.
# Bump when response fields change so snapshots refresh and clients detect older servers.
API_VERSION = 12
SNAPSHOT_TTL = 3600
ARCHIVE_TTL = 24 * 3600  # Refresh the full archive daily and overlay the current 90-day results in the browser.
COUNTY_BY_PREFIX = {"sf": "san_francisco", "smc": "san_mateo", "marin": "marin"}
SEVERITY = {"closure": 3, "conditional_pass": 2, "unsatisfactory": 2, "pass": 1}

# Allow OpenFreeMap basemaps and avoid inline scripts in the production build.
CSP = ("default-src 'self'; img-src 'self' data: blob: https://tiles.openfreemap.org; "
       "connect-src 'self' https://tiles.openfreemap.org https://places.googleapis.com; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; "
       "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")


class BadRequest(Exception):
    pass


def region_of(asked) -> Region:
    """The region a request names. Pages from before regions existed send none."""
    given = asked.get("region") if isinstance(asked, dict) else None
    if given is None:
        return regions.DEFAULT
    if not isinstance(given, str) or given not in regions.REGIONS:
        raise BadRequest("参数不对。")
    return regions.REGIONS[given]


# ---------- coordinates ----------

GEOCODER = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress"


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

    def locate(self, address: str, city: str, region: Region) -> tuple[float, float] | None:
        if not address or not city:
            return None
        query = urlencode({"address": f"{address}, {city}, {region.state}", "benchmark": "Public_AR_Current", "format": "json"})
        try:
            payload, _, _ = self.fetcher.get(f"{GEOCODER}?{query}", "census.geocoder")
            point = payload["result"]["addressMatches"][0]["coordinates"]
            lat, lng = float(point["y"]), float(point["x"])
        except (SourceError, KeyError, IndexError, TypeError, ValueError):
            return None
        return (lat, lng) if region.contains(lat, lng) else None


def typed_address(text) -> tuple[str, str]:
    """Normalized address and house number."""
    text = " ".join(text.split()) if isinstance(text, str) else ""
    number_given = re.match(r"(\d+)[A-Za-z]?\s+\S", text)
    if not number_given or len(text) > 150:
        raise BadRequest("请写门牌号、街名和城市。")
    return text, number_given[1]


ARCGIS = "https://geocode-api.arcgis.com/arcgis/rest/services/World/GeocodeServer"


def arcgis_area(region: Region) -> dict:
    """Use identical bounds and categories for Esri suggestions and coordinate lookups."""
    return {"searchExtent": ",".join(map(str, region.suggest_area)), "category": "Address", "countryCode": "USA", "f": "json"}


def arcgis_key() -> str | None:
    timeline.load_dotenv(REPO / ".env")
    return os.environ.get("ARCGIS_API_KEY")


class ArcgisError(Exception):
    """Esri produced no result. A refusal indicates a key, permission or quota error."""

    def __init__(self, code: int = 0) -> None:
        super().__init__(f"ArcGIS error {code}")
        self.status = "refused" if code in (401, 403, 498, 499) else "unavailable"
        print(f"Esri 地址查询出错：{code or '连不上'}", file=sys.stderr)  # Keep addresses out of logs.


def arcgis_get(path: str, params: dict, key: str) -> dict:
    """Pass the key in a header. Check the JSON body for errors even on HTTP 200."""
    request = Request(f"{ARCGIS}/{path}?{urlencode(params)}",
                      headers={"Accept": "application/json", "X-Esri-Authorization": f"Bearer {key}"})
    try:
        with urlopen(request, timeout=8) as r:
            data = json.loads(r.read(1_000_000))
    except HTTPError as exc:
        raise ArcgisError(exc.code) from exc
    except (OSError, ValueError) as exc:
        raise ArcgisError from exc
    if not isinstance(data, dict):
        raise ArcgisError
    if "error" in data:
        code = data["error"].get("code") if isinstance(data["error"], dict) else 0
        raise ArcgisError(code if isinstance(code, int) else 0)
    return data


def suggest_address(text, key: str | None, fetch=arcgis_get, region: Region = regions.DEFAULT) -> dict:
    """Fetch suggestions as the user types. Do not cache or share Esri responses between users."""
    text, house = typed_address(text)
    if not key:
        return {"status": "unavailable", "items": []}
    try:
        found = fetch("suggest", {**arcgis_area(region), "text": text, "maxSuggestions": 6}, key).get("suggestions") or []
        items = [{"text": s["text"], "key": s["magicKey"]} for s in found
                 if not s.get("isCollection") and re.match(rf"{house}\b", s["text"])]
    except ArcgisError as exc:
        return {"status": exc.status, "items": []}
    except (KeyError, TypeError, AttributeError):
        return {"status": "unavailable", "items": []}
    return {"status": "ok", "items": items[:5]}


def arcgis_address(text, key: str, magic: str = "", fetch=arcgis_get, region: Region = regions.DEFAULT) -> dict:
    """Resolve one address per quota unit. The magic key identifies a selected suggestion."""
    text, house = typed_address(text)
    params = {**arcgis_area(region), "SingleLine": text, "outFields": "ShortLabel,City,Postal,AddNum", "maxLocations": 1}
    if magic:
        params["magicKey"] = magic
    try:
        found = fetch("findAddressCandidates", params, key).get("candidates") or []
    except ArcgisError as exc:
        return {"status": exc.status, "hits": []}
    except AttributeError:
        return {"status": "unavailable", "hits": []}
    hits = []
    for c in found:
        try:
            a, lat, lng = c["attributes"], float(c["location"]["y"]), float(c["location"]["x"])
            label = ", ".join(x for x in (a["ShortLabel"], a.get("City")) if x)
            if region.contains(lat, lng) and str(a.get("AddNum")) == house and (magic or c["score"] >= 90):
                hits.append({"label": label, "zip": a.get("Postal") or "", "lat": lat, "lng": lng})
        except (KeyError, TypeError, ValueError):
            continue
    return {"status": "ok", "hits": hits}


def geocode(body, key: str | None, census=None, fetch=arcgis_get, region: Region = regions.DEFAULT) -> dict:
    """Resolve selected suggestions with Esri. For typed addresses try Census first, then Esri."""
    body = body if isinstance(body, dict) else {}
    magic = body.get("key")
    if key and isinstance(magic, str) and 0 < len(magic) <= 2000:
        return arcgis_address(body.get("address"), key, magic, fetch, region)
    out = census(body.get("address")) if census else find_address(body.get("address"), region=region)
    if out["hits"] or not key:
        return out
    # Report Esri failures separately from missing addresses.
    return arcgis_address(body.get("address"), key, fetch=fetch, region=region)


def find_address(text, fetch=None, region: Region = regions.DEFAULT) -> dict:
    """Resolve typed addresses without caching or logging them because they may be private homes."""
    text, house = typed_address(text)
    query = urlencode({"address": text, "benchmark": "Public_AR_Current", "format": "json"})
    try:
        payload = (fetch or (lambda url: http_get_json(url, 10)))(f"{GEOCODER}?{query}")
        matches = payload["result"]["addressMatches"]
    except (SourceError, KeyError, TypeError):
        return {"status": "unavailable", "hits": []}
    hits = []
    for m in matches:
        try:
            lat, lng = float(m["coordinates"]["y"]), float(m["coordinates"]["x"])
            street, city, _, code = [" ".join(w.capitalize() for w in part.split()) for part in m["matchedAddress"].split(",")]
        except (KeyError, TypeError, ValueError):
            continue
        # Check for a different house number or a street with the same name in another city.
        if region.contains(lat, lng) and street.split()[0] == house:
            hits.append({"label": f"{street}, {city}", "zip": code, "lat": lat, "lng": lng})
    return {"status": "ok", "hits": hits[:5]}


# ---------- view 1: recent problems ----------


def postal_code(place: dict) -> str | None:
    """San Francisco publishes no postal codes with its permits. They come from the city's address list."""
    return place.get("postal_code") or (sf_zips.known(place.get("address")) if place.get("county") == "san_francisco" else None)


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
        ok = regions.of_county(top["county"]).contains(lat, lng)
        out.append({
            "id": rid, "county": top["county"], "name": top.get("name"), "address": top.get("address"),
            "city": top.get("city"), "postal_code": postal_code(top), "date": top.get("date"), "result": top.get("result"),
            "worst": max((i.get("result") for i in group), key=lambda r: SEVERITY.get(r, 0)),
            "score": top.get("score"), "count": len(group),
            # Omit event types when the lookup in events.py failed.
            "events": [{k: i.get(k) for k in ("date", "result", "score", "types") if k != "types" or k in i} for i in group],
            "link": top.get("report_url") or top.get("facility_url") or "",
            "lat": lat if ok else None, "lng": lng if ok else None, "approx": False, "passed_on": None,
        })
    out.sort(key=lambda r: r["date"] or "", reverse=True)
    return out


def later_visits(county: str, ids: list[str], since: str, instances: dict | None = None) -> dict:
    """{"restaurant_id": {"passes": [date], "point": (lat, lng) | None}}

    Only list yellow/red placards in recent list; supplement with pass records for same restaurants during period to avoid showing green-passed spots as still problematic. Marin also fetches official coordinates (not in list). San Mateo's list is already latest, no need to check. Alameda only publishes inspections with violations, so can only identify restaurants with violations still showing green.
    """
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
                  # Merge Marin's violation rows into one row per inspection.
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
                if regions.of_county(county).contains(lat, lng):
                    slot["point"] = (lat, lng)
    return out


def all_time(county: str, instances: dict | None = None) -> dict:
    """Fetch the full yellow and red history by splitting date ranges that reach the row limit."""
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
            failed = True  # Retry an occasional timeout when fetching multiple date ranges.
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
    """None selects the full history."""
    if county not in regions.RECENT:
        raise BadRequest("这个县不能按日期列出名单。")
    region = regions.of_county(county)
    if region.rated:
        return ratings.snapshot(county, service.make(county, instances), geocoder, region)
    out = (all_time(county, instances) if days is None
           else service.recent_window(county=county, days=days, instances=instances))
    if out["status"] == "invalid_argument":
        raise BadRequest(out.get("message", ""))
    info = (out.get("counties") or {}).get(county, {})
    items = out.get("items") or []
    typed = events.annotate(county, items, service.make(county, instances))
    rows = group_recent(items)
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
            points = pool.map(lambda r: geocoder.locate(r["address"], r["city"], region), missing)
            for r, point in zip(missing, points):
                if point:
                    r["lat"], r["lng"], r["approx"] = point[0], point[1], True
    latest = None
    newest = max((r["date"] or "" for r in rows), default="")
    if info.get("status") == "ok" and newest < (date.today() - timedelta(days=6)).isoformat():
        # Check the newest date to distinguish a quiet week from a stalled feed.
        latest = service.coverage(county, instances).get("latest_inspection_date")
    return {"county": county, "status": info.get("status", out["status"]), "message": info.get("message"),
            "truncated": info.get("truncated", False), "since": out.get("since"), "until": out.get("until"),
            "latest_inspection_date": latest, "later_checked": checked, "types_checked": typed, "items": rows}


def incomplete(data: dict) -> bool:
    """Retry incomplete lists early instead of treating them as fresh."""
    return not (data.get("later_checked", True) and data.get("types_checked", True))


class RecentStore:
    """Cache public county snapshots under ~/.cache to speed up initial display."""

    def __init__(self, folder: Path, load, clock=time.time, name: str = "recent", ttl: float = SNAPSHOT_TTL,
                 max_age: float = float("inf"), counties: list[str] | None = None) -> None:
        """Ignore snapshots older than max_age."""
        self.counties = counties or self.counties
        self.folder, self.load, self.clock, self.name, self.ttl = folder, load, clock, name, ttl
        self.max_age = max_age
        self.locks: dict[str, threading.Lock] = defaultdict(threading.Lock)

    def _path(self, county: str) -> Path:
        return self.folder / f"{self.name}_{county}.json"

    counties = regions.RECENT

    def _usable(self, snap) -> dict | None:
        try:
            ok = isinstance(snap["saved_at"], (int, float)) and isinstance(snap["data"], dict)
            # The rows of a full list have fixed columns, so one saved by an older version cannot be read.
            ok = ok and ("shops" not in snap["data"] or snap.get("version") == API_VERSION)
            return snap if ok and self.clock() - snap["saved_at"] <= self.max_age else None
        except (KeyError, TypeError):
            return None

    def _read(self, county: str) -> dict | None:
        try:
            return self._usable(json.loads(self._path(county).read_text(encoding="utf-8")))
        except (OSError, ValueError):
            return None

    def _write(self, county: str, data: dict) -> None:
        self._save(county, {"version": API_VERSION, "saved_at": self.clock(), "data": data})

    def _save(self, county: str, snap: dict) -> None:
        try:
            self.folder.mkdir(parents=True, exist_ok=True)
            path = self._path(county)
            tmp = path.with_suffix(".tmp")
            tmp.write_text(json.dumps(snap, ensure_ascii=False), encoding="utf-8")
            tmp.replace(path)
        except OSError:
            pass  # A failed snapshot write only slows the next request.

    def _wrap(self, snap: dict, failed: bool = False) -> dict:
        age = self.clock() - snap["saved_at"]
        old = snap.get("version") != API_VERSION  # Display the older schema temporarily and refresh missing fields immediately.
        return {**snap["data"], "saved_at": int(snap["saved_at"]),
                "stale": old or not 0 <= age < self.ttl or incomplete(snap["data"]),
                "refresh_failed": failed}

    def get(self, county: str, fresh: bool = False) -> dict:
        if county not in self.counties:
            raise BadRequest("这个县不能按日期列出名单。")
        snap = self._read(county)
        if snap and (not fresh or not self._wrap(snap)["stale"]):
            return self._wrap(snap)
        with self.locks[county]:
            snap = self._read(county)  # Another request may have refreshed the data while we waited for the lock.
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
        """Refresh one county in the background. With only_saved, skip uncached lists."""
        if only_saved and self._read(county) is None:
            return
        try:
            self.get(county, fresh=True)
        except Exception as exc:  # noqa: BLE001 - The foreground request can report a failed prefetch.
            print(f"{county}: {type(exc).__name__}: {exc}", file=sys.stderr)


class DirectoryStore(RecentStore):
    """County names and addresses for autocomplete."""
    counties = regions.DIRECTORY


def part(out: dict, q: dict) -> dict:
    """/api/recent of a county that lists every shop comes in two parts, see ratings.split()."""
    if "part" not in q:
        return out
    if q["part"] not in ("list", "time") or "shops" not in out:
        raise BadRequest("参数不对。")
    return ratings.split(out, q["part"]) if out["status"] == "ok" else out


def etag(path: str, out: dict) -> str:
    """Let the browser validate a saved list before downloading it again unchanged."""
    if path == "/api/recent" and "columns" in out:
        return f'W/"{out["tag"]}"'
    if path != "/api/directory" or out.get("status") != "ok":
        return ""
    rows = json.dumps(out["rows"], ensure_ascii=False).encode()
    return f'W/"{hashlib.sha256(rows).hexdigest()[:20]}"'


# ---------- find any restaurant ----------


def find_place(body, instances: dict | None = None) -> dict:
    """The page asks each county of its region in turn and shows each response as it arrives."""
    body = body if isinstance(body, dict) else {}
    text, county, name = body.get("text"), body.get("county"), body.get("name") or ""
    if not isinstance(text, str) or not isinstance(name, str) or not text.strip() or len(text) > 150 or len(name) > 150:
        raise BadRequest("请写店名，或者门牌号和街名。")
    if county not in regions.ADAPTERS:
        raise BadRequest("参数不对。")
    return {"county": county, **finder.find(text, county, name, instances)}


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


DETAIL_TTL = 60  # Reuse official details for one minute after opening a facility.
PORTAL_TTL = 3600  # Reuse Contra Costa responses for an hour to limit portal traffic.


def detail_adapters() -> dict:
    out = {}
    for county, adapter in regions.ADAPTERS.items():
        settings = Settings()
        settings.cache_ttl = PORTAL_TTL if county == "contra_costa" else DETAIL_TTL
        out[county] = adapter(CachedFetcher(settings))
    return out


class Ahead:
    """Fetch Santa Clara facilities and inspections concurrently by ID, then request violations."""

    def __init__(self, fetcher: CachedFetcher, rid: str, history: int) -> None:
        self.fetcher, self.settings, self.asked = fetcher, fetcher.settings, {}
        mine = f"business_id={santa_clara.literal(rid.split(':', 1)[1])}"
        jobs = [("businesses", {"$select": santa_clara.BUSINESS_FIELDS, "$where": mine, "$limit": 1}),
                ("inspections", {"$select": santa_clara.INSPECTION_FIELDS, "$where": mine,
                                 "$order": "date DESC,inpsection_id DESC", "$limit": history + 1})]
        pool = ThreadPoolExecutor(len(jobs))
        for table, params in jobs:
            url = santa_clara.url(table, params)
            self.asked[url] = pool.submit(fetcher.get, url, f"{santa_clara.COUNTY}.{table}")
        pool.shutdown(wait=False)

    def get(self, url: str, label: str, **more):
        early = self.asked.pop(url, None)
        return early.result() if early else self.fetcher.get(url, label, **more)


def real_dates(inspections: list[dict]) -> list[dict]:
    """Ignore future SF dates and preserve same-day visits whose ordering is uncertain."""
    tomorrow = (date.today() + timedelta(days=1)).isoformat()
    out, seen = [], defaultdict(int)
    for i in inspections:
        if (i.get("date") or "") > tomorrow:
            continue
        iid = i.get("inspection_id")
        seen[iid] += 1
        out.append(i if seen[iid] == 1 else {**i, "inspection_id": f"{iid}~{seen[iid]}"})
    return out


def health(rid: str, instances: dict | None = None, geocoder: Geocoder | None = None) -> dict:
    """Geocode missing coordinates for facilities opened through search or direct links."""
    if instances is None:
        instances = detail_adapters()
        if re.fullmatch(r"scc:PR\d+", rid):
            adapter = instances["santa_clara"]
            adapter.fetcher = Ahead(adapter.fetcher, rid, DEPTH)
    known = regions.county_of_id(rid)
    region = regions.of_county(known) if known else regions.DEFAULT  # An unknown prefix is refused below.
    out = service.health(rid, DEPTH, instances, region=region.id)
    if out["status"] == "invalid_argument":
        raise BadRequest(out.get("message", ""))
    found = real_dates(out.get("inspections") or [])
    inspections = found[:HISTORY]
    more = len(found) > HISTORY or bool(out.get("has_more_history"))
    county = (out.get("restaurant") or {}).get("county") or COUNTY_BY_PREFIX.get(rid.split(":")[0], "")
    estimate.annotate(county, inspections, more)
    events.mark(county, found)
    place, approx = out.get("restaurant"), False
    if place:
        place = {**place, "postal_code": postal_code({**place, "county": county})}
    if county == "king" and place and (point := points.known(place.get("address") or "", place.get("postal_code") or "")):
        place = {**place, "latitude": point[0], "longitude": point[1]}
    if geocoder and place and not region.contains(place.get("latitude"), place.get("longitude")):
        point = geocoder.locate(place.get("address") or "", place.get("city") or "", region)
        if point:
            place, approx = {**place, "latitude": point[0], "longitude": point[1]}, True
    sources = out.get("sources") or []
    keep = ("inspection_id", "date", "type", "result", "score", "estimate", "comment", "violations", "report_url")
    return {
        "status": out["status"], "message": out.get("message"), "restaurant": place, "approx": approx,
        # Timestamp of the official response. Stale data comes from a previous successful fetch.
        "fetched_at": min((s["retrieved_at"] for s in sources if s.get("retrieved_at")), default=None),
        "stale": any(s.get("cache_status") == "stale" for s in sources),
        "inspections": [redact({k: i.get(k) for k in keep} | {k: i[k] for k in ("types", "penalty_points") if k in i}) for i in inspections],
        # Count issue types across all available yellow and red inspections.
        "events": [{k: i.get(k) for k in ("date", "result", "types")} for i in found if i.get("types") is not None],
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


PLACE_ID = re.compile(r"[A-Za-z0-9_-]{1,300}")
MAX_PLACES = 5000
NAME_WORKERS = 4  # Limit concurrent Google requests to stay within the per-minute quota.


def place_gone(got: dict) -> bool:
    """A missing or invalid place ID is permanent. API key failures can be retried."""
    body = str(got.get("_body") or "").lower()
    return got.get("_error") in (400, 404) and "api key" not in body and "api_key" not in body


def place_names(body, *, cache_path: Path | None = None, key: str | None = None, fetch=None) -> dict:
    """Resolve place IDs to restaurant names, addresses and food categories. The browser parses Timeline files.
    """
    ids = body.get("ids") if isinstance(body, dict) else None
    if not isinstance(ids, list) or not all(isinstance(i, str) and PLACE_ID.fullmatch(i) for i in ids):
        raise BadRequest("地点编号的格式不对。")
    if len(ids) > MAX_PLACES:
        raise BadRequest(f"地点太多了，一次最多 {MAX_PLACES} 个。")
    cache_path = cache_path or DATA / "places_cache.json"
    fetch = fetch or timeline.fetch_place
    cache = load_places_cache(cache_path)
    errors = 0
    if body.get("resolve") is True and any(i not in cache for i in ids):
        if not key:
            raise BadRequest("没有找到 GOOGLE_MAPS_API_KEY，请先写进仓库根目录的 .env。")
        with _places_lock:
            cache = load_places_cache(cache_path)
            todo = [i for i in dict.fromkeys(ids) if i not in cache]

            def ask(pid: str) -> dict:
                try:
                    return fetch(pid, key, "en")
                except OSError:
                    return {"_error": "network"}
            with ThreadPoolExecutor(NAME_WORKERS) as pool:
                for start in range(0, len(todo), NAME_WORKERS):
                    group = todo[start:start + NAME_WORKERS]
                    for pid, got in zip(group, pool.map(ask, group)):
                        # Cache hits and permanent removals. Allow retries after quota, network or key errors.
                        if "_error" not in got or place_gone(got):
                            cache[pid] = got
                        else:
                            errors += 1
                    if errors >= 3:
                        break
            cache_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = cache_path.with_suffix(".tmp")
            tmp.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")
            tmp.replace(cache_path)
    names = {i: {"name": (cache[i].get("displayName") or {}).get("text") or "",
                 "address": cache[i].get("formattedAddress") or "", "food": timeline.is_food(cache[i])}
             for i in ids if i in cache}
    return {"names": names, "errors": errors}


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
    return {"unresolved": 0, "places": rows}


def asks_portal(row: dict) -> bool:
    """Only an explicit single-facility action may contact Contra Costa."""
    return row.get("one") is True and (str(row.get("id") or "").startswith("cc:") or
                                       report.is_contra_costa({"city": str(row.get("city") or "")}))


def region_city(city: str) -> str:
    return " ".join(city.upper().split())


def lookup(row: dict, instances: dict | None = None, region: Region = regions.DEFAULT) -> dict:
    """Return the latest inspection for a visit. A selected ID bypasses matching. Require an individual
    request for Contra Costa.
    """
    alone = asks_portal(row)
    row = {k: str(row.get(k) or "")[:200] for k in ("name", "city", "street", "id")}
    if not row["name"]:
        raise BadRequest("缺少店名。")
    skipped = report.batch_skip(row)
    if skipped and not alone:
        cc = report.is_contra_costa(row)
        return {"status": "skipped", "county": "contra_costa" if cc else "", "note": skipped["note"],
                "link": skipped["link"]}
    if row["id"].startswith("cc:") and not alone:
        raise BadRequest("Contra Costa 只能到官方网站查。")
    if not row["id"] and region_city(row["city"]) in region.elsewhere:
        return {"status": "unsupported_county", "county": "", "note": "", "link": "", "candidates": []}
    found = {"status": "ok", "restaurant_id": row["id"], "note": "这是你选的登记门店"} if row["id"] else \
        matching.find(row["name"], row["city"], row["street"], instances, region.id, "king" if region.rated else None)
    base = {"status": found["status"], "county": found.get("county") or "", "link": "",
            "note": found.get("note") or found.get("where_to_look") or found.get("message") or ""}
    if found["status"] != "ok":
        return {**base, "candidates": found.get("candidates") or []}
    facility = service.health(found["restaurant_id"], HISTORY, instances=instances, region=region.id)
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
    # Some follow-ups lack placards or scores. Find the latest scored inspection separately.
    judged = next((i for i in inspections if i.get("result") in SEVERITY), inspections[0])
    scored = next((i for i in inspections if i.get("score") is not None), None)
    estimate.annotate(base["county"], inspections, bool(facility.get("has_more_history")))
    guessed = next((i for i in inspections if (i.get("estimate") or {}).get("score") is not None), None)
    if region.rated:
        events.mark(base["county"], inspections)
        problems = [i for i in inspections if "types" in i and not events.is_clean(i)]
        routine = next((i for i in inspections if (i.get("type") or "").startswith("Routine") and i.get("penalty_points") is not None
                        and not ratings.unstated(i.get("result"), i["penalty_points"])), None)
        base.update(rating=rest.get("rating"), points=routine and routine["penalty_points"], points_date=routine and routine["date"],
                    unstated=ratings.unstated(judged.get("result"), judged.get("penalty_points")))
    else:
        problems = [i for i in inspections if i.get("result") in ("conditional_pass", "closure")]
        events.mark(base["county"], problems)
    return {**base, "status": "ok", "date": judged.get("date"), "result": judged.get("result"),
            "score": scored["score"] if scored else None, "score_date": scored["date"] if scored else None,
            "estimate": guessed["estimate"] if guessed else None, "estimate_date": guessed["date"] if guessed else None,
            "checked": len(inspections), "problems": len(problems),
            "events": [{k: i[k] for k in ("date", "result", "score", "types") if k in i} for i in problems],
            "last_problem_date": problems[0].get("date") if problems else None}


# ---------- http ----------


class App:
    def __init__(self, demo_mode: bool = False, instances: dict | None = None,
                 geocoder: Geocoder | None = None, store: RecentStore | None = None,
                 archive: RecentStore | None = None, names: DirectoryStore | None = None) -> None:
        self.demo, self.instances = demo_mode, instances
        self.geocoder = geocoder or Geocoder()
        self.store = store or RecentStore(
            Settings().cache_path.parent / "webapp",
            lambda county: recent(county, WINDOW_DAYS, self.geocoder, self.instances))
        self.archive = archive or RecentStore(
            Settings().cache_path.parent / "webapp",
            lambda county: recent(county, None, self.geocoder, self.instances), name="history", ttl=ARCHIVE_TTL, counties=regions.ARCHIVE)
        self.names = names or DirectoryStore(
            Settings().cache_path.parent / "webapp",
            lambda county: finder.directory(county, self.instances), name="directory", ttl=ARCHIVE_TTL)

    def warm(self) -> None:
        """Refresh recent lists at startup. Load the slower archive only when previously requested."""
        def one(county: str) -> None:
            self.store.warm_one(county)
            if county in self.archive.counties:
                self.archive.warm_one(county, only_saved=True)
        for county in self.store.counties:
            threading.Thread(target=one, args=(county,), daemon=True).start()
        for county in self.names.counties:
            threading.Thread(target=self.names.warm_one, args=(county, True), daemon=True).start()

    def meta(self, region: Region = regions.DEFAULT) -> dict:
        counties = [{"id": c, "name": regions.ADAPTERS[c].display_name.split(",")[0], "has_score": regions.ADAPTERS[c].capabilities["has_score"],
                     "recent": c in region.recent, "note": note, "portal": region.portals.get(c, "")}
                    for c, note in region.notes.items()]
        return {"version": API_VERSION, "demo": self.demo, "counties": counties,
                "has_key": not self.demo and bool(api_key()),
                "find": True, "directory": list(region.directory),
                "suggest": not self.demo and bool(arcgis_key()),
                "local_csv": not self.demo and (DATA / "timeline_restaurants.csv").exists()}

    def get(self, path: str, q: dict) -> dict:
        if path == "/api/meta":
            return self.meta(region_of(q))
        if path == "/api/recent":
            county = q.get("county", "")
            everything = q.get("all") == "1" and county in self.archive.counties
            if self.demo:
                out = demo.recent(county, 3650 if everything else WINDOW_DAYS)
            else:
                out = (self.archive if everything else self.store).get(county, fresh=q.get("fresh") == "1")
            # Older servers ignore all and return only 90 days. Clients check this flag.
            return {**out, "all": everything}
        if path == "/api/health":
            if self.demo:
                return demo.health(q.get("id", ""))
            return health(q.get("id", ""), self.instances, self.geocoder if q.get("point") == "1" else None)
        if path == "/api/directory":
            county = q.get("county", "")
            # Refresh expired names and fall back to the saved directory on failure.
            return demo.directory(county) if self.demo else self.names.get(county, fresh=True)
        if path == "/api/visited":
            return demo.visited() if self.demo else local_csv()
        raise KeyError(path)

    def post(self, path: str, q: dict, body) -> dict:
        if path == "/api/lookup":
            if not isinstance(body, dict):
                raise BadRequest("格式不对。")
            return demo.lookup(body) if self.demo else lookup(body, self.instances, region_of(body))
        if path == "/api/find":
            return demo.find(body) if self.demo else find_place(body, self.instances)
        if path == "/api/places":
            if self.demo:
                raise BadRequest("演示模式不读取真实时间线，请去掉 --demo 再导入。")
            return place_names(body, key=api_key())
        if path == "/api/geocode":
            if self.demo:
                raise BadRequest("演示模式不联网查地址。")
            return geocode(body, arcgis_key(), region=region_of(body))
        if path == "/api/suggest":
            return suggest_address(body.get("text") if isinstance(body, dict) else None, None if self.demo else arcgis_key(),
                                   region=region_of(body))
        raise KeyError(path)


TYPES = {".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".woff2": "font/woff2",
         ".svg": "image/svg+xml"}


COOKIE = "health_map_code"


def access_code(path: Path) -> str:
    """Persist the LAN access code across restarts so mobile bookmarks stay valid."""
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
    """List the stable local hostname before the current LAN address."""
    hosts = []
    try:
        name = subprocess.run(["scutil", "--get", "LocalHostName"], capture_output=True, text=True,
                              timeout=3).stdout.strip()
        if name:
            hosts.append(f"{name}.local")
    except (OSError, subprocess.SubprocessError):
        pass  # Fallback for systems other than macOS.
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("192.0.2.1", 9))  # UDP connect selects an interface without sending a packet.
            ip = s.getsockname()[0]
        if not is_loopback(ip):
            hosts.append(ip)
    except OSError:
        pass
    return hosts


def make_handler(app: App, dev_port: int | None = None, code: str | None = None):
    """A nonempty code permits LAN access. Otherwise accept local connections only."""
    class Handler(BaseHTTPRequestHandler):
        server_version = "health-map"
        protocol_version = "HTTP/1.1"  # Reuse connections to reduce handshakes.
        timeout = 60

        def log_message(self, *args) -> None:  # Keep restaurant names out of terminal logs.
            pass

        def _send(self, code: int, body: bytes, ctype: str, cache: str = "no-store", tag: str = "") -> None:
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
            if tag:
                self.send_header("ETag", tag)
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy", CSP)
            self.end_headers()
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass

        def _json(self, code: int, data: dict, tag: str = "") -> None:
            if tag and self.headers.get("If-None-Match") == tag:
                self.send_response(304)
                self.send_header("ETag", tag)
                self.send_header("Cache-Control", "no-cache")
                self.end_headers()
                return
            self._send(code, json.dumps(data, ensure_ascii=False).encode(), "application/json; charset=utf-8",
                       "no-cache" if tag else "no-store", tag)

        def _allowed(self) -> bool:
            """Require the access code for remote peers. Check the peer address because Host can be forged."""
            ports = {self.server.server_address[1], dev_port}
            local = {f"{host}:{p}" for host in ("127.0.0.1", "localhost") for p in ports if p}  # Prevent DNS rebinding.
            if is_loopback(self.client_address[0]) and self.headers.get("Host") in local:
                return True
            if code and self._has_code(self._cookie()):
                return True
            self.close_connection = True
            if code and self.command == "GET":
                url = urlparse(self.path)
                if self._has_code(parse_qs(url.query).get("k", [""])[-1]):
                    # Exchange the access code for a cookie and remove it from the URL. Lax supports links from other apps.
                    self.send_response(303)
                    self.send_header("Location", regions.DEFAULT.path)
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

        def _run(self, call, tag=lambda _: "") -> None:
            try:
                out = call()
                self._json(200, out, tag(out))
            except BadRequest as exc:
                self._json(400, {"error": str(exc)})
            except KeyError:
                self._json(404, {"error": "没有这个地址。"})
            except Exception as exc:  # noqa: BLE001 - Isolate failures to the current request.
                print(f"{type(exc).__name__}: {exc}", file=sys.stderr)
                self._json(500, {"error": "内部错误，详情见终端。"})

        def do_GET(self) -> None:
            if not self._allowed():
                return
            url = urlparse(self.path)
            if url.path.startswith("/api/"):
                q = {k: v[-1] for k, v in parse_qs(url.query).items()}
                self._run(lambda: part(app.get(url.path, q), q), lambda out: etag(url.path, out))
                return
            root = STATIC.resolve()  # Resolve both paths because the macOS temporary directory is a symlink.
            target = (root / url.path.lstrip("/")).resolve()
            if target.is_dir():
                target /= "index.html"
            if root not in target.parents or not target.is_file():
                missing = not (STATIC / regions.DEFAULT.path.strip("/") / "index.html").is_file()
                self._json(404, {"error": "网页还没有构建：在 webapp/ 里运行 npm install && npm run build。" if missing
                                 else "没有这个文件。"})
                return
            ctype = TYPES.get(target.suffix) or mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            if ctype.startswith("text/") or ctype.endswith("javascript"):
                ctype += "; charset=utf-8"
            # Hashed build filenames allow long-lived caching.
            hashed = target.parent.name == "assets" and target.parent.parent != root  # The homepage's are not hashed.
            self._send(200, target.read_bytes(), ctype,
                       "public, max-age=31536000, immutable" if hashed else "no-cache")

        def do_POST(self) -> None:
            if not self._allowed():
                return
            # Browsers require CORS approval to send this header from another origin.
            if self.headers.get("X-Health-Map") != "1":
                self.close_connection = True  # Close the connection if the request body was left unread.
                self._json(403, {"error": "请从本页面操作。"})
                return
            try:
                size = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                size = -1
            if not 0 < size <= MAX_BODY:
                self.close_connection = True
                self._json(413, {"error": "请求太大或是空的。"})
                return
            raw = self.rfile.read(size)
            url = urlparse(self.path)
            q = {k: v[-1] for k, v in parse_qs(url.query).items()}
            try:
                body = json.loads(raw)
            except ValueError:
                self._json(400, {"error": "格式不对。"})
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
    url = f"http://127.0.0.1:{server.server_address[1]}{regions.DEFAULT.path}"
    print(f"{'演示模式：' if args.demo else ''}{url}  （Ctrl+C 停止）")
    if code:
        print("手机和 iPad 连同一个 Wi-Fi，打开下面任意一个地址（带访问码，不要发给别人）：")
        for host in lan_hosts():
            print(f"  http://{host}:{server.server_address[1]}{regions.DEFAULT.path}?k={code}")
    if not args.no_open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
