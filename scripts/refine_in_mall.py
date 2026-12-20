#!/usr/bin/env python3
"""把“商场 / 广场”这类大范围地点，按停留期间的 GPS 位置缩小到具体商家，并生成最终的餐厅到访表。

时间线只记录了 topCandidate（常常是商场本身），没有更细的店铺信息。这里的做法：
  1. 对 resolve_places.py 已识别为商场类（CONTAINER_TYPES）的停留，取 visits.csv 里该次停留期间
     timelinePath GPS 点的中位位置（path_lat/path_lng）；
  2. 用 Places API (New) Nearby Search 在该位置 --radius 米内按距离查餐饮类商家；
  3. 最近的一家作为“推测”，另列出第 2、3 近的作备选。
GPS 在室内常有几十米误差，所以这一步只是推测，结果里 source=guess，并给出距离供人工确认。
没有 GPS 点的停留无法缩小，source=container_no_gps。

需要先跑 extract_visits.py 和 resolve_places.py。查询结果缓存到 data/nearby_cache.json。

用法：
  python3 scripts/refine_in_mall.py --dry-run
  python3 scripts/refine_in_mall.py
输出：
  data/visit_guesses.csv       每次商场类停留的推测结果
  data/restaurants_visited.csv 最终表：每家餐厅的到访次数、最后到访时间、来源（direct / guess）
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sys
import time
import urllib.error
import urllib.request
from collections import defaultdict
from pathlib import Path

from resolve_places import is_food, load_dotenv

CONTAINER_TYPES = {"shopping_mall", "shopping_center", "plaza", "market", "food_court", "outlet_mall"}
NEARBY_TYPES = ["restaurant", "cafe", "bakery", "bar", "meal_takeaway", "coffee_shop",
                "tea_house", "dessert_shop", "ice_cream_shop", "fast_food_restaurant"]
NEARBY_FIELDS = ("places.id,places.displayName,places.formattedAddress,places.location,"
                 "places.primaryType,places.types")


def search_nearby(lat: float, lng: float, radius: float, key: str, lang: str) -> dict:
    body = json.dumps({
        "includedTypes": NEARBY_TYPES,
        "maxResultCount": 5,
        "rankPreference": "DISTANCE",
        "languageCode": lang,
        "locationRestriction": {"circle": {"center": {"latitude": lat, "longitude": lng}, "radius": radius}},
    }).encode()
    req = urllib.request.Request(
        "https://places.googleapis.com/v1/places:searchNearby", data=body, method="POST",
        headers={"X-Goog-Api-Key": key, "X-Goog-FieldMask": NEARBY_FIELDS, "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        return {"_error": e.code, "_body": e.read().decode(errors="replace")[:500]}


def meters(lat1, lng1, lat2, lng2):
    import math
    dy = (lat1 - lat2) * 111_320
    dx = (lng1 - lng2) * 111_320 * math.cos(math.radians((lat1 + lat2) / 2))
    return math.hypot(dx, dy)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--visits", default="data/visits.csv")
    ap.add_argument("--places-cache", default="data/places_cache.json")
    ap.add_argument("--nearby-cache", default="data/nearby_cache.json")
    ap.add_argument("--guesses-out", default="data/visit_guesses.csv")
    ap.add_argument("--out", default="data/restaurants_visited.csv")
    ap.add_argument("--radius", type=float, default=50, help="Nearby Search 半径（米）")
    ap.add_argument("--lang", default="en")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    visits = list(csv.DictReader(open(args.visits)))
    places = json.loads(Path(args.places_cache).read_text())
    ncache_path = Path(args.nearby_cache)
    ncache: dict = json.loads(ncache_path.read_text()) if ncache_path.exists() else {}

    def ptypes(p):
        return set(p.get("types", [])) | {p.get("primaryType", "")}

    container_visits = [v for v in visits
                        if v["place_id"] in places and "_error" not in places[v["place_id"]]
                        and not is_food(places[v["place_id"]]) and ptypes(places[v["place_id"]]) & CONTAINER_TYPES]
    qkey = lambda v, m=1: f"{float(v['path_lat']):.4f},{float(v['path_lng']):.4f},{args.radius * m:g}"
    gps = [v for v in container_visits if v["path_lat"]]
    todo = {qkey(v) for v in gps}
    todo |= {qkey(v, 2) for v in gps if qkey(v) in ncache and not ncache[qkey(v)].get("places")}
    todo = sorted(todo - set(ncache))
    print(f"商场类停留 {len(container_visits)} 次，其中有 GPS 点 {sum(1 for v in container_visits if v['path_lat'])} 次；"
          f"需新查 Nearby Search {len(todo)} 次")
    if args.dry_run:
        return
    if todo:
        load_dotenv()
        key = os.environ.get("GOOGLE_MAPS_API_KEY") or sys.exit("缺少 GOOGLE_MAPS_API_KEY")
        for i, k in enumerate(todo, 1):
            lat, lng, r = map(float, k.split(","))
            ncache[k] = search_nearby(lat, lng, r, key, args.lang)
            time.sleep(0.05)
        ncache_path.write_text(json.dumps(ncache, ensure_ascii=False, indent=1))

    # 每次停留归属到一家店：餐饮类直接算；商场类用推测
    guesses, attributed = [], []
    for v in visits:
        p = places.get(v["place_id"])
        if not p or "_error" in p:
            continue
        if is_food(p):
            attributed.append((v["place_id"], p, v, "direct", ""))
            continue
        if not (ptypes(p) & CONTAINER_TYPES):
            continue
        row = {"start": v["start"], "minutes": v["minutes"], "container": p.get("displayName", {}).get("text", ""),
               "path_points": v["path_points"]}
        if not v["path_lat"]:
            row["source"] = "container_no_gps"
            guesses.append(row)
            continue
        res = ncache.get(qkey(v), {})
        cands = res.get("places", [])
        if not cands:  # 50m 内没有，再看 2 倍半径
            cands = ncache.get(qkey(v, 2), {}).get("places", [])
        lat, lng = float(v["path_lat"]), float(v["path_lng"])
        for n, c in enumerate(cands[:3], 1):
            d = meters(lat, lng, c["location"]["latitude"], c["location"]["longitude"])
            row[f"guess{n}"] = c.get("displayName", {}).get("text", "")
            row[f"guess{n}_m"] = round(d)
        if cands:
            row["source"] = "guess"
            best = cands[0]
            attributed.append((best["id"], best, v, "guess",
                               f"{row['container']} 内推测，距 GPS {row['guess1_m']}m"))
        else:
            row["source"] = f"no_restaurant_within_{args.radius * 2:g}m"
        guesses.append(row)

    gcols = ["start", "minutes", "container", "path_points", "source",
             "guess1", "guess1_m", "guess2", "guess2_m", "guess3", "guess3_m"]
    with open(args.guesses_out, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=gcols)
        w.writeheader()
        w.writerows(guesses)

    agg: dict[str, dict] = {}
    for pid, p, v, src, note in attributed:
        r = agg.setdefault(pid, {
            "name": p.get("displayName", {}).get("text", ""), "address": p.get("formattedAddress", ""),
            "primary_type": p.get("primaryType", ""), "visits": 0, "guessed_visits": 0,
            "first_visit": v["start"], "last_visit": v["start"], "note": note, "place_id": pid,
            "maps_url": f"https://www.google.com/maps/place/?q=place_id:{pid}",
        })
        r["visits"] += 1
        r["guessed_visits"] += src == "guess"
        r["first_visit"] = min(r["first_visit"], v["start"])
        if v["start"] >= r["last_visit"]:
            r["last_visit"] = v["start"]
            if note:
                r["note"] = note
    rows = sorted(agg.values(), key=lambda r: r["last_visit"], reverse=True)
    with open(args.out, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()) if rows else ["name"])
        w.writeheader()
        w.writerows(rows)
    print(f"商场内推测 {sum(1 for g in guesses if g.get('source') == 'guess')} 次 -> {args.guesses_out}")
    print(f"去过的餐饮类商家 {len(rows)} 家 -> {args.out}")


if __name__ == "__main__":
    main()
