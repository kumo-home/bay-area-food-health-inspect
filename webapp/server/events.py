"""Classify yellow and red inspections for the event map using evidence from inspector observations.
"""

from __future__ import annotations

import re
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

import estimate
from bayarea_health.adapters import alameda, san_francisco, santa_clara
from bayarea_health.calcode import classify, classify_title
from bayarea_health.common import SourceError, bool_value, date_value, strip_html

# Earlier entries take precedence when choosing the icon.
ORDER = ("sewage", "roach", "rodent", "pest", "fly", "water", "food", "temp", "permit", "sanitize", "hands")
ITEMS = {**{n: "hands" for n in (2, 3, 4, 5, 6)}, **{n: "temp" for n in (7, 8, 9, 10, 11)},
         **{n: "food" for n in (12, 13, 15, 16)}, 14: "sanitize", 21: "water", 22: "sewage", 23: "pest",
         48: "permit", 49: "permit"}

SPECIES = {
    "roach": r"(?!app|repr|encr)\w*roach(?:es)?|cockraoch(?:es)?|nymphs?",
    "rodent": r"rodents?|rats?|mouse|mice|(?:rodent |mouse |mice |rat )?droppings?",
    "fly": r"fly|flies|gnats?|flying insects?",
}
# Traps and insect lights alone do not indicate pest activity.
TOOL = r"(?![- ]*(?:sticky|traps?|strips?|swatters?|paper|baits?|proof|control|screens?|fans?|zappers?|sprays?|killers?|lights?|glue|activity (?:was )?not))"
SEEN = {k: re.compile(rf"\b(?:{p})\b{TOOL}", re.I) for k, p in SPECIES.items()}
OF_ROACH = re.compile(r"roach(?:es)?\s+$", re.I)
NO = r"\b(?:no|not|none|nor|without|free of|lack of|never|absence|prevent(?:s|ed|ing)?|avoid|if (?:there (?:is|are) )?any)\b"
# Extend negation across comma-separated lists of pests and evidence.
LISTED = r"(?:other|further|additional|new|fresh|old|live|dead|deceased|adult|visible|signs?|evidence|of|an?|any|and|or|nor|in|the|form|observed|was|were|vermin|pests?|insects?|birds?|animals?|ants?|infestations?|activity|bodies|body|urine|stains?|gnaw(?:ing)?|rub|marks?|nest(?:ing)?|eggs?|german|american|\w*roach(?:es)?|rodents?|rats?|mouse|mice|droppings?|fly|flies|gnats?)"
NOT_SEEN = re.compile(rf"{NO}(?:[^,;.]{{0,60}}|(?:[\s,()/-]+{LISTED})*[\s,()/-]*)$", re.I)
# Handle trailing negations such as "were not observed".
NOT_AFTER = re.compile(rf"^(?:[\s,()/-]+{LISTED})*[\s:,()-]*(?:(?:was|were|is|are|has|have|had|been)\s+)*(?:not|none|no longer|never)\s+(?:(?:was|were|been)\s+)?(?:observed|seen|found|noted|detected|present|evident|exists?|identified|visible)\b", re.I)
# A record of pest treatment can also explicitly rule out current activity.
TREATED = re.compile(r"\btreat\w*\b[^;.]{0,60}$", re.I)
NONE_LEFT = re.compile(r"^[^;.]{0,60}\bbut no\b[^;.]{0,20}\bactivity\b", re.I)
# Use observations only. Exclude instructions, corrections and temporary remedies.
NEXT_PART = re.compile(r"(?:\[\s*|\b(?=[A-Za-z ]{2,24}\]))(?:CA|Corrective Actions?|COS|Corrected On[- ]?Site|SA|Suitable Alternatives?)\s*\]", re.I)
PERMIT = re.compile(r"conditions of your permit|permit (?:invoice|fees?)|without a valid (?:health )?permit|plan check approval", re.I)
MATEO_ITEM = re.compile(r"\s*#?\s*(\d{1,2})\s*[a-z]?(M?)\b\s*[-/.:)]?")


def found(text: str | None) -> str:
    """Numbered lines start new findings. Trim each at the first action marker."""
    return " ".join(NEXT_PART.split(part, maxsplit=1)[0] for part in re.split(r"\n\s*(?=\d{1,2}[.)]\s)", text or ""))


def species(text: str | None) -> list[str]:
    out = set()
    for line in re.split(r"(?<=[.;])\s+|\n", " ".join(found(text).split())):
        for kind, pattern in SEEN.items():
            for m in pattern.finditer(line):
                before, after = line[:m.start()], line[m.end():]
                if NOT_SEEN.search(before) or NOT_AFTER.match(after) or (TREATED.search(before) and NONE_LEFT.match(after)):
                    continue
                # Cockroach droppings are evidence of roaches.
                out.add("roach" if kind == "rodent" and OF_ROACH.search(before) else kind)
    return [k for k in ORDER if k in out]


def _read(county: str, v: dict) -> tuple[int | None, bool]:
    """Checklist item number and county major flag."""
    text = v.get("comment") or ""
    if county == "santa_clara":
        m = re.match(r"K0*(\d+)$", v.get("code") or "")
        return (int(m[1]) if m else None), v.get("critical") is True
    if county == "alameda":  # Only a truncated title is available.
        return (classify_title(v.get("description")) or {}).get("item"), False
    if county == "san_mateo":
        m = MATEO_ITEM.match(text)
        return (int(m[1]) if m and 1 <= int(m[1]) <= 51 else estimate.item_of(v)), bool(m and m[2])
    return estimate.item_of(v), v.get("critical") is True


