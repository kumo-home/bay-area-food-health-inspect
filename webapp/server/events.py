"""把一次黄/红牌检查归成几类“事件”（污水、蟑螂、食物温度……），地图的事件视图用它选图标。

只用规则，不用模型：先看检查表的项目号，第 23 项（虫鼠）再从检查员写的英文里认出是哪一种。
县里标了严重违规的（Santa Clara、Marin、San Mateo 的一部分），只算严重的；没标的，列出的都算。
排在最前面的一类当图标。这个先后是本站定的，不是官方的轻重。
"""

from __future__ import annotations

import re
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

import estimate
from bayarea_health.adapters import alameda, san_francisco, santa_clara
from bayarea_health.calcode import classify, classify_title
from bayarea_health.common import SourceError, bool_value, date_value, strip_html

# 从前到后就是选图标的先后
ORDER = ("sewage", "roach", "rodent", "pest", "fly", "water", "food", "temp", "permit", "sanitize", "hands")
ITEMS = {**{n: "hands" for n in (2, 3, 4, 5, 6)}, **{n: "temp" for n in (7, 8, 9, 10, 11)},
         **{n: "food" for n in (12, 13, 15, 16)}, 14: "sanitize", 21: "water", 22: "sewage", 23: "pest",
         48: "permit", 49: "permit"}

SPECIES = {
    "roach": r"(?!app|repr|encr)\w*roach(?:es)?|cockraoch(?:es)?|nymphs?",
    "rodent": r"rodents?|rats?|mouse|mice|(?:rodent |mouse |mice |rat )?droppings?",
    "fly": r"fly|flies|gnats?|flying insects?",
}
# 粘鼠板、灭蝇灯这类东西不是虫鼠本身
TOOL = r"(?![- ]*(?:sticky|traps?|strips?|swatters?|paper|baits?|proof|control|screens?|fans?|zappers?|sprays?|killers?|lights?|glue|activity (?:was )?not))"
SEEN = {k: re.compile(rf"\b(?:{p})\b{TOOL}", re.I) for k, p in SPECIES.items()}
OF_ROACH = re.compile(r"roach(?:es)?\s+$", re.I)
NO = r"\b(?:no|not|none|nor|without|free of|lack of|never|absence|prevent(?:s|ed|ing)?|avoid|if (?:there (?:is|are) )?any)\b"
# “没有老鼠、鼠粪或蟑螂”：否定词后面全是这些词时，隔着逗号也算
LISTED = r"(?:other|further|additional|new|fresh|old|live|dead|deceased|adult|visible|signs?|evidence|of|an?|any|and|or|nor|in|the|form|observed|was|were|vermin|pests?|insects?|birds?|animals?|ants?|infestations?|activity|bodies|body|urine|stains?|gnaw(?:ing)?|rub|marks?|nest(?:ing)?|eggs?|german|american|\w*roach(?:es)?|rodents?|rats?|mouse|mice|droppings?|fly|flies|gnats?)"
NOT_SEEN = re.compile(rf"{NO}(?:[^,;.]{{0,60}}|(?:[\s,()/-]+{LISTED})*[\s,()/-]*)$", re.I)
# 否定词写在后面：were not observed、no longer exists、none found
NOT_AFTER = re.compile(rf"^(?:[\s,()/-]+{LISTED})*[\s:,()-]*(?:(?:was|were|is|are|has|have|had|been)\s+)*(?:not|none|no longer|never)\s+(?:(?:was|were|been)\s+)?(?:observed|seen|found|noted|detected|present|evident|exists?|identified|visible)\b", re.I)
# 除虫报告里的“已针对蟑螂处理，没有发现活动”
TREATED = re.compile(r"\btreat\w*\b[^;.]{0,60}$", re.I)
NONE_LEFT = re.compile(r"^[^;.]{0,60}\bbut no\b[^;.]{0,20}\bactivity\b", re.I)
# 检查员的备注分成“查到的”和后面的“要求、已改正、临时办法”，只看前一段
NEXT_PART = re.compile(r"(?:\[\s*|\b(?=[A-Za-z ]{2,24}\]))(?:CA|Corrective Actions?|COS|Corrected On[- ]?Site|SA|Suitable Alternatives?)\s*\]", re.I)
PERMIT = re.compile(r"conditions of your permit|permit (?:invoice|fees?)|without a valid (?:health )?permit|plan check approval", re.I)
MATEO_ITEM = re.compile(r"\s*#?\s*(\d{1,2})\s*[a-z]?(M?)\b\s*[-/.:)]?")


