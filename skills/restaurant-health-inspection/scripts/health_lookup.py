#!/usr/bin/env python3
"""Look up official restaurant health inspections. Prints JSON to stdout.

  health_lookup.py lookup --name "KOI PALACE" --city Milpitas [--address ...]   # search + recent inspection history
  health_lookup.py lookup --name "UME TEA" [--county all]   # no location: Bay Area only
  health_lookup.py report scc:PR0365387 [--date 2026-06-10]   # official PDF, only when the user wants full details
  health_lookup.py lookup --name "DIN TAI FUNG" --city Seattle   # Seattle city
  health_lookup.py lookup --name "DIN TAI FUNG" --region seattle   # Seattle metro, all four counties
  health_lookup.py counties
  health_lookup.py route --city "San Jose"
  health_lookup.py search --county santa_clara --name "DIN TAI FUNG" [--city ...] [--address ...]
  health_lookup.py health scc:PR0300002 [--history 5]
  health_lookup.py coverage --county all   # defaults to santa_clara if --county is omitted
  health_lookup.py recent [--county santa_clara,marin | --city "San Jose"] [--days 7 | --since 2026-12-01] [--new-only]
                                       # yellow/red/closure inspections across a county (monitoring)

Standard library only (Python 3.9+). Queries public county data; no API key,
no personal data. See SKILL.md for how to read the output.

This file is only the command line. The query logic lives in bayarea_health/ (shared
with the two MCP servers, Bay Area and Seattle); add counties in bayarea_health/adapters/.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from bayarea_health import service  # noqa: E402
from bayarea_health.service import (  # noqa: E402,F401  (re-exported for callers and tests)
    ADAPTERS,
    lookup,
    lookup_all,
    recent,
    route_city,
    source_links,
)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("counties", help="List supported and planned counties.")
    p_route = sub.add_parser("route", help="Which county handles a city.")
    p_route.add_argument("--city", required=True)
    p_search = sub.add_parser("search", help="Find candidate facilities.")
    p_search.add_argument("--county", default=None, help="e.g. santa_clara; inferred from --city if omitted")
    p_search.add_argument("--name")
    p_search.add_argument("--city")
    p_search.add_argument("--address", help="Street address; a full address with the city also works without --city.")
    p_search.add_argument("--limit", type=int, default=10)
    p_look = sub.add_parser("lookup", help="Search and return recent history for matching facilities.")
    p_look.add_argument("--county", default=None)
    p_look.add_argument("--name")
    p_look.add_argument("--city")
    p_look.add_argument("--address")
    p_look.add_argument("--max-facilities", type=int, default=None,
                        help="Per county; default 5, or 15 when searching every county (chains).")
    p_look.add_argument("--history", type=int, default=None, help="Default 10, or 5 for every county.")
    p_health = sub.add_parser("health", help="Inspection history for one restaurant_id.")
    p_health.add_argument("restaurant_id")
    p_health.add_argument("--history", type=int, default=5)
    p_rep = sub.add_parser("report", help="Download an official inspection PDF (Santa Clara, Contra Costa or Pierce).")
    p_rep.add_argument("restaurant_id")
    p_rep.add_argument("--date", help="YYYY-MM-DD of the inspection; default latest.")
    p_rec = sub.add_parser("recent", help="Recent yellow/red/closure inspections across counties.")
    p_rec.add_argument("--county", help="Comma list, or 'all' (default: all that support it, or the --city's county).")
    p_rec.add_argument("--city", help="Keep only this city (also picks its county).")
    p_rec.add_argument("--days", type=int, default=7, help="Window ending today (default 7).")
    p_rec.add_argument("--since", help="YYYY-MM-DD start, instead of --days.")
    p_rec.add_argument("--until", help="YYYY-MM-DD end (default today).")
    p_rec.add_argument("--all-results", action="store_true", help="Include green/pass inspections too.")
    p_rec.add_argument("--new-only", action="store_true",
                       help="Only items not returned by an earlier --new-only run (for scheduled monitoring).")
    p_cov = sub.add_parser("coverage", help="Feed date and date range of a county's data.")
    p_cov.add_argument("--county", help="County key or all. Defaults to all with --region, otherwise santa_clara.")
    for command in (p_look, p_search, p_rec, p_cov):
        command.add_argument("--region", choices=tuple(service.REGIONS),
                             help="Limit the query to a region. For a name alone the default is bay_area.")
    args = parser.parse_args(argv)

    if args.cmd == "counties":
        out = service.counties()
    elif args.cmd == "route":
        out = service.route_city(args.city)
    elif args.cmd == "lookup":
        out = service.lookup_place(args.name, args.city, args.address, args.county,
                                   args.max_facilities, args.history, region=args.region)
    elif args.cmd == "search":
        out = service.find(args.name, args.city, args.address, args.county, args.limit, region=args.region)
    elif args.cmd == "health":
        out = service.health(args.restaurant_id, args.history)
    elif args.cmd == "report":
        out = service.report(args.restaurant_id, args.date)
    elif args.cmd == "recent":
        out = service.recent_window(args.county, args.city, args.days, args.since, args.until,
                                    args.all_results, args.new_only, region=args.region)
    else:
        county = args.county or ("all" if args.region else "santa_clara")
        out = service.coverage(county, region=args.region)

    json.dump(out, sys.stdout, ensure_ascii=False, indent=2)
    sys.stdout.write("\n")
    return 1 if out["status"] in ("invalid_argument", "source_unavailable") else 0


if __name__ == "__main__":
    raise SystemExit(main())
