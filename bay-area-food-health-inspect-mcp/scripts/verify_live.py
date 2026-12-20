"""Exercise the real stdio MCP process against bounded official public queries."""

import argparse
import asyncio
import json
import sys
from datetime import UTC, datetime
from pathlib import Path

from mcp import Client, StdioServerParameters

PROJECT = Path(__file__).resolve().parents[1]
SAMPLE_CITIES = {
    "santa_clara": "San Jose",
    "alameda": "Fremont",
    "san_francisco": "San Francisco",
    "san_mateo": "San Mateo",
    "marin": "San Rafael",
    "contra_costa": "Walnut Creek",
}


async def verify(sample_size: int) -> dict:
    params = StdioServerParameters(
        command=sys.executable,
        args=["-m", "bay_area_food_health_inspect_mcp"],
        cwd=PROJECT,
        env={
            "FOOD_HEALTH_INSPECT_CACHE_PATH": str(PROJECT / ".cache" / "live-verify.sqlite3"),
            "FOOD_HEALTH_INSPECT_CACHE_TTL_SECONDS": "0",
        },
    )
    async with Client(params) as client:
        tool_names = sorted(tool.name for tool in (await client.list_tools()).tools)

        async def call(name: str, arguments: dict) -> dict:
            response = await client.call_tool(name, arguments)
            if response.is_error:
                raise RuntimeError(f"MCP tool failed: {name}: {response.content}")
            result = response.structured_content
            if result is None:
                raise RuntimeError(f"MCP tool did not return structured output: {name}")
            if any(source["cache_status"] != "live" for source in result["sources"]):
                raise RuntimeError(f"Live verification received cached or stale data: {name}")
            return result

        coverage = await call("get_data_coverage", {})
        if coverage["status"] not in {"ok", "partial"}:
            raise RuntimeError(f"Official coverage unavailable: {coverage}")
        samples = {}
        # One bounded lookup per county through the real MCP transport and official sources.
        for county, city in SAMPLE_CITIES.items():
            found = await call(
                "lookup_restaurant",
                {
                    "name": "STARBUCKS",
                    "city": city,
                    "max_facilities": sample_size,
                    "history_limit": 2,
                },
            )
            if found["status"] not in {"ok", "partial"} or not found["facilities"]:
                raise RuntimeError(f"{county}: lookup returned no facilities: {found['status']}")
            if found["county"] != county:
                raise RuntimeError(f"{city} was routed to {found['county']}, expected {county}")
            first = found["facilities"][0]
            detail = await call(
                "get_restaurant_health",
                {"restaurant_id": first["restaurant"]["restaurant_id"], "history_limit": 2},
            )
            if detail["status"] not in {"ok", "partial", "no_inspections"}:
                raise RuntimeError(f"{county}: inspection lookup failed: {detail['status']}")
            samples[county] = {
                "facilities": len(found["facilities"]),
                "inspections": len(detail["inspections"]),
                "links": [link["kind"] for link in detail["source_links"]][:2],
            }
        unsupported = await call("search_restaurants", {"query": "STARBUCKS", "city": "Napa"})
        if unsupported["status"] != "unsupported_county":
            raise RuntimeError("Napa was not reported as unsupported.")
        return {
            "verified_at": datetime.now(UTC).isoformat(),
            "transport": "stdio",
            "tools": tool_names,
            "coverage_status": coverage["status"],
            "feed_dates": {c: v.get("feed_date") for c, v in coverage["counties"].items()},
            "requested_sample_size": sample_size,
            "samples": samples,
            "unsupported_place": "passed",
        }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sample-size", type=int, choices=range(1, 6), default=2)
    args = parser.parse_args()
    result = asyncio.run(verify(args.sample_size))
    path = PROJECT / ".cache" / "live-verification.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