def types(county: str, result: str | None, violations: list[dict], comment: str | None = "") -> list[str]:
    """Return event types in priority order, or an empty list for unclassified findings."""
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
        out.discard("permit")  # Licensing alone does not explain a yellow placard.
    if not out:
        # Follow-ups may document observations only in the general notes.
        out.update(species(comment) or (["permit"] if PERMIT.search(comment or "") else []))
    return [k for k in ORDER if k in out]


# King County's own item codes. Its RED items, 0100 to 2700, are the risk factors. The order follows the points
# an item costs, with sewage and pests first. 3200 is BLUE and also covers unguarded entrances.
KING = {"sewage": ("4500",), "pest": ("3200",), "water": ("0800",), "sick": ("0300",), "hands": ("0400",), "bare": ("0500",),
        "cooling": ("1600",), "hot": ("1710", "1720"), "room": ("1900",), "cook": ("1800", "2000"), "cross": ("1300", "1400", "1500"),
        "cold": ("2110", "2120"), "spoiled": ("1000", "1100"), "source": ("0700", "1200", "2400"), "chemical": ("2500",),
        "produce": ("0900",), "sink": ("0600",), "advisory": ("2300",), "thermo": ("2200",),
        "plumbing": ("4400",), "exposed": ("3300",), "dishes": ("4100", "4200"), "waste": ("4600", "4700"),
        "permit": ("0100", "0200", "2600")}  # Certificates, food worker cards and permits
KING_TYPES = {code: kind for kind, codes in KING.items() for code in codes}
KING_ORDER = (*KING, "unstated", "other")
# BLUE items and paperwork. The map hides them until they are picked, and a visit that found nothing else still counts as a pass.
LIGHT = {"plumbing", "exposed", "dishes", "waste", "permit"}


def king_types(result: str | None, violations: list[dict] | None) -> list[str] | None:
    """Types of a visit in order of severity. None for a visit that found nothing the map has a type for."""
    failed, listed = result in ("closure", "unsatisfactory"), violations or []
    out = {KING_TYPES.get(v.get("code") or "", "other" if v.get("critical") else "") for v in listed} - {""}
    if failed and not listed:
        return ["unstated"]
    if failed and not any(v.get("critical") for v in listed) and out <= LIGHT:
        out.add("other")  # The listed items do not explain the result.
    if out - LIGHT - {"other"}:
        out -= {"permit", "other"}
    if not out or (result != "pass" and not failed and out <= LIGHT):
        return None
    return [k for k in KING_ORDER if k in out]


def is_clean(visit: dict) -> bool:
    """A pass, possibly with light findings."""
    return visit.get("result") == "pass" and set(visit.get("types") or ()) <= LIGHT


def mark(county: str, inspections: list[dict]) -> None:
    """Add types to yellow and red inspections when violation details are available."""
    if county == "king":
        for i in inspections:
            if (found := king_types(i.get("result"), i.get("violations"))) is not None:
                i["types"] = found
        return
    for i in inspections:
        if i.get("result") in ("closure", "conditional_pass") and i.get("violations") is not None:
            i["types"] = types(county, i["result"], i["violations"], i.get("comment"))


# Batch violation retrieval


def _own(item: dict) -> str:
    return item["restaurant_id"].split(":", 1)[1]


def _inspection(item: dict) -> str:
    return item["key"].split("|", 1)[-1]


def _ask(values, query) -> list[dict]:
    """Request 80 IDs at a time with up to four concurrent requests for long histories."""
    values = sorted({"'" + v.replace("'", "''") + "'" for v in values})
    parts = [",".join(values[n:n + 80]) for n in range(0, len(values), 80)]
    with ThreadPoolExecutor(4) as pool:
        return [row for rows in pool.map(query, parts) for row in rows]


# Each county returns violations and notes in inspection order.


def _santa_clara(items: list[dict], adapter) -> list[tuple]:
    listed, notes = defaultdict(list), {}
    for r in _ask(map(_inspection, items), lambda ids: adapter._query(
            "violations", {"$select": santa_clara.VIOLATION_FIELDS, "$where": f"inspection_id in({ids})", "$limit": 50000}, [], [])):
        listed[str(r.get("inspection_id"))].append(
            {"code": r.get("code"), "critical": bool_value(r.get("critical")), "comment": r.get("violation_comment")})
    # Use general notes only for inspections without listed violations.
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
    # Visits can share an ID on the same day. Match the result as well.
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
    """The portal supports individual lookups only. Usually fewer than ten facilities still have yellow or
    red placards.
    """
    def one(i: dict) -> tuple:
        for x in adapter.health(_own(i), 2).get("inspections") or []:
            if (x["date"], x["result"]) == (i["date"], i["result"]) and x["violations"] is not None:
                return x["violations"], x.get("comment")
        raise SourceError("San Mateo: violation details unavailable.")
    with ThreadPoolExecutor(4) as pool:
        return list(pool.map(one, items))


READERS = {"santa_clara": _santa_clara, "san_francisco": _san_francisco, "san_mateo": _san_mateo, "marin": _marin, "alameda": _alameda}


def annotate(county: str, items: list[dict], adapter) -> bool:
    """Add event types when available. Leave the field absent if retrieval failed."""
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
