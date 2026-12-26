#!/usr/bin/env python3
"""Compare Skill and MCP CLI tool calls using Gemini API, measuring tokens per round, rounds per call, and latency.

Call two CLI commands via custom tool descriptions, without simulating real MCP stdio or Claude client interactions.
Read GEMINI_API_KEY from environment variables or .env; append results to the same output file by eval_id.

Usage:
  # Check config and dry-run output (no API calls)
  python3 benchmark/run_gemini_eval.py --mode skill --limit 3 --tag smoke --dry-run
  python3 benchmark/run_gemini_eval.py --mode mcp --limit 3 --tag smoke --dry-run

  # Full run + optional judging (calls Gemini, may incur costs)
  python3 benchmark/run_gemini_eval.py --mode skill --tag v2 --judge
  python3 benchmark/run_gemini_eval.py --mode mcp --tag v2 --judge

  # Offline re-score
  python3 benchmark/build_agent_eval.py score data/benchmark/results/pred_skill_gemini-3.5-flash-lite_v2.json data/benchmark/results/pred_mcp_gemini-3.5-flash-lite_v2.json
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILL_DIR = ROOT / "skills" / "restaurant-health-inspection"
SKILL_SCRIPT = SKILL_DIR / "scripts" / "health_lookup.py"
MCP_DIR = ROOT / "bay-area-food-health-inspect-mcp"
MCP_BIN = MCP_DIR / ".venv" / "bin" / "bay-area-food-health-inspect"
MCP_CACHE = MCP_DIR / ".cache" / "cache.sqlite3"
JUDGE_PROMPT_PATH = ROOT / "benchmark" / "prompts" / "judge_agent.md"

MAX_TOOL_OUTPUT_CHARS = 36000


def load_dotenv(path: Path = ROOT / ".env") -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip("\"'"))


class DailyQuotaError(RuntimeError):
    """The model's requests-per-day quota is used up; retrying today cannot help."""


def gemini_request(model: str, api_key: str, payload: dict, retries: int = 4, timeout: int = 90) -> dict:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    body = json.dumps(payload).encode("utf-8")
    for attempt in range(retries):
        req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"}, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except (urllib.error.HTTPError, TimeoutError, OSError) as exc:
            code = getattr(exc, "code", 0)
            err_text = exc.read().decode("utf-8", errors="replace") if isinstance(exc, urllib.error.HTTPError) else str(exc)
            if code == 429 and "PerDay" in err_text:
                quota = re.search(r'"quotaValue":\s*"(\d+)"', err_text)
                raise DailyQuotaError(
                    f"{model} 当日额度已用完（每天 {quota.group(1) if quota else '?'} 次请求），"
                    "太平洋时间零点重置后用同一命令续跑，或为该 key 开通计费。"
                ) from exc
            if (code in (429, 500, 503) or not code) and attempt < retries - 1:
                wait = [5, 15, 30, 60][min(attempt, 3)] if code == 429 else 2 ** (attempt + 1)
                print(f"    [HTTP {code or 'timeout'}] {wait}s 后重试...", flush=True)
                time.sleep(wait)
                continue
            raise RuntimeError(f"Gemini API error ({code or 'net'}): {err_text[:400]}") from exc
    raise RuntimeError("Gemini API retries exhausted")


# ---------------------------------------------------------------- Tool Declarations

SKILL_TOOLS = [
    {
        "functionDeclarations": [
            {
                "name": "read_skill_file",
                "description": "Read a reference markdown file inside the restaurant-health-inspection skill folder (e.g. 'references/counties/santa-clara.md', 'references/answer-style.md', 'references/interpreting.md').",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "relative_path": {"type": "STRING", "description": "Path relative to skills/restaurant-health-inspection/"}
                    },
                    "required": ["relative_path"],
                },
            },
            {
                "name": "run_health_lookup",
                "description": "Run scripts/health_lookup.py with CLI arguments and return its JSON output. Example args: ['route', '--city', 'San Jose'] or ['lookup', '--county', 'santa_clara', '--name', 'Wei Fish', '--city', 'Cupertino'].",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "args": {
                            "type": "ARRAY",
                            "items": {"type": "STRING"},
                            "description": "CLI arguments passed after health_lookup.py",
                        }
                    },
                    "required": ["args"],
                },
            },
        ]
    }
]

