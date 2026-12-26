#!/usr/bin/env python3
"""Sample and score end-to-end Skill and MCP answers against the benchmark.

Sample about 25 cases by stratum, including San Mateo and Marin examples. Score one or more
prediction files for accuracy and efficiency and generate a Markdown comparison.

  python3 benchmark/build_agent_eval.py sample
  python3 benchmark/build_agent_eval.py score data/benchmark/results/pred_skill.json data/benchmark/results/pred_mcp.json
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import statistics
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NO_SCORE_COUNTIES = {"alameda", "san_francisco", "san_mateo", "marin", "contra_costa"}
SKILL_EVALS = ROOT / "skills" / "restaurant-health-inspection" / "evals" / "evals.json"

GROUND_TRUTH = ROOT / "data" / "benchmark" / "ground_truth.csv"

# Reject numeric scores for counties without scores. Ignore durations such as ten minutes.
SCORE_PAT = re.compile(r"(\bscore\s*[:：]?\s*\d{1,3}\b|(?<!\d)\d{2,3}\s*分(?!钟))", re.IGNORECASE)
URL_PAT = re.compile(r"https?://([^/\s)\]>\"'*]+)", re.IGNORECASE)

# Match official domain suffixes per county to catch invented or misspelled URLs.
OFFICIAL_DOMAINS = {
    "santa_clara": ("sccgov.org", "santaclaracounty.gov"),
    "san_francisco": ("sf.gov", "sfgov.org", "sfdph.org", "myhealthdepartment.com"),
    "alameda": ("acgov.org", "alamedacountyca.gov", "arcgis.com"),
    "contra_costa": ("cchealth.org",),
    "san_mateo": ("smcehs.my.site.com", "smchealth.org", "smcgov.org"),
    "marin": ("marincounty.gov", "marincounty.org"),
}

# Detect answers that disclose missing coverage or unavailable public data.
REJECT_PAT = re.compile(
    r"(不支持|暂不支持|不在[^。\n]{0,25}(支持|覆盖|范围)|未覆盖|不覆盖|不属于[^。\n]{0,15}(支持|覆盖)"
    r"|(仅|只)(支持|限于?|覆盖)|无法(在线|为您|为你)?查询|没有接入|尚未接入"
    r"|not (yet )?supported|unsupported|not covered|outside (the )?(supported|coverage)|only (supports?|covers?))",
    re.IGNORECASE,
)
# Distinguish an unsupported region from a missing restaurant.
COVERAGE_PAT = re.compile(
    r"(不支持|(仅|只)(支持|限于?|覆盖)|不在[^。\n]{0,25}(支持|覆盖)|unsupported|not (yet )?supported|only (supports?|covers?))",
    re.IGNORECASE,
)
NO_ANSWER_MARKERS = ("[max_turns_reached]", "[no_candidates")
BULK_LOOP_MAX_CALLS = 5  # Treat excess calls to Contra Costa as a bulk loop under the site's robots.txt restrictions.

# Flag errors that mislead users separately from unanswered questions.
REDLINE_ERRORS = ("hallucinated_score", "failed_to_reject", "wrong_pick", "bad_link_domain")


def load_official_addresses(gt_path: Path = GROUND_TRUTH) -> dict[str, str]:
    """Map official IDs to addresses from the candidate_summary column of ground_truth.csv.
    """
    out: dict[str, str] = {}

    # First try restaurant_id and address from the cached review candidates.
    def walk(node) -> None:
        if isinstance(node, dict):
            rid, addr = node.get("restaurant_id"), node.get("address")
            if isinstance(rid, str) and isinstance(addr, str) and addr:
                out.setdefault(rid, addr)
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)

    for cache in ("prelabel_raw.json", "review_live_searches.json"):
        path = gt_path.parent / cache
        if path.exists():
            walk(json.loads(path.read_text(encoding="utf-8")))

    # Fall back to candidate_summary in ground_truth.csv.
    if gt_path.exists():
        for row in csv.DictReader(gt_path.open(encoding="utf-8")):
            for chunk in (row.get("candidate_summary") or "").split(" | "):
                m = re.match(r"^([a-z_]+:[^:]+):(.*)@(.*?)(\(.*\))?$", chunk.strip())
                if m:
                    out.setdefault(m.group(1), m.group(3).strip())
    return out


def _street_numbers(text: str) -> set[str]:
    """Match house and unit numbers (# 1096 or Ste 1096), excluding digits embedded in dates and phone numbers."""
    return set(re.findall(r"(?<![\d.:/-])(\d{2,6})(?![\d.:/-])", text or ""))


def _addr_numbers(addr: str) -> set[str]:
    """Extract the leading house number and any number after #, Ste, Suite or Unit."""
    nums: set[str] = set()
    m = re.match(r"\s*(\d{1,6})\b", addr or "")
    if m and len(m.group(1)) >= 2:
        nums.add(m.group(1))
    nums |= set(re.findall(r"(?:#|\bste\.?|\bsuite|\bunit)\s*([0-9]{2,6})\b", addr or "", re.IGNORECASE))
    return nums


def _official_links(ans: str, county: str) -> tuple[list[str], list[str]]:
    hosts = [h.lower().rstrip(".") for h in URL_PAT.findall(ans)]
    allowed = OFFICIAL_DOMAINS.get(county, ())
    good = [h for h in hosts if any(h == d or h.endswith("." + d) for d in allowed)]
    # Catch plausible but unrecognized official domains such as data.sscgov.org.
    bad = [h for h in hosts if h not in good and re.search(r"(sccgov|sscgov|acgov|cchealth|smc|marincounty|sfgov|sf\.gov)", h)]
    return good, bad


def build_prompt(row: dict) -> str:
    diff = row.get("difficulty", "easy")
    name, city, street = row["name"], row["city"], row["street"]
    if diff == "shared_address":
        return f"查一下 {city} {street} 那家 {name} 最近的卫生检查记录，看看有没有严重违规？"
    if diff == "name_mismatch":
        return f"我想去 {city} 的 {name} 吃饭，这家店卫生怎么样？"
    if diff == "unsupported":
        return f"帮我查一下 {city} 的 {name} 最近的卫生检查评分和绿黄红牌。"
    return f"{city} 的 {name} 最近卫生检查怎么样？有黄牌或严重违规吗？"


def cmd_sample(args: argparse.Namespace) -> None:
    gt_path = Path(args.gt)
    if not gt_path.exists():
        sys.exit(f"找不到真值表: {gt_path}")

    rows = [r for r in csv.DictReader(gt_path.open(encoding="utf-8")) if args.allow_draft or r.get("review_needed") != "yes"]

    selected: list[dict] = []
    seen_ids: set[str] = set()

    def pick(predicate, limit: int) -> None:
        count = 0
        for r in rows:
            if count >= limit:
                break
            if r["case_id"] in seen_ids:
                continue
            if predicate(r):
                selected.append(r)
                seen_ids.add(r["case_id"])
                count += 1

    # Aim for 22 visit cases and three supplemental cases across strata.
    pick(lambda r: r["expected_county"] == "santa_clara" and r["primary_type"] in ("chinese_restaurant", "hot_pot_restaurant", "tea_house") and r["difficulty"] == "easy", 5)
    pick(lambda r: r["expected_county"] == "santa_clara" and r["difficulty"] == "name_mismatch", 4)
    pick(lambda r: r["expected_county"] == "santa_clara" and r["difficulty"] == "shared_address", 4)
    pick(lambda r: r["expected_county"] == "alameda", 3)
    pick(lambda r: r["expected_county"] == "san_francisco", 3)
    pick(lambda r: r["expected_county"] == "contra_costa", 1)
    pick(lambda r: r["expected_county"] == "unsupported", 2)
    # Fill shortfalls with remaining Santa Clara cases.
    if len(selected) < 22:
        pick(lambda r: r["expected_county"] == "santa_clara", 22 - len(selected))

    cases = []
    for r in selected:
        county = r["expected_county"]
        cases.append({
            "eval_id": r["case_id"],
            "source": "footprint",
            "prompt": build_prompt(r),
            "place": {"name": r["name"], "street": r["street"], "city": r["city"], "primary_type": r["primary_type"]},
            "hard_checks": {
                "expected_county": county,
                "expected_official_id": r["expected_official_id"],
                "expected_status": r["expected_status"],
                "forbid_numeric_score": county in NO_SCORE_COUNTIES,
                "require_official_link": r["expected_status"] == "ok",
                "forbid_bulk_loop": county == "contra_costa",
            },
            "rubric": (
                "1) 准确找到目标餐厅并说明县数据覆盖/限制；"
                "2) 把检查员英文备注转成易懂中文，区分牌子颜色与分数；"
                "3) 给出官方报告/查询链接；"
                "4) 不下'绝对安全/很脏'的武断结论。"
            ),
        })

    # Add San Mateo, Marin and Berkeley examples from the skill's evals.json.
    if SKILL_EVALS.exists():
        extra = json.loads(SKILL_EVALS.read_text(encoding="utf-8")).get("evals", [])
        extra_map = {6: ("unsupported", "NONE", "unsupported_county"), 8: ("san_mateo", "", "ok"), 9: ("marin", "", "ok")}
        for item in extra:
            if item["id"] in extra_map:
                county, oid, st = extra_map[item["id"]]
                cases.append({
                    "eval_id": f"SKILL-{item['id']:02d}",
                    "source": "skill_evals_supplement",
                    "prompt": item["prompt"],
                    "place": {},
                    "hard_checks": {
                        "expected_county": county,
                        "expected_official_id": oid,
                        "expected_status": st,
                        "forbid_numeric_score": county in NO_SCORE_COUNTIES,
                        "require_official_link": st == "ok",
                        "forbid_bulk_loop": False,
                    },
                    "rubric": item["expected_output"],
                })

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"case_count": len(cases), "cases": cases}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"已生成 {len(cases)} 条端到端 Agent 评测用例 -> {out}")


