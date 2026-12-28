"""Snapshot of every shop in a county that posts a rating sign (King County, Washington).

Yellow and red placard counties list only the shops with recent problems. Here each shop has a rating of
its own, so the map shows all of them: the sign, the points of the newest routine inspection and the
inspections that found something. The county publishes penalty points (0 is best); the page converts them.
"""

from __future__ import annotations

import hashlib
import json
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from os.path import commonprefix

import events
import groups
import kinds
import points
from bayarea_health.adapters import king
from bayarea_health.common import SourceError, today_local

DAYS = 365
PART_DAYS = 31  # One row per violation, about 26,000 a year: too much for one response.
ROWS = 20_000
NEW_POINTS = 60  # Shops too new for points.py. Look up a few at a time so a refresh stays quick.
FIELDS = (f"{king.BUSINESS_FIELDS},classification,inspection_serial_num,inspection_date,inspection_type,inspection_result,"
          "inspection_score,inspection_closed_business,violation_type,violation_description")


def is_visit(kind: str) -> bool:
    """Educational visits have no points and no result."""
    return not kind.upper().startswith("EDUCATION")


def unstated(result: str | None, taken: float | None) -> bool:
    """A failed or closed visit with 0 points lists no violations, so the county did not publish why.
    Its 0 is not a clean score."""
    return result in ("closure", "unsatisfactory") and taken == 0


def _visits(rows: list[dict]) -> list[dict]:
    """Newest first. A return inspection follows a routine one of the same day."""
    by_serial: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        by_serial[f"{r.get('inspection_date')}|{r.get('inspection_serial_num')}"].append(r)
    out = []
    for group in by_serial.values():
        seen = king.Adapter._inspection("", group, True)
        out.append({"date": seen["date"], "type": seen["type"] or "", "result": seen["result"], "points": seen["penalty_points"],
                    "types": events.king_types(seen["result"], seen["violations"])})
    out.sort(key=lambda v: (v["date"] or "", (v["type"] or "").startswith("Return")), reverse=True)
    return out


def shop(rows: list[dict]) -> dict:
    """One shop as the map needs it."""
    visits = _visits(rows)
    real = [v for v in visits if is_visit(v["type"])]
    last = (real or visits)[0]
    routine = next((v for v in real if v["type"].startswith("Routine") and v["points"] is not None
                    and not unstated(v["result"], v["points"])), None)
    found = [v for v in real if v["types"] is not None]
    last_found = next((v for v in found if not events.is_clean(v)), found[0] if found else None)
    # Order within one day is uncertain, so only a later date counts as passed.
    passed = [v["date"] for v in real if last_found and events.is_clean(v) and v["date"] > last_found["date"]]
    return {"last": last, "routine": routine, "found": found, "passed_on": max(passed, default=None)}


def newest(rows: list[dict]) -> dict:
    return max(rows, key=lambda r: r.get("inspection_date") or "")


def pack(rows: list[dict]) -> list:
    """Compact row: see RatedRow in src/lib/types.ts. add_groups() appends the last two columns."""
    top = newest(rows)
    place, s = king.Adapter._restaurant(top), shop(rows)
    code = (place["postal_code"] or "")[:5]
    at = points.known(place["address"], code)
    routine, name = s["routine"], title(place["name"], place["also_listed_as"])
    return [place["official_id"], name, place["address"], place["city"], code, *(at or (None, None)),
            place["rating"] or "", routine and routine["points"], routine and routine["date"], s["last"]["date"], s["last"]["result"],
            [[v["date"], v["result"], v["points"], v["types"]] for v in s["found"]], s["passed_on"],
            *kinds.kind_of(place["name"], top.get("classification"), place["address"], code, name)]


def add_groups(shops: list[list], rows: dict[str, list[dict]]) -> list[list]:
    """Append to each shop the place it belongs to, as a position in the returned list or -1, and its name there."""
    permits = []
    for s in shops:
        top = newest(rows[s[0]])
        place = king.Adapter._restaurant(top)
        # Without coordinates the address has to do.
        permits.append({"id": s[0], "spot": (s[5], s[6]) if s[5] is not None else s[2] and (s[2].upper(), s[4]), "name": place["name"],
                        "unit": place["also_listed_as"] or "", "title": s[1], "type": s[14],
                        "mobile": (top.get("classification") or "").upper().startswith("MOBILE")})
    places, member = groups.find(permits)
    for s in shops:
        s.extend(member.get(s[0], (-1, "")))
    return places


EPOCH = date(2000, 1, 1)
TIMES = ("since", "until", "saved_at", "stale", "refresh_failed", "message")


def _day(text: str | None) -> int | None:
    return (date.fromisoformat(text) - EPOCH).days if text else None


