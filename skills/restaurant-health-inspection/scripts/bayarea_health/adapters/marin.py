"""Marin County adapter (Socrata, data.marincounty.gov, dataset 73zb-z5me).

ONE ROW PER VIOLATION (an inspection with no violations is one row with empty violation
fields). Rows are grouped by inspection_id. Each row repeats the inspection's placard,
result, type, inspector and comment. Details: references/counties/marin.md
"""

from __future__ import annotations

import re
from collections import Counter, OrderedDict
from datetime import date
from urllib.parse import urlencode

from ..calcode import classify
from ..common import (
    RECENT_LIMIT,
    recent_item,

    CachedFetcher,
    SourceError,
    address_tokens,
    clean_text,
    date_value,
    number,
    response,
    socrata_table,
    strip_html,
    warn_same_day,
)

COUNTY = "marin"
ID_PREFIX = "marin"
DISPLAY_NAME = "Marin County"
CITIES = {
    "BELVEDERE", "BELVEDERE TIBURON", "BOLINAS", "CORTE MADERA", "DILLON BEACH", "FAIRFAX",
    "FOREST KNOLLS", "GREENBRAE", "INVERNESS", "KENTFIELD", "LAGUNITAS", "LARKSPUR", "MARIN CITY",
    "MARSHALL", "MILL VALLEY", "MUIR BEACH", "NICASIO", "NOVATO", "OLEMA", "POINT REYES STATION",
    "ROSS", "SAN ANSELMO", "SAN GERONIMO", "SAN QUENTIN", "SAN RAFAEL", "SAUSALITO", "STINSON BEACH",
    "TIBURON", "TOMALES", "WOODACRE",
}
DATASET = "73zb-z5me"
BASE_URL = f"https://data.marincounty.gov/resource/{DATASET}.json"
DATASET_PAGE = f"https://data.marincounty.gov/d/{DATASET}"
PORTAL_URL = DATASET_PAGE
TABLE_PAGE = f"https://data.marincounty.gov/Public-Health/Food-Facility-Inspections/{DATASET}"
TABLE_COLUMNS = ("inspection_date", "placard", "violation_description", "violation_code", "is_major_violation",
                 "corrected_on_site", "inspection_type", "business_name")
ROW_LIMIT = 1000
SEARCH_LIMIT = 500
PLACARDS = {"GREEN": "pass", "YELLOW": "conditional_pass", "RED": "closure"}
RESULT_TEXT = {
    "NOVIOL": "No violations found",
    "VIOLMINOR": "Only minor violations found",
    "VIOLFOUND": "Violations found (includes at least one major)",
    "CASE": "Case opened",
}
CAPABILITIES = {
    "has_score": False,
    "has_critical_flag": True,
    "has_inspection_major_flag": True,
    "lists_clean_inspections": True,
    "has_inspection_type": True,
    "has_inspector_comments": True,
    "violation_text_truncated": False,
    "history_window": "2014 to present",
    "update_frequency": "daily",
}
HISTORY_NOTE = (
    "Marin has no score. Each inspection's result says whether a major violation was found "
    "(VIOLFOUND) or only minor ones (VIOLMINOR); violations are marked major only when "
    "is_major_violation is set (otherwise `critical` is null, not 'minor'). Since 2019 most "
    "violations have only a code, no observation text: `description` is then the title of the "
    "standard inspection-form item that code belongs to (`form_item`). "
    "Inspector comments are mostly boilerplate; the full report is available from the county, "
    "(415) 473-6907. Placard GREEN / YELLOW / RED; NA for non-placarded facilities."
)


def unq(value: object) -> object:
    """Newer rows wrap some strings in literal double quotes ('"NOVATO"'); strip them."""
    if isinstance(value, str):
        v = value.strip()
        if len(v) >= 2 and v[0] == v[-1] == '"':
            v = v[1:-1].strip()
        return v
    return value


def clean_row(row: dict) -> dict:
    return {k: unq(v) for k, v in row.items()}