COUNTY_DESC = ("County key (santa_clara, alameda, san_francisco, san_mateo, marin, contra_costa, all). "
               "Usually leave empty and give city.")
MCP_TOOLS = [
    {
        "functionDeclarations": [
            {
                "name": "lookup_restaurant",
                "description": "Find a restaurant and return recent inspection history for matching branches "
                "(one-call default). Routes the city to its county (6 Bay Area counties); without city and "
                "county searches every county by name. Returns placards, scores (Santa Clara only), "
                "violations and official source_links.",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "name": {"type": "STRING", "description": "Registered (English) name or name words"},
                        "city": {"type": "STRING", "description": "City, e.g. San Jose"},
                        "address": {"type": "STRING", "description": "Street address; can replace the name"},
                        "county": {"type": "STRING", "description": COUNTY_DESC},
                        "max_facilities": {"type": "INTEGER", "description": "1-20, default 5"},
                        "history_limit": {"type": "INTEGER", "description": "1-20, default 5"},
                    },
                },
            },
            {
                "name": "search_restaurants",
                "description": "Find candidate facilities (no history). Name and/or street address; city routes "
                "to the county. Returns candidates with restaurant_id and address.",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "query": {"type": "STRING", "description": "Restaurant English name keywords"},
                        "city": {"type": "STRING", "description": "Optional city name"},
                        "address": {"type": "STRING", "description": "Optional street address"},
                        "jurisdiction": {"type": "STRING", "description": COUNTY_DESC},
                        "limit": {"type": "INTEGER", "description": "Max candidates (1-50, default 10)"},
                    },
                },
            },
            {
                "name": "get_restaurant_health",
                "description": "Fetch dated inspection history, placard results, scores, violations, and official "
                "source_links for a restaurant_id from search/lookup (e.g. 'scc:PR0300096', 'sf:69680').",
                "parameters": {
                    "type": "OBJECT",
                    "properties": {
                        "restaurant_id": {"type": "STRING", "description": "Namespaced official id"},
                        "history_limit": {"type": "INTEGER", "description": "Number of inspections (1-20, default 5)"},
                    },
                    "required": ["restaurant_id"],
                },
            },
            {
                "name": "get_data_coverage",
                "description": "Supported counties, each county's feed date and date range.",
                "parameters": {"type": "OBJECT", "properties": {
                    "jurisdiction": {"type": "STRING", "description": "One county key, or empty for all"}}},
            },
        ]
    }
]


def mcp_instructions() -> str:
    """The server's own `instructions` text (what real MCP clients show the model)."""
    src = (MCP_DIR / "src" / "bay_area_food_health_inspect_mcp" / "server.py").read_text(encoding="utf-8")
    m = re.search(r"instructions=\((.*?)\),\n", src, re.S)
    return "".join(re.findall(r'"((?:[^"\\]|\\.)*)"', m.group(1))) if m else ""


# ---------------------------------------------------------------- Tool Execution

def exec_skill_tool(name: str, args: dict, tracker: dict) -> dict:
    if name == "read_skill_file":
        rel = (args.get("relative_path") or "").lstrip("/")
        target = (SKILL_DIR / rel).resolve()
        if not str(target).startswith(str(SKILL_DIR.resolve())) or not target.is_file():
            return {"error": f"File not found or outside skill dir: {rel}"}
        tracker["skill_ref_reads"] += 1
        text = target.read_text(encoding="utf-8")
        return {"path": rel, "content": text[:MAX_TOOL_OUTPUT_CHARS]}

    if name == "run_health_lookup":
        cli_args = [str(a) for a in (args.get("args") or [])]
        proc = subprocess.run(
            ["python3", str(SKILL_SCRIPT), *cli_args],
            cwd=str(SKILL_DIR),
            capture_output=True,
            text=True,
            timeout=45,
            check=False,
        )
        raw = proc.stdout.strip() or proc.stderr.strip()
        try:
            data = json.loads(raw)
        except json.JSONDecodeError:
            return {"raw": raw[:MAX_TOOL_OUTPUT_CHARS], "returncode": proc.returncode}
        # Track routed county & matched restaurant IDs
        if data.get("county"):
            tracker["routed_county"] = data["county"]
        elif data.get("status") in ("unsupported_county", "unknown_city"):
            tracker["routed_county"] = "unsupported"
        for fac in data.get("facilities") or []:
            rid = (fac.get("restaurant") or {}).get("restaurant_id")
            if rid and rid not in tracker["matched_ids"]:
                tracker["matched_ids"].append(rid)
        if isinstance(data.get("restaurant"), dict) and data["restaurant"].get("restaurant_id"):
            rid = data["restaurant"]["restaurant_id"]
            if rid not in tracker["matched_ids"]:
                tracker["matched_ids"].append(rid)
        if len(raw) > MAX_TOOL_OUTPUT_CHARS:
            return {"truncated": True, "raw": raw[:MAX_TOOL_OUTPUT_CHARS]}
        return data

    return {"error": f"Unknown tool: {name}"}