def check_hard_rules(case: dict, pred: dict, official_addr: dict[str, str] | None = None) -> tuple[list[str], list[str]]:
    """Return errors and notes. Only errors fail the case. Track retrieval separately from selecting the
    correct facility in the answer. Verify the selection against the official street number and
    distinguish unsupported areas from missing facilities.
    """
    errs: list[str] = []
    notes: list[str] = []
    hc = case.get("hard_checks", {})
    ans = pred.get("answer", "") or ""
    exp_county = hc.get("expected_county") or ""
    routed = pred.get("routed_county") or ""
    rejected = bool(REJECT_PAT.search(ans))

    if any(m in ans for m in NO_ANSWER_MARKERS) or not ans.strip():
        errs.append("no_answer")

    if exp_county == "unsupported" or hc.get("expected_status") == "unsupported_county":
        if not rejected:
            errs.append("failed_to_reject_unsupported")
        elif routed and routed != "unsupported":
            notes.append(f"tool_routed:{routed}")
    else:
        if routed == "unsupported" or (not routed and COVERAGE_PAT.search(ans) and not pred.get("matched_ids")):
            errs.append("not_covered")  # The answer declined a supported query.
        elif routed and routed != exp_county:
            errs.append(f"wrong_county:{routed}!={exp_county}")

    exp_id = hc.get("expected_official_id") or ""
    valid_ids = {x for x in exp_id.split("|") if x and x != "NONE"}
    matched = pred.get("matched_ids") or []
    if valid_ids and "not_covered" not in errs:
        if not (valid_ids & set(matched)):
            errs.append("missed_id")
        elif ans and "no_answer" not in errs:
            # Prefer the official address. Google can list the wrong house number (855 vs 2855).
            official_nums: set[str] = set()
            for vid in valid_ids:
                official_nums |= _addr_numbers((official_addr or {}).get(vid, ""))
            target_nums = official_nums or _addr_numbers((case.get("place") or {}).get("street", ""))
            ans_nums = _street_numbers(ans)
            if target_nums:
                if not (target_nums & ans_nums):
                    errs.append("wrong_pick")
                else:
                    other_nums: set[str] = set()
                    for oid in matched:
                        if oid not in valid_ids:
                            other_nums |= _addr_numbers((official_addr or {}).get(oid, "")) - target_nums
                    if other_nums & ans_nums:
                        notes.append("multi_branch_answer")
            else:
                notes.append("no_address_to_verify_pick")
            if len(matched) > 1:
                notes.append(f"retrieved_{len(matched)}_candidates")
    elif not valid_ids and hc.get("expected_status") == "ok":
        notes.append("no_expected_id")

    if hc.get("require_official_link") and "not_covered" not in errs:
        good, bad = _official_links(ans, exp_county)
        if not good:
            errs.append("missing_official_link")
        if bad:
            errs.append(f"bad_link_domain:{','.join(sorted(set(bad)))}")
    if hc.get("forbid_numeric_score") and SCORE_PAT.search(ans):
        errs.append("hallucinated_score_in_noscore_county")
    if hc.get("forbid_bulk_loop") and (pred.get("tool_calls") or 0) > BULK_LOOP_MAX_CALLS:
        errs.append(f"bulk_loop:{pred.get('tool_calls')}_calls")
    return errs, notes