def _pick(values: list) -> dict:
    """Few distinct values: list each once and refer to it by position."""
    at = {v: n for n, v in enumerate(sorted(set(values), key=str))}
    return {"values": list(at), "at": [at[v] for v in values]}


def _steps(values: list[float | None]) -> list[int | None]:
    """Neighbors in the list are close on the map, so differences are shorter than coordinates."""
    out, before = [], 0
    for v in values:
        now = None if v is None else round(v * 1e5)
        out.append(None if now is None else now - before)
        before = before if now is None else now
    return out


def columns(shops: list[list]) -> dict:
    """The rows of pack() as columns, which compress to about 60% of the size. src/lib/columns.ts turns them
    back into rows. Sort by address so that neighbors share text and an unchanged list gives the same bytes."""
    if not shops:
        return {"count": 0}
    shops = sorted(shops, key=lambda s: (s[4], s[2] or "", s[1], s[0]))
    ids, names, streets, cities, zips, lats, lngs, signs, taken, routine, last, results, found, passed, types, basis, at, units = map(list, zip(*shops))
    start = commonprefix(ids)
    return {
        "count": len(shops), "prefix": start, "ids": [i[len(start):] for i in ids], "names": names, "streets": streets,
        "cities": _pick(cities), "zips": _pick(zips), "lats": _steps(lats), "lngs": _steps(lngs), "signs": _pick(signs),
        "points": [int(p) if p is not None and p == int(p) else p for p in taken],
        # Usually the routine inspection is the latest one: -1.
        "routine": [-1 if a and a == b else _day(a) for a, b in zip(routine, last)], "last": [_day(d) for d in last],
        "results": _pick(results), "found": [[[_day(d), *rest] for d, *rest in f] for f in found],
        "passed": [_day(d) for d in passed], "types": _pick(types), "basis": _pick(basis), "groups": at, "units": _pick(units),
    }


def split(data: dict, part: str) -> dict:
    """Send the shops apart from when they were fetched. The time changes every hour and the shops rarely do,
    so with their own tag the browser can keep them. Both parts carry the tag to show that they belong together."""
    body = {k: v for k, v in data.items() if k not in TIMES and k != "shops"}
    body["columns"] = columns(data["shops"])
    tag = hashlib.sha256(json.dumps(body, ensure_ascii=False).encode()).hexdigest()[:20]
    return {**body, "tag": tag} if part == "list" else {"tag": tag, **{k: data.get(k) for k in TIMES}}


def title(name: str, unit: str | None) -> str:
    """Stands and departments share a name and an address; the permit's own label tells them apart."""
    if not unit or any(len(run) >= 7 for run in "".join(c if c.isdigit() else " " for c in unit.replace("-", "")).split()):
        return name  # Food trucks put a phone number there.
    a, b = (" ".join("".join(c if c.isalnum() else " " for c in x.upper()).split()) for x in (name, unit))
    if b in a:
        return name
    return unit if b.startswith(a) else f"{name} - {unit}"


def snapshot(county: str, adapter, geocoder, region) -> dict:
    today = today_local()
    since = (today - timedelta(days=DAYS)).isoformat()
    base = {"county": county, "message": None, "since": since, "until": today.isoformat(), "latest_inspection_date": None,
            "later_checked": True, "types_checked": True, "truncated": False, "items": []}
    starts = [today - timedelta(days=n) for n in range(DAYS, -1, -PART_DAYS)]
    parts = [(a, min(a + timedelta(days=PART_DAYS - 1), today)) for a in starts]
    try:
        with ThreadPoolExecutor(4) as pool:
            got = list(pool.map(lambda part: adapter._query(
                {"$select": FIELDS, "$order": "business_id,inspection_serial_num", "$limit": ROWS,
                 "$where": f"inspection_date>='{part[0]}T00:00:00' AND inspection_date<='{part[1]}T23:59:59'"}, "ratings", [], []), parts))
    except SourceError as exc:
        return {**base, "status": "source_unavailable", "message": str(exc), "shops": []}
    by_id: dict[str, list[dict]] = defaultdict(list)
    for r in (row for part in got for row in part):
        if r.get("business_id") and r.get("name") and r.get("inspection_date"):
            by_id[r["business_id"]].append(r)
    shops = [pack(group) for group in by_id.values()]
    missing = [s for s in shops if s[5] is None and points.is_new(s[2], s[4])][:NEW_POINTS]
    if missing and geocoder:
        with ThreadPoolExecutor(4) as pool:
            for s, at in zip(missing, pool.map(lambda s: geocoder.locate(s[2], s[3], region), missing)):
                if at:
                    s[5], s[6] = round(at[0], 5), round(at[1], 5)
    latest = max((s[10] or "" for s in shops), default="") or None
    places = add_groups(shops, by_id)
    return {**base, "status": "ok", "truncated": any(len(part) >= ROWS for part in got), "latest_inspection_date": latest, "places": places, "shops": shops}

