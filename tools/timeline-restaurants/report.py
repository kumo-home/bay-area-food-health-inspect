"""Turn one lookup result into one summary row, and write the summary table.

Used by query_with_skill.py and query_with_mcp.py. The skill's `health_lookup.py lookup` and the
MCP's `lookup_restaurant` return the same shape (facilities -> restaurant / inspections /
source_links), so both examples produce identical tables and can be diffed.
"""

from __future__ import annotations

import csv
import re
from pathlib import Path

PLACARD = {"pass": "🟢 绿牌", "conditional_pass": "🟡 黄牌", "closure": "🔴 红牌/关停", "unknown": "⚪ 未知"}

# Contra Costa's website asks robots not to crawl it; the agreed use is one lookup per user
# question, never a loop over a list. Batch runs skip these cities and link the portal instead.
CONTRA_COSTA_CITIES = {
    "ALAMO", "ANTIOCH", "BAY POINT", "BETHEL ISLAND", "BLACKHAWK", "BRENTWOOD", "BYRON",
    "CLAYTON", "CONCORD", "CROCKETT", "DANVILLE", "DIABLO", "DISCOVERY BAY", "EL CERRITO",
    "EL SOBRANTE", "HERCULES", "KENSINGTON", "KNIGHTSEN", "LAFAYETTE", "MARTINEZ", "MORAGA",
    "OAKLEY", "ORINDA", "PACHECO", "PINOLE", "PITTSBURG", "PLEASANT HILL", "PORT COSTA",
    "RICHMOND", "RODEO", "SAN PABLO", "SAN RAMON", "WALNUT CREEK",
}
CONTRA_COSTA_PORTAL = "https://hsdmobile.cchealth.org/ffinspectionsearch/InspectionSearch.aspx?AgencyID=2"

FIELDS = [
    "name", "city", "county", "status", "official_name", "official_address", "latest_date",
    "latest_placard", "latest_score", "problem_inspections", "last_problem_date", "link", "note",
]


def read_restaurants(path: Path, limit: int = 0) -> list[dict]:
    with path.open(encoding="utf-8") as f:
        rows = [r for r in csv.DictReader(f) if r.get("name")]
    return rows[:limit] if limit else rows


def is_contra_costa(row: dict) -> bool:
    return " ".join((row.get("city") or "").upper().split()) in CONTRA_COSTA_CITIES


def skipped_row(row: dict, note: str, link: str = "") -> dict:
    return {"name": row["name"], "city": row.get("city", ""), "status": "skipped", "link": link, "note": note}


def batch_skip(row: dict) -> dict | None:
    """A name without a city would trigger a six-county lookup, including Contra Costa."""
    if not (row.get("city") or "").strip():
        return skipped_row(row, "缺少城市，请补齐 city 后再批量查询")
    if is_contra_costa(row):
        return skipped_row(row, "Contra Costa 不批量查询，请单独问或打开官方查询页", CONTRA_COSTA_PORTAL)
    return None


def _house_number(text: str) -> str:
    m = re.match(r"\s*(\d+)", text or "")
    return m.group(1) if m else ""


def pick_facility(facilities: list[dict], street: str) -> tuple[dict | None, str]:
    """The facility at the restaurant's street number; else the only one; else none."""
    if not facilities:
        return None, ""
    number = _house_number(street)
    if number:
        same = [f for f in facilities if _house_number((f.get("restaurant") or {}).get("address", "")) == number]
        # Google sometimes drops a leading digit (855 vs 2855): accept a suffix match too
        same = same or [f for f in facilities
                        if _house_number((f.get("restaurant") or {}).get("address", "")).endswith(number)]
        if len(same) == 1:
            return same[0], ""
        if len(same) > 1:
            return same[0], f"同一门牌有 {len(same)} 个许可证（商场或多个柜台），只列了第一个"
    if len(facilities) == 1:
        return facilities[0], "门牌号没对上，请核对地址"
    return None, f"找到 {len(facilities)} 家同名门店，门牌号都没对上，需要人工确认"


def summarize(row: dict, result: dict) -> dict:
    """One summary row from a lookup result (skill CLI JSON or MCP structured content)."""
    out = {"name": row["name"], "city": row.get("city", ""), "county": result.get("county") or "",
           "status": result.get("status", "")}
    if result.get("status") not in ("ok", "partial"):
        out["note"] = result.get("message") or result.get("where_to_look") or ""
        if result.get("where_to_look"):
            out["note"] = f"不支持：{result['where_to_look']}"
        return out
    facility, note = pick_facility(result.get("facilities") or [], row.get("street", ""))
    out["note"] = note
    if facility is None:
        out["status"] = "ambiguous"
        return out
    rest = facility.get("restaurant") or {}
    out["county"] = facility.get("county") or rest.get("county") or out["county"]
    out["official_name"] = rest.get("name", "")
    out["official_address"] = rest.get("address", "")
    inspections = facility.get("inspections") or []
    if not inspections:
        out["status"] = facility.get("status", "no_inspections")
        return out
    latest = inspections[0]
    out["latest_date"] = latest.get("date") or ""
    out["latest_placard"] = PLACARD.get(latest.get("result") or "unknown", latest.get("result"))
    score = latest.get("score")
    out["latest_score"] = "" if score is None else int(score) if float(score).is_integer() else score
    problems = [i for i in inspections if i.get("result") in ("conditional_pass", "closure")]
    out["problem_inspections"] = len(problems)
    out["last_problem_date"] = problems[0].get("date", "") if problems else ""
    links = facility.get("source_links") or []
    out["link"] = links[0]["url"] if links else ""
    return out


def write(rows: list[dict], out: Path) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.with_suffix(".csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)
    lines = [
        "| 餐厅 | 城市 | 最近检查 | 牌子 | 分数 | 近几次黄/红牌 | 官方链接 | 备注 |",
        "|---|---|---|---|---:|---:|---|---|",
    ]
    for r in rows:
        link = f"[链接]({r['link']})" if r.get("link") else ""
        lines.append(
            f"| {r['name']} | {r.get('city', '')} | {r.get('latest_date', '')} | {r.get('latest_placard', '')} "
            f"| {r.get('latest_score', '')} | {r.get('problem_inspections', '')} | {link} "
            f"| {r.get('note') or ('' if r.get('status') in ('ok', 'partial') else r.get('status', ''))} |"
        )
    out.with_suffix(".md").write_text("\n".join(lines) + "\n", encoding="utf-8")
