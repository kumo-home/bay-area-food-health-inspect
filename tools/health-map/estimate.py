"""给没有官方分数的县估算一个百分制分数（非官方，只供粗略比较）。

规则来自 Santa Clara：满分 100，每个违规项目严重扣 8、中等扣 3、轻微扣 2。核对过它
1.85 万次有分数的检查：没标严重时，标准检查表第 1–23 项（食品安全风险）总是扣 3，其余总是扣 2。
所以唯一要猜的是第 1–23 项里哪些被判为严重（多扣 5）：

  * Marin 标了严重违规，直接按规则算。
  * San Francisco、San Mateo 没标，用 WEIGHTS 估计概率，再用牌色约束：绿牌最多 1 条严重，黄牌至少 2 条。

不估：红牌、复查和投诉检查、违规读不到或对不上项目的检查，以及 Alameda（描述被截断，看不到
没有违规的检查，数据也停更）和 Contra Costa（地图不查）。误差见 README.md。
"""

from __future__ import annotations

import math
import re
from datetime import date

from bayarea_health.calcode import classify

COUNTIES = ("san_francisco", "san_mateo", "marin")
RISK_MAX = 23
GAP_DAYS = 45

# 第 1–23 项被判为严重的对数几率，按牌色分开，用 Santa Clara 2024-12 至 2026-12 的例行检查拟合。
WEIGHTS = {
    "pass": (-6.44, -0.16, 0.8, -4.1, -1.33, -0.69, 0.56, 0.58, -0.88, 1.22, 0.83, -2.02,
                         -0.34, -1.38, 3.12, -1.62, -1.27, -0.53, -4.24, -0.19, -2.63, -1.72, -2.59),
    "conditional_pass": (-5.54, 0.32, 1.39, -3.37, -0.06, 0.14, 2.1, 1.25, -0.27, 2.27, 1.72, 0.32,
                         1.15, -0.06, 2.83, -0.46, 0.32, 0.66, -3.66, 0.88, -2.0, -1.06, -2.01),
}

# San Mateo 的描述是固定模板，有些没写法规编号；Marin 和 SF 各有个别编号不在对照表里
TEXT_ITEMS = [
    ("rapidly cooled", 9), ("wash their hands", 5), ("non-food contact surfaces", 33),
    ("food contact surfaces of utensils", 14), ("ware-washing facilities", 34),
    ("utensils & equipment shall be fully operative", 35), ("metal probe thermometer", 39),
    ("floors/walls/ceilings", 45), ("premises of each food facility", 44), ("plumbing fixtures", 41),
    ("refuse shall be kept", 42), ("exhaust ventilation", 38), ("consumer advisory must", 19),
    ("post a notice advising patrons", 47), ("insecticides, rodenticides", 29),
    ("114095", 34), ("114358", 6), ("without a valid permit", 49),
]
# 行政说明和本地条例，不是检查表上的违规项目，不扣分
NOT_ITEMS = re.compile(r"submit (additional|standard)|permit suspension|found to be unsanitary|abatement conference"
                       r"|114390|san francisco health code|^sfhc|no person shall", re.I)
MAJOR_MARK = re.compile(r"\s*(#\s*\d{1,2}\s*M\b|(#\s*\d{1,2}\s*[.:]?\s*)?\(?major\b)", re.I)
OTHER_VISIT = re.compile(r"re-?inspection|follow.?up|complaint|foodborne|change of owner|ownership"
                         r"|business license|condemnation|reopen", re.I)


def item_of(violation: dict) -> int | None:
    """违规 -> 检查表项目号；0 = 不扣分的行政说明；None = 对不上。"""
    text = violation.get("description") or ""
    both = f"{violation.get('code') or ''} {text}"
    item = (violation.get("form_item") or {}).get("item")
    if not item:
        lower = both.lower()
        item = next((n for key, n in TEXT_ITEMS if key in lower), None)
    if not item and NOT_ITEMS.search(both.strip()):
        return 0
    if not item:
        item = (classify(re.split(r"\s-\s", both)[0]) or {}).get("item")
    if not item:
        m = re.match(r"\s*#?\s*(\d{1,2})\s*[.:]", violation.get("comment") or "")
        item = int(m.group(1)) if m and 1 <= int(m.group(1)) <= 49 else None
    return 0 if item and item > 49 else item


