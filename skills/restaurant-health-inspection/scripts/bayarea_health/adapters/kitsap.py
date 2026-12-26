"""Kitsap County, Washington adapter: Bremerton, Silverdale, Bainbridge Island, Port Orchard...

Two public sources. The ArcGIS layer behind the county's food map has one row per establishment
(name, address, coordinates, sign, last score). The history is a plain HTML table per
establishment: date, score (100 is best) and one line naming the visit and its violations.
Details: references/counties/kitsap.md
"""

from __future__ import annotations

import html
import re
from datetime import datetime, timezone
from urllib.parse import urlencode

from .. import match
from ..common import CachedFetcher, SourceError, clean_text, http_get_text, number, response, warn_same_day

COUNTY = "kitsap"
ID_PREFIX = "kitsap"
DISPLAY_NAME = "Kitsap County, Washington (Bremerton, Bainbridge Island)"
CITIES = {
    "BAINBRIDGE ISLAND", "BREMERTON", "BURLEY", "HANSVILLE", "INDIANOLA", "KEYPORT", "KINGSTON", "MANCHESTER",
    "OLALLA", "PORT GAMBLE", "PORT ORCHARD", "POULSBO", "SEABECK", "SILVERDALE", "SUQUAMISH",
}
LAYER = ("https://services3.arcgis.com/rM2bN63KIgsKua6J/arcgis/rest/services/"
         "Emoji_Food_Map_(Public_Map)/FeatureServer/0")
HISTORY_URL = "https://secure.kitsappublichealth.org/FoodProgram/FoodScoreRecords.aspx?EstID="
PORTAL_URL = "https://www.kitsappublichealth.org/fle/foodscores"
FIELDS = "EstID,EstName,Street,Address2,City,Zipcode,Type,LastScore,SafetyCategory"
SEARCH_LIMIT = 500
CLOSURE = "ESTABLISHMENT CLOSURE"
CAPABILITIES = {
    "has_score": True,
    "has_rating": True,
    "has_visit_result": False,
    "has_critical_flag": False,
    "lists_clean_inspections": True,
    "has_inspection_type": True,
    "has_inspector_comments": False,
    "violation_text_truncated": False,
    "history_window": "2024 to present",
    "update_frequency": "live county website; the search layer is refreshed every few days",
}
HISTORY_NOTE = (
    "Kitsap County's score runs to 100 (best) on its own scale: a visit that closed the place can still score about "
    "80, so don't compare it with Santa Clara or read 85 as good. `result` is closure when the county says the visit "
    "closed the establishment and unknown otherwise, because it publishes no pass or fail per visit. Violations are "
    "short standard titles; some name the rule, not the fault (\"PIC certified, code compliant\" means that item was "
    "marked). `rating` is the sign in the window (BEST / GREAT / OKAY / NEEDS IMPROVEMENT / NEW), an average of about "
    "two years of inspections."
)


