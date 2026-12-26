#!/usr/bin/env python3
"""Merge human or model reviews from review_decisions.json into ground_truth_draft.csv to produce ground_truth.csv.

Each JSON array entry contains case_id, expected_official_id (NONE for no match),
expected_status (ok, not_found or unsupported_county), difficulty and reviewer_notes.
Run python3 benchmark/apply_reviews.py with an optional --decisions path.
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VALID_STATUSES = {"ok", "not_found", "unsupported_county"}
VALID_DIFFICULTIES = {"easy", "name_mismatch", "shared_address", "unsupported", "policy_single_only"}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--draft", default=str(ROOT / "data" / "benchmark" / "ground_truth_draft.csv"))
    ap.add_argument("--decisions", default=str(ROOT / "data" / "benchmark" / "review_decisions.json"))
    ap.add_argument("--out", default=str(ROOT / "data" / "benchmark" / "ground_truth.csv"))
    args = ap.parse_args()

    draft_path = Path(args.draft)
    if not draft_path.exists():
        sys.exit(f"找不到草稿文件: {draft_path}")

    rows = list(csv.DictReader(draft_path.open(encoding="utf-8")))
    decisions_path = Path(args.decisions)
    decisions: dict[str, dict] = {}
    if decisions_path.exists():
        raw = json.loads(decisions_path.read_text(encoding="utf-8"))
        for item in raw:
            cid = item.get("case_id")
            if not cid:
                continue
            st = item.get("expected_status", "")
            if st and st not in VALID_STATUSES:
                sys.exit(f"{cid}: 非法 expected_status={st!r}，允许值: {sorted(VALID_STATUSES)}")
            diff = item.get("difficulty", "")
            if diff and diff not in VALID_DIFFICULTIES:
                sys.exit(f"{cid}: 非法 difficulty={diff!r}，允许值: {sorted(VALID_DIFFICULTIES)}")
            decisions[cid] = item

    applied = 0
    remaining = 0
    for r in rows:
        cid = r["case_id"]
        if cid in decisions:
            d = decisions[cid]
            r["expected_official_id"] = d.get("expected_official_id", r["expected_official_id"]) or "NONE"
            if d.get("expected_status"):
                r["expected_status"] = d["expected_status"]
            if d.get("difficulty"):
                r["difficulty"] = d["difficulty"]
            if d.get("reviewer_notes"):
                r["reviewer_notes"] = d["reviewer_notes"]
            r["review_needed"] = "no"
            applied += 1
        elif r["review_needed"] == "yes":
            remaining += 1

    out_path = Path(args.out)
    with out_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)

    print(f"已合并 {applied} 条复核结果 -> {out_path}")
    print(f"剩余未复核: {remaining} 条（共 {len(rows)} 条）")


if __name__ == "__main__":
    main()