def literal(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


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
        return [clean_row(r) for r in payload]

    @staticmethod
    def _split_address(formatted: str) -> tuple[str, str, str]:
        parts = [p.strip() for p in (formatted or "").split(",")]
        zip_code = (re.findall(r"\d{5}", parts[-1]) or [""])[0] if parts else ""
        return (parts[0] if parts else ""), (parts[1] if len(parts) > 1 else ""), zip_code

    def _restaurant(self, row: dict) -> dict:
        bid = row.get("business_id")
        if not bid or not row.get("business_name"):
            raise SourceError("Row is missing its business id or name.")
        street, city, zip_code = self._split_address(row.get("formatted_address") or "")
        return {
            "restaurant_id": f"{ID_PREFIX}:{bid}",
            "county": COUNTY,
            "official_id": bid,
            "name": row["business_name"],
            "address": street,
            "city": row.get("business_city") or city,
            "state": "CA",
            "postal_code": row.get("business_postal_code") or zip_code,
            "latitude": number((row.get("businessaddress") or {}).get("latitude"))
            if isinstance(row.get("businessaddress"), dict) else None,
            "longitude": number((row.get("businessaddress") or {}).get("longitude"))
            if isinstance(row.get("businessaddress"), dict) else None,
            "license_number": row.get("license_number"),
        }

    # ---------- operations ----------

    def search(self, name: str | None, city: str | None, address: str | None, limit: int) -> dict:
        name = clean_text(name, "name")
        city = clean_text(city, "city")
        address = clean_text(address, "address")
        conditions = []
        if name:
            conditions += [
                f"contains(upper(business_name),{literal(t)})"
                for t in re.findall(r"[A-Z0-9']+", name.upper()) if t not in ("'",)
            ]
        if address:
            conditions += [f"contains(upper(formatted_address),{literal(t)})" for t in address_tokens(address)]
        if not conditions:
            return response("invalid_argument", message="Give a name, an address, or both.")
        if city:
            # some rows store the city wrapped in quotes, so match by substring
            conditions.append(f"contains(upper(business_city),{literal(city.upper())})")
        sources: list = []
        warnings: list = []
        try:
            rows = self._query(
                {
                    "$select": "business_id,business_name,formatted_address,business_city,"
                    "business_postal_code,license_number,max(inspection_date) as last_inspection",
                    "$where": " AND ".join(conditions),
                    "$group": "business_id,business_name,formatted_address,business_city,"
                    "business_postal_code,license_number",
                    "$order": "business_id ASC",
                    "$limit": SEARCH_LIMIT + 1,
                },
                "facilities",
                sources,
                warnings,
            )
            # A business can appear under several names / licenses over the years: newest wins.
            merged: dict = {}
            for r in sorted(rows[:SEARCH_LIMIT], key=lambda r: str(r.get("last_inspection") or "")):
                c = self._restaurant(r)
                c["last_inspection_date"] = date_value(r.get("last_inspection"))
                old = merged.get(c["official_id"])
                names = set(old["other_names"]) | {old["name"]} if old else set()
                c["other_names"] = sorted(names - {c["name"]})
                merged[c["official_id"]] = c
            # Newest first: long-closed businesses at the same name sink to the bottom.
            found = sorted(merged.values(), key=lambda c: c["last_inspection_date"] or "", reverse=True)
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        if len(rows) > SEARCH_LIMIT:
            warnings.append("Too many matching rows; add more name or address words, or a city.")
        if found and len(found) > 1:
            warnings.append(
                "Results include businesses last inspected years ago (likely closed); check "
                "`last_inspection_date`."
            )
        if len(found) > 1:
            status, message = "ambiguous", "Several matches: confirm the address before fetching history."
        elif found:
            status, message = "ok", "Check the address, then pass restaurant_id to `health`."
        else:
            status, message = "not_found", "No match. Try the address only, or fewer name words."
        return response(
            status,
            county=COUNTY,
            candidates=found[:limit],
            has_more=len(found) > limit or len(rows) > SEARCH_LIMIT,
            message=message,
            sources=sources,
            warnings=warnings,
        )

    def health(self, official_id: str, history: int) -> dict:
        if not re.fullmatch(r"\d{1,12}", official_id):
            return response("invalid_argument", message="Use a restaurant_id returned by `search`.")
        sources: list = []
        warnings: list = [HISTORY_NOTE]
        try:
            rows = self._query(
                {
                    "$where": f"business_id={literal(official_id)}",
                    "$order": "inspection_date DESC,inspection_id DESC,violation_id ASC",
                    "$limit": ROW_LIMIT + 1,
                },
                "inspections",
                sources,
                warnings,
            )
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        if not rows:
            return response("not_found", message="No inspections for that business id.",
                            sources=sources, warnings=warnings)
        truncated = len(rows) > ROW_LIMIT
        rows = rows[:ROW_LIMIT]
        restaurant = self._restaurant(rows[0])
        groups: "OrderedDict[tuple, list[dict]]" = OrderedDict()
        for r in rows:
            # The county reuses some inspection numbers for visits on different days.
            groups.setdefault((str(r.get("inspection_id") or ""), str(r.get("inspection_date") or "")), []).append(r)
        times_used = Counter(iid for iid, _ in groups)
        inspections = []
        for key, items in list(groups.items())[:history]:
            first = items[0]
            iid = key[0] or key[1]
            if times_used[key[0]] > 1:
                iid = f"{iid}@{key[1][:16]}"
                warnings.append(f"{key[1][:10]}: the county uses inspection number {key[0] or '(none)'} for more than one "
                                "visit; they are listed separately.")
            placard = (first.get("placard") or "").strip().upper()
            result_code = (first.get("inspection_result") or "").strip().upper()
            violations = [
                {
                    "code": r.get("violation_code"),
                    "description": (classify(r.get("violation_code")) or {}).get("title"),
                    "form_item": classify(r.get("violation_code")),
                    "critical": {"YES": True, "NO": False}.get(str(r.get("is_major_violation") or "").upper()),
                    "comment": strip_html(r.get("violation_description")),
                    "corrected_on_site": {"YES": True, "NO": False}.get(
                        str(r.get("corrected_on_site") or "").strip().upper()),
                    "due": date_value(r.get("correct_by_date")),
                }
                for r in items
                if r.get("violation_id") or r.get("violation_code") or r.get("violation_description")
            ]
            inspections.append({
                "inspection_id": iid,
                "date": date_value(first.get("inspection_date")),
                "type": first.get("inspection_type"),
                "placard_code": placard if placard in PLACARDS else None,
                "result": PLACARDS.get(placard, "unknown"),
                "result_code": result_code or None,
                "major_violation_found": {"VIOLFOUND": True, "VIOLMINOR": False, "NOVIOL": False}.get(result_code),
                "score": None,
                "description": RESULT_TEXT.get(result_code, first.get("inspection_description")),
                "comment": strip_html(first.get("inspector_comments")),
                "inspector": first.get("inspector"),
                "violations": violations,
                "violations_complete": not (truncated and key == list(groups)[-1]),
                "critical_violation_count": sum(1 for v in violations if v["critical"]) if any(
                    v["critical"] is not None for v in violations) else None,
            })
        warn_same_day(inspections, warnings,
                      next_day=date_value(list(groups)[history][1]) if len(groups) > history else None)
        if truncated:
            warnings.append("Row limit reached; the oldest inspections may be missing.")
        return response(
            "partial" if truncated and len(groups) <= history else "ok",
            restaurant=restaurant,
            inspections=inspections,
            has_more_history=len(groups) > history or truncated,
            capabilities=CAPABILITIES,
            portal_url=PORTAL_URL,
            # every row the county published for this business (no public report page exists)
            records_url=socrata_table(TABLE_PAGE, TABLE_COLUMNS, official_id),
            sources=sources,
            warnings=warnings,
        )

    def recent(self, since: str, until: str, city: str | None, problems_only: bool) -> dict:
        sources: list = []
        warnings: list = []
        where = (f"inspection_date>={literal(since + 'T00:00:00')} AND "
                 f"inspection_date<={literal(until + 'T23:59:59')}")
        if problems_only:
            # newer rows wrap values in literal quotes, so match by substring
            where += " AND (contains(upper(placard),'YELLOW') OR contains(upper(placard),'RED'))"
        if city:
            where += f" AND contains(upper(business_city),{literal(city.upper())})"
        group = ("inspection_id,business_id,business_name,formatted_address,business_city,"
                 "business_postal_code,inspection_date,inspection_type,placard,inspection_result")
        try:
            rows = self._query({"$select": group,
                                "$where": where, "$group": group, "$order": "inspection_date DESC",
                                "$limit": RECENT_LIMIT + 1}, "recent", sources, warnings)
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        items = []
        for r in rows[:RECENT_LIMIT]:
            if not r.get("business_id") or not r.get("business_name"):
                continue
            placard = (r.get("placard") or "").strip().upper()
            code = (r.get("inspection_result") or "").strip().upper()
            items.append(recent_item(self._restaurant(r), str(r.get("inspection_id")),
                                     date_value(r.get("inspection_date")), PLACARDS.get(placard, "unknown"),
                                     placard_code=placard or None, type=r.get("inspection_type"),
                                     result_code=code or None,
                                     major_violation_found={"VIOLFOUND": True, "VIOLMINOR": False,
                                                            "NOVIOL": False}.get(code)))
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
        try:
            rows = self._query(
                {"$select": "count(*) as n,count(distinct inspection_id) as i,"
                            "min(inspection_date) as lo,max(inspection_date) as hi"},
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
        if hi and (date.today() - date.fromisoformat(hi)).days > 30:
            warnings.append(f"Newest inspection is {hi}; the feed may have stopped updating.")
        return response("ok", sources=sources, warnings=warnings, **out)