def literal(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def like(field: str, pattern: str) -> str:
    return f"UPPER({field}) LIKE {literal(pattern)}"


def _text(fragment: str) -> str:
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", fragment)).split())


def parse_history(page: str) -> list[list[str]]:
    """[[date, score, description], ...] as printed, newest first."""
    if "Food Establishment Scores" not in page:
        raise SourceError("Unexpected page from the county website (layout changed?).")
    start = page.find('id="GridViewAppStatus"')
    if start < 0:  # "no inspection scores available at this time"
        return []
    rows = []
    for row in re.findall(r"<tr[^>]*>(.*?)</tr>", page[start:].split("</table>")[0], re.S):
        cells = [_text(c) for c in re.findall(r"<td[^>]*>(.*?)</td>", row, re.S)]
        if len(cells) >= 4 and re.fullmatch(r"\d{2}/\d{2}/\d{4}", cells[0]):
            rows.append([cells[0], cells[1], cells[3]])
    if not rows:
        raise SourceError("The county's score table could not be read (layout changed?).")
    return rows


def read_visit(day: str, score: str, text: str) -> dict:
    """'ROUTINE INSPECTION. ESTABLISHMENT CLOSURE: closed during inspection. Inadequate handwashing.'"""
    parts = [p.strip().rstrip(".") for p in re.split(r"\.\s+(?=[A-Z])", text) if p.strip(". ")]
    kind = parts.pop(0) if parts and re.search(r"INSPECTION", parts[0], re.I) else None
    closed = any(p.upper().startswith(CLOSURE) for p in parts)
    found = [p for p in parts if not p.upper().startswith((CLOSURE, "NO VIOLATIONS PRESENT"))]
    date = f"{day[6:]}-{day[:2]}-{day[3:5]}"
    return {
        "inspection_id": None,
        "date": date,
        "type": kind,
        "placard_code": None,
        "result": "closure" if closed else "unknown",
        "result_text": text or None,
        "closed_by_inspection": closed,
        "score": number(score),
        "comment": None,
        "violations": [{"code": None, "description": p, "critical": None, "comment": None} for p in found],
        "violations_complete": True,
        "critical_violation_count": None,
    }


class Adapter:
    county = COUNTY
    state = "WA"
    capabilities = CAPABILITIES
    id_prefix = ID_PREFIX
    display_name = DISPLAY_NAME
    cities = CITIES
    quadrants = True

    def __init__(self, fetcher: CachedFetcher | None = None, get_page=None) -> None:
        self.fetcher = fetcher or CachedFetcher()
        self.get_page = get_page or (lambda url: http_get_text(url, max(self.fetcher.settings.timeout, 30)))

    def _query(self, where: str, sources: list, warnings: list, limit: int = SEARCH_LIMIT + 1) -> list[dict]:
        url = f"{LAYER}/query?" + urlencode({
            "where": where, "outFields": FIELDS, "outSR": 4326, "orderByFields": "EstName,EstID",
            "resultRecordCount": limit, "f": "json"})
        payload, source, notes = self.fetcher.get(url, f"{COUNTY}.facilities")
        sources.append(source)
        warnings.extend(notes)
        if not isinstance(payload, dict) or not isinstance(payload.get("features"), list):
            raise SourceError("facilities: unexpected response shape.")
        return payload["features"]

    @staticmethod
    def _restaurant(feature: dict) -> dict:
        row, point = feature.get("attributes") or {}, feature.get("geometry") or {}
        est = (row.get("EstID") or "").strip()
        if not est or not row.get("EstName"):
            raise SourceError("Row is missing its establishment id or name.")
        return {
            "restaurant_id": f"{ID_PREFIX}:{est}",
            "county": COUNTY,
            "official_id": est,
            "name": " ".join(row["EstName"].split()),
            "address": " ".join(f"{row.get('Street') or ''} {row.get('Address2') or ''}".split()),
            "city": (row.get("City") or "").strip(),
            "state": "WA",
            "postal_code": (row.get("Zipcode") or "").strip(),
            "latitude": point.get("y"),
            "longitude": point.get("x"),
            "facility_type": row.get("Type") or None,
            "rating": row.get("SafetyCategory") or None,
        }

    # ---------- operations ----------

    def search(self, name: str | None, city: str | None, address: str | None, limit: int) -> dict:
        name, city = clean_text(name, "name"), clean_text(city, "city")
        address = clean_text(address, "address")
        conditions = [like("EstName", f"%{w}%") for w in re.findall(r"[A-Z0-9']+", (name or "").upper()) if w.strip("'")]
        if address:
            typed = match.street(address, quadrants=True)
            if typed:
                conditions.append(like("Street", f"{typed.number}%"))
                word = match.street_word(typed)
            else:
                parts = re.findall(r"[A-Z0-9]+", match.street_part(address).upper())
                if parts and parts[0].isdigit():
                    conditions.append(like("Street", f"{parts[0]}%"))
                word = next((w for w in parts if not w.isdigit() and len(w) > 2), None)
            if word:
                conditions.append(like("Street", f"%{word}%"))
        if not conditions:
            return response("invalid_argument", message="Give a name, an address, or both.")
        if city:
            conditions.append(like("City", f"%{' '.join(re.findall(r'[A-Z]+', city.upper()))}%"))
        sources: list = []
        warnings: list = []
        try:
            rows = self._query(" AND ".join(conditions), sources, warnings)
            candidates = list({c["official_id"]: c for c in map(self._restaurant, rows[:SEARCH_LIMIT])}.values())
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        if len(candidates) > 1:
            status, message = "ambiguous", "Several matches: confirm the address before fetching history."
        elif candidates:
            status, message = "ok", "Check the address, then pass restaurant_id to `health`."
        else:
            status, message = "not_found", "No match. Try the address only, or fewer name words."
        more = len(rows) > SEARCH_LIMIT
        return response(status, county=COUNTY, candidates=candidates[:limit], has_more=len(candidates) > limit or more,
                        message=message, sources=sources, warnings=warnings)

    def health(self, official_id: str, history: int) -> dict:
        if not re.fullmatch(r"[A-Z]{1,5}\d{1,8}", official_id):
            return response("invalid_argument", message="Use a restaurant_id returned by `search`.")
        sources: list = []
        warnings: list = [HISTORY_NOTE]
        url = HISTORY_URL + official_id
        try:
            # The layer pads its ids with spaces, so ask for the start and compare here.
            rows = [self._restaurant(f) for f in self._query(like("EstID", f"{official_id}%"), sources, warnings)]
            restaurant = next((r for r in rows if r["official_id"] == official_id), None)
            if not restaurant:
                return response("not_found", message="No establishment with that id.", sources=sources, warnings=warnings)
            table, source, notes = self.fetcher.get(
                url, f"{COUNTY}.inspections", cache_key=url, loader=lambda: parse_history(self.get_page(url)))
            sources.append(source)
            warnings.extend(notes)
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        visits = sorted((read_visit(*row) for row in table), key=lambda i: i["date"], reverse=True)
        shown = visits[:history]
        warn_same_day(shown, warnings, next_day=visits[history]["date"] if len(visits) > history else None)
        return response(
            "ok" if shown else "no_inspections",
            restaurant=restaurant,
            inspections=shown,
            has_more_history=len(visits) > history,
            capabilities=CAPABILITIES,
            portal_url=PORTAL_URL,
            facility_url=url,
            sources=sources,
            warnings=warnings,
        )

    def coverage(self) -> dict:
        sources: list = []
        warnings: list = ["The feed date is the search layer's; each history is read live from the county website."]
        out = {
            "county": COUNTY,
            "history_window": CAPABILITIES["history_window"],
            "feed_date": None,
            "earliest_inspection_date": None,
            "latest_inspection_date": None,
            "datasets": {"establishments": LAYER},
            "portal_url": PORTAL_URL,
            "capabilities": CAPABILITIES,
        }
        try:
            payload, source, notes = self.fetcher.get(f"{LAYER}?f=json", f"{COUNTY}.layer")
            sources.append(source)
            warnings.extend(notes)
            edited = number(((payload or {}).get("editingInfo") or {}).get("dataLastEditDate"))
            if edited:
                out["feed_date"] = datetime.fromtimestamp(edited / 1000, timezone.utc).date().isoformat()
        except (SourceError, AttributeError) as exc:
            warnings.append(f"Coverage unavailable: {exc}")
            return response("source_unavailable", sources=sources, warnings=warnings, **out)
        return response("ok", sources=sources, warnings=warnings, **out)
