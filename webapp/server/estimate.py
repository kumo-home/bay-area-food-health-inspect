"""Estimate an unofficial score out of 100 using Santa Clara deductions of 8, 3 and 2 points.

Across 18,500 scored inspections, non-major items 1–23 cost 3 points and other non-major items cost 2.
Use Marin's major flags directly. For SF and San Mateo, estimate the extra 5 points with WEIGHTS,
allowing at most one major for green placards and at least two for yellow.
Skip closures, follow-ups, complaints, missing or unmapped findings, Alameda and Contra Costa.
See README.md for estimation error.
"""

from __future__ import annotations

import math
import re
from datetime import date

from bayarea_health.calcode import classify

COUNTIES = ("san_francisco", "san_mateo", "marin")
RISK_MAX = 23
GAP_DAYS = 45

# Log odds of major violations for items 1–23 by placard, fitted on Santa Clara routine inspections
# from Dec 2024 to Dec 2026.
WEIGHTS = {
    "pass": (-6.44, -0.16, 0.8, -4.1, -1.33, -0.69, 0.56, 0.58, -0.88, 1.22, 0.83, -2.02,
                         -0.34, -1.38, 3.12, -1.62, -1.27, -0.53, -4.24, -0.19, -2.63, -1.72, -2.59),
    "conditional_pass": (-5.54, 0.32, 1.39, -3.37, -0.06, 0.14, 2.1, 1.25, -0.27, 2.27, 1.72, 0.32,
                         1.15, -0.06, 2.83, -0.46, 0.32, 0.66, -3.66, 0.88, -2.0, -1.06, -2.01),
}

# Some San Mateo templates omit codes. A few Marin and SF codes have no mapping.
TEXT_ITEMS = [
    ("rapidly cooled", 9), ("wash their hands", 5), ("non-food contact surfaces", 33),
    ("food contact surfaces of utensils", 14), ("ware-washing facilities", 34),
    ("utensils & equipment shall be fully operative", 35), ("metal probe thermometer", 39),
    ("floors/walls/ceilings", 45), ("premises of each food facility", 44), ("plumbing fixtures", 41),
    ("refuse shall be kept", 42), ("exhaust ventilation", 38), ("consumer advisory must", 19),
    ("post a notice advising patrons", 47), ("insecticides, rodenticides", 29),
    ("114095", 34), ("114358", 6), ("without a valid permit", 49),
]
# Administrative notes and local ordinances carry no point deduction.
NOT_ITEMS = re.compile(r"submit (additional|standard)|permit suspension|found to be unsanitary|abatement conference"
                       r"|114390|san francisco health code|^sfhc|no person shall", re.I)
MAJOR_MARK = re.compile(r"\s*(#\s*\d{1,2}\s*M\b|(#\s*\d{1,2}\s*[.:]?\s*)?\(?major\b)", re.I)
OTHER_VISIT = re.compile(r"re-?inspection|follow.?up|complaint|foodborne|change of owner|ownership"
                         r"|business license|condemnation|reopen", re.I)


def item_of(violation: dict) -> int | None:
    """Map a violation to a checklist item. Zero denotes a non-scoring note, None an unknown item."""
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
    """Distribution of major violation counts [P(0), P(1), ...] conditioned on placard color."""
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
    """Return score, lower and upper bounds and basis for a routine visit, or a reason the score is unavailable."""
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
    for p, s in zip(dist, scores):  # Central 80% interval.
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
    """Annotate eligible inspections in reverse chronological order. Preserve official scores.

    SF stopped publishing visit types in July 2025. San Mateo sometimes omits them as well.
    When a type is missing, require a 45-day gap to avoid inflating estimates from limited follow-ups.
    """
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