def exec_mcp_tool(name: str, args: dict, tracker: dict) -> dict:
    base = [str(MCP_BIN), "--cache-path", str(MCP_CACHE)]

    def opt(flag: str, key: str) -> list[str]:
        return [flag, str(args[key])] if args.get(key) not in (None, "") else []

    if name == "get_data_coverage":
        cmd = base + ["coverage"] + opt("--jurisdiction", "jurisdiction")
    elif name == "lookup_restaurant":
        cmd = base + ["lookup"] + ([str(args["name"])] if args.get("name") else [])
        cmd += opt("--city", "city") + opt("--address", "address") + opt("--county", "county")
        cmd += opt("--max-facilities", "max_facilities") + opt("--history-limit", "history_limit")
    elif name == "search_restaurants":
        cmd = base + ["search"] + ([str(args["query"])] if args.get("query") else [])
        cmd += opt("--city", "city") + opt("--address", "address") + opt("--jurisdiction", "jurisdiction")
        cmd += opt("--limit", "limit")
    elif name == "get_restaurant_health":
        cmd = base + ["health", str(args.get("restaurant_id") or "")] + opt("--history-limit", "history_limit")
    else:
        return {"error": f"Unknown tool: {name}"}

    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=90, check=False)
    raw = proc.stdout.strip() or proc.stderr.strip()
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        return {"raw": raw[:MAX_TOOL_OUTPUT_CHARS], "returncode": proc.returncode}

    status = data.get("status")
    if status in ("unsupported_county", "unsupported_jurisdiction"):
        tracker["routed_county"] = "unsupported"
    elif data.get("county") and data["county"] != "all" and name != "get_data_coverage":
        tracker["routed_county"] = data["county"]
    ids = []
    for fac in data.get("facilities") or []:
        ids.append((fac.get("restaurant") or {}).get("restaurant_id"))
    if isinstance(data.get("restaurant"), dict):
        ids.append(data["restaurant"].get("restaurant_id"))
    for rid in ids:
        if rid and rid not in tracker["matched_ids"]:
            tracker["matched_ids"].append(rid)
            if not tracker["routed_county"] or tracker["routed_county"] == "all":
                tracker["routed_county"] = next(
                    (f.get("county") for f in data.get("facilities") or [] if f.get("county")), "")

    if len(raw) > MAX_TOOL_OUTPUT_CHARS:
        return {"truncated": True, "raw": raw[:MAX_TOOL_OUTPUT_CHARS]}
    return data


# ---------------------------------------------------------------- Agent Loop

