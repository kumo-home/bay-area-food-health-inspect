#!/usr/bin/env python3
"""Find potential restaurant visit locations from Google Maps Timeline exports (mobile-exported Timeline.json).

Runs offline using only Python's standard library.

Visits in the export contain only place ID and coordinates—no names or types. So we apply simple filters:
  - Keep only visits in the Bay Area with hierarchyLevel 0
  - Exclude home, work, or locations within --work-radius meters of any work location
  - Require stay duration ≥ --min-minutes (default 15 minutes); meal times are not restricted, only used as reference

For each visit, compute a median GPS point from the timelinePath during the stay (path_lat/path_lng), to later refine mall-level locations to specific restaurants.

Output:
  data/candidates.csv – grouped by place ID (visit count, last visit time), for resolve_places.py to fetch restaurant names
  data/visits.csv – one row per visit, including median GPS point

Usage:
  python3 scripts/extract_visits.py [--timeline Timeline.json]
"""
from __future__ import annotations

import argparse
import bisect
import csv
import json
import math
import statistics
from collections import defaultdict
from datetime import datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

LOCAL_TZ = ZoneInfo("America/Los_Angeles")

# Approximate Bay Area bounds from Gilroy to Santa Rosa and east to Tracy.
BAY_BBOX = (36.95, 38.60, -123.10, -121.20)  # Minimum and maximum latitude, then minimum and maximum longitude.

HOME_SEMANTIC = {"Home", "Inferred Home", "Aliased Location"}
WORK_SEMANTIC = {"Work", "Inferred Work"}

MEAL_WINDOWS = [(time(10, 30), time(14, 30)), (time(17, 0), time(21, 30))]


def parse_geo(s: str) -> tuple[float, float]:
    lat, lng = s.removeprefix("geo:").split(",")
    return float(lat), float(lng)


