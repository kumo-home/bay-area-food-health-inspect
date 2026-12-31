#!/usr/bin/env python3
"""Check that every county's official source still answers in the shape the adapters expect.

  python3 scripts/check_sources.py [--county king,marin]

Each county gets one ordinary restaurant lookup. Counties that can be listed by date also get one
short list, whose newest visit must be recent. A failed county is asked once more after a pause,
so a brief outage does not raise an alarm. Exit code 1 if any county still fails.

Contra Costa is left out on purpose: its website is only for lookups a person asked for.
Standard library only, no API key, no personal data.
"""

from __future__ import annotations

import argparse
import os
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "skills/restaurant-health-inspection/scripts"))

from bayarea_health import service  # noqa: E402
from bayarea_health.common import today_local  # noqa: E402

# A chain with a branch in each city, so the check does not depend on one shop staying open.
NAME = "STARBUCKS"
CITIES = {
    "santa_clara": "San Jose", "alameda": "Fremont", "san_francisco": "San Francisco",
    "san_mateo": "San Mateo", "marin": "San Rafael", "king": "Seattle", "snohomish": "Everett",
    "pierce": "Tacoma", "kitsap": "Bremerton",
}
SKIPPED = {"contra_costa"}
# Days without any new inspection before the feed counts as stuck. Counties publish late around
# holidays. Alameda is missing because its feed has been frozen since July 2026.
MAX_AGE = {"santa_clara": 10, "san_francisco": 14, "marin": 21, "king": 14}
RETRY_AFTER = 60


class Broken(Exception):
    pass


def need(ok: object, message: str) -> None:
    if not ok:
        raise Broken(message)


def check_lookup(county: str) -> str:
    out = service.lookup_place(NAME, CITIES[county], None, county, 1, 2)
    facility = (out.get("facilities") or [{}])[0]
    reason = facility.get("message") or out.get("message") or out.get("warnings")
    need(out["status"] == "ok", f"lookup: {out['status']}: {reason}")
    shop = facility.get("restaurant") or {}
    for field in ("restaurant_id", "name", "address"):
        need(shop.get(field), f"lookup: the shop has no {field}")
    visits = facility.get("inspections") or []
    need(visits, "lookup: the shop has no inspections")
    for visit in visits:
        try:
            date.fromisoformat(visit.get("date") or "")
        except ValueError:
            raise Broken(f"lookup: unreadable inspection date {visit.get('date')!r}") from None
    return f"last visit of the sample shop {visits[0]['date']}"


def check_recent(county: str) -> str:
    days = MAX_AGE[county]
    out = service.recent_window(county, days=days, all_results=True)
    need(out["status"] == "ok", f"list: {out['status']}: {out['counties'][county].get('message')}")
    need(out["items"], f"list: no inspection in the last {days} days")
    return f"newest in the list {out['items'][0]['date']}"


def check(county: str) -> tuple[bool, str]:
    try:
        notes = [check_lookup(county)]
        if county in MAX_AGE:
            notes.append(check_recent(county))
        return True, ", ".join(notes)
    except Broken as exc:
        return False, str(exc)
    except Exception as exc:  # noqa: BLE001 - A changed format usually shows up as a parsing error.
        return False, f"{type(exc).__name__}: {exc}"


def run(counties: list[str]) -> dict[str, tuple[bool, str]]:
    with ThreadPoolExecutor(len(counties)) as pool:
        return dict(zip(counties, pool.map(check, counties)))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--county", help="Comma list. Default: all but Contra Costa.")
    args = parser.parse_args()
    counties = args.county.split(",") if args.county else list(CITIES)
    unknown = set(counties) - set(CITIES)
    if unknown:
        parser.error(f"unknown or skipped county: {', '.join(sorted(unknown))}")
    missing = set(service.EVERY) - set(CITIES) - SKIPPED
    if missing:
        parser.error(f"add a sample city for: {', '.join(sorted(missing))}")

    with tempfile.TemporaryDirectory() as tmp:
        # A cached or stale copy would hide an outage.
        os.environ["FOOD_HEALTH_INSPECT_CACHE_PATH"] = str(Path(tmp) / "cache.sqlite3")
        os.environ["FOOD_HEALTH_INSPECT_CACHE_TTL_SECONDS"] = "0"
        os.environ["FOOD_HEALTH_INSPECT_MAX_STALE_SECONDS"] = "0"
        results = run(counties)
        failed = [c for c, (ok, _) in results.items() if not ok]
        if failed:
            print(f"Asking again in {RETRY_AFTER} s: {', '.join(failed)}", flush=True)
            time.sleep(RETRY_AFTER)
            results.update(run(failed))

    lines = [f"| {'ok' if ok else 'FAILED'} | {county} | {note} |" for county, (ok, note) in results.items()]
    table = "\n".join([f"Checked {today_local()} (Pacific)", "", "| | County | Detail |", "| --- | --- | --- |", *lines])
    print(table)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write(table + "\n")
    return 0 if all(ok for ok, _ in results.values()) else 1


if __name__ == "__main__":
    raise SystemExit(main())
