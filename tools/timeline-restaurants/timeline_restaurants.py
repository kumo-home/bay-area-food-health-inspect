#!/usr/bin/env python3
"""Google Maps Timeline export file -> list of visited restaurants (CSV)

Supports three export formats (auto-detected):
  1. iPhone Timeline.json: array at top, visit.topCandidate.placeID + "geo:lat,lng"
  2. New Android Timeline.json: {"semanticSegments": [...]}, placeId + "37.1°, -122.1°"
  3. Old Google Takeout Semantic Location History: {"timelineObjects": [...placeVisit...]}, can pass one month's file or entire directory (recursively reads all .json)

Two-step process:
  A. Offline filter: remove Home/Work, out-of-region, and very short stays; group by placeId
  B. Use Google Places API (New) to get restaurant name, address, and type; keep only food-related. Requires GOOGLE_MAPS_API_KEY; results cached in --cache; no extra charges on repeat runs. Old Takeout has name/address but no type; without key, outputs raw data with is_food empty.

Uses only Python 3.9+ standard library; unrelated to skill or MCP code. Output includes visit timestamps (personal data), defaults to data/ (ignored by .gitignore); --public removes visit count and timestamps.

Usage:
  python3 tools/timeline-restaurants/timeline_restaurants.py Timeline.json --dry-run
  python3 tools/timeline-restaurants/timeline_restaurants.py Timeline.json --limit 10
  python3 tools/timeline-restaurants/timeline_restaurants.py ~/Takeout/Location\\ History/Semantic\\ Location\\ History
  python3 tools/timeline-restaurants/timeline_restaurants.py Timeline.json --since 2025-01-01 --region all
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.request
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from pathlib import Path

try:
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover - Python < 3.9
    ZoneInfo = None

REPO = Path(__file__).resolve().parents[2]

REGIONS = {
    # Approximate Bay Area bounds from Gilroy to Santa Rosa and east to Tracy.
    "bay": (36.95, 38.60, -123.10, -121.20),
    "all": None,
}

# Keep Place Details fields in the Pro tier. Adding rating would use the smaller Enterprise allowance.
FIELDS = "id,displayName,formattedAddress,location,types,primaryType,primaryTypeDisplayName,businessStatus"

# Prefer primaryType and the _restaurant suffix because malls and supermarkets also list food.
FOOD_TYPES = {
    "restaurant", "meal_takeaway", "meal_delivery", "cafe", "bakery", "bar", "coffee_shop",
    "tea_house", "dessert_shop", "dessert_restaurant", "food_court", "fast_food_restaurant",
    "dim_sum_restaurant", "hot_pot_restaurant", "noodle_shop", "sandwich_shop", "ice_cream_shop",
    "juice_shop", "donut_shop", "bagel_shop", "confectionery", "chocolate_shop", "candy_store",
    "diner", "bar_and_grill", "pub", "wine_bar", "cafeteria", "deli", "brunch_restaurant",
    "breakfast_restaurant", "acai_shop", "cat_cafe", "dog_cafe",
}
CONTAINER_TYPES = {"shopping_mall", "plaza", "market", "food_court"}


# ---------- reading the three export formats ----------


@dataclass
class Visit:
    place_id: str
    start: datetime
    end: datetime
    lat: float | None = None
    lng: float | None = None
    semantic: str = "unknown"  # home / work / unknown / ...
    name: str = ""  # only the old Takeout format carries these
    address: str = ""


def parse_time(value) -> datetime | None:
    if value in (None, ""):
        return None
    if isinstance(value, (int, float)) or (isinstance(value, str) and value.isdigit()):
        return datetime.fromtimestamp(int(value) / 1000, timezone.utc)  # old "...TimestampMs"
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def parse_latlng(value) -> tuple[float | None, float | None]:
    """'geo:37.1,-122.1' / '37.1°, -122.1°' / {'latLng': ...} -> (lat, lng)."""
    if isinstance(value, dict):
        value = value.get("latLng") or value.get("point") or ""
    nums = re.findall(r"-?\d+(?:\.\d+)?", str(value or ""))
    if len(nums) < 2:
        return None, None
    return float(nums[0]), float(nums[1])


def semantic_kind(value) -> str:
    """'Inferred Home' / 'INFERRED_HOME' / 'TYPE_WORK' / 'Home' -> home / work / other."""
    text = str(value or "").lower()
    if "home" in text:
        return "home"
    if "work" in text:
        return "work"
    return text.replace("type_", "") or "unknown"


def visits_ios(segments: list) -> list[Visit]:
    out = []
    for seg in segments:
        v = seg.get("visit") if isinstance(seg, dict) else None
        if not v or str(v.get("hierarchyLevel", "0")) != "0":
            continue  # level 1 = the mall/plaza around a shop; level 0 is the shop itself
        tc = v.get("topCandidate") or {}
        pid = tc.get("placeID") or tc.get("placeId")
        start, end = parse_time(seg.get("startTime")), parse_time(seg.get("endTime"))
        if not pid or not start or not end:
            continue
        lat, lng = parse_latlng(tc.get("placeLocation"))
        out.append(Visit(pid, start, end, lat, lng, semantic_kind(tc.get("semanticType"))))
    return out


def visits_android(data: dict) -> list[Visit]:
    out = []
    for seg in data.get("semanticSegments") or []:
        v = seg.get("visit")
        if not v or str(v.get("hierarchyLevel", 0)) != "0":
            continue
        tc = v.get("topCandidate") or {}
        pid = tc.get("placeId") or tc.get("placeID")
        start, end = parse_time(seg.get("startTime")), parse_time(seg.get("endTime"))
        if not pid or not start or not end:
            continue
        lat, lng = parse_latlng(tc.get("placeLocation"))
        out.append(Visit(pid, start, end, lat, lng, semantic_kind(tc.get("semanticType"))))
    return out


def visits_takeout(data: dict) -> list[Visit]:
    out = []
    for obj in data.get("timelineObjects") or []:
        pv = obj.get("placeVisit")
        if not pv:
            continue
        loc = pv.get("location") or {}
        dur = pv.get("duration") or {}
        pid = loc.get("placeId")
        start = parse_time(dur.get("startTimestamp") or dur.get("startTimestampMs"))
        end = parse_time(dur.get("endTimestamp") or dur.get("endTimestampMs"))
        if not pid or not start or not end:
            continue
        lat = loc.get("latitudeE7")
        lng = loc.get("longitudeE7")
        out.append(Visit(
            pid, start, end,
            lat / 1e7 if lat is not None else None,
            lng / 1e7 if lng is not None else None,
            semantic_kind(loc.get("semanticType")),
            loc.get("name") or "",
            (loc.get("address") or "").replace("\n", ", "),
        ))
    return out


def parse_export(data) -> tuple[str, list[Visit]]:
    """Already-loaded JSON -> (format name, visits). ValueError if it isn't a Timeline export."""
    if isinstance(data, list):
        return "ios", visits_ios(data)
    if isinstance(data, dict) and "semanticSegments" in data:
        return "android", visits_android(data)
    if isinstance(data, dict) and "timelineObjects" in data:
        return "takeout", visits_takeout(data)
    raise ValueError("not a Google Maps Timeline export this tool knows.")