def major_counts(items, result: str) -> list[float]:
    """严重违规条数的概率分布 [P(0), P(1), ...]，已按牌色约束。"""
    p = [1.0]
    for i in items:
        if i <= RISK_MAX:
            odds = math.exp(WEIGHTS[result][i - 1])
            p = [a + b * odds for a, b in zip(p + [0.0], [0.0] + p)]
    p = p[:2] if result == "pass" else [0.0, 0.0] + p[2:]
    total = sum(p)
    return [x / total for x in p] if total else []


def _reason(text: str) -> dict:
    return {"score": None, "reason": text}


def estimate(county: str, insp: dict) -> dict:
    """一次例行检查 -> {"score", "low", "high", "basis"}，或 {"score": None, "reason"}。"""
    result = insp.get("result")
    if result == "closure":
        return _reason("红牌/关停不估分")
    if result not in WEIGHTS:
        return _reason("没有牌色结果")
    violations = insp.get("violations")
    if violations is None or insp.get("violations_complete") is False:
        return _reason("违规明细不完整")
    items: dict[int, bool] = {}
    unknown = 0
    for v in violations:
        item = item_of(v)
        if item is None:
            unknown += 1
        elif item:
            marked = v.get("critical") is True or (
                county == "san_mateo" and bool(MAJOR_MARK.match(v.get("comment") or "")))
            items[item] = items.get(item, False) or marked
    if unknown > 1:
        return _reason("有多条违规对不上检查项目")
    majors = sum(items.values())
    if county == "marin":
        found = insp.get("major_violation_found")
        if found is None or (found and not majors):
            return _reason("没写明哪条是严重违规")
        if result == "conditional_pass" and majors < 2:
            return _reason("列出的违规和黄牌对不上")
        known = True
    else:
        known = majors == 1 if result == "pass" else majors >= 2
    base = 100 - sum(3 if i <= RISK_MAX else 2 for i in items)
    if known:
        dist = [0.0] * majors + [1.0]
    else:
        dist = major_counts(items, result)
        if not dist:
            return _reason("列出的违规和黄牌对不上")
    scores = [max(0, base - 5 * n) for n in range(len(dist))]
    middle = sum(p * s for p, s in zip(dist, scores))
    likely, seen = [], 0.0
    for p, s in zip(dist, scores):  # 中间约 80% 的可能范围
        if seen + p > 0.1 and seen < 0.9:
            likely.append(s)
        seen += p
    low, high = min(likely), max(likely)
    middle = min(max(middle, low), high)
    if unknown:
        low, middle, high = low - 3, middle - 2.5, high - 2
    return {"score": max(0, math.floor(middle + 0.5)), "low": max(0, low), "high": max(0, high),
            "basis": "marked" if known else "inferred"}


def _day(insp: dict) -> date | None:
    try:
        return date.fromisoformat(insp.get("date") or "")
    except ValueError:
        return None


def annotate(county: str, inspections: list[dict], has_more: bool = False) -> None:
    """给每次检查加上 estimate（inspections 从新到旧）。官方有分数的县和不估的县不动。

    SF 从 2025 年 7 月起不公布检查类型，San Mateo 有时也不写。这时只估“前 45 天内没有别的检查”
    的记录，否则可能是复查：复查只看上次的问题，会估得偏高。"""
    if county not in COUNTIES:
        return
    for n, insp in enumerate(inspections):
        kind = (insp.get("type") or "").strip()
        if kind:
            if kind.lower() != "routine":
                insp["estimate"] = _reason("不是例行检查，不估分")
                continue
        else:
            day, earlier = _day(insp), [_day(i) for i in inspections[n + 1:]]
            near = day is None or None in earlier or any((day - d).days <= GAP_DAYS for d in earlier) or any(
                _day(i) == day for i in inspections[:n])
            if near or (has_more and n == len(inspections) - 1) or OTHER_VISIT.search(insp.get("comment") or ""):
                insp["estimate"] = _reason("可能是复查或其他检查，不估分")
                continue
            if insp.get("result") == "pass" and not insp.get("violations"):
                insp["estimate"] = _reason("没写检查类型，也没有违规明细，不估分")
                continue
        insp["estimate"] = estimate(county, insp)
