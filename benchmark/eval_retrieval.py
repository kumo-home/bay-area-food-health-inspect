#!/usr/bin/env python3
"""Measure retrieval and entity matching on labeled visits without an LLM.

Run three queries per restaurant using name and address together, address alone and name alone.
Compare the first result of the chosen strategy with a deterministic matcher that pools candidates
and compares house number, suite and normalized names. Low scores count as missing matches.

Metrics:
- Routing Accuracy: Correct city → county routing
- Top-1 Accuracy (expected=ok): The only returned ID matches the official ID
- Recall@K (expected=ok): The official ID appears in the candidate list
- Wrong-Match Rate (expected=ok): Returns a wrong store as answer (most dangerous)
- No-Match Accuracy (expected=not_found): Correctly returns no result when the store isn't in the database
- Unsupported Rejection: Correctly rejects when county is unsupported
- Latency: Average / P50 / P95 time per store

In true labels, multiple expected official IDs can be separated by '|' (e.g., SF store's old and new license numbers).

Usage:
  # Offline replay (seconds, offline)
  python3 benchmark/eval_retrieval.py --offline-cache data/benchmark/prelabel_raw.json --strategy cascade

  # Real-time skill call (health_lookup.py adapters)
  python3 benchmark/eval_retrieval.py --target skill --strategy cascade --run-name skill-live

  # Real-time MCP CLI call (v0.2+ shares core with skill: 6 counties + pure address search)
  python3 benchmark/eval_retrieval.py --target mcp --run-name mcp-v2
"""
from __future__ import annotations

import argparse
import collections
import csv
import difflib
import json
import re
import statistics
import subprocess
import sys
import time
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILL_SCRIPTS = ROOT / "skills" / "restaurant-health-inspection" / "scripts"
sys.path.insert(0, str(SKILL_SCRIPTS))

import health_lookup  # noqa: E402

MCP_DIR = ROOT / "bay-area-food-health-inspect-mcp"
MCP_BIN = MCP_DIR / ".venv" / "bin" / "bay-area-food-health-inspect"
MCP_CACHE = MCP_DIR / ".cache" / "cache.sqlite3"

# Common words that do little to distinguish names.
GENERIC = {
    "THE", "AND", "OF", "IN", "AT", "BY", "INC", "LLC", "CO", "COMPANY", "RESTAURANT", "RESTAURANTE",
    "CAFE", "BAR", "GRILL", "KITCHEN", "HOUSE", "SAN", "JOSE", "SANTA", "CLARA", "CUPERTINO",
    "MILPITAS", "SUNNYVALE", "FREMONT", "FRANCISCO", "VALLEY", "FAIR", "WESTFIELD", "STORE",
}
STORAGE_PAT = re.compile(r"\bSTORAGE\b|\bREMOTE\b|\bEMPLOYEE\b|\bBREAKROOM\b", re.I)


# ---------------------------------------------------------------- normalisation

def fold(s: str) -> str:
    """Strip accents, uppercase and retain only letters, digits and spaces."""
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = s.replace("'", "").replace("’", "")
    s = re.sub(r"[^A-Za-z0-9 ]+", " ", s).upper()
    return " ".join(s.split())


def name_core(s: str) -> str:
    toks = [t for t in fold(s).split() if t not in GENERIC]
    return " ".join(toks) or fold(s)


def street_number(addr: str) -> str:
    m = re.search(r"\b(\d{2,6})\b", addr or "")
    return m.group(1) if m else ""


def unit_number(addr: str) -> str:
    """'2855 STEVENS CREEK BL # 9240' -> '9240'; 'Ste 1096' -> '1096'."""
    a = fold(addr)
    m = re.search(r"\b(?:STE|SUITE|UNIT|APT|NO)\s*([A-Z]?\d+[A-Z]?)\b", a)
    if m:
        return m.group(1)
    parts = a.split()
    if len(parts) >= 3 and re.fullmatch(r"[A-Z]?\d+[A-Z]?", parts[-1]) and parts[-1] != street_number(addr):
        return parts[-1]
    return ""


def fix_street(street: str) -> str:
    """Google may prefix the address with a mall name. Take the first segment starting with a digit."""
    for seg in street.split(","):
        if re.match(r"^\s*\d", seg):
            return seg.strip()
    return street


def similarity(a: str, b: str) -> float:
    ca, cb = name_core(a), name_core(b)
    if not ca or not cb:
        return 0.0
    ratio = difflib.SequenceMatcher(None, ca.replace(" ", ""), cb.replace(" ", "")).ratio()
    ta, tb = set(ca.split()), set(cb.split())
    contain = 1.0 if ta and tb and (ta <= tb or tb <= ta) else 0.0
    joined = 1.0 if ca.replace(" ", "") in cb.replace(" ", "") or cb.replace(" ", "") in ca.replace(" ", "") else 0.0
    return max(ratio, 0.9 * contain, 0.9 * joined)