def run_one_case(case: dict, mode: str, model: str, api_key: str, max_turns: int) -> dict:
    if mode == "skill":
        skill_md = (SKILL_DIR / "SKILL.md").read_text(encoding="utf-8")
        sys_prompt = (
            "You have the restaurant-health-inspection skill loaded below. Follow its workflow faithfully "
            "using read_skill_file and run_health_lookup. Answer in Chinese unless the user wrote in English.\n\n"
            + skill_md
        )
        tools = SKILL_TOOLS
    else:
        sys_prompt = (
            "你是湾区餐厅卫生检查查询助手，只能使用已提供的 MCP 工具查询官方记录。"
            "严禁编造分数、检查日期或违规内容；遇到不支持的地区必须明确说明不支持。"
            "请用清晰易懂的中文总结牌子颜色、分数（如有）、主要违规、复检情况及官方数据来源链接。\n\n"
            "MCP server instructions:\n" + mcp_instructions()
        )
        tools = MCP_TOOLS

    contents: list[dict] = [{"role": "user", "parts": [{"text": case["prompt"]}]}]
    tracker = {"routed_county": "", "matched_ids": [], "skill_ref_reads": 0}
    in_tok = cached_tok = out_tok = thought_tok = 0
    tool_calls = 0
    tool_out_chars = 0
    final_answer = ""
    t0 = time.perf_counter()

    for turn in range(1, max_turns + 1):
        payload = {
            "systemInstruction": {"parts": [{"text": sys_prompt}]},
            "contents": contents,
            "tools": tools,
            "generationConfig": {"temperature": 0.2},
        }
        resp = gemini_request(model, api_key, payload)
        usage = resp.get("usageMetadata") or {}
        in_tok += int(usage.get("promptTokenCount") or 0)
        cached_tok += int(usage.get("cachedContentTokenCount") or 0)
        out_tok += int(usage.get("candidatesTokenCount") or 0)
        thought_tok += int(usage.get("thoughtsTokenCount") or 0)

        cands = resp.get("candidates") or []
        if not cands:
            final_answer = f"[no_candidates: {json.dumps(resp)[:200]}]"
            break
        model_content = cands[0].get("content") or {"role": "model", "parts": []}
        contents.append(model_content)

        parts = model_content.get("parts") or []
        fn_calls = [p["functionCall"] for p in parts if "functionCall" in p]
        if not fn_calls:
            final_answer = "\n".join(p.get("text", "") for p in parts if "text" in p).strip()
            break

        fn_response_parts = []
        for fc in fn_calls:
            tool_calls += 1
            fn_name = fc["name"]
            fn_args = fc.get("args") or {}
            result = exec_skill_tool(fn_name, fn_args, tracker) if mode == "skill" else exec_mcp_tool(fn_name, fn_args, tracker)
            tool_out_chars += len(json.dumps(result, ensure_ascii=False))
            fn_response_parts.append({"functionResponse": {"name": fn_name, "response": {"result": result}}})
        contents.append({"role": "user", "parts": fn_response_parts})
    else:
        final_answer = final_answer or "[max_turns_reached]"

    if not tracker["routed_county"] and mode == "mcp":
        if any(k in final_answer for k in ("不支持", "仅支持", "unsupported")):
            tracker["routed_county"] = "unsupported"

    return {
        "eval_id": case["eval_id"],
        "routed_county": tracker["routed_county"],
        "matched_ids": tracker["matched_ids"],
        "answer": final_answer,
        "tool_calls": tool_calls,
        "skill_ref_reads": tracker["skill_ref_reads"],
        "turns": turn,
        "input_tokens": in_tok,
        "cached_tokens": cached_tok,
        "output_tokens": out_tok + thought_tok,
        "thoughts_tokens": thought_tok,
        "tool_output_chars": tool_out_chars,
        "latency_s": round(time.perf_counter() - t0, 2),
    }


def parse_judge_reply(text: str, eval_ids: list[str]) -> dict[str, tuple[float, str]]:
    """Valid scores only: known eval_id, numeric, 1-5. Anything else stays unscored for the next run."""
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        m = re.search(r"\[.*\]", text, re.S)
        try:
            data = json.loads(m.group(0)) if m else []
        except json.JSONDecodeError:
            data = []
    out = {}
    for row in data if isinstance(data, list) else []:
        score = row.get("judge_score") if isinstance(row, dict) else None
        if isinstance(score, (int, float)) and not isinstance(score, bool) and 1 <= score <= 5 \
                and row.get("eval_id") in eval_ids:
            out[row["eval_id"]] = (score, str(row.get("judge_reason") or ""))
    return out


