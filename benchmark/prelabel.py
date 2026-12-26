#!/usr/bin/env python3
"""Group preliminary matches from data/benchmark/places.csv for human or model review. Requires network access.

For each restaurant in supported counties, call the search interface in health_lookup.py with:
  1) name + address + city
  2) address + city (address only)
  3) name + city (name only)

Auto-bucket results into:
  - AUTO_HIGH: Strong match (same street number and high name overlap) → default skip review
  - NEEDS_REVIEW_AMBIGUOUS: Multiple candidates (e.g., multiple shops at same mall address, multiple branches with same name) → requires LLM/human review
  - NEEDS_REVIEW_MISMATCH: No match or low overlap (different registered name, closed, or >2-year window) → requires LLM/human review
  - UNSUPPORTED: County not supported (e.g., Napa, Capitola) or skipped per rules (Contra Costa)

Note: Follow SKILL.md rules; default to skip Contra Costa bulk queries. Use --include-contra-costa to review individual cases.
Supports resume from interruption (caches to data/benchmark/prelabel_raw.json).

Usage:
  python3 benchmark/prelabel.py
  python3 benchmark/prelabel.py --limit 10          # Test with 10 restaurants
  python3 benchmark/prelabel.py --delay 0.3         # Adjust request interval (seconds)
"""
from __future__ import annotations

import argparse
import collections
import csv
import json
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILL_SCRIPTS = ROOT / "skills" / "restaurant-health-inspection" / "scripts"
sys.path.insert(0, str(SKILL_SCRIPTS))

import health_lookup  # noqa: E402

STOPWORDS = {"THE", "AND", "OF", "IN", "AT", "BY", "INC", "LLC", "CO", "RESTAURANT", "CAFE", "BAR", "GRILL"}


def street_number(addr: str) -> str:
    m = re.match(r"^\s*(\d+[A-Za-z]?)\b", addr or "")
    return m.group(1).upper() if m else ""


def name_tokens(s: str) -> set[str]:
    toks = {t for t in re.findall(r"[A-Z0-9]+", (s or "").upper()) if len(t) >= 2}
    return toks - STOPWORDS or toks


