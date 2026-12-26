#!/usr/bin/env python3
"""Resolve candidates.csv place IDs with Places API (New) and keep food businesses.

Set GOOGLE_MAPS_API_KEY and enable Places API (New). Reuse data/places_cache.json.
Write restaurants.csv and places_resolved.csv under data/.

  python3 scripts/resolve_places.py --dry-run
  python3 scripts/resolve_places.py --limit 10
  python3 scripts/resolve_places.py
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
from pathlib import Path

FIELDS = "id,displayName,formattedAddress,location,types,primaryType,primaryTypeDisplayName,businessStatus"

# Food-related place types. See the full list below.
# https://developers.google.com/maps/documentation/places/web-service/place-types
FOOD_TYPES = {
    "restaurant", "food", "meal_takeaway", "meal_delivery", "cafe", "bakery", "bar",
    "coffee_shop", "tea_house", "dessert_shop", "food_court", "fast_food_restaurant",
    "chinese_restaurant", "dim_sum_restaurant", "hot_pot_restaurant", "noodle_shop",
    "asian_restaurant", "taiwanese_restaurant", "cantonese_restaurant",
    "sandwich_shop", "ice_cream_shop", "juice_shop", "donut_shop", "bagel_shop", "confectionery",
    "chocolate_shop", "candy_store", "diner", "bar_and_grill", "pub", "wine_bar", "cafeteria", "deli",
}


def load_dotenv(path: Path = Path(".env")) -> None:
    """Load .env with the standard library and preserve existing environment variables."""
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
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
        body = e.read().decode(errors="replace")
        # Expired or invalid place IDs can return 404 NOT_FOUND.
        return {"_error": e.code, "_body": body[:500]}


def is_food(place: dict) -> bool:
    """Prefer primaryType. Malls, supermarkets and pharmacies may also list food."""
    pt = place.get("primaryType", "")
    if pt:
        return pt in FOOD_TYPES or pt.endswith("_restaurant")
    types = set(place.get("types", []))
    return bool(types & (FOOD_TYPES - {"food"})) or any(t.endswith("_restaurant") for t in types)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--candidates", default="data/candidates.csv")
    ap.add_argument("--cache", default="data/places_cache.json")
    ap.add_argument("--out", default="data/restaurants.csv")
    ap.add_argument("--all-out", default="data/places_resolved.csv")
    ap.add_argument("--lang", default="en", help="店名语言；用 en 方便和县卫生数据库里的英文店名匹配")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    cands = list(csv.DictReader(open(args.candidates)))
    cache_path = Path(args.cache)
    cache: dict = json.loads(cache_path.read_text()) if cache_path.exists() else {}

    todo = [c["place_id"] for c in cands if c["place_id"] not in cache]
    if args.limit:
        todo = todo[: args.limit]
    print(f"候选 {len(cands)} 个，已缓存 {len(cands) - len([c for c in cands if c['place_id'] not in cache])} 个，本次要查 {len(todo)} 个")
    if args.dry_run:
        return

    if todo:
        load_dotenv()
        key = os.environ.get("GOOGLE_MAPS_API_KEY")
        if not key:
            sys.exit("缺少 GOOGLE_MAPS_API_KEY（请设置环境变量或写入 .env）")
        for i, pid in enumerate(todo, 1):
            cache[pid] = fetch_place(pid, key, args.lang)
            if "_error" in cache[pid]:
                print(f"  [{i}/{len(todo)}] {pid} -> 错误 {cache[pid]['_error']}")
            else:
                print(f"  [{i}/{len(todo)}] {cache[pid].get('displayName', {}).get('text')}")
            if i % 20 == 0:
                cache_path.write_text(json.dumps(cache, ensure_ascii=False, indent=1))
            time.sleep(0.05)
        cache_path.write_text(json.dumps(cache, ensure_ascii=False, indent=1))

    resolved, food = [], []
    for c in cands:
        p = cache.get(c["place_id"])
        if not p:
            continue
        row = {
            "name": p.get("displayName", {}).get("text", ""),
            "address": p.get("formattedAddress", ""),
            "primary_type": p.get("primaryType", ""),
            "primary_type_label": p.get("primaryTypeDisplayName", {}).get("text", ""),
            "business_status": p.get("businessStatus", ""),
            "is_food": is_food(p) if "_error" not in p else "",
            "error": p.get("_error", ""),
            **c,
        }
        resolved.append(row)
        if row["is_food"] is True:
            food.append(row)

    for path, rows in ((args.all_out, resolved), (args.out, food)):
        if rows:
            with open(path, "w", newline="") as f:
                w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
                w.writeheader()
                w.writerows(rows)
    print(f"已解析 {len(resolved)} 个，其中餐饮类 {len(food)} 个 -> {args.out}")


if __name__ == "__main__":
    main()
