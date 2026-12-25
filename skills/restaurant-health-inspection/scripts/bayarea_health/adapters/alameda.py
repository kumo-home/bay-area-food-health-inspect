"""Alameda County adapter (ArcGIS FeatureServer, data.acgov.org).

The layer has ONE ROW PER VIOLATION. This adapter groups rows into inspections
by (Facility_ID, Activity_Date, Service). Inspections without violations are
not in the layer at all. Details: references/counties/alameda.md
"""

from __future__ import annotations

import json
import re
from collections import OrderedDict
from datetime import date, datetime, timezone
from urllib.parse import urlencode

from ..common import (
    recent_item,

    CachedFetcher,
    SourceError,
    address_tokens,
    clean_text,
    date_value,
    number,
    response,
    warn_same_day,
)

COUNTY = "alameda"
ID_PREFIX = "ala"
DISPLAY_NAME = "Alameda County"
# Berkeley runs its own program and is not in this layer.
CITIES = {
    "ALAMEDA", "ALBANY", "CASTRO VALLEY", "DUBLIN", "EMERYVILLE", "FREMONT", "HAYWARD",
    "LIVERMORE", "NEWARK", "OAKLAND", "PIEDMONT", "PLEASANTON", "SAN LEANDRO", "SAN LORENZO",
    "SUNOL", "UNION CITY", "ASHLAND", "CHERRYLAND", "FAIRVIEW",
}
LAYER_URL = (
    "https://services5.arcgis.com/ROBnTHSNjoZ2Wm1P/arcgis/rest/services/"
    "Restaurant_Inspections/FeatureServer/0"
)
# Online results are suspended during the county's software migration (checked 2026-12-17);
# the page says to call Environmental Health at 510-567-6700.
PORTAL_URL = "https://health.alamedacountyca.gov/program/food-safety-program-inspection-results/"
RESULTS = {"G": "pass", "Y": "conditional_pass", "R": "closure"}
SEVERITY = {"closure": 3, "conditional_pass": 2, "pass": 1, "unknown": 0}
FACILITY_FIELDS = "Facility_ID,Facility_Name,Address,City,State,Zip,Latitude,Longitude"
MAX_ROWS = 2000
CAPABILITIES = {
    "has_score": False,
    "has_critical_flag": False,
    "lists_clean_inspections": False,
    "has_inspection_type": False,
    "has_inspector_comments": False,
    "violation_text_truncated": True,
    "history_window": "about two years in the open-data layer (portal shows one year)",
    "update_frequency": "irregular; the layer can lag the portal by months",
}
HISTORY_NOTE = (
    "Alameda's open data lists only inspections that recorded at least one violation, has no "
    "score or major/minor flag, and truncates violation text to about 50 characters. An "
    "inspection with no violations will not appear. Online results are paused during the "
    "county's software migration; for recent results call Environmental Health at 510-567-6700."
)


def like_token(value: str) -> str:
    """Upper-case token safe inside a LIKE '%...%' literal."""
    return re.sub(r"[%_]", "", value.upper()).replace("'", "''")


def epoch_or_date(value: object) -> str | None:
    if isinstance(value, (int, float)):
        return datetime.fromtimestamp(value / 1000, timezone.utc).date().isoformat()
    return date_value(value)


