#!/usr/bin/env python3
"""一次查询能不能认对店：对每家真值店调用一次 service.find（skill 和 MCP 实际走的入口），联网。

和 eval_retrieval.py 不同，这里不拼三次检索，也不用评测专用匹配器，量的是产品自己给出的答案：
  first    match_level=confirmed，第一名就是正确的店
  listed   confirmed，但正确的店排在后面
  offered  没有认定，正确的店在候选里
  missed   没有认定，候选里也没有
  WRONG    认定了，却不是正确的店（最危险）
Contra Costa 一律跳过。

用法: python3 benchmark/eval_find.py [--county santa_clara]
"""
from __future__ import annotations

import argparse
import collections
import csv
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "skills" / "restaurant-health-inspection" / "scripts"))

from bayarea_health import service  # noqa: E402


def outcome(row: dict, out: dict) -> str:
    if out["status"] == "source_unavailable":
        return "source_down"
    if row["expected_status"] == "unsupported_county":
        return "unsupported_ok" if out["status"] in ("unsupported_county", "unknown_city") else "WRONG"
    expected = {x for x in row["expected_official_id"].split("|") if x and x != "NONE"}
    ids = [c["restaurant_id"] for c in out.get("candidates") or []]
    settled = out.get("match_level") == "confirmed"
    if not expected:
        return "WRONG" if settled else "absent_ok"
    if settled:
        return "first" if ids[0] in expected else "listed" if expected & set(ids) else "WRONG"
    return "offered" if expected & set(ids) else "missed"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--gt", default=str(ROOT / "data" / "benchmark" / "ground_truth.csv"))
    ap.add_argument("--county")
    args = ap.parse_args()
    with open(args.gt, encoding="utf-8") as f:
        rows = [r for r in csv.DictReader(f) if r["expected_county"] != "contra_costa"
                and (not args.county or r["expected_county"] == args.county)]
    with ThreadPoolExecutor(4) as pool:
        outs = list(pool.map(lambda r: service.find(r["name"], r["city"], r["street"]), rows))
    results = [(outcome(r, o), r, o) for r, o in zip(rows, outs)]
    print(len(rows), dict(collections.Counter(k for k, _, _ in results)))
    for kind, r, o in results:
        if kind not in ("first", "unsupported_ok", "absent_ok"):
            top = (o.get("candidates") or [{}])[0]
            print(f"  {kind:8} {r['case_id']} {r['name']} | {r['street']} -> {top.get('name')} | {top.get('address')}")


if __name__ == "__main__":
    main()
