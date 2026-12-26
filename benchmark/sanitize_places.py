#!/usr/bin/env python3
"""Step 1 (offline): Export a de-identified, clean list of restaurant baselines from data/restaurants_visited.csv to data/benchmark/places.csv.

Removes all personal visit fields (visits, guessed_visits, first_visit, last_visit, note, maps_url),
keeps only public restaurant info, and offline populates county and support status via health_lookup.py's city routing table (routed_county / supported).

Usage:
  python3 benchmark/sanitize_places.py
  python3 benchmark/sanitize_places.py --in data/restaurants_visited.csv --out data/benchmark/places.csv
"""
from __future__ import annotations

import argparse
import collections
import csv
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILL_SCRIPTS = ROOT / "skills" / "restaurant-health-inspection" / "scripts"
sys.path.insert(0, str(SKILL_SCRIPTS))

import health_lookup  # noqa: E402


def parse_address(address: str) -> tuple[str, str, str, str]:
    """Parse a four-part Google address such as 898 S Bascom Ave, San Jose, CA 95128, USA."""
    parts = [p.strip() for p in address.split(",")]
    if len(parts) >= 4:
        street = ", ".join(parts[:-3])
        city = parts[-3]
        state_zip = parts[-2]
    elif len(parts) == 3:
        street, city, state_zip = parts[0], parts[1], parts[2]
    else:
        return address.strip(), "", "", ""

    m = re.match(r"^([A-Z]{2})(?:\s+(\d{5}(?:-\d{4})?))?$", state_zip)
    if m:
        state, postal = m.group(1), m.group(2) or ""
    else:
        state, postal = state_zip, ""
    return street, city, state, postal


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--in", dest="inp", default=str(ROOT / "data" / "restaurants_visited.csv"))
    ap.add_argument("--out", default=str(ROOT / "data" / "benchmark" / "places.csv"))
    args = ap.parse_args()

    inp = Path(args.inp)
    if not inp.exists():
        sys.exit(f"找不到输入文件: {inp}")

    rows_in = list(csv.DictReader(inp.open(encoding="utf-8")))
    rows_out = []
    county_counts: collections.Counter[str] = collections.Counter()
    type_counts: collections.Counter[str] = collections.Counter()

    for idx, r in enumerate(rows_in, 1):
        name = (r.get("name") or "").strip()
        address = (r.get("address") or "").strip()
        street, city, state, postal = parse_address(address)
        routed = health_lookup.route_city(city) if city else {"status": "unknown_city"}
        status = routed.get("status", "unknown_city")
        county = routed.get("county", "") if status in ("ok", "unsupported_county") else ""
        supported = status == "ok"

        rows_out.append({
            "case_id": f"FP-{idx:03d}",
            "name": name,
            "address": address,
            "street": street,
            "city": city,
            "state": state,
            "postal_code": postal,
            "primary_type": (r.get("primary_type") or "").strip(),
            "place_id": (r.get("place_id") or "").strip(),
            "routed_county": county or status,
            "supported": "true" if supported else "false",
        })
        county_counts[county or status] += 1
        type_counts[(r.get("primary_type") or "unknown").strip()] += 1

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = list(rows_out[0].keys()) if rows_out else ["case_id"]
    with out.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames)
        w.writeheader()
        w.writerows(rows_out)

    print(f"已脱敏导出 {len(rows_out)} 家商家 -> {out}")
    print("按县分布:", dict(county_counts.most_common()))
    print("主要类型:", dict(type_counts.most_common(8)))


if __name__ == "__main__":
    main()