def found(text: str | None) -> str:
    """换行后的编号是下一条发现，每条都只留标记前面的部分。"""
    return " ".join(NEXT_PART.split(part, maxsplit=1)[0] for part in re.split(r"\n\s*(?=\d{1,2}[.)]\s)", text or ""))


def species(text: str | None) -> list[str]:
    out = set()
    for line in re.split(r"(?<=[.;])\s+|\n", " ".join(found(text).split())):
        for kind, pattern in SEEN.items():
            for m in pattern.finditer(line):
                before, after = line[:m.start()], line[m.end():]
                if NOT_SEEN.search(before) or NOT_AFTER.match(after) or (TREATED.search(before) and NONE_LEFT.match(after)):
                    continue
                # cockroach droppings 是蟑螂留下的
                out.add("roach" if kind == "rodent" and OF_ROACH.search(before) else kind)
    return [k for k in ORDER if k in out]


def _read(county: str, v: dict) -> tuple[int | None, bool]:
    """(检查表项目号, 县里是否标为严重)"""
    text = v.get("comment") or ""
    if county == "santa_clara":
        m = re.match(r"K0*(\d+)$", v.get("code") or "")
        return (int(m[1]) if m else None), v.get("critical") is True
    if county == "alameda":  # 只有被截短的标题，没有编号
        return (classify_title(v.get("description")) or {}).get("item"), False
    if county == "san_mateo":
        m = MATEO_ITEM.match(text)
        return (int(m[1]) if m and 1 <= int(m[1]) <= 51 else estimate.item_of(v)), bool(m and m[2])
    return estimate.item_of(v), v.get("critical") is True


def types(county: str, result: str | None, violations: list[dict], comment: str | None = "") -> list[str]:
    """一次检查 -> 事件类型，主要的在前。空的表示归不进这几类。"""
    read = [(*_read(county, v), v) for v in violations]
    read = [r for r in read if r[1]] or read
    out: set[str] = set()
    for item, _, v in read:
        kind = ITEMS.get(item or 0)
        if kind == "pest":
            out.update(species(v.get("comment")) or ["pest"])
        elif kind:
            out.add(kind)
    if out - {"permit"} and result != "closure":
        out.discard("permit")  # 黄牌不会是因为证照
    if not out:
        # 复查时常常不再列违规，只在总备注里写还看到什么
        out.update(species(comment) or (["permit"] if PERMIT.search(comment or "") else []))
    return [k for k in ORDER if k in out]


def mark(county: str, inspections: list[dict]) -> None:
    """单店记录里的每次黄/红牌检查加上 types。违规明细没读到的不加。"""
    for i in inspections:
        if i.get("result") in ("closure", "conditional_pass") and i.get("violations") is not None:
            i["types"] = types(county, i["result"], i["violations"], i.get("comment"))


# ---------- 批量取违规 ----------


def _own(item: dict) -> str:
    return item["restaurant_id"].split(":", 1)[1]


def _inspection(item: dict) -> str:
    return item["key"].split("|", 1)[-1]


def _ask(values, query) -> list[dict]:
    """一次查询带 80 个编号。全部历史有几十次查询，四个四个地问。"""
    values = sorted({"'" + v.replace("'", "''") + "'" for v in values})
    parts = [",".join(values[n:n + 80]) for n in range(0, len(values), 80)]
    with ThreadPoolExecutor(4) as pool:
        return [row for rows in pool.map(query, parts) for row in rows]


# 下面每个县一个：名单里的每次检查 -> (违规, 总备注)，顺序和名单一样