def jaccard(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def score_candidate(place: dict, cand: dict) -> dict:
    p_num = street_number(place["street"])
    c_num = street_number(cand.get("address", ""))
    same_num = bool(p_num and c_num and p_num == c_num)
    p_tok = name_tokens(place["name"])
    c_tok = name_tokens(cand.get("name", ""))
    overlap = jaccard(p_tok, c_tok)
    contains = bool(p_tok and c_tok and (p_tok <= c_tok or c_tok <= p_tok))
    return {
        "restaurant_id": cand.get("restaurant_id", ""),
        "name": cand.get("name", ""),
        "address": cand.get("address", ""),
        "city": cand.get("city", ""),
        "same_street_number": same_num,
        "name_jaccard": round(overlap, 3),
        "token_subset": contains,
    }


def run_probes(adapter, place: dict, delay: float) -> dict:
    probes = {}
    queries = [
        ("name_addr", place["name"], place["city"], place["street"]),
        ("addr_only", None, place["city"], place["street"]),
        ("name_only", place["name"], place["city"], None),
    ]
    for label, q_name, q_city, q_addr in queries:
        try:
            res = adapter.search(q_name, q_city, q_addr, 15)
        except Exception as exc:  # noqa: BLE001
            res = {"status": "error", "message": str(exc), "candidates": []}
        probes[label] = {
            "status": res.get("status"),
            "candidate_count": len(res.get("candidates") or []),
            "candidates": res.get("candidates") or [],
            "message": res.get("message", ""),
        }
        if delay > 0:
            time.sleep(delay)
    return probes


def classify(place: dict, probes: dict) -> dict:
    # Merge and deduplicate candidates.
    by_id: dict[str, dict] = {}
    hit_sources: dict[str, list[str]] = collections.defaultdict(list)
    for label, p in probes.items():
        for c in p.get("candidates", []):
            rid = c.get("restaurant_id")
            if not rid:
                continue
            by_id[rid] = c
            hit_sources[rid].append(label)

    scored = []
    for rid, c in by_id.items():
        s = score_candidate(place, c)
        s["matched_by"] = hit_sources[rid]
        scored.append(s)

    scored.sort(
        key=lambda x: (
            x["same_street_number"],
            x["token_subset"],
            x["name_jaccard"],
            len(x["matched_by"]),
        ),
        reverse=True,
    )

    if not scored:
        return {
            "bucket": "NEEDS_REVIEW_MISMATCH",
            "review_needed": "yes",
            "expected_official_id": "",
            "expected_status": "not_found",
            "difficulty": "name_mismatch",
            "top_candidates": [],
        }

    top = scored[0]
    same_num_cands = [x for x in scored if x["same_street_number"]]
    strong_cands = [x for x in same_num_cands if x["name_jaccard"] >= 0.5 or x["token_subset"]]

    if len(strong_cands) == 1:
        diff = "shared_address" if len(same_num_cands) >= 3 else "easy"
        return {
            "bucket": "AUTO_HIGH",
            "review_needed": "no",
            "expected_official_id": strong_cands[0]["restaurant_id"],
            "expected_status": "ok",
            "difficulty": diff,
            "top_candidates": scored[:5],
        }

    if len(same_num_cands) > 1 or len(scored) > 1:
        diff = "shared_address" if len(same_num_cands) > 1 else "name_mismatch"
        return {
            "bucket": "NEEDS_REVIEW_AMBIGUOUS",
            "review_needed": "yes",
            "expected_official_id": top["restaurant_id"] if top["same_street_number"] else "",
            "expected_status": "ok" if top["same_street_number"] else "not_found",
            "difficulty": diff,
            "top_candidates": scored[:8],
        }

    # One candidate, but the house number differs or the name barely overlaps.
    return {
        "bucket": "NEEDS_REVIEW_MISMATCH",
        "review_needed": "yes",
        "expected_official_id": top["restaurant_id"] if top["same_street_number"] else "",
        "expected_status": "ok" if top["same_street_number"] else "not_found",
        "difficulty": "name_mismatch",
        "top_candidates": scored[:5],
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--places", default=str(ROOT / "data" / "benchmark" / "places.csv"))
    ap.add_argument("--cache", default=str(ROOT / "data" / "benchmark" / "prelabel_raw.json"))
    ap.add_argument("--out-csv", default=str(ROOT / "data" / "benchmark" / "ground_truth_draft.csv"))
    ap.add_argument("--out-review", default=str(ROOT / "data" / "benchmark" / "review_queue.json"))
    ap.add_argument("--delay", type=float, default=0.2, help="每次搜索间隔秒数")
    ap.add_argument("--limit", type=int, default=0, help="仅处理前 N 条未缓存记录（调试用）")
    ap.add_argument("--include-contra-costa", action="store_true",
                    help="允许查询 contra_costa（默认跳过以遵守 robots.txt）")
    args = ap.parse_args()

    places_path = Path(args.places)
    if not places_path.exists():
        sys.exit(f"请先运行 sanitize_places.py 生成 {places_path}")

    places = list(csv.DictReader(places_path.open(encoding="utf-8")))
    cache_path = Path(args.cache)
    cache: dict[str, dict] = json.loads(cache_path.read_text(encoding="utf-8")) if cache_path.exists() else {}

    adapters_cache: dict[str, object] = {}
    fetched = 0

    for p in places:
        cid = p["case_id"]
        county = p["routed_county"]
        if p["supported"] != "true":
            continue
        if county == "contra_costa" and not args.include_contra_costa:
            continue
        if cid in cache:
            continue
        if args.limit and fetched >= args.limit:
            break

        if county not in adapters_cache:
            cls = health_lookup.ADAPTERS.get(county)
            adapters_cache[county] = cls() if cls else None
        adapter = adapters_cache[county]
        if adapter is None:
            continue

        print(f"[{cid}] {county}: {p['name']} ({p['street']}, {p['city']})")
        cache[cid] = run_probes(adapter, p, args.delay)
        fetched += 1
        if fetched % 10 == 0:
            cache_path.parent.mkdir(parents=True, exist_ok=True)
            cache_path.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")

    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")

    draft_rows = []
    review_queue = []
    bucket_counts: collections.Counter[str] = collections.Counter()

    for p in places:
        cid = p["case_id"]
        county = p["routed_county"]
        if p["supported"] != "true":
            bucket = "UNSUPPORTED"
            row = {
                "case_id": cid,
                "name": p["name"],
                "street": p["street"],
                "city": p["city"],
                "primary_type": p["primary_type"],
                "expected_county": "unsupported",
                "expected_official_id": "NONE",
                "expected_status": "unsupported_county",
                "difficulty": "unsupported",
                "bucket": bucket,
                "review_needed": "no",
                "candidate_summary": f"routed={county}",
                "reviewer_notes": "",
            }
            draft_rows.append(row)
            bucket_counts[bucket] += 1
            continue

        if county == "contra_costa" and cid not in cache:
            bucket = "SKIPPED_POLICY"
            row = {
                "case_id": cid,
                "name": p["name"],
                "street": p["street"],
                "city": p["city"],
                "primary_type": p["primary_type"],
                "expected_county": "contra_costa",
                "expected_official_id": "",
                "expected_status": "ok",
                "difficulty": "policy_single_only",
                "bucket": bucket,
                "review_needed": "yes",
                "candidate_summary": "Skipped bulk query per Contra Costa robots.txt; verify manually or with --include-contra-costa",
                "reviewer_notes": "",
            }
            draft_rows.append(row)
            bucket_counts[bucket] += 1
            continue

        if cid not in cache:
            continue

        res = classify(p, cache[cid])
        bucket = res["bucket"]
        bucket_counts[bucket] += 1
        summary = " | ".join(
            f"{c['restaurant_id']}:{c['name']}@{c['address']}(j={c['name_jaccard']},num={int(c['same_street_number'])})"
            for c in res["top_candidates"][:3]
        )
        row = {
            "case_id": cid,
            "name": p["name"],
            "street": p["street"],
            "city": p["city"],
            "primary_type": p["primary_type"],
            "expected_county": county,
            "expected_official_id": res["expected_official_id"],
            "expected_status": res["expected_status"],
            "difficulty": res["difficulty"],
            "bucket": bucket,
            "review_needed": res["review_needed"],
            "candidate_summary": summary,
            "reviewer_notes": "",
        }
        draft_rows.append(row)

        if res["review_needed"] == "yes":
            review_queue.append({
                "case_id": cid,
                "google_place": {
                    "name": p["name"],
                    "address": p["address"],
                    "street": p["street"],
                    "city": p["city"],
                    "primary_type": p["primary_type"],
                },
                "county": county,
                "bucket": bucket,
                "suggested_official_id": res["expected_official_id"],
                "candidates": res["top_candidates"],
            })

    out_csv = Path(args.out_csv)
    if draft_rows:
        with out_csv.open("w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(draft_rows[0].keys()))
            w.writeheader()
            w.writerows(draft_rows)

    out_review = Path(args.out_review)
    out_review.write_text(json.dumps(review_queue, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"\n本次新抓取 {fetched} 家，累计缓存 {len(cache)} 家")
    print("分桶统计:", dict(bucket_counts))
    print(f"草稿真值表 -> {out_csv}")
    print(f"待复核队列 ({len(review_queue)} 条) -> {out_review}")


if __name__ == "__main__":
    main()