def match_score(place: dict, cand: dict) -> float:
    street = fix_street(place["street"])
    sim = similarity(place["name"], cand.get("name", ""))
    same_num = street_number(street) and street_number(street) == street_number(cand.get("address", ""))
    pu, cu = unit_number(street), unit_number(cand.get("address", ""))
    score = sim
    if same_num:
        score += 0.25
    if pu and cu and pu == cu:
        score += 0.25
    if STORAGE_PAT.search(cand.get("name", "")):
        score -= 0.3
    return round(score, 3)


def matcher_decide(place: dict, cands: list[dict], threshold: float) -> tuple[str, list[dict]]:
    ranked = sorted(cands, key=lambda c: match_score(place, c), reverse=True)
    if not ranked:
        return "", []
    best = ranked[0]
    return (best.get("restaurant_id", "") if match_score(place, best) >= threshold else ""), ranked


# ---------------------------------------------------------------- search backends

def run_skill_search(adapters_cache: dict, county: str, name, city, address) -> dict:
    if county not in adapters_cache:
        cls = health_lookup.ADAPTERS.get(county)
        adapters_cache[county] = cls() if cls else None
    adapter = adapters_cache[county]
    if adapter is None:
        return {"status": "unsupported_county", "candidates": []}
    try:
        return adapter.search(name, city, address, 15)
    except ValueError as exc:
        return {"status": "invalid_argument", "candidates": [], "message": str(exc)}


def run_mcp_search(name, city, address) -> dict:
    """Run MCP CLI search. Since 0.2 it shares bayarea_health with the skill and supports address-only queries."""
    if not name and not address:
        return {"status": "invalid_argument", "candidates": [], "message": "need a name or an address"}
    cmd = [str(MCP_BIN), "--cache-path", str(MCP_CACHE), "search"]
    if name:
        cmd.append(name)
    cmd += ["--limit", "15"]
    if city:
        cmd += ["--city", city]
    if address:
        cmd += ["--address", address]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    try:
        data = json.loads(proc.stdout)
    except json.JSONDecodeError:
        return {"status": "error", "candidates": [], "message": (proc.stderr or proc.stdout)[:200]}
    # MCP renamed restaurants to candidates in 0.2 to match the skill.
    cands = data.get("candidates") or data.get("restaurants") or []
    return {"status": data.get("status"), "candidates": cands, "message": data.get("message", "")}


PROBES = ("name_addr", "addr_only", "name_only")


def gather(row: dict, target: str, adapters_cache: dict, offline_cache: dict | None) -> tuple[str, dict, dict]:
    routed = health_lookup.route_city(row["city"])
    if routed.get("status") != "ok":
        return routed.get("status", "unknown_city"), {}, routed
    county = routed["county"]
    street = fix_street(row["street"])
    probes = {}
    for kind in PROBES:
        if offline_cache is not None:
            probes[kind] = offline_cache.get(row["case_id"], {}).get(kind, {"status": "missing", "candidates": []})
            continue
        q_name = row["name"] if kind in ("name_addr", "name_only") else None
        q_addr = street if kind in ("name_addr", "addr_only") else None
        if target == "mcp":
            probes[kind] = run_mcp_search(q_name, row["city"], q_addr)
        else:
            probes[kind] = run_skill_search(adapters_cache, county, q_name, row["city"], q_addr)
    return "ok", probes, routed


def raw_candidates(probes: dict, strategy: str) -> list[dict]:
    if strategy == "name_city":
        return probes.get("name_only", {}).get("candidates") or []
    if strategy == "address_only":
        return probes.get("addr_only", {}).get("candidates") or []
    for kind in PROBES:  # cascade
        c = probes.get(kind, {}).get("candidates") or []
        if c:
            return c
    return []


def union_candidates(probes: dict) -> list[dict]:
    seen, out = set(), []
    for kind in PROBES:
        for c in probes.get(kind, {}).get("candidates") or []:
            rid = c.get("restaurant_id")
            if rid and rid not in seen:
                seen.add(rid)
                out.append(c)
    return out


# ---------------------------------------------------------------- scoring

def pct(num: int, den: int) -> str:
    return f"{(num / den * 100):.1f}% ({num}/{den})" if den else "N/A"


def outcome_for(exp_status: str, exp_ids: set[str], answer: str, cands: list[str], status: str) -> str:
    if exp_status == "unsupported_county":
        return "unsup_ok" if status in ("unsupported_county", "unknown_city") else "unsup_fail"
    if exp_status == "ok":
        if answer in exp_ids:
            return "top1_hit"
        in_cands = any(c in exp_ids for c in cands)
        if answer:
            return "wrong_match_but_in_candidates" if in_cands else "wrong_match"
        return "abstained_but_in_candidates" if in_cands else "miss"
    return "true_negative" if not answer else "false_positive"