def _santa_clara(items: list[dict], adapter) -> list[tuple]:
    listed, notes = defaultdict(list), {}
    for r in _ask(map(_inspection, items), lambda ids: adapter._query(
            "violations", {"$select": santa_clara.VIOLATION_FIELDS, "$where": f"inspection_id in({ids})", "$limit": 50000}, [], [])):
        listed[str(r.get("inspection_id"))].append(
            {"code": r.get("code"), "critical": bool_value(r.get("critical")), "comment": r.get("violation_comment")})
    # 总备注只有没列违规的那几次才用得上
    for r in _ask((i for i in map(_inspection, items) if i not in listed), lambda ids: adapter._query(
            "inspections", {"$select": "inpsection_id,inspection_comment", "$where": f"inpsection_id in({ids})", "$limit": 200}, [], [])):
        notes[str(r.get("inpsection_id"))] = r.get("inspection_comment")
    return [(listed.get(i, []), notes.get(i)) for i in map(_inspection, items)]


def _san_francisco(items: list[dict], adapter) -> list[tuple]:
    rows = {}
    since = min(i["date"] for i in items)
    for r in _ask(map(_own, items), lambda ids: adapter._query(
            {"$select": "permit_number,inspection_date,facility_rating_status,violation_codes,inspection_notes",
             "$where": f"permit_number in({ids}) AND inspection_date>='{since}'", "$limit": 5000}, "events", [], [])):
        result = san_francisco.RESULTS.get(str(r.get("facility_rating_status") or "").strip().upper())
        rows[r.get("permit_number"), date_value(r.get("inspection_date")), result] = r
    # 同一天可能查了两次，编号一样，要连结果一起对
    hits = [rows.get((_own(i), i["date"], i["result"])) or {} for i in items]
    return [(san_francisco.split_violations(r.get("violation_codes")), r.get("inspection_notes")) for r in hits]


def _marin(items: list[dict], adapter) -> list[tuple]:
    listed = defaultdict(list)
    for r in _ask(map(_inspection, items), lambda ids: adapter._query(
            {"$where": f"inspection_id in({ids})", "$limit": 5000}, "events", [], [])):
        listed[str(r.get("inspection_id"))].append(
            {"code": r.get("violation_code"), "form_item": classify(r.get("violation_code")),
             "critical": str(r.get("is_major_violation") or "").upper() == "YES", "comment": strip_html(r.get("violation_description"))})
    return [(listed.get(i, []), None) for i in map(_inspection, items)]


def _alameda(items: list[dict], adapter) -> list[tuple]:
    listed = defaultdict(list)
    since, until = min(i["date"] for i in items), max(i["date"] for i in items)
    start = 0
    while True:
        rows, more = adapter._features(
            {"where": f"Grade IN ('Y','R') AND Activity_Date >= DATE '{since}' AND Activity_Date <= DATE '{until}'",
             "outFields": "Facility_ID,Activity_Date,Service,Violation_Description", "returnGeometry": "false",
             "orderByFields": "OBJECTID", "resultRecordCount": alameda.MAX_ROWS, "resultOffset": start}, "events", [], [])
        for r in rows:
            key = f"{r.get('Facility_ID')}:{alameda.epoch_or_date(r.get('Activity_Date'))}:{r.get('Service') or ''}"
            listed[key].append({"description": r.get("Violation_Description")})
        start += len(rows)
        if not more or not rows:
            return [(listed.get(i, []), None) for i in map(_inspection, items)]


def _san_mateo(items: list[dict], adapter) -> list[tuple]:
    """县网站只能一家一家问。名单里只有最新结果仍是黄/红牌的店，通常不到十家。"""
    def one(i: dict) -> tuple:
        for x in adapter.health(_own(i), 2).get("inspections") or []:
            if (x["date"], x["result"]) == (i["date"], i["result"]) and x["violations"] is not None:
                return x["violations"], x.get("comment")
        raise SourceError("San Mateo: violation details unavailable.")
    with ThreadPoolExecutor(4) as pool:
        return list(pool.map(one, items))


READERS = {"santa_clara": _santa_clara, "san_francisco": _san_francisco, "san_mateo": _san_mateo, "marin": _marin, "alameda": _alameda}


def annotate(county: str, items: list[dict], adapter) -> bool:
    """给名单里每次检查加上 types。返回是否查到了；没查到就不加，网页画原来的图标。"""
    needs = {"san_mateo": "health", "alameda": "_features"}.get(county, "_query")
    if county not in READERS or not items or not hasattr(adapter, needs):
        return True
    try:
        details = READERS[county](items, adapter)
    except SourceError:
        return False
    for i, (violations, comment) in zip(items, details):
        i["types"] = types(county, i["result"], violations, comment)
    return True