def load_visits(path: Path) -> tuple[str, list[Visit]]:
    """Return (format name, visits). A directory is read as old Takeout monthly files."""
    files = sorted(path.rglob("*.json")) if path.is_dir() else [path]
    fmt, visits = "", []
    for f in files:
        try:
            fmt, found = parse_export(json.loads(f.read_text(encoding="utf-8")))
        except json.JSONDecodeError:
            raise
        except ValueError as exc:
            if path.is_dir():
                continue
            raise ValueError(f"{f}: {exc}") from exc
        visits += found
    if not fmt:
        raise ValueError(f"{path}: no Timeline data found.")
    return fmt, visits


# ---------- filtering ----------


def meters(lat1, lng1, lat2, lng2) -> float:
    dy = (lat1 - lat2) * 111_320
    dx = (lng1 - lng2) * 111_320 * math.cos(math.radians((lat1 + lat2) / 2))
    return math.hypot(dx, dy)


@dataclass
class Place:
    place_id: str
    lat: float | None = None
    lng: float | None = None
    name: str = ""
    address: str = ""
    visits: list = field(default_factory=list)


def select_places(visits: list[Visit], *, min_minutes: float, region: str, since: date | None,
                  until: date | None, near_work_m: float, tz) -> tuple[dict[str, Place], dict]:
    stats: dict = defaultdict(int)
    bbox = REGIONS[region]
    work = [(v.lat, v.lng) for v in visits if v.semantic == "work" and v.lat is not None]
    places: dict[str, Place] = {}
    for v in visits:
        stats["visits"] += 1
        local_start = v.start.astimezone(tz) if tz else v.start
        if v.semantic in ("home", "work"):
            stats["skip_home_work"] += 1
            continue
        if since and local_start.date() < since or until and local_start.date() > until:
            stats["skip_date"] += 1
            continue
        if (v.end - v.start).total_seconds() / 60 < min_minutes:
            stats["skip_short"] += 1
            continue
        if bbox and v.lat is not None:
            a, b, c, d = bbox
            if not (a <= v.lat <= b and c <= v.lng <= d):
                stats["skip_region"] += 1
                continue
        if near_work_m and v.lat is not None and any(
                meters(v.lat, v.lng, wl, wg) <= near_work_m for wl, wg in work):
            stats["skip_near_work"] += 1
            continue
        p = places.setdefault(v.place_id, Place(v.place_id))
        p.lat, p.lng = v.lat if v.lat is not None else p.lat, v.lng if v.lng is not None else p.lng
        p.name, p.address = v.name or p.name, v.address or p.address
        p.visits.append(local_start)
        stats["kept_visits"] += 1
    stats["places"] = len(places)
    return places, dict(stats)


