"""Santa Clara County adapter (Socrata, data.sccgov.org).

Details and pitfalls: references/counties/santa-clara.md
"""

from __future__ import annotations

import re
from collections import defaultdict
from urllib.parse import urlencode

from ..common import (
    RECENT_LIMIT,
    city_matches,
    recent_item,
    download_pdf,
    address_tokens,
    CachedFetcher,
    SourceError,
    bool_value,
    clean_text,
    date_value,
    number,
    response,
)

COUNTY = "santa_clara"
ID_PREFIX = "scc"
DISPLAY_NAME = "Santa Clara County"
CITIES = {
    "CAMPBELL", "CUPERTINO", "GILROY", "LOS ALTOS", "LOS ALTOS HILLS", "LOS GATOS",
    "MILPITAS", "MONTE SERENO", "MORGAN HILL", "MOUNTAIN VIEW", "PALO ALTO", "SAN JOSE",
    "SANTA CLARA", "SARATOGA", "SUNNYVALE", "STANFORD", "SAN MARTIN", "ALVISO",
}
PORTAL_URL = "https://eservices.sccgov.org/FacilityInspection/Home/Search"
# Official PDF behind each SCCDineOut "Details" icon (checked 2026-12-18).
REPORT_URL = "https://stgencep.sccgov.org/sccdineout/INSPECTIONREPORT_{id}.pdf"
BASE_URL = "https://data.sccgov.org/resource"
DATASETS = {
    "businesses": "vuw7-jmjk",
    "inspections": "2u2d-8jej",
    "violations": "wkaa-4ccv",
    "feed_info": "itys-r3sp",
}
BUSINESS_FIELDS = "business_id,name,address,city,state,postal_code,latitude,longitude"
# "inpsection_id" is the county's real (misspelled) field name in the inspections table.
INSPECTION_FIELDS = "business_id,inpsection_id,date,score,result,description,type,inspection_comment"
VIOLATION_FIELDS = "inspection_id,code,description,critical,violation_comment"
MAX_VIOLATIONS = 1000
RESULTS = {"G": "pass", "Y": "conditional_pass", "R": "closure"}
HISTORY_NOTE = (
    "Historical inspection results, not a verdict on current conditions or operating status. "
    "The county feed covers a rolling two-year window and can lag; confirm on SCCDineOut."
)


def url(dataset: str, params: dict) -> str:
    return f"{BASE_URL}/{DATASETS[dataset]}.json?{urlencode(sorted(params.items()))}"


def literal(value: str) -> str:
    """Quote a SoQL string literal; user text never becomes raw SoQL."""
    return "'" + value.replace("'", "''") + "'"


CAPABILITIES = {
    "has_score": True,
    "has_critical_flag": True,
    "lists_clean_inspections": True,
    "has_inspection_type": True,
    "has_inspector_comments": True,
    "violation_text_truncated": False,
    "history_window": "rolling two years",
    "update_frequency": "daily",
}


