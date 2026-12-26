"""Human-readable CLI for inspecting the same outputs exposed through MCP."""

import argparse
from dataclasses import replace
from pathlib import Path

import truststore

from .config import Settings
from .service import HealthService, Region


def run(region: Region) -> None:
    truststore.inject_into_ssl()
    parser = argparse.ArgumentParser(
        description=f"Query official {region.title} food inspection data: "
        f"{', '.join(region.counties)}."
    )
    parser.add_argument(
        "--cache-path", type=Path, help="Override the SQLite response cache location."
    )
    commands = parser.add_subparsers(dest="command", required=True)
    lookup = commands.add_parser("lookup", help="Return matching facilities and recent history.")
    lookup.add_argument("name", nargs="?")
    lookup.add_argument("--city")
    lookup.add_argument("--address")
    lookup.add_argument("--county")
    lookup.add_argument(
        "--max-facilities", type=int, default=5, help="Per county (1-20, default 5)."
    )
    lookup.add_argument(
        "--history-limit", type=int, default=5, help="Per facility (1-20, default 5)."
    )
    search = commands.add_parser("search", help="Find restaurants by name, city and address.")
    search.add_argument("query", nargs="?")
    search.add_argument("--city")
    search.add_argument("--address")
    search.add_argument("--jurisdiction")
    search.add_argument("--limit", type=int, default=10)
    health = commands.add_parser("health", help="Read a restaurant's dated inspection history.")
    health.add_argument("restaurant_id")
    health.add_argument("--history-limit", type=int, default=5)
    coverage = commands.add_parser("coverage", help="Supported counties and feed coverage.")
    coverage.add_argument("--jurisdiction")
    recent = commands.add_parser("recent", help="Recent yellow/red/closure inspections.")
    recent.add_argument("--county")
    recent.add_argument("--city")
    recent.add_argument("--days", type=int, default=7)
    recent.add_argument("--include-passes", action="store_true")
    args = parser.parse_args()
    try:
        settings = Settings.from_env(region.app)
        if args.cache_path:
            settings = replace(settings, cache_path=args.cache_path.expanduser())
    except ValueError as exc:
        parser.error(str(exc))
    service = HealthService(region, settings)
    if args.command == "lookup":
        response = service.lookup_restaurant(
            args.name,
            args.city,
            args.address,
            args.county,
            args.max_facilities,
            args.history_limit,
        )
    elif args.command == "search":
        response = service.search_restaurants(
            args.query, args.city, args.address, args.jurisdiction, args.limit
        )
    elif args.command == "health":
        response = service.get_restaurant_health(args.restaurant_id, args.history_limit)
    elif args.command == "recent":
        response = service.list_recent_problem_inspections(
            args.county, args.city, args.days, args.include_passes
        )
    else:
        response = service.get_data_coverage(args.jurisdiction)
    print(response.model_dump_json(indent=2, exclude_none=False))
    if response.status in {"invalid_argument", "unsupported_county", "source_unavailable"}:
        raise SystemExit(1)