def summarize(rows: list[dict], key: str) -> dict:
    c = collections.Counter()
    for r in rows:
        o = r[key]
        st = r["expected_status"]
        c["total"] += 1
        if st == "ok":
            c["pos"] += 1
            c["top1"] += o == "top1_hit"
            c["recall"] += o in ("top1_hit", "wrong_match_but_in_candidates", "abstained_but_in_candidates")
            c["wrong"] += o.startswith("wrong_match")
        elif st == "not_found":
            c["neg"] += 1
            c["neg_ok"] += o == "true_negative"
        else:
            c["unsup"] += 1
            c["unsup_ok"] += o == "unsup_ok"
    return c


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--gt", default=str(ROOT / "data" / "benchmark" / "ground_truth.csv"))
    ap.add_argument("--target", choices=["skill", "mcp"], default="skill")
    ap.add_argument("--strategy", choices=["name_city", "address_only", "cascade"], default="cascade",
                    help="原始检索口径用哪种策略取第一个候选")
    ap.add_argument("--threshold", type=float, default=0.9, help="参考匹配器判定为同一家店的最低分")
    ap.add_argument("--offline-cache", help="使用 prelabel_raw.json 离线回放（不联网）")
    ap.add_argument("--county", help="仅评测指定县（如 santa_clara）")
    ap.add_argument("--allow-draft", action="store_true", help="允许包含 review_needed=yes 的行")
    ap.add_argument("--include-contra-costa", action="store_true")
    ap.add_argument("--run-name", default="")
    args = ap.parse_args()

    gt_path = Path(args.gt)
    if not gt_path.exists():
        sys.exit(f"找不到真值表: {gt_path}（请先完成 prelabel.py + apply_reviews.py）")

    rows = list(csv.DictReader(gt_path.open(encoding="utf-8")))
    if not args.allow_draft:
        rows = [r for r in rows if r.get("review_needed") != "yes"]
    if args.county:
        rows = [r for r in rows if r.get("expected_county") == args.county]
    if not args.include_contra_costa:
        rows = [r for r in rows if r.get("expected_county") != "contra_costa"]
    if not rows:
        sys.exit("没有可评测的行（检查 --allow-draft 或 ground_truth.csv 状态）")

    offline_cache = json.loads(Path(args.offline_cache).read_text(encoding="utf-8")) if args.offline_cache else None
    if args.target == "mcp" and offline_cache is None and not MCP_BIN.exists():
        sys.exit(f"找不到 MCP CLI: {MCP_BIN}（先在 bay-area-food-health-inspect-mcp/ 里运行 uv sync）")
    adapters_cache: dict = {}

    details, latencies = [], []
    for r in rows:
        t0 = time.perf_counter()
        status, probes, routed = gather(r, args.target, adapters_cache, offline_cache)
        sec = time.perf_counter() - t0
        latencies.append(sec)

        exp_ids = {x for x in r["expected_official_id"].split("|") if x and x != "NONE"}
        exp_status = r["expected_status"]
        raw = raw_candidates(probes, args.strategy)
        raw_ids = [c.get("restaurant_id", "") for c in raw]
        raw_answer = raw_ids[0] if raw_ids else ""
        union = union_candidates(probes)
        union_ids = [c.get("restaurant_id", "") for c in union]
        m_answer, ranked = matcher_decide(r, union, args.threshold)

        details.append({
            "case_id": r["case_id"],
            "name": r["name"],
            "city": r["city"],
            "expected_county": r["expected_county"],
            "expected_official_id": r["expected_official_id"],
            "expected_status": exp_status,
            "difficulty": r.get("difficulty", ""),
            "routed_status": status,
            "routed_county": routed.get("county", ""),
            "raw_top1": raw_answer,
            "raw_candidate_count": len(raw_ids),
            "raw_outcome": outcome_for(exp_status, exp_ids, raw_answer, raw_ids, status),
            "matcher_answer": m_answer,
            "matcher_top3": [(c.get("restaurant_id"), c.get("name"), match_score(r, c)) for c in ranked[:3]],
            "union_candidate_count": len(union_ids),
            "matcher_outcome": outcome_for(exp_status, exp_ids, m_answer, union_ids, status),
            "latency_ms": round(sec * 1000, 1),
        })

    route_ok = sum(
        1 for d in details
        if (d["expected_county"] == "unsupported" and d["routed_status"] != "ok") or d["routed_county"] == d["expected_county"]
    )
    raw_s, m_s = summarize(details, "raw_outcome"), summarize(details, "matcher_outcome")

    mode = "offline" if offline_cache else "live"
    run_name = args.run_name or f"{args.target}_{args.strategy}_{mode}"
    res_dir = ROOT / "data" / "benchmark" / "results"
    res_dir.mkdir(parents=True, exist_ok=True)

    lat = sorted(latencies)
    p50 = statistics.median(lat) * 1000
    p95 = lat[min(len(lat) - 1, int(len(lat) * 0.95))] * 1000
    avg_ms = statistics.mean(lat) * 1000

    md = [
        f"# Retrieval Benchmark: `{run_name}`",
        "",
        f"- Target: `{args.target}` | Raw strategy: `{args.strategy}` | Matcher threshold: `{args.threshold}` | Mode: `{mode}`",
        f"- Cases: **{len(details)}**（ok {raw_s['pos']} / not_found {raw_s['neg']} / unsupported {raw_s['unsup']}）",
        "",
        "## Core Metrics",
        "",
        "| Metric | Raw search (first candidate) | Search + reference matcher |",
        "|---|---|---|",
        f"| Routing Accuracy | {pct(route_ok, len(details))} | same |",
        f"| Top-1 Accuracy (expected=ok) | {pct(raw_s['top1'], raw_s['pos'])} | {pct(m_s['top1'], m_s['pos'])} |",
        f"| Recall (expected=ok) | {pct(raw_s['recall'], raw_s['pos'])} | {pct(m_s['recall'], m_s['pos'])} (union of 3 probes) |",
        f"| Wrong-Match Rate (expected=ok) | {pct(raw_s['wrong'], raw_s['pos'])} | {pct(m_s['wrong'], m_s['pos'])} |",
        f"| No-Match Accuracy (expected=not_found) | {pct(raw_s['neg_ok'], raw_s['neg'])} | {pct(m_s['neg_ok'], m_s['neg'])} |",
        f"| Unsupported Rejection | {pct(raw_s['unsup_ok'], raw_s['unsup'])} | {pct(m_s['unsup_ok'], m_s['unsup'])} |",
        f"| Latency per place, 3 probes (avg / p50 / p95) | {avg_ms:.0f}ms / {p50:.0f}ms / {p95:.0f}ms | — |",
        "",
        "## Top-1 Accuracy by Difficulty (expected=ok)",
        "",
        "| Difficulty | Cases | Raw | Matcher |",
        "|---|---|---|---|",
    ]
    for diff in sorted({d["difficulty"] for d in details}):
        sub = [d for d in details if d["difficulty"] == diff]
        rs, ms = summarize(sub, "raw_outcome"), summarize(sub, "matcher_outcome")
        md.append(f"| `{diff}` | {len(sub)} | {pct(rs['top1'], rs['pos'])} | {pct(ms['top1'], ms['pos'])} |")

    md += ["", "## Top-1 Accuracy by County (expected=ok)", "", "| County | Cases | Raw | Matcher |", "|---|---|---|---|"]
    for co in sorted({d["expected_county"] for d in details}):
        sub = [d for d in details if d["expected_county"] == co]
        rs, ms = summarize(sub, "raw_outcome"), summarize(sub, "matcher_outcome")
        md.append(f"| `{co}` | {len(sub)} | {pct(rs['top1'], rs['pos'])} | {pct(ms['top1'], ms['pos'])} |")

    fails = [d for d in details if d["matcher_outcome"] not in ("top1_hit", "unsup_ok", "true_negative")]
    md += ["", f"## Matcher Error Cases ({len(fails)})", "",
           "| Case | Name | Expected | Matcher answer | Outcome | Best candidate (score) |", "|---|---|---|---|---|---|"]
    for f in fails:
        best = f["matcher_top3"][0] if f["matcher_top3"] else ("", "", "")
        md.append(f"| {f['case_id']} | {f['name']} | `{f['expected_official_id']}` | `{f['matcher_answer'] or '—'}` | "
                  f"`{f['matcher_outcome']}` | {best[1]} ({best[2]}) |")

    raw_fails = collections.Counter(d["raw_outcome"] for d in details)
    md += ["", "## Raw Outcome Distribution", "", "| Outcome | Count |", "|---|---|"]
    md += [f"| `{k}` | {v} |" for k, v in raw_fails.most_common()]

    md_path = res_dir / f"retrieval_{run_name}.md"
    json_path = res_dir / f"retrieval_{run_name}.json"
    md_path.write_text("\n".join(md) + "\n", encoding="utf-8")
    json_path.write_text(json.dumps({"run_name": run_name, "raw": dict(raw_s), "matcher": dict(m_s),
                                     "details": details}, ensure_ascii=False, indent=2), encoding="utf-8")
    print("\n".join(md[:16]))
    print(f"\n完整报告已写入:\n  {md_path}\n  {json_path}")


if __name__ == "__main__":
    main()