class Adapter:
    county = COUNTY
    capabilities = CAPABILITIES
    id_prefix = ID_PREFIX
    display_name = DISPLAY_NAME
    cities = CITIES

    def __init__(self, fetcher: CachedFetcher | None = None) -> None:
        self.fetcher = fetcher or CachedFetcher()

    def _get(self, path: str, params: dict, label: str, sources: list, warnings: list) -> dict:
        url = f"{LAYER_URL}{path}?{urlencode(sorted({**params, 'f': 'json'}.items()))}"
        payload, source, extra = self.fetcher.get(url, f"{COUNTY}.{label}")
        sources.append(source)
        warnings.extend(extra)
        if not isinstance(payload, dict):
            raise SourceError(f"{label}: unexpected response shape.")
        if "error" in payload:
            raise SourceError(f"{label}: ArcGIS error {payload['error'].get('message', '')}".strip())
        return payload

    def _features(self, params: dict, label: str, sources: list, warnings: list) -> tuple[list[dict], bool]:
        payload = self._get("/query", params, label, sources, warnings)
        feats = payload.get("features")
        if not isinstance(feats, list):
            raise SourceError(f"{label}: response has no features list.")
        rows = [f.get("attributes", {}) for f in feats if isinstance(f, dict)]
        return rows, bool(payload.get("exceededTransferLimit"))

    def _restaurant(self, row: dict) -> dict:
        fid = row.get("Facility_ID")
        if not fid or not row.get("Facility_Name"):
            raise SourceError("Facility row is missing its ID or name.")
        return {
            "restaurant_id": f"{ID_PREFIX}:{fid}",
            "county": COUNTY,
            "official_id": fid,
            "name": row["Facility_Name"],
            "address": row.get("Address") or "",
            "city": row.get("City") or "",
            "state": row.get("State") or "",
            "postal_code": row.get("Zip") or "",
            "latitude": number(row.get("Latitude")),
            "longitude": number(row.get("Longitude")),
        }

    # ---------- operations ----------

    def search(self, name: str | None, city: str | None, address: str | None, limit: int) -> dict:
        name = clean_text(name, "name")
        city = clean_text(city, "city")
        address = clean_text(address, "address")
        conditions = []
        if name:
            conditions += [f"UPPER(Facility_Name) LIKE '%{like_token(t)}%'" for t in name.split() if like_token(t)]
        if address:
            conditions += [f"UPPER(Address) LIKE '%{like_token(t)}%'" for t in address_tokens(address)]
        if not conditions:
            return response("invalid_argument", message="Give a name, an address, or both.")
        if city:
            conditions.append(f"UPPER(City) = '{like_token(city)}'")
        sources: list = []
        warnings: list = []
        try:
            rows, truncated = self._features(
                {
                    "where": " AND ".join(conditions),
                    "outFields": FACILITY_FIELDS,
                    "returnDistinctValues": "true",
                    "returnGeometry": "false",
                    "orderByFields": "Facility_Name,City,Address,Facility_ID",
                    "resultRecordCount": MAX_ROWS,
                },
                "facilities",
                sources,
                warnings,
            )
            seen: "OrderedDict[str, dict]" = OrderedDict()
            for row in rows:
                if row.get("Facility_ID") and row["Facility_ID"] not in seen:
                    seen[row["Facility_ID"]] = self._restaurant(row)
            unique = list(seen.values())
            if truncated:
                warnings.append("Too many matching rows; add a city or address to narrow the search.")
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        if len(unique) > 1:
            status, message = "ambiguous", "Several matches: confirm the full address before fetching history."
        elif unique:
            status, message = "ok", "Check the address, then pass restaurant_id to `health`."
        else:
            status, message = "not_found", (
                "No match. Only facilities with at least one recorded violation in the last ~2 years "
                "are in this layer, so a clean record can also look like 'not found'. Try the "
                "address only, or check the county portal."
            )
        return response(
            status,
            county=COUNTY,
            candidates=unique[:limit],
            has_more=len(unique) > limit or truncated,
            message=message,
            sources=sources,
            warnings=warnings,
        )

    def health(self, official_id: str, history: int) -> dict:
        if not re.fullmatch(r"FA\d+", official_id):
            return response("invalid_argument", message="Use a restaurant_id returned by `search`.")
        sources: list = []
        warnings: list = [HISTORY_NOTE]
        try:
            rows, truncated = self._features(
                {
                    "where": f"Facility_ID = '{official_id}'",
                    "outFields": "*",
                    "returnGeometry": "false",
                    "orderByFields": "Activity_Date DESC,OBJECTID ASC",
                    "resultRecordCount": MAX_ROWS,
                },
                "violations",
                sources,
                warnings,
            )
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        if not rows:
            return response(
                "not_found",
                message="No rows for that facility ID in the open-data layer.",
                sources=sources,
                warnings=warnings,
            )
        restaurant = self._restaurant(rows[0])
        groups: "OrderedDict[tuple, list[dict]]" = OrderedDict()
        for row in rows:
            key = (epoch_or_date(row.get("Activity_Date")), str(row.get("Service") or ""))
            groups.setdefault(key, []).append(row)

        inspections = []
        for (day, service), items in list(groups.items())[:history]:
            codes = {(r.get("Grade") or "").strip().upper() for r in items}
            results = {RESULTS.get(c, "unknown") for c in codes}
            result = max(results, key=SEVERITY.get)
            code = next((c for c in codes if RESULTS.get(c) == result), None) if result != "unknown" else (
                "/".join(sorted(c for c in codes if c)) or None
            )
            if len(codes) > 1:
                warnings.append(f"{day}: rows disagree on the grade ({sorted(codes)}); showing the most severe.")
            inspections.append(
                {
                    "inspection_id": f"{official_id}:{day}:{service}",
                    "date": day,
                    "type": f"service code {service}" if service else None,
                    "placard_code": code,
                    "result": result,
                    "grades": sorted(c for c in codes if c),  # as published, when rows disagree
                    "score": None,
                    "description": None,
                    "comment": None,
                    "violations": [
                        {
                            "code": None,
                            "description": r.get("Violation_Description"),
                            "critical": None,
                            "comment": None,
                        }
                        for r in items
                    ],
                    "violations_complete": not truncated,
                    "critical_violation_count": None,
                }
            )
        status = "partial" if truncated else "ok"
        if truncated:
            warnings.append("Row limit reached; older history may be missing.")
        warn_same_day(inspections, warnings, "call Environmental Health",
                      list(groups)[history][0] if len(groups) > history else None)
        return response(
            status,
            restaurant=restaurant,
            inspections=inspections,
            has_more_history=len(groups) > history,
            capabilities=CAPABILITIES,
            portal_url=PORTAL_URL,
            sources=sources,
            warnings=warnings,
        )

    def recent(self, since: str, until: str, city: str | None, problems_only: bool) -> dict:
        """Alameda's layer has only inspections with violations, one row per violation."""
        sources: list = []
        warnings: list = [HISTORY_NOTE]
        where = f"Activity_Date >= DATE '{since}' AND Activity_Date <= DATE '{until}'"
        if problems_only:
            where += " AND Grade IN ('Y','R')"
        if city:
            where += f" AND UPPER(City) LIKE '%{like_token(city)}%'"
        try:
            rows, truncated = self._features(
                {"where": where, "outFields": FACILITY_FIELDS + ",Activity_Date,Grade,Service",
                 "returnGeometry": "false", "orderByFields": "Activity_Date DESC",
                 "resultRecordCount": MAX_ROWS}, "recent", sources, warnings)
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        seen: "OrderedDict[tuple, dict]" = OrderedDict()
        for r in rows:
            if not r.get("Facility_ID") or not r.get("Facility_Name"):
                continue
            day = epoch_or_date(r.get("Activity_Date"))
            key = (r["Facility_ID"], day, str(r.get("Service") or ""))
            result = RESULTS.get((r.get("Grade") or "").strip().upper(), "unknown")
            prev = seen.get(key)
            if prev is None or SEVERITY[result] > SEVERITY[prev["result"]]:
                seen[key] = recent_item(self._restaurant(r), f"{key[0]}:{day}:{key[2]}", day, result,
                                        placard_code=(r.get("Grade") or "").strip().upper() or None)
        if not rows:
            warnings.append("No rows in that window; the layer's newest inspection was 2026-07-02 when checked.")
        return response("ok", county=COUNTY, items=list(seen.values()), truncated=truncated,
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
            "datasets": {"violations": LAYER_URL},
            "portal_url": PORTAL_URL,
            "capabilities": CAPABILITIES,
        }
        failures = 0
        try:
            meta = self._get("", {}, "layer_info", sources, warnings)
            edited = (meta.get("editingInfo") or {}).get("lastEditDate")
            out["feed_date"] = epoch_or_date(edited) if edited else None
        except SourceError as exc:
            failures += 1
            warnings.append(f"Layer info unavailable: {exc}")
        try:
            stats = json.dumps(
                [
                    {"statisticType": "min", "onStatisticField": "Activity_Date", "outStatisticFieldName": "lo"},
                    {"statisticType": "max", "onStatisticField": "Activity_Date", "outStatisticFieldName": "hi"},
                    {"statisticType": "count", "onStatisticField": "OBJECTID", "outStatisticFieldName": "n"},
                ],
                separators=(",", ":"),
            )
            rows, _ = self._features({"where": "1=1", "outStatistics": stats}, "stats", sources, warnings)
            if not rows:
                raise SourceError("No statistics returned.")
            out["earliest_inspection_date"] = epoch_or_date(rows[0].get("lo"))
            out["latest_inspection_date"] = epoch_or_date(rows[0].get("hi"))
            out["violation_row_count"] = rows[0].get("n")
        except SourceError as exc:
            failures += 1
            warnings.append(f"Date coverage unavailable: {exc}")
        lag = None
        if out["feed_date"] and out["latest_inspection_date"]:
            lag = (date.fromisoformat(out["feed_date"]) - date.fromisoformat(out["latest_inspection_date"])).days
        if lag is not None and lag > 30:
            warnings.append(
                f"The layer was last edited {out['feed_date']} but its newest inspection is "
                f"{out['latest_inspection_date']}; recent inspections are likely missing."
            )
        status = "source_unavailable" if failures == 2 else "partial" if failures else "ok"
        return response(status, sources=sources, warnings=warnings, **out)
