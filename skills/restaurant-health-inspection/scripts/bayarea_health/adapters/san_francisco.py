"""San Francisco adapter (Socrata, data.sf.gov, "Health Inspection Scores (2024-Present)").

One row per inspection. Violations are one free-text field ("codes - description, ...")
that this adapter splits best-effort and also returns raw. Details:
references/counties/san-francisco.md
"""

from __future__ import annotations

import re
from collections import Counter
from urllib.parse import quote, urlencode

from ..calcode import classify
from ..common import (
    RECENT_LIMIT,
    city_matches,
    recent_item,

    CachedFetcher,
    SourceError,
    address_tokens,
    clean_text,
    date_value,
    number,
    response,
    today_local,
    warn_same_day,
)

COUNTY = "san_francisco"
ID_PREFIX = "sf"
DISPLAY_NAME = "San Francisco"
CITIES = {"SAN FRANCISCO", "SF"}
DATASET = "tvy3-wexg"
BASE_URL = f"https://data.sf.gov/resource/{DATASET}.json"
DATASET_PAGE = f"https://data.sf.gov/d/{DATASET}"
PORTAL_URL = "https://inspections.myhealthdepartment.com/san-francisco"
ROW_LIMIT = 500
FUTURE_ROWS = 5
RESULTS = {"PASS": "pass", "CONDITIONAL PASS": "conditional_pass", "CLOSURE": "closure", "CLOSED": "closure"}
INSPECTION_FIELDS = (
    "inspection_date,permit_number,dba,permit_type,street_address,street_address_clean,"
    "inspection_type,facility_rating_status,violation_count,violation_codes,inspection_notes,"
    "suspension_notes,latitude,longitude"
)
CAPABILITIES = {
    "has_score": False,
    "has_critical_flag": False,
    "lists_clean_inspections": True,
    "has_inspection_type": False,
    "has_inspector_comments": False,
    "violation_text_truncated": False,
    "history_window": "2024-01 to present",
    "update_frequency": "data loaded about daily, but since 2025-07 only roughly a quarter of "
    "inspections appear compared with earlier months",
}
HISTORY_NOTE = (
    "San Francisco stopped publishing numeric scores in 2024; the status is Pass / Conditional "
    "Pass / Closure. Since July 2025 the open data contains far fewer inspections per month than "
    "before, so recent inspections may be missing. Violations are free text split best-effort; "
    "`violations_raw` has the original. Confirm on the city portal."
)

# A code: optional prefix (SFHC), digits, optional .n and "(a)" / " (a, b, D)" parts.
# The city also writes "[d-e]", leaves a stray ")" and sometimes forgets the comma between codes.
CODE = r"(?:[A-Z]{2,6}\s+|SF Health Code Section\s+)?\d{2,7}(?:\.\d+)?(?:\s?(?:\([A-Za-z0-9,\s-]{1,20}\)|\[[A-Za-z0-9,\s-]{1,20}\]))*\)?"
VIOLATION_START = re.compile(r"(?:^|,\s*)(?P<codes>" + CODE + r"(?:(?:\s*[,-]\s*|\s+(?=\d{6}))" + CODE + r")*)?\s*-\s+")