class Adapter:
    county = COUNTY
    capabilities = CAPABILITIES
    id_prefix = ID_PREFIX
    display_name = DISPLAY_NAME
    cities = CITIES

    def __init__(self, fetcher: CachedFetcher | None = None) -> None:
        self.fetcher = fetcher or CachedFetcher()

    def _query(self, dataset: str, params: dict, sources: list, warnings: list) -> list[dict]:
        payload, source, extra = self.fetcher.get(url(dataset, params), f"{COUNTY}.{dataset}")
        sources.append(source)
        warnings.extend(extra)
        if not isinstance(payload, list) or any(not isinstance(r, dict) for r in payload):
            raise SourceError(f"{dataset}: unexpected response shape.")
        return payload

    # ---------- normalization ----------

    def _restaurant(self, row: dict) -> dict:
        if not row.get("business_id") or not row.get("name"):
            raise SourceError("Business record is missing its ID or name.")
        bid = str(row["business_id"])
        return {
            "restaurant_id": f"{ID_PREFIX}:{bid}",
            "county": COUNTY,
            "official_id": bid,
            "name": row["name"],
            "address": row.get("address", ""),
            "city": row.get("city", ""),
            "state": row.get("state", ""),
            "postal_code": row.get("postal_code", ""),
            "latitude": number(row.get("latitude")),
            "longitude": number(row.get("longitude")),
        }

    def _inspection(self, row: dict, violations: list[dict] | None, complete: bool) -> dict:
        iid = row.get("inpsection_id") or row.get("inspection_id")
        if not iid:
            raise SourceError("Inspection record is missing its ID.")
        items = None
        if violations is not None:
            items = [
                {
                    "code": v.get("code"),
                    "description": v.get("description"),
                    "critical": bool_value(v.get("critical")),
                    "comment": v.get("violation_comment"),
                }
                for v in violations
            ]
        critical_count = None
        if complete and items is not None and all(v["critical"] is not None for v in items):
            critical_count = sum(v["critical"] is True for v in items)
        score = number(row.get("score"))
        if score is not None and not 0 <= score <= 100:
            score = None
        code = row.get("result")
        return {
            "inspection_id": str(iid),
            "date": date_value(row.get("date")),
            "type": row.get("type"),
            "placard_code": code,
            "result": RESULTS.get(code, "unknown"),
            "score": score,
            "description": row.get("description"),
            "comment": row.get("inspection_comment"),
            "violations": items,
            "violations_complete": complete,
            "critical_violation_count": critical_count,
            "report_url": REPORT_URL.format(id=iid) if re.fullmatch(r"[A-Z0-9]+", str(iid)) else None,
        }

    # ---------- operations ----------

    def search(self, name: str | None, city: str | None, address: str | None, limit: int) -> dict:
        name = clean_text(name, "name")
        city = clean_text(city, "city")
        address = clean_text(address, "address")
        conditions = []
        if name:
            conditions += [f"contains(upper(name),{literal(t.upper())})" for t in name.split()]
        if address:
            conditions += [f"contains(upper(address),{literal(t)})" for t in address_tokens(address)]
        if not conditions:
            return response("invalid_argument", message="Give a name, an address, or both.")
        if city:
            conditions.append(f"upper(city)={literal(city.upper())}")
        sources: list = []
        warnings: list = []
        try:
            rows = self._query(
                "businesses",
                {
                    "$select": BUSINESS_FIELDS,
                    "$where": " AND ".join(conditions),
                    "$order": "name ASC,city ASC,address ASC,business_id ASC",
                    "$limit": limit + 1,
                },
                sources,
                warnings,
            )
            candidates = [self._restaurant(r) for r in rows[:limit]]
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        if len(rows) > 1:
            status, message = "ambiguous", "Several matches: confirm the full address before fetching history."
        elif rows:
            status, message = "ok", "Check the address, then pass restaurant_id to `health`."
        else:
            status, message = "not_found", (
                "No match in the county feed. Try the registered English name, fewer words, "
                "or search by address only. Not finding it does not mean it was never inspected."
            )
        return response(
            status,
            county=COUNTY,
            candidates=candidates,
            has_more=len(rows) > limit,
            message=message,
            sources=sources,
            warnings=warnings,
        )

    def health(self, official_id: str, history: int) -> dict:
        if not re.fullmatch(r"PR\d+", official_id):
            return response("invalid_argument", message="Use a restaurant_id returned by `search`.")
        sources: list = []
        warnings: list = [HISTORY_NOTE]
        restaurant = None
        try:
            rows = self._query(
                "businesses",
                {"$select": BUSINESS_FIELDS, "$where": f"business_id={literal(official_id)}", "$limit": 1},
                sources,
                warnings,
            )
            if not rows:
                return response(
                    "not_found",
                    message="No facility with that ID in the current county feed.",
                    sources=sources,
                    warnings=warnings,
                )
            restaurant = self._restaurant(rows[0])
            insp_rows = self._query(
                "inspections",
                {
                    "$select": INSPECTION_FIELDS,
                    "$where": f"business_id={literal(official_id)}",
                    "$order": "date DESC,inpsection_id DESC",
                    "$limit": history + 1,
                },
                sources,
                warnings,
            )
        except SourceError as exc:
            return response(
                "source_unavailable", restaurant=restaurant, message=str(exc), sources=sources, warnings=warnings
            )
        kept = insp_rows[:history]
        if not kept:
            return response(
                "no_inspections",
                restaurant=restaurant,
                message="No inspections in the public two-year window; this is not a clean bill of health.",
                sources=sources,
                warnings=warnings,
            )
        try:
            ids = [str(r.get("inpsection_id") or r.get("inspection_id")) for r in kept]
            if "None" in ids:
                raise SourceError("Inspection record is missing its ID.")
        except SourceError as exc:
            return response(
                "source_unavailable", restaurant=restaurant, message=str(exc), sources=sources, warnings=warnings
            )

        status, complete = "ok", True
        grouped: dict = defaultdict(list)
        violations_ok = True
        try:
            vrows = self._query(
                "violations",
                {
                    "$select": VIOLATION_FIELDS,
                    "$where": "inspection_id in(" + ",".join(literal(i) for i in ids) + ")",
                    "$order": "inspection_id ASC,code ASC",
                    "$limit": MAX_VIOLATIONS + 1,
                },
                sources,
                warnings,
            )
            if any(not v.get("inspection_id") for v in vrows):
                raise SourceError("Violation rows are missing their inspection IDs.")
            if len(vrows) > MAX_VIOLATIONS:
                status, complete = "partial", False
                warnings.append("Violation rows hit the size limit; details and counts are incomplete.")
            for v in vrows[:MAX_VIOLATIONS]:
                grouped[str(v["inspection_id"])].append(v)
        except SourceError as exc:
            status, complete, violations_ok = "partial", False, False
            warnings.append(f"Violation details unavailable: {exc}")

        inspections = [
            self._inspection(r, grouped[i] if violations_ok else None, complete) for r, i in zip(kept, ids)
        ]
        newest = inspections[0]["date"]
        if newest and sum(date_value(r.get("date")) == newest for r in insp_rows) > 1:
            warnings.append(
                "Several inspections share the newest date and the feed has no time of day, "
                "so their order that day is unknown."
            )
        return response(
            status,
            restaurant=restaurant,
            inspections=inspections,
            has_more_history=len(insp_rows) > history,
            capabilities=CAPABILITIES,
            portal_url=PORTAL_URL,
            sources=sources,
            warnings=warnings,
        )

    def report(self, official_id: str, day: str | None, history: int = 20, pdf_fetch=None) -> dict:
        """Download the official PDF of one inspection (latest, or the one on `day`)."""
        detail = self.health(official_id, history)
        if detail["status"] not in ("ok", "partial"):
            return detail
        inspections = detail["inspections"]
        chosen = [i for i in inspections if i["date"] == day] if day else inspections[:1]
        if not chosen:
            dates = ", ".join(i["date"] or "?" for i in inspections)
            return response("not_found", message=f"No inspection on {day}. Available: {dates}.")
        reports = []
        warnings = list(detail["warnings"])
        cache_dir = self.fetcher.settings.cache_path.parent / "reports"
        for insp in chosen:
            entry = {k: insp[k] for k in ("inspection_id", "date", "type", "result", "score")}
            entry["report_url"] = insp["report_url"]
            try:
                if not insp["report_url"]:
                    raise SourceError("No report link for this inspection.")
                path = download_pdf(
                    insp["report_url"],
                    cache_dir / f"scc_{insp['inspection_id']}.pdf",
                    self.fetcher.settings.timeout,
                    fetch=pdf_fetch,
                )
                entry["pdf_path"] = str(path)
            except SourceError as exc:
                entry["pdf_path"] = None
                warnings.append(f"{insp['date']}: {exc}")
            reports.append(entry)
        ok = any(r["pdf_path"] for r in reports)
        return response(
            "ok" if ok else "source_unavailable",
            restaurant=detail["restaurant"],
            reports=reports,
            message="Read each pdf_path with your file-reading tool, then summarize per references/detailed-report.md."
            if ok else "Could not download the report; link report_url for the user instead.",
            sources=detail["sources"],
            warnings=warnings,
        )

    def recent(self, since: str, until: str, city: str | None, problems_only: bool) -> dict:
        """Inspections dated since..until (YYYY-MM-DD), newest first; Y/R placards only by default."""
        sources: list = []
        warnings: list = []
        where = f"date>={literal(since.replace('-', ''))} AND date<={literal(until.replace('-', ''))}"
        if problems_only:
            where += " AND result in('Y','R')"
        try:
            rows = self._query("inspections", {"$select": INSPECTION_FIELDS, "$where": where,
                                               "$order": "date DESC", "$limit": RECENT_LIMIT + 1},
                               sources, warnings)
            ids = sorted({r["business_id"] for r in rows if r.get("business_id")})
            businesses = {}
            for i in range(0, len(ids), 80):
                chunk = ",".join(literal(b) for b in ids[i:i + 80])
                for b in self._query("businesses", {"$select": BUSINESS_FIELDS,
                                                    "$where": f"business_id in({chunk})", "$limit": 200},
                                     sources, warnings):
                    businesses[b["business_id"]] = b
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        items = []
        for r in rows[:RECENT_LIMIT]:
            b = businesses.get(r.get("business_id"))
            if not b or not city_matches(b.get("city"), city):
                continue
            insp = self._inspection(r, None, False)
            items.append(recent_item(self._restaurant(b), insp["inspection_id"], insp["date"], insp["result"],
                                     placard_code=insp["placard_code"], score=insp["score"], type=insp["type"],
                                     report_url=insp["report_url"]))
        return response("ok", county=COUNTY, items=items, truncated=len(rows) > RECENT_LIMIT,
                        sources=sources, warnings=warnings)

    def coverage(self) -> dict:
        sources: list = []
        warnings: list = []
        out = {
            "county": COUNTY,
            "history_window": "Rolling two years, as published by the county.",
            "feed_date": None,
            "earliest_inspection_date": None,
            "latest_inspection_date": None,
            "inspection_count": None,
            "datasets": {k: f"https://data.sccgov.org/d/{v}" for k, v in DATASETS.items()},
            "portal_url": PORTAL_URL,
            "capabilities": CAPABILITIES,
        }
        failures = 0
        try:
            rows = self._query(
                "feed_info",
                {"$select": "feed_date,feed_version", "$order": "feed_date DESC", "$limit": 1},
                sources,
                warnings,
            )
            out["feed_date"] = date_value(rows[0].get("feed_date")) if rows else None
            if not out["feed_date"]:
                raise SourceError("Feed date unavailable.")
        except SourceError as exc:
            failures += 1
            warnings.append(f"Feed info unavailable: {exc}")
        try:
            rows = self._query(
                "inspections",
                {"$select": "count(*) as n,min(date) as earliest,max(date) as latest"},
                sources,
                warnings,
            )
            if not rows or not str(rows[0].get("n", "")).isdigit():
                raise SourceError("Inspection coverage unavailable.")
            out["inspection_count"] = int(rows[0]["n"])
            out["earliest_inspection_date"] = date_value(rows[0].get("earliest"))
            out["latest_inspection_date"] = date_value(rows[0].get("latest"))
        except SourceError as exc:
            failures += 1
            warnings.append(f"Inspection coverage unavailable: {exc}")
        status = "source_unavailable" if failures == 2 else "partial" if failures else "ok"
        return response(status, sources=sources, warnings=warnings, **out)
