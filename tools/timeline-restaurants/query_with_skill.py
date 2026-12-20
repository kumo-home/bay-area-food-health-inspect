#!/usr/bin/env python3
"""例子：用 skill 的命令行（health_lookup.py lookup）批量查 timeline_restaurants.py 产出的餐厅。

每家店调用一次：
  python3 skills/restaurant-health-inspection/scripts/health_lookup.py lookup \\
      --name <店名> --city <城市> --address <街道地址> --max-facilities 3 --history 5
然后把结果汇总成一张表（CSV + Markdown）。只用标准库，不需要装任何东西。

批量查询跳过缺少城市的行和 Contra Costa 的店，原因写入汇总表。

用法：
  python3 tools/timeline-restaurants/query_with_skill.py data/timeline_restaurants.csv --limit 5
  python3 tools/timeline-restaurants/query_with_skill.py data/timeline_restaurants.csv \\
      --out data/health_summary_skill
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

import report

REPO = Path(__file__).resolve().parents[2]
SKILL_CLI = REPO / "skills" / "restaurant-health-inspection" / "scripts" / "health_lookup.py"


def lookup(row: dict, history: int) -> dict:
    cmd = [sys.executable, str(SKILL_CLI), "lookup", "--name", row["name"], "--city", row["city"],
           "--max-facilities", "3", "--history", str(history)]
    if row.get("street"):
        cmd += ["--address", row["street"]]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=120, check=False)
    try:
        return json.loads(proc.stdout)
    except json.JSONDecodeError:
        return {"status": "error", "message": (proc.stderr or proc.stdout).strip()[:200]}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("restaurants", type=Path, help="CSV from timeline_restaurants.py (name, street, city)")
    ap.add_argument("--out", type=Path, default=REPO / "data" / "health_summary_skill")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--history", type=int, default=5)
    ap.add_argument("--delay", type=float, default=0.5, help="Seconds between restaurants")
    args = ap.parse_args(argv)

    rows = []
    todo = report.read_restaurants(args.restaurants, args.limit)
    for i, row in enumerate(todo, 1):
        skipped = report.batch_skip(row)
        if skipped:
            rows.append(skipped)
            continue
        summary = report.summarize(row, lookup(row, args.history))
        rows.append(summary)
        print(f"[{i}/{len(todo)}] {row['name']}: {summary.get('latest_placard') or summary['status']}",
              file=sys.stderr)
        time.sleep(args.delay)
    report.write(rows, args.out)
    print(f"-> {args.out.with_suffix('.md')} / .csv", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