def judge_predictions(pred_path: Path, cases_path: Path, model: str, api_key: str, delay: float,
                      batch_size: int = 5) -> int:
    """Fill in missing judge scores, `batch_size` answers per request; return how many are still missing."""
    cases = {c["eval_id"]: c for c in json.loads(cases_path.read_text(encoding="utf-8"))["cases"]}
    data = json.loads(pred_path.read_text(encoding="utf-8"))
    rubric_doc = JUDGE_PROMPT_PATH.read_text(encoding="utf-8") if JUDGE_PROMPT_PATH.exists() else ""

    items = [r for r in data.get("results", []) if r["eval_id"] in cases]
    others = {str(r.get("judge_model")) for r in items if r.get("judge_score") is not None} - {model}
    if others:
        print(f"  警告: 已有分数来自其他裁判（{', '.join(sorted(others))}），不会重打；混用裁判的平均分不可比。")
    # Fixed groups by position, so every run of the same cases is judged in the same company.
    for start in range(0, len(items), batch_size):
        batch = [r for r in items[start:start + batch_size] if r.get("judge_score") is None]
        if not batch:
            continue
        blocks = []
        for item in batch:
            case = cases[item["eval_id"]]
            blocks.append(
                f"### eval_id: {item['eval_id']}\n题目: {case['prompt']}\n"
                f"期望规则: {json.dumps(case['hard_checks'], ensure_ascii=False)}\n"
                f"评分细则: {case['rubric']}\n\n"
                f"Agent 实际回答:\n{item.get('answer', '')}\n"
            )
        prompt = (
            f"{rubric_doc}\n\n---\n以下 {len(batch)} 条回答互不相关，请各自独立按评分标准打分，不要互相比较。\n\n"
            + "\n---\n".join(blocks)
            + '\n---\n请严格只输出一个 JSON 数组，每条回答一项: '
            '[{"eval_id": "FP-000", "judge_score": 4.5, "judge_reason": "一句话理由"}]'
        )
        try:
            resp = gemini_request(
                model,
                api_key,
                {
                    "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                    "generationConfig": {"temperature": 0.0, "responseMimeType": "application/json"},
                },
                timeout=240,
            )
        except DailyQuotaError as exc:
            print(f"  [judge] 停止: {exc}", flush=True)
            break
        except RuntimeError as exc:
            print(f"  [judge] 本批失败，跳过: {str(exc)[:200]}", flush=True)
            continue
        txt = "".join(p.get("text", "") for p in (resp.get("candidates") or [{}])[0].get("content", {}).get("parts", []))
        scores = parse_judge_reply(txt, [r["eval_id"] for r in batch])
        for item in batch:
            if item["eval_id"] not in scores:
                print(f"  [judge] {item['eval_id']}: 没有有效分数", flush=True)
                continue
            item["judge_score"], item["judge_reason"] = scores[item["eval_id"]]
            item["judge_model"] = model
            print(f"  [judge] {item['eval_id']}: {item['judge_score']} | {item['judge_reason'][:60]}", flush=True)
        pred_path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        if delay > 0:
            time.sleep(delay)
    missing = sum(r.get("judge_score") is None for r in items)
    if missing:
        print(f"  [judge] 还有 {missing}/{len(items)} 条未打分；重跑 --judge-file {pred_path} 续打。", flush=True)
    return missing


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mode", choices=["skill", "mcp"], help="评测模式: skill 或 mcp")
    ap.add_argument("--model", default="gemini-3.5-flash-lite", help="Gemini 模型名（默认 gemini-3.5-flash-lite）")
    ap.add_argument("--cases", default=str(ROOT / "data" / "benchmark" / "agent_eval_cases.json"))
    ap.add_argument("--out", help="输出预测 JSON 路径")
    ap.add_argument("--tag", default="local", help="本次运行的标签（默认 local），同标签、同子集续跑")
    ap.add_argument("--limit", type=int, default=0, help="仅跑前 N 题（试跑用）")
    ap.add_argument("--only-scc", action="store_true", help="只跑 Santa Clara + 不支持县（16 题同口径）")
    ap.add_argument("--max-turns", type=int, default=8)
    ap.add_argument("--delay", type=float, default=0.5, help="每题间隔秒数")
    ap.add_argument("--judge", action="store_true", help="跑完后顺手用 Gemini 打裁判分")
    ap.add_argument("--judge-file", help="仅对已有预测文件补打裁判分")
    ap.add_argument("--judge-model", default="gemini-3.8-flash",
                    help="裁判模型（默认 gemini-3.8-flash；不要和被测模型相同，避免自己给自己打分）")
    ap.add_argument("--judge-batch", type=int, default=5,
                    help="每次裁判请求评几条回答（默认 5；免费层每天只有 20 次请求）")
    ap.add_argument("--dry-run", action="store_true", help="只校验配置和题目数，不调 Gemini API")
    args = ap.parse_args()
    if args.limit < 0:
        ap.error("--limit 不能为负数")
    if args.judge_batch < 1:
        ap.error("--judge-batch 至少为 1")
    if args.judge_file and args.dry_run:
        ap.error("--judge-file 会原地更新预测文件，不能与 --dry-run 同用")

    load_dotenv()
    api_key = os.environ.get("GEMINI_API_KEY", "")

    if args.judge_file:
        if not api_key:
            sys.exit("缺少 GEMINI_API_KEY（请写入 .env 或环境变量）")
        if judge_predictions(Path(args.judge_file), Path(args.cases), args.judge_model, api_key, args.delay,
                             args.judge_batch):
            sys.exit(1)
        return

    if not args.mode:
        sys.exit("请指定 --mode skill 或 --mode mcp（或用 --judge-file）")

    cases_path = Path(args.cases)
    if not cases_path.exists():
        sys.exit(f"找不到评测集: {cases_path}")
    cases = json.loads(cases_path.read_text(encoding="utf-8"))["cases"]
    if args.only_scc:
        cases = [c for c in cases if c["hard_checks"]["expected_county"] in ("santa_clara", "unsupported")]
    if args.limit:
        cases = cases[: args.limit]

    # Never reuse the untagged historical predictions or a full run for a smoke test.
    tag = args.tag or "local"
    if args.only_scc:
        tag += "_scc"
    if args.limit:
        tag += f"_limit{args.limit}"
    out_path = Path(args.out) if args.out else (
        ROOT / "data" / "benchmark" / "results" / f"pred_{args.mode}_{args.model}_{tag}.json"
    )
    existing = json.loads(out_path.read_text(encoding="utf-8")) if out_path.exists() else None
    done_by_id = {r["eval_id"]: r for r in (existing or {}).get("results", [])}
    if done_by_id.keys() - {c["eval_id"] for c in cases}:
        ap.error("输出文件包含本次题集以外的记录，请换用新的 --tag 或 --out")
    todo = [c for c in cases if c["eval_id"] not in done_by_id]

    print(f"Mode={args.mode} | Model={args.model} | Cases={len(cases)} | Done={len(done_by_id)} | Todo={len(todo)}")
    print(f"GEMINI_API_KEY: {'已配置' if api_key else '未配置 (请写入 .env)'}")
    print(f"输出路径: {out_path}")
    if args.dry_run:
        return

    if not api_key:
        sys.exit("缺少 GEMINI_API_KEY（请去 https://aistudio.google.com/apikey 生成后写入 .env）")
    if args.mode == "mcp" and not MCP_BIN.exists():
        sys.exit(f"找不到 MCP CLI: {MCP_BIN}")

    results_map = dict(done_by_id)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    run_name = f"{args.mode}-{args.model}-{tag}"

    for i, c in enumerate(todo, 1):
        print(f"[{i}/{len(todo)}] {c['eval_id']} ({c['hard_checks']['expected_county']}) ...", flush=True)
        res = run_one_case(c, args.mode, args.model, api_key, args.max_turns)
        results_map[c["eval_id"]] = res
        print(
            f"    calls={res['tool_calls']} turns={res['turns']} "
            f"in={res['input_tokens']} (cache={res['cached_tokens']}) out={res['output_tokens']} "
            f"tool_chars={res['tool_output_chars']} dt={res['latency_s']}s",
            flush=True,
        )
        ordered = [results_map[x["eval_id"]] for x in cases if x["eval_id"] in results_map]
        out_path.write_text(json.dumps({"run_name": run_name, "results": ordered}, ensure_ascii=False, indent=2), encoding="utf-8")
        if args.delay > 0:
            time.sleep(args.delay)

    if args.judge:
        print("\n开始 Gemini 裁判打分...", flush=True)
        if judge_predictions(out_path, cases_path, args.judge_model, api_key, args.delay, args.judge_batch):
            sys.exit(1)


if __name__ == "__main__":
    main()
