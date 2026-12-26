#!/usr/bin/env python3
"""When an MCP client starts bay-area-food-health-inspect-mcp via stdio, it batch calls lookup_restaurant.
Does the same task as query_with_skill.py, but via MCP protocol:
  Start server -> list_tools -> For each restaurant, call_tool("lookup_restaurant", {...}) -> Read structured_content

Requires MCP Python environment (mcp package), so use uv from the MCP project:
  uv run --locked --project bay-area-food-health-inspect-mcp python tools/timeline-restaurants/query_with_mcp.py \\
      data/timeline_restaurants.csv --limit 5

Skips rows missing cities or in Contra Costa, logs reasons in the summary table.
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys
from pathlib import Path

import report
from mcp import Client, StdioServerParameters

REPO = Path(__file__).resolve().parents[2]
MCP_DIR = REPO / "bay-area-food-health-inspect-mcp"


async def run(todo: list[dict], history: int, delay: float) -> list[dict]:
    params = StdioServerParameters(
        command=sys.executable,  # the MCP project's venv python (uv run)
        args=["-m", "bay_area_food_health_inspect_mcp"],
        cwd=MCP_DIR,
        env={**os.environ, "FOOD_HEALTH_INSPECT_CACHE_PATH": str(MCP_DIR / ".cache" / "cache.sqlite3")},
    )
    rows = []
    async with Client(params) as client:
        tools = [t.name for t in (await client.list_tools()).tools]
        print(f"MCP tools: {', '.join(tools)}", file=sys.stderr)
        for i, row in enumerate(todo, 1):
            skipped = report.batch_skip(row)
            if skipped:
                rows.append(skipped)
                continue
            arguments = {"name": row["name"], "city": row["city"], "max_facilities": 3, "history_limit": history}
            if row.get("street"):
                arguments["address"] = row["street"]
            response = await client.call_tool("lookup_restaurant", arguments)
            result = response.structured_content or {"status": "error", "message": str(response.content)[:200]}
            summary = report.summarize(row, result)
            rows.append(summary)
            print(f"[{i}/{len(todo)}] {row['name']}: {summary.get('latest_placard') or summary['status']}",
                  file=sys.stderr)
            await asyncio.sleep(delay)
    return rows


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("restaurants", type=Path, help="CSV from timeline_restaurants.py (name, street, city)")
    ap.add_argument("--out", type=Path, default=REPO / "data" / "health_summary_mcp")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--history", type=int, default=5)
    ap.add_argument("--delay", type=float, default=0.5, help="Seconds between restaurants")
    args = ap.parse_args(argv)

    todo = report.read_restaurants(args.restaurants.resolve(), args.limit)
    rows = asyncio.run(run(todo, args.history, args.delay))
    report.write(rows, args.out.resolve())
    print(f"-> {args.out.with_suffix('.md')} / .csv", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