def parse_ts(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(LOCAL_TZ)


def in_bay(lat: float, lng: float) -> bool:
    a, b, c, d = BAY_BBOX
    return a <= lat <= b and c <= lng <= d


def is_meal_time(t: datetime) -> bool:
    tt = t.time()
    return any(lo <= tt <= hi for lo, hi in MEAL_WINDOWS)


def meters(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    dy = (lat1 - lat2) * 111_320
    dx = (lng1 - lng2) * 111_320 * math.cos(math.radians((lat1 + lat2) / 2))
    return math.hypot(dx, dy)


def load_path_points(segments: list) -> tuple[list[datetime], list[tuple[float, float]]]:
    """Sort timelinePath points by time for fast lookups during each stay."""
    pts = []
    for seg in segments:
        if "timelinePath" not in seg:
            continue
        st = parse_ts(seg["startTime"])
        for p in seg["timelinePath"]:
            t = st + timedelta(minutes=int(p.get("durationMinutesOffsetFromStartTime", 0)))
            pts.append((t, parse_geo(p["point"])))
    pts.sort(key=lambda x: x[0])
    return [t for t, _ in pts], [ll for _, ll in pts]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--timeline", default="Timeline.json")
    ap.add_argument("--out", default="data/candidates.csv")
    ap.add_argument("--visits-out", default="data/visits.csv")
    ap.add_argument("--min-minutes", type=float, default=15)
    ap.add_argument("--max-minutes", type=float, default=0, help="0 表示不设上限")
    ap.add_argument("--work-radius", type=float, default=300,
                    help="距离任一被标记为 Work/Inferred Work 的地点多少米以内的停留都排除")
    args = ap.parse_args()

    segments = json.loads(Path(args.timeline).read_text())
    path_times, path_lls = load_path_points(segments)

    # Keep the parent place at hierarchyLevel 1, often a mall or plaza.
    parents: dict[tuple[str, str], str] = {}
    work_locs: list[tuple[float, float]] = []
    for seg in segments:
        v = seg.get("visit")
        if not v:
            continue
        tc = v["topCandidate"]
        if v.get("hierarchyLevel") == "1" and "placeID" in tc:
            parents[(seg["startTime"], seg["endTime"])] = tc["placeID"]
        if tc.get("semanticType") in WORK_SEMANTIC and "placeLocation" in tc:
            work_locs.append(parse_geo(tc["placeLocation"]))

    places: dict[str, dict] = defaultdict(lambda: {
        "visits": [], "lat": None, "lng": None, "semantic": set(), "parents": set(),
    })
    stats = defaultdict(int)
    visit_rows = []

    for seg in segments:
        v = seg.get("visit")
        if not v or v.get("hierarchyLevel") != "0":
            continue
        stats["visits_level0"] += 1
        tc = v["topCandidate"]
        sem = tc.get("semanticType", "Unknown")
        if sem in HOME_SEMANTIC or sem in WORK_SEMANTIC:
            stats["skip_home_work"] += 1
            continue
        if "placeLocation" not in tc or "placeID" not in tc:
            continue
        lat, lng = parse_geo(tc["placeLocation"])
        if not in_bay(lat, lng):
            stats["skip_outside_bay"] += 1
            continue
        if any(meters(lat, lng, wl, wg) <= args.work_radius for wl, wg in work_locs):
            stats["skip_near_work"] += 1
            continue
        start, end = parse_ts(seg["startTime"]), parse_ts(seg["endTime"])
        minutes = (end - start).total_seconds() / 60
        if minutes < args.min_minutes or (args.max_minutes and minutes > args.max_minutes):
            stats["skip_duration"] += 1
            continue

        # Use the median position, dropping three minutes at each end to reduce GPS drift.
        lo = bisect.bisect_left(path_times, start + timedelta(minutes=3))
        hi = bisect.bisect_right(path_times, end - timedelta(minutes=3))
        inside = path_lls[lo:hi]
        if inside:
            plat = statistics.median(p[0] for p in inside)
            plng = statistics.median(p[1] for p in inside)
        else:
            plat = plng = None

        pid = tc["placeID"]
        p = places[pid]
        p["lat"], p["lng"] = lat, lng
        p["semantic"].add(sem)
        parent = parents.get((seg["startTime"], seg["endTime"]), "")
        if parent:
            p["parents"].add(parent)
        p["visits"].append({
            "start": start, "minutes": minutes, "meal": is_meal_time(start),
            "prob": float(tc.get("probability", 0)),
        })
        visit_rows.append({
            "place_id": pid,
            "start": start.isoformat(timespec="minutes"),
            "end": end.isoformat(timespec="minutes"),
            "minutes": round(minutes),
            "meal_time": is_meal_time(start),
            "place_prob": round(float(tc.get("probability", 0)), 2),
            "place_lat": round(lat, 6), "place_lng": round(lng, 6),
            "path_lat": round(plat, 6) if plat is not None else "",
            "path_lng": round(plng, 6) if plng is not None else "",
            "path_points": len(inside),
            "path_offset_m": round(meters(plat, plng, lat, lng)) if plat is not None else "",
            "parent_place_id": parent,
        })
        stats["kept_visits"] += 1

    rows = []
    for pid, p in places.items():
        vs = p["visits"]
        meal = [x for x in vs if x["meal"]]
        rows.append({
            "place_id": pid,
            "lat": round(p["lat"], 6),
            "lng": round(p["lng"], 6),
            "total_visits": len(vs),
            "meal_visits": len(meal),
            "median_minutes": round(statistics.median(x["minutes"] for x in vs)),
            "first_visit": min(x["start"] for x in vs).isoformat(timespec="minutes"),
            "last_visit": max(x["start"] for x in vs).isoformat(timespec="minutes"),
            "avg_place_prob": round(statistics.mean(x["prob"] for x in vs), 2),
            "semantic_types": "|".join(sorted(p["semantic"])),
            "parent_place_ids": "|".join(sorted(p["parents"])),
            "maps_url": f"https://www.google.com/maps/place/?q=place_id:{pid}",
        })

    rows.sort(key=lambda r: (-r["total_visits"], r["place_id"]))

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    for path, data in ((out, rows), (Path(args.visits_out), visit_rows)):
        with path.open("w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=list(data[0].keys()) if data else ["place_id"])
            w.writeheader()
            w.writerows(data)

    print("统计:", dict(stats))
    print(f"候选地点 {len(rows)} 个 -> {out}；停留 {len(visit_rows)} 次 -> {args.visits_out}")


if __name__ == "__main__":
    main()