# ---------- Places API ----------


def load_dotenv(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip("\"'"))


def fetch_place(pid: str, key: str, lang: str) -> dict:
    req = urllib.request.Request(
        f"https://places.googleapis.com/v1/places/{pid}?languageCode={lang}",
        headers={"X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELDS},
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        # an expired / invalid placeId answers 404; cache it so it isn't billed again
        return {"_error": e.code, "_body": e.read().decode(errors="replace")[:300]}


def is_food(place: dict) -> bool | None:
    if "_error" in place or not place:
        return None
    pt = place.get("primaryType", "")
    if pt:
        return pt in FOOD_TYPES or pt.endswith("_restaurant")
    types = set(place.get("types", []))
    return bool(types & FOOD_TYPES) or any(t.endswith("_restaurant") for t in types)


def split_address(address: str) -> tuple[str, str]:
    """'898 S Bascom Ave, San Jose, CA 95128, USA' -> ('898 S Bascom Ave', 'San Jose')."""
    parts = [p.strip() for p in (address or "").split(",") if p.strip()]
    if parts and parts[-1] in ("USA", "United States"):
        parts = parts[:-1]
    if len(parts) >= 3 and re.match(r"^[A-Z]{2}( \d{5}(-\d{4})?)?$", parts[-1]):
        return ", ".join(parts[:-2]), parts[-2]
    if len(parts) >= 2:
        return parts[0], parts[1]
    return (parts[0] if parts else ""), ""


# ---------- main ----------


def build_rows(places: dict[str, Place], cache: dict, public: bool) -> list[dict]:
    rows = []
    for pid, p in places.items():
        info = cache.get(pid) or {}
        name = (info.get("displayName") or {}).get("text") or p.name
        address = info.get("formattedAddress") or p.address
        street, city = split_address(address)
        row = {
            "name": name,
            "street": street,
            "city": city,
            "address": address,
            "primary_type": info.get("primaryType", ""),
            "is_food": is_food(info),
            "business_status": info.get("businessStatus", ""),
            "place_id": pid,
            "maps_url": f"https://www.google.com/maps/place/?q=place_id:{pid}",
        }
        if not public:
            row.update({
                "visits": len(p.visits),
                "first_visit": min(p.visits).isoformat(timespec="minutes"),
                "last_visit": max(p.visits).isoformat(timespec="minutes"),
                "lat": round(p.lat, 6) if p.lat is not None else "",
                "lng": round(p.lng, 6) if p.lng is not None else "",
            })
        rows.append(row)
    rows.sort(key=lambda r: (-(r.get("visits") or 0), r["name"]))
    return rows


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("timeline", type=Path, help="Timeline.json, or a Takeout Semantic Location History folder")
    ap.add_argument("--out", type=Path, default=REPO / "data" / "timeline_restaurants.csv")
    ap.add_argument("--all-out", type=Path, help="Also write every kept place (food or not) here")
    ap.add_argument("--cache", type=Path, default=REPO / "data" / "places_cache.json",
                    help="Places API cache (shared with scripts/resolve_places.py)")
    ap.add_argument("--min-minutes", type=float, default=15)
    ap.add_argument("--region", choices=sorted(REGIONS), default="bay")
    ap.add_argument("--since", type=date.fromisoformat)
    ap.add_argument("--until", type=date.fromisoformat)
    ap.add_argument("--exclude-near-work", type=float, default=0, metavar="METERS",
                    help="Also drop stays within this distance of any place marked Work (cafeterias etc.)")
    ap.add_argument("--tz", default="America/Los_Angeles", help="Time zone for dates in the output")
    ap.add_argument("--lang", default="en", help="Place name language; en matches county records best")
    ap.add_argument("--limit", type=int, default=0, help="Look up at most N new places (test run)")
    ap.add_argument("--dry-run", action="store_true", help="Only count; no API calls, no output")
    ap.add_argument("--no-api", action="store_true", help="Never call the Places API (cache only)")
    ap.add_argument("--public", action="store_true", help="Drop visit counts, dates and coordinates")
    args = ap.parse_args(argv)

    tz = ZoneInfo(args.tz) if ZoneInfo and args.tz else None
    fmt, visits = load_visits(args.timeline)
    places, stats = select_places(visits, min_minutes=args.min_minutes, region=args.region,
                                  since=args.since, until=args.until,
                                  near_work_m=args.exclude_near_work, tz=tz)
    print(f"格式: {fmt}；统计: {stats}", file=sys.stderr)

    cache = json.loads(args.cache.read_text(encoding="utf-8")) if args.cache.exists() else {}
    todo = [pid for pid in places if pid not in cache]
    if args.limit:
        todo = todo[: args.limit]
    print(f"地点 {len(places)} 个，已缓存 {len(places) - len([p for p in places if p not in cache])} 个，"
          f"需要查 Places API {len(todo)} 个", file=sys.stderr)
    if args.dry_run:
        return 0

    if todo and not args.no_api:
        load_dotenv(REPO / ".env")
        key = os.environ.get("GOOGLE_MAPS_API_KEY")
        if not key:
            if fmt != "takeout":
                print("缺少 GOOGLE_MAPS_API_KEY：iPhone / Android 格式没有店名，无法判断哪些是餐厅。"
                      "写入 .env 或环境变量后重试，或加 --no-api 只用缓存。", file=sys.stderr)
                return 2
            print("没有 GOOGLE_MAPS_API_KEY：用 Takeout 自带的店名，is_food 留空。", file=sys.stderr)
        else:
            args.cache.parent.mkdir(parents=True, exist_ok=True)
            for i, pid in enumerate(todo, 1):
                cache[pid] = fetch_place(pid, key, args.lang)
                label = cache[pid].get("_error") or (cache[pid].get("displayName") or {}).get("text")
                print(f"  [{i}/{len(todo)}] {label}", file=sys.stderr)
                if i % 20 == 0:
                    args.cache.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")
                time.sleep(0.05)
            args.cache.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")

    rows = build_rows(places, cache, args.public)
    has_types = any(r["is_food"] is not None for r in rows)
    food = [r for r in rows if r["is_food"] is True] if has_types else [r for r in rows if r["name"]]
    containers = sum(1 for r in rows if r["primary_type"] in CONTAINER_TYPES)
    for path, data in ((args.out, food), (args.all_out, rows)):
        if path is None:
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("w", newline="", encoding="utf-8") as f:
            fields = list(data[0].keys()) if data else ["name", "street", "city"]
            w = csv.DictWriter(f, fieldnames=fields)
            w.writeheader()
            w.writerows(data)
    print(f"餐厅 {len(food)} 家 -> {args.out}", file=sys.stderr)
    if containers:
        print(f"另有 {containers} 个商场/广场类地点没算进去（里面具体是哪家店要靠 GPS 推测，"
              "见 scripts/refine_in_mall.py）。", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
