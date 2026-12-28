"""King County, Washington adapter: Seattle, Bellevue, Redmond... (Socrata, dataset r878-4sxa).

ONE ROW PER VIOLATION (an inspection with no violations is one row without violation fields).
Rows are grouped by inspection_serial_num. The county counts PENALTY points: 0 is best. They are
returned as `penalty_points`, never as `score`, which everywhere else means "100 is best".
Details: references/counties/king.md
"""

from __future__ import annotations

import re
from collections import OrderedDict
from datetime import date
from urllib.parse import quote, urlencode

from .. import match
from ..common import (
    RECENT_LIMIT,
    CachedFetcher,
    SourceError,
    clean_text,
    date_value,
    number,
    recent_item,
    response,
    socrata_table,
    today_local,
    warn_same_day,
)

COUNTY = "king"
ID_PREFIX = "king"
DISPLAY_NAME = "King County, Washington (Seattle area)"
CITIES = {
    "MILTON",
    "ALGONA", "AUBURN", "BELLEVUE", "BLACK DIAMOND", "BOTHELL", "BURIEN", "CARNATION", "CLYDE HILL",
    "COVINGTON", "DES MOINES", "DUVALL", "ENUMCLAW", "FALL CITY", "FEDERAL WAY", "HOBART", "HUNTS POINT",
    "ISSAQUAH", "KENMORE", "KENT", "KIRKLAND", "LAKE FOREST PARK", "MAPLE VALLEY", "MEDINA",
    "MERCER ISLAND", "NEWCASTLE", "NORMANDY PARK", "NORTH BEND", "PACIFIC", "PRESTON", "RAVENSDALE",
    "REDMOND", "RENTON", "SAMMAMISH", "SEATAC", "SEATTLE", "SHORELINE", "SKYKOMISH", "SNOQUALMIE",
    "SNOQUALMIE PASS", "TUKWILA", "VASHON", "WHITE CENTER", "WOODINVILLE", "YARROW POINT",
}
DATASET = "r878-4sxa"
BASE_URL = f"https://data.kingcounty.gov/resource/{DATASET}.json"
DATASET_PAGE = f"https://data.kingcounty.gov/d/{DATASET}"
PORTAL_URL = "https://kingcounty.gov/en/dept/dph/health-safety/food-safety/search-restaurant-safety-ratings"
# The county's inspection map at one shop, in the form its own "Sharable Link" button gives. The shop
# is then in the list beside the map, and HISTORY next to it opens its visits. Do not link to that
# window directly (dlg=Inspections-View): opened that way it lists other shops' visits. A permit that
# is not active (about 2 in 100 shops) is not on the map, which then shows the whole county.
MAP_URL = ("https://experience.arcgis.com/experience/d7adc44a99e8406fbf86bdaf0a856136/page/Home-Page"
           "#data_s=where%3AdataSource_4-19cdd730adc-layer-18%3ABusiness_Record_ID%3D%27{id}%27&zoom_to_selection=true")
TABLE_PAGE = f"https://data.kingcounty.gov/Health-Wellness/Food-Establishment-Inspection-Data/{DATASET}"
TABLE_COLUMNS = ("inspection_date", "inspection_result", "inspection_score", "violation_type",
                 "violation_description", "violation_points", "inspection_type", "name")
ROW_LIMIT = 1000
SEARCH_LIMIT = 500
# `recent` lists closures and visits with at least this many RED points. The county publishes no
# such line (it closes at 90 red or 120 in all); 35 is where neighbouring Pierce County reinspects.
HIGH_RED_POINTS = 35
RESULTS = {"SATISFACTORY": "pass", "UNSATISFACTORY": "unsatisfactory"}
BUSINESS_FIELDS = "business_id,name,program_identifier,address,city,zip_code,grade"
CAPABILITIES = {
    "has_score": False,
    "has_penalty_points": True,
    "has_rating": True,
    "has_critical_flag": True,
    "lists_clean_inspections": True,
    "has_inspection_type": True,
    "has_inspector_comments": False,
    "violation_text_truncated": False,
    "history_window": "2021 to present",
    "update_frequency": "every few days",
}
HISTORY_NOTE = (
    "King County counts penalty points: 0 is best and more is worse (`penalty_points` = `red_points` + "
    "`blue_points`); `score` stays null. RED violations are the ones most likely to cause food poisoning. "
    "Unsatisfactory means at least one RED violation was found, about 3 in 10 routine inspections; it is not a yellow "
    "placard. Only `closed_by_inspection` true means the inspection closed the business. `rating` (Excellent / Good / "
    "Okay / Needs To Improve) is the business's current sign, not the result of one visit. Violations are standard "
    "titles only: the inspector's own notes are not published."
)