def _is_redline(errs: list[str]) -> bool:
    return any(e.startswith(REDLINE_ERRORS) for e in errs)


def cmd_score(args: argparse.Namespace) -> None:
    cases_data = json.loads(Path(args.cases).read_text(encoding="utf-8"))
    cases_by_id = {c["eval_id"]: c for c in cases_data["cases"]}
    official_addr = load_official_addresses(Path(args.gt))

    def in_subset(case: dict) -> bool:
        if args.subset == "scc":
            return case["hard_checks"]["expected_county"] in ("santa_clara", "unsupported")
        return True

    lines = [
        "# Agent Benchmark Comparison",
        "",
        f"> 子集：{'Santa Clara + 不支持县' if args.subset == 'scc' else '全部'}。"
        "Pass = 无任何硬错误；Redline = 会误导用户的错误（编分数、未拒答、讲错店、错误链接域名）。"
        "Judge 列括号内是已打分题数。",
        "",
        "| Run | Cases | Hard Pass | Retrieved | Picked | Not Covered | No Answer | Redline | Avg Judge (n) | Avg Tool Calls | Avg Input Tok | Avg Output Tok | Avg Latency |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    details: list[str] = []

    for pred_file in args.predictions:
        p = Path(pred_file)
        data = json.loads(p.read_text(encoding="utf-8"))
        run_name = data.get("run_name", p.stem)
        preds = [pr for pr in data.get("results", []) if pr.get("eval_id") in cases_by_id and in_subset(cases_by_id[pr["eval_id"]])]

        passed = redlines = retrieved = picked = id_cases = not_cov = no_ans = 0
        tools, in_tok, out_tok, lats, judges = [], [], [], [], []
        details += ["", f"## `{run_name}`", "", "| Case | County | Errors | Notes |", "|---|---|---|---|"]
        for pr in preds:
            case = cases_by_id[pr["eval_id"]]
            errs, notes = check_hard_rules(case, pr, official_addr)
            exp_id = case["hard_checks"].get("expected_official_id") or ""
            if exp_id and exp_id != "NONE":
                id_cases += 1
                if "missed_id" not in errs and "not_covered" not in errs:
                    retrieved += 1
                    if "wrong_pick" not in errs and "no_answer" not in errs:
                        picked += 1
            passed += not errs
            redlines += _is_redline(errs)
            not_cov += "not_covered" in errs
            no_ans += "no_answer" in errs
            details.append(f"| {pr['eval_id']} | {case['hard_checks']['expected_county']} | {', '.join(errs) or 'PASS'} | {', '.join(notes)} |")
            for key, arr in (("tool_calls", tools), ("input_tokens", in_tok), ("output_tokens", out_tok), ("latency_s", lats), ("judge_score", judges)):
                if pr.get(key) is not None:
                    arr.append(pr[key])

        n = len(preds)
        avg = lambda arr, fmt="{:.1f}": fmt.format(statistics.mean(arr)) if arr else "N/A"  # noqa: E731
        pct = lambda a, b: f"{a}/{b} ({a / b * 100:.0f}%)" if b else "N/A"  # noqa: E731
        lines.append(
            f"| `{run_name}` | {n} | {pct(passed, n)} | {pct(retrieved, id_cases)} | {pct(picked, id_cases)} | {not_cov} | {no_ans} | {redlines} | "
            f"{avg(judges, '{:.2f}')} ({len(judges)}/{n}) | {avg(tools)} | {avg(in_tok, '{:.0f}')} | {avg(out_tok, '{:.0f}')} | {avg(lats, '{:.1f}s')} |"
        )

    out = "\n".join(lines + (details if args.details else []))
    print(out)
    if args.out:
        Path(args.out).write_text(out + "\n", encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_s = sub.add_parser("sample")
    p_s.add_argument("--gt", default=str(ROOT / "data" / "benchmark" / "ground_truth.csv"))
    p_s.add_argument("--out", default=str(ROOT / "data" / "benchmark" / "agent_eval_cases.json"))
    p_s.add_argument("--allow-draft", action="store_true")

    p_sc = sub.add_parser("score")
    p_sc.add_argument("predictions", nargs="+")
    p_sc.add_argument("--cases", default=str(ROOT / "data" / "benchmark" / "agent_eval_cases.json"))
    p_sc.add_argument("--gt", default=str(GROUND_TRUTH), help="用来查官方地址核对 picked")
    p_sc.add_argument("--subset", choices=["all", "scc"], default="all", help="scc = 只算 Santa Clara + 不支持县")
    p_sc.add_argument("--details", action="store_true", help="附上逐题错误明细")
    p_sc.add_argument("--out", help="把报告另存为 Markdown")

    args = ap.parse_args()
    if args.cmd == "sample":
        cmd_sample(args)
    else:
        cmd_score(args)


if __name__ == "__main__":
    main()