def literal(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def split_violations(text: str | None) -> list[dict]:
    """'113996, 114037 - Keep PHF cold..., SFHC 29.31(j) - Unapproved use' -> items."""
    if not text or not text.strip():
        return []
    matches = list(VIOLATION_START.finditer(text))
    if not matches:
        return [{"code": None, "description": text.strip(), "critical": None, "comment": None}]
    items = []
    lead = text[: matches[0].start()].strip(" ,")
    if lead:
        items.append({"code": None, "description": lead, "critical": None, "comment": None})
    for i, m in enumerate(matches):
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        desc = text[m.end() : end].strip().rstrip(",").strip()
        codes = (m.group("codes") or "").strip() or None
        if desc or codes:
            items.append({"code": codes, "description": desc or None, "critical": None, "comment": None,
                          "form_item": classify(codes)})
    return items


class Adapter:
    county = COUNTY
    capabilities = CAPABILITIES
    id_prefix = ID_PREFIX
    display_name = DISPLAY_NAME
    cities = CITIES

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
    def _address(row: dict) -> str:
        return " ".join(str(row.get("street_address_clean") or row.get("street_address") or "").split())

    def _restaurant(self, row: dict) -> dict:
        permit = row.get("permit_number")
        if not permit or not row.get("dba"):
            raise SourceError("Row is missing its permit number or name.")
        return {
            "restaurant_id": f"{ID_PREFIX}:{permit}",
            "county": COUNTY,
            "official_id": permit,
            "name": row["dba"],
            "address": self._address(row),
            "city": "SAN FRANCISCO",
            "state": "CA",
            "postal_code": "",
            "latitude": number(row.get("latitude")),
            "longitude": number(row.get("longitude")),
            "permit_type": row.get("permit_type"),
        }

    def search(self, name: str | None, city: str | None, address: str | None, limit: int) -> dict:
        name = clean_text(name, "name")
        address = clean_text(address, "address")
        conditions = ["permit_number IS NOT NULL"]
        if name:
            conditions += [f"contains(upper(dba),{literal(t.upper())})" for t in name.split()]
        if address:
            conditions += [
                f"contains(upper(street_address_clean),{literal(t)})" for t in address_tokens(address)
            ]
        if len(conditions) == 1:
            return response("invalid_argument", message="Give a name, an address, or both.")
        sources: list = []
        warnings: list = []
        try:
            rows = self._query(
                {
                    "$select": "permit_number,dba,street_address_clean,permit_type,"
                    "max(latitude) as latitude,max(longitude) as longitude,"
                    "max(inspection_date) as last_inspection",
                    "$where": " AND ".join(conditions),
                    "$group": "permit_number,dba,street_address_clean,permit_type",
                    "$order": "permit_number ASC",
                    "$limit": ROW_LIMIT + 1,
                },
                "facilities",
                sources,
                warnings,
            )
            # One permit can come back as several rows (renamed DBA, H25 vs H25R permit type,
            # address spacing). Merge them: newest row wins, other names are listed.
            merged: dict = {}
            for r in sorted(rows[:ROW_LIMIT], key=lambda r: str(r.get("last_inspection") or "")):
                c = self._restaurant(r)
                c["last_inspection_date"] = date_value(r.get("last_inspection"))
                old = merged.get(c["official_id"])
                names = set(old["other_names"]) | {old["name"]} if old else set()
                c["other_names"] = sorted(names - {c["name"]})
                merged[c["official_id"]] = c
            all_candidates = sorted(merged.values(), key=lambda c: (c["name"].upper(), c["address"]))
            candidates = all_candidates[:limit]
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        if len(rows) > ROW_LIMIT:
            warnings.append("Too many matching rows; add more name or address words.")
        if any(c["other_names"] for c in candidates):
            warnings.append(
                "Some permits were registered under other names too (renamed or new owner); "
                "see `other_names`. `health` returns all of a permit's inspections."
            )
        if len(candidates) > 1:
            status, message = "ambiguous", "Several matches: confirm the address before fetching history."
        elif candidates:
            status, message = "ok", "Check the address, then pass restaurant_id to `health`."
        else:
            status, message = "not_found", (
                "No match since 2024. Names are the business's registered DBA, which may be a company "
                "name; try the address only. Recent inspections may be missing from open data."
            )
        return response(
            status,
            county=COUNTY,
            candidates=candidates,
            has_more=len(all_candidates) > limit or len(rows) > ROW_LIMIT,
            message=message,
            sources=sources,
            warnings=warnings,
        )

    def health(self, official_id: str, history: int) -> dict:
        if not re.fullmatch(r"[A-Za-z0-9-]{2,30}", official_id):
            return response("invalid_argument", message="Use a restaurant_id returned by `search`.")
        sources: list = []
        warnings: list = [HISTORY_NOTE]
        try:
            rows = self._query(
                {
                    "$select": INSPECTION_FIELDS,
                    "$where": f"permit_number={literal(official_id)}",
                    "$order": "inspection_date DESC",
                    # a few more, because misdated rows sort first and are taken out below
                    "$limit": history + 1 + FUTURE_ROWS,
                },
                "inspections",
                sources,
                warnings,
            )
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        if not rows:
            return response(
                "not_found",
                message="No inspections for that permit since 2024 in the open data.",
                sources=sources,
                warnings=warnings,
            )
        restaurant = self._restaurant(rows[0])
        # The portal has the official PDF (with MAJ/MIN and inspector observations) but its IDs
        # are not in the open data, so link a prefilled portal search by address instead.
        portal_search_url = f"{PORTAL_URL}/search?searchStr={quote(restaurant['address'])}"
        names = sorted({r.get("dba") for r in rows if r.get("dba")})
        if len(names) > 1:
            warnings.append(f"This permit appears under several names: {', '.join(names)}.")
        today = today_local().isoformat()
        future = [r for r in rows if (date_value(r.get("inspection_date")) or "") > today]
        rows = [r for r in rows if r not in future]
        for r in future:
            warnings.append(
                f"Left out one record ({r.get('facility_rating_status') or 'no result'}) dated "
                f"{date_value(r.get('inspection_date'))}, in the future: a data-entry error, real date unknown."
            )
        if not rows:
            return response("no_inspections", restaurant=restaurant, portal_url=PORTAL_URL,
                            portal_search_url=portal_search_url,
                            message="Only records with impossible future dates; check the city portal.",
                            sources=sources, warnings=warnings)
        inspections, seen = [], Counter()
        for r in rows[:history]:
            day = date_value(r.get("inspection_date"))
            seen[day] += 1
            raw_status = (r.get("facility_rating_status") or "").strip()
            violations = split_violations(r.get("violation_codes"))
            count = number(r.get("violation_count"))
            result = RESULTS.get(raw_status.upper(), "unknown")
            if count is None and not violations and result != "pass":
                # The city never writes 0: a Pass with nothing listed is normal, but a Conditional
                # Pass or Closure with nothing listed is missing its details.
                violations = None
            parsed = len(violations or [])
            inspections.append(
                {
                    # no report number in the open data; "~2" keeps same-day visits apart
                    "inspection_id": f"{official_id}:{day}" + (f"~{seen[day]}" if seen[day] > 1 else ""),
                    "date": day,
                    "type": r.get("inspection_type"),
                    "placard_code": raw_status or None,
                    "result": result,
                    "score": None,
                    "description": r.get("permit_type"),
                    "comment": r.get("inspection_notes") or r.get("suspension_notes"),
                    "violations": violations,
                    "violations_raw": r.get("violation_codes"),
                    "violation_count": int(count) if count is not None else parsed or None,
                    "violations_parsed": parsed,
                    "violations_complete": violations is not None and (count is None or parsed >= count),
                    "critical_violation_count": None,
                }
            )
        short = [i["date"] for i in inspections if (i["violation_count"] or 0) > i["violations_parsed"]]
        if short:
            warnings.append(
                f"{', '.join(short)}: the city counts more violations than could be separated from its text; "
                "read `violations_raw` and don't state a full list."
            )
        warn_same_day(inspections, warnings, "check portal_search_url for the times",
                      date_value(rows[history].get("inspection_date")) if len(rows) > history else None)
        return response(
            "ok",
            restaurant=restaurant,
            inspections=inspections,
            has_more_history=len(rows) > history,
            capabilities=CAPABILITIES,
            portal_url=PORTAL_URL,
            portal_search_url=portal_search_url,
            sources=sources,
            warnings=warnings,
        )

    def recent(self, since: str, until: str, city: str | None, problems_only: bool) -> dict:
        sources: list = []
        warnings: list = [HISTORY_NOTE]
        if not city_matches("SAN FRANCISCO", city) and city.upper() not in CITIES:
            return response("ok", county=COUNTY, items=[], truncated=False, sources=[], warnings=[])
        where = (f"inspection_date>={literal(since + 'T00:00:00')} AND "
                 f"inspection_date<={literal(until + 'T23:59:59')}")
        if problems_only:
            where += " AND upper(facility_rating_status) in('CONDITIONAL PASS','CLOSURE','CLOSED')"
        try:
            rows = self._query({"$select": INSPECTION_FIELDS, "$where": where, "$order": "inspection_date DESC",
                                "$limit": RECENT_LIMIT + 1}, "recent", sources, warnings)
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        items = []
        for r in rows[:RECENT_LIMIT]:
            if not r.get("permit_number") or not r.get("dba"):
                continue
            rest = self._restaurant(r)
            day = date_value(r.get("inspection_date"))
            status = (r.get("facility_rating_status") or "").strip()
            items.append(recent_item(rest, f"{rest['official_id']}:{day}", day,
                                     RESULTS.get(status.upper(), "unknown"), placard_code=status or None,
                                     type=r.get("inspection_type"),
                                     violation_count=number(r.get("violation_count"))))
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
            "datasets": {"inspections": DATASET_PAGE},
            "portal_url": PORTAL_URL,
            "capabilities": CAPABILITIES,
        }
        today = today_local().isoformat()
        try:
            rows = self._query(
                {
                    "$select": "count(*) as n,min(inspection_date) as lo,max(inspection_date) as hi,"
                    "max(data_loaded_at) as loaded",
                    "$where": f"inspection_date <= '{today}T23:59:59'",
                },
                "stats",
                sources,
                warnings,
            )
            if not rows or not str(rows[0].get("n", "")).isdigit():
                raise SourceError("Statistics unavailable.")
            out["inspection_count"] = int(rows[0]["n"])
            out["earliest_inspection_date"] = date_value(rows[0].get("lo"))
            out["latest_inspection_date"] = date_value(rows[0].get("hi"))
            out["feed_date"] = date_value(rows[0].get("loaded"))
        except SourceError as exc:
            warnings.append(f"Coverage unavailable: {exc}")
            return response("source_unavailable", sources=sources, warnings=warnings, **out)
        warnings.append(
            "As checked in Dec 2026, monthly inspection counts dropped from ~800-1,500 before July 2025 to ~200-480 after; "
            "treat recent history as incomplete."
        )
        return response("ok", sources=sources, warnings=warnings, **out)