def literal(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def split_code(text: str | None) -> tuple[str | None, str | None]:
    """'0600 - Adequate handwashing facilities' -> ('0600', 'Adequate handwashing facilities')."""
    m = re.match(r"\s*(\d{4})\s*-\s*(.+)", text or "", re.S)
    return (m[1], " ".join(m[2].split())) if m else (None, text or None)


class Adapter:
    county = COUNTY
    state = "WA"
    capabilities = CAPABILITIES
    id_prefix = ID_PREFIX
    display_name = DISPLAY_NAME
    cities = CITIES
    quadrants = True  # 500 9TH AVE N and 500 9TH AVE S are different places

    def __init__(self, fetcher: CachedFetcher | None = None) -> None:
        self.fetcher = fetcher or CachedFetcher()

    def _query(self, params: dict, label: str, sources: list, warnings: list) -> list[dict]:
        url = f"{BASE_URL}?{urlencode(sorted(params.items()))}"
        payload, source, extra = self.fetcher.get(url, f"{COUNTY}.{label}")
        sources.append(source)
        warnings.extend(extra)
        if not isinstance(payload, list) or any(not isinstance(r, dict) for r in payload):
            raise SourceError(f"{label}: unexpected response shape.")
        return payload

    @staticmethod
    def _restaurant(row: dict) -> dict:
        bid = row.get("business_id")
        if not bid or not row.get("name"):
            raise SourceError("Row is missing its business id or name.")
        name, unit = " ".join(row["name"].split()), " ".join((row.get("program_identifier") or "").split())
        return {
            "restaurant_id": f"{ID_PREFIX}:{bid}",
            "county": COUNTY,
            "official_id": bid,
            "name": name,
            # The permit's own label: a stand in a stadium, a department of a store, a trade name.
            "also_listed_as": unit if unit and match.fold(unit) != match.fold(name) else None,
            "address": " ".join((row.get("address") or "").split()),
            "city": row.get("city") or "",
            "state": "WA",
            "postal_code": row.get("zip_code") or "",
            "latitude": None,
            "longitude": None,
            "rating": row.get("grade") or None,
        }

    @staticmethod
    def _city(city: str) -> str:
        key = " ".join(city.upper().split())
        names = ["SEATAC", "SEA TAC", "SEA-TAC"] if re.sub(r"[ -]", "", key) == "SEATAC" else [key]
        return "(" + " OR ".join(f"contains(upper(city),{literal(n)})" for n in names) + ")"

    @staticmethod
    def _address(address: str) -> list[str]:
        typed = match.street(address, quadrants=True)
        if not typed:  # a house number alone, or a street alone
            words = re.findall(r"[A-Z0-9]+", match.street_part(address).upper())
            return [f"starts_with(upper(address),{literal(words[0])})"] if words and words[0].isdigit() else [
                f"contains(upper(address),{literal(w)})" for w in words if len(w) > 2][:1]
        word = next((w for w in typed.core.split() if len(w) > 1), "")
        return [f"starts_with(upper(address),{literal(typed.number)})"] + (
            [f"contains(upper(address),{literal(word)})"] if word else [])

    # ---------- operations ----------

    def search(self, name: str | None, city: str | None, address: str | None, limit: int) -> dict:
        name = clean_text(name, "name")
        city = clean_text(city, "city")
        address = clean_text(address, "address")
        conditions = [
            f"(contains(upper(name),{literal(t)}) OR contains(upper(program_identifier),{literal(t)}))"
            for t in re.findall(r"[A-Z0-9']+", (name or "").upper()) if t.strip("'")
        ]
        if address:
            conditions += self._address(address)
        if not conditions:
            return response("invalid_argument", message="Give a name, an address, or both.")
        if city:
            conditions.append(self._city(city))
        conditions.append(f"inspection_date<={literal(today_local().isoformat() + 'T23:59:59')}")
        sources: list = []
        warnings: list = []
        try:
            rows = self._query(
                {
                    "$select": f"{BUSINESS_FIELDS},max(inspection_date) as last_inspection",
                    "$where": " AND ".join(conditions),
                    "$group": BUSINESS_FIELDS,
                    "$order": "last_inspection DESC,business_id ASC",
                    "$limit": SEARCH_LIMIT + 1,
                },
                "facilities",
                sources,
                warnings,
            )
            found: "OrderedDict[str, dict]" = OrderedDict()
            for r in rows[:SEARCH_LIMIT]:
                c = self._restaurant(r)
                c["last_inspection_date"] = date_value(r.get("last_inspection"))
                found.setdefault(c["official_id"], c)
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        candidates = list(found.values())
        if len(rows) > SEARCH_LIMIT:
            warnings.append("Too many matching rows; add more name or address words, or a city.")
        if len(candidates) > 1:
            status, message = "ambiguous", "Several matches: confirm the address before fetching history."
        elif candidates:
            status, message = "ok", "Check the address, then pass restaurant_id to `health`."
        else:
            status, message = "not_found", "No match. Try the address only, or fewer name words."
        return response(
            status,
            county=COUNTY,
            candidates=candidates[:limit],
            has_more=len(candidates) > limit or len(rows) > SEARCH_LIMIT,
            message=message,
            sources=sources,
            warnings=warnings,
        )

    @staticmethod
    def _inspection(serial: str, rows: list[dict], complete: bool) -> dict:
        first = rows[0]
        violations = []
        for r in rows:
            code, title = split_code(r.get("violation_description"))
            if not title:
                continue
            color = (r.get("violation_type") or "").strip().upper()
            violations.append({
                "code": code,
                "description": title,
                "critical": {"RED": True, "BLUE": False}.get(color),
                "comment": None,
                "points": number(r.get("violation_points")),
            })
        red = sum(v["points"] or 0 for v in violations if v["critical"])
        blue = sum(v["points"] or 0 for v in violations if v["critical"] is False)
        closed = {"YES": True, "NO": False}.get(str(first.get("inspection_closed_business") or "").strip().upper())
        text = (first.get("inspection_result") or "").strip()
        return {
            "inspection_id": serial or None,
            "date": date_value(first.get("inspection_date")),
            "type": first.get("inspection_type"),
            "placard_code": None,
            "result": "closure" if closed else RESULTS.get(text.upper(), "unknown"),
            "result_text": text or None,
            "closed_by_inspection": closed,
            "score": None,
            "penalty_points": number(first.get("inspection_score")),
            "red_points": red if complete else None,
            "blue_points": blue if complete else None,
            "comment": None,
            "violations": violations,
            "violations_complete": complete,
            "critical_violation_count": sum(1 for v in violations if v["critical"]),
        }

    def health(self, official_id: str, history: int) -> dict:
        if not re.fullmatch(r"[A-Z]{2,5}-PR-\d{1,12}", official_id):
            return response("invalid_argument", message="Use a restaurant_id returned by `search`.")
        sources: list = []
        warnings: list = [HISTORY_NOTE]
        try:
            rows = self._query(
                {
                    "$where": f"business_id={literal(official_id)}",
                    "$order": "inspection_date DESC,inspection_serial_num DESC,violation_type DESC,"
                              "violation_description ASC",
                    "$limit": ROW_LIMIT + 1,
                },
                "inspections",
                sources,
                warnings,
            )
            if not rows:
                return response("not_found", message="No inspections for that business id.",
                                sources=sources, warnings=warnings)
            restaurant = self._restaurant(rows[0])
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        truncated = len(rows) > ROW_LIMIT
        groups: "OrderedDict[tuple, list[dict]]" = OrderedDict()
        for r in rows[:ROW_LIMIT]:
            key = (date_value(r.get("inspection_date")) or "", str(r.get("inspection_serial_num") or ""))
            groups.setdefault(key, []).append(r)
        last = next(reversed(groups))
        today = today_local().isoformat()
        future = [k for k in groups if k[0] > today]
        if future:
            warnings.append(f"Left out {len(future)} inspection(s) dated in the future (data-entry errors): "
                            f"{', '.join(k[0] for k in future)}.")
        keys = [k for k in groups if k not in future]
        inspections = [self._inspection(k[1], groups[k], not (truncated and k == last)) for k in keys[:history]]
        warn_same_day(inspections, warnings, next_day=keys[history][0] if len(keys) > history else None)
        if truncated:
            warnings.append("Row limit reached; the oldest inspections may be missing.")
        return response(
            "partial" if truncated and len(keys) <= history else "ok" if inspections else "no_inspections",
            restaurant=restaurant,
            inspections=inspections,
            has_more_history=len(keys) > history or truncated,
            capabilities=CAPABILITIES,
            portal_url=PORTAL_URL,
            # the county has no page or report per business, so link its map and the published rows
            map_url=MAP_URL.format(id=quote(official_id, safe="")),
            records_url=socrata_table(TABLE_PAGE, TABLE_COLUMNS, official_id),
            sources=sources,
            warnings=warnings,
        )

    def recent(self, since: str, until: str, city: str | None, problems_only: bool) -> dict:
        sources: list = []
        warnings: list = []
        where = (f"inspection_date>={literal(since + 'T00:00:00')} AND "
                 f"inspection_date<={literal(until + 'T23:59:59')}")
        if city:
            where += f" AND {self._city(city)}"
        group = (f"inspection_serial_num,{BUSINESS_FIELDS},inspection_date,inspection_type,inspection_result,"
                 "inspection_score,inspection_closed_business")
        params = {
            "$select": f"{group},sum(case(violation_type='RED',violation_points,true,0)) as red_points",
            "$where": where,
            "$group": group,
            "$order": "inspection_date DESC,inspection_serial_num ASC",
            "$limit": RECENT_LIMIT + 1,
        }
        if problems_only:
            params["$having"] = f"red_points>={HIGH_RED_POINTS} OR inspection_closed_business='Yes'"
        try:
            rows = self._query(params, "recent", sources, warnings)
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        items = []
        for r in rows[:RECENT_LIMIT]:
            if not r.get("business_id") or not r.get("name"):
                continue
            rest = self._restaurant(r)
            seen = self._inspection(str(r.get("inspection_serial_num") or ""), [r], False)
            items.append(recent_item(
                rest, seen["inspection_id"], seen["date"], seen["result"], type=seen["type"],
                result_text=seen["result_text"], closed_by_inspection=seen["closed_by_inspection"],
                penalty_points=seen["penalty_points"], red_points=number(r.get("red_points")),
                rating=rest["rating"]))
        if problems_only and items:
            warnings.append(f"King County has no yellow placard. Listed here: inspections that closed the business, or "
                            f"found {HIGH_RED_POINTS} or more RED penalty points (this tool's cut-off, not the county's).")
        return response("ok", county=COUNTY, items=items, truncated=len(rows) > RECENT_LIMIT,
                        sources=sources, warnings=warnings)

    def coverage(self) -> dict:
        sources: list = []
        warnings: list = []
        out = {
            "county": COUNTY,
            "history_window": CAPABILITIES["history_window"],
            "feed_date": None,
            "earliest_inspection_date": None,
            "latest_inspection_date": None,
            "inspection_count": None,
            "violation_row_count": None,
            "datasets": {"inspections": DATASET_PAGE},
            "portal_url": PORTAL_URL,
            "capabilities": CAPABILITIES,
        }
        today = today_local().isoformat()
        try:
            rows = self._query(
                {"$select": "count(*) as n,count(distinct inspection_serial_num) as i,"
                            "min(inspection_date) as lo,max(inspection_date) as hi",
                 "$where": f"inspection_date<={literal(today + 'T23:59:59')}"},
                "stats",
                sources,
                warnings,
            )
            if not rows:
                raise SourceError("Statistics unavailable.")
            out["violation_row_count"] = int(rows[0].get("n") or 0)
            out["inspection_count"] = int(rows[0].get("i") or 0) or None
            out["earliest_inspection_date"] = date_value(rows[0].get("lo"))
            out["latest_inspection_date"] = date_value(rows[0].get("hi"))
        except (SourceError, ValueError) as exc:
            warnings.append(f"Coverage unavailable: {exc}")
            return response("source_unavailable", sources=sources, warnings=warnings, **out)
        hi = out["latest_inspection_date"]
        if hi and (date.fromisoformat(today) - date.fromisoformat(hi)).days > 30:
            warnings.append(f"Newest inspection is {hi}; the feed may have stopped updating.")
        return response("ok", sources=sources, warnings=warnings, **out)
