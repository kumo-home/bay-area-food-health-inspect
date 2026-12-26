"""Snohomish County, Washington adapter: Everett, Lynnwood, Edmonds, Marysville...

The county's public search page (snohomishonline.envisionconnect.com) loads plain JSON. One POST
searches facilities, one GET lists a facility's programs (a supermarket has a deli, a bakery...),
one GET per program returns every visit with the inspector's own text.

Search quirks: at most 50 rows, the street search ignores house numbers, and the addresses have
lost their direction (3411 169th Pl NE is "3411 169TH PL"). Points are penalties: 0 is best.
Details: references/counties/snohomish.md
"""

from __future__ import annotations

import json
import re
from collections import OrderedDict
from urllib.parse import quote

from .. import match
from ..common import (
    CachedFetcher,
    SourceError,
    clean_text,
    date_value,
    http_post_json,
    number,
    response,
    strip_html,
    warn_same_day,
)

COUNTY = "snohomish"
ID_PREFIX = "sno"
DISPLAY_NAME = "Snohomish County, Washington (Everett, Lynnwood)"
CITIES = {
    "BOTHELL",
    "ARLINGTON", "BRIER", "DARRINGTON", "EDMONDS", "EVERETT", "GOLD BAR", "GRANITE FALLS", "INDEX",
    "LAKE STEVENS", "LYNNWOOD", "MARYSVILLE", "MILL CREEK", "MONROE", "MOUNTLAKE TERRACE", "MUKILTEO",
    "SILVANA", "SNOHOMISH", "STANWOOD", "STARTUP", "SULTAN", "TULALIP", "WOODWAY",
}
SITE = "https://snohomishonline.envisionconnect.com"
API = f"{SITE}/api/pressAgentClient"
AGENT = "0c75a5fa-3183-4b7c-b28e-a72200ed49a9"  # the county's "food inspections" page
PORTAL_URL = f"{SITE}/#/pa1/search"
PAGE = 50  # the search never returns more
# A full page is asked again by first letter, so a long street doesn't hide the shop.
LETTERS = ("[0-9A-C]%", "[D-K]%", "[L-O]%", "[P-S]%", "[T-Z]%")
MAX_PROGRAMS = 12
FIRST_BLUE_ITEM = 28  # the county's page prints items 1-27 in red, 28 and up in blue
CAPABILITIES = {
    "has_score": False,
    "has_penalty_points": True,
    "has_visit_result": False,
    "has_critical_flag": True,
    "lists_clean_inspections": True,
    "has_inspection_type": True,
    "has_inspector_comments": True,
    "violation_text_truncated": False,
    "history_window": "about 3 years",
    "update_frequency": "live county website",
}
HISTORY_NOTE = (
    "Snohomish County counts penalty points: 0 is best and more is worse (`penalty_points`); `score` stays null. "
    "It publishes no pass, fail or closure for a visit, so `result` is unknown: describe the points and what the "
    "inspector wrote (`violations[].comment`), and don't say whether the place was closed. `critical` marks the "
    "red items, the ones likely to cause food poisoning. Addresses on the county's site leave out N/S/E/W."
)


def clean_address(text: str | None) -> str:
    """'4615 196TH ST #124 STE' -> '4615 196TH ST #124'; '9605 EVERGREEN WAY E STE' -> '... STE E'."""
    text = " ".join((text or "").split())
    m = re.fullmatch(r"(.*\S)\s+#?(\S+)\s+(?:STE|SUITE|UNIT|APT|BLDG|#)", text, re.I)
    if m and re.fullmatch(r"[A-Z]?-?\d+[A-Z]?(?:-\w+)?|[A-Z]", m[2], re.I):
        return f"{m[1]} #{m[2]}"
    return re.sub(r"\s+(?:STE|SUITE|UNIT|APT|BLDG|#)$", "", text, flags=re.I)


def split_city(text: str | None) -> tuple[str, str]:
    """'LYNNWOOD WA 98036-5591 ' -> ('LYNNWOOD', '98036')."""
    m = re.fullmatch(r"\s*(.*?)\s*\bWA\b\s*(\d{5})?(?:-?\d*)\s*", text or "", re.I)
    return (m[1], m[2] or "") if m else (" ".join((text or "").split()), "")


def words(text: str | None) -> list[str]:
    """Search words without the site's wildcards."""
    return [w for w in re.findall(r"[A-Z0-9']+", (text or "").upper()) if w.strip("'")]


class Adapter:
    county = COUNTY
    state = "WA"
    capabilities = CAPABILITIES
    id_prefix = ID_PREFIX
    display_name = DISPLAY_NAME
    cities = CITIES
    quadrants = True

    def __init__(self, fetcher: CachedFetcher | None = None, post=None) -> None:
        self.fetcher = fetcher or CachedFetcher()
        self.post = post or (lambda url, body: http_post_json(url, body, self.fetcher.settings.timeout))

    def _rows(self, url: str, label: str, sources: list, warnings: list, body: dict | None = None) -> list[dict]:
        extra = {} if body is None else {
            "cache_key": f"{url} {json.dumps(body, sort_keys=True)}", "loader": lambda: self.post(url, body)}
        payload, source, notes = self.fetcher.get(url, f"{COUNTY}.{label}", **extra)
        sources.append(source)
        warnings.extend(notes)
        if not isinstance(payload, list) or any(not isinstance(r, dict) for r in payload):
            raise SourceError(f"{label}: unexpected response shape.")
        return payload

    def _find(self, body: dict, sources: list, warnings: list) -> tuple[list[dict], bool]:
        """(rows, cut off?)."""
        url = f"{API}/searchFacilities?PressAgentOid={AGENT}"
        rows = self._rows(url, "facilities", sources, warnings, body)
        if len(rows) < PAGE or body.get("FacilityName"):
            return rows, len(rows) >= PAGE
        cut = False
        for letters in LETTERS:
            more = self._rows(url, "facilities", sources, warnings, {**body, "FacilityName": letters})
            rows, cut = rows + more, cut or len(more) >= PAGE
        return rows, cut

    @staticmethod
    def _restaurant(row: dict) -> dict:
        fid = row.get("FacilityId")
        if not fid or not row.get("FacilityName"):
            raise SourceError("Row is missing its facility id or name.")
        city, postal = split_city(row.get("CityStateZip"))
        return {
            "restaurant_id": f"{ID_PREFIX}:{fid}",
            "county": COUNTY,
            "official_id": fid,
            "name": " ".join(row["FacilityName"].split()),
            "address": clean_address(row.get("Address")),
            "city": city,
            "state": "WA",
            "postal_code": postal,
            "latitude": None,
            "longitude": None,
        }

    # ---------- operations ----------

    def search(self, name: str | None, city: str | None, address: str | None, limit: int) -> dict:
        name, city = clean_text(name, "name"), clean_text(city, "city")
        address = clean_text(address, "address")
        body: dict = {}
        if words(name):
            body["FacilityName"] = "%" + "%".join(words(name)) + "%"
        typed = match.street(address, quadrants=True) if address else None
        street = match.street_word(typed) if typed else next(
            (w for w in words(match.street_part(address or "")) if not w.isdigit() and len(w) > 2), None)
        if not street and typed and typed.core:  # Avenue D
            street = "%".join(typed.core.split())
        if street:
            body["StreetName"] = f"%{street}%"
        if not body:
            return response("not_found", county=COUNTY, candidates=[], has_more=False,
                            message="Snohomish County can't search by house number alone; give a name or the street.")
        if city:
            body["City"] = " ".join(words(city))
        sources: list = []
        warnings: list = []
        try:
            rows, cut = self._find(body, sources, warnings)
            found: "OrderedDict[str, dict]" = OrderedDict()
            for r in rows:
                c = self._restaurant(r)
                there = match.street(c["address"], quadrants=True)
                # The site can't search a house number: keep that number, and one with a digit more.
                if typed and not (there and there.number.endswith(typed.number)):
                    continue
                found.setdefault(c["official_id"], c)
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        candidates = list(found.values())
        if cut:
            warnings.append("The county's search shows 50 rows at most; add a name, a street or a city.")
        if len(candidates) > 1:
            status, message = "ambiguous", "Several matches: confirm the address before fetching history."
        elif candidates:
            status, message = "ok", "Check the address, then pass restaurant_id to `health`."
        else:
            status, message = "not_found", "No match. Try the address only, or fewer name words."
        return response(status, county=COUNTY, candidates=candidates[:limit], has_more=len(candidates) > limit or cut,
                        message=message, sources=sources, warnings=warnings)

    @staticmethod
    def _inspection(row: dict, program: str | None) -> dict:
        violations = []
        for v in row.get("violations") or []:
            code = str(v.get("violation_code") or "").strip()
            title = re.sub(r"^\d+\s*-\s*", "", " ".join((v.get("violation_description") or "").split()))
            violations.append({
                "code": code or None,
                "description": title or None,
                "critical": int(code) < FIRST_BLUE_ITEM if code.isdigit() else None,
                "comment": strip_html(v.get("v_memo")),
            })
        return {
            "inspection_id": row.get("Oid"),
            "date": date_value(row.get("activity_date")),
            "type": " ".join((row.get("service") or "").split()) or None,
            "program": program,
            "placard_code": None,
            "result": "unknown",
            "score": None,
            "penalty_points": number(row.get("score")),
            "comment": None,
            "violations": violations,
            "violations_complete": True,
            "critical_violation_count": sum(1 for v in violations if v["critical"]),
        }

    def health(self, official_id: str, history: int) -> dict:
        if not re.fullmatch(r"FA\d{1,10}", official_id):
            return response("invalid_argument", message="Use a restaurant_id returned by `search`.")
        sources: list = []
        warnings: list = [HISTORY_NOTE]
        visits: list[dict] = []
        try:
            programs = self._rows(f"{API}/programs?FacilityId={official_id}&PressAgentOid={AGENT}",
                                  "programs", sources, warnings)
            for p in programs[:MAX_PROGRAMS]:
                label = " ".join((p.get("ProgramIdentifier") or "").split()) or None
                rows = self._rows(f"{API}/inspections?PressAgentOid={AGENT}&ProgramId={quote(str(p.get('ProgramId')))}",
                                  "inspections", sources, warnings)
                visits += [self._inspection(r, label) for r in rows]
            who = programs and self._rows(f"{API}/facilityDetail?PressAgentOid={AGENT}"
                                          f"&ProgramId={quote(str(programs[0].get('ProgramId')))}", "facility", sources, warnings)
            restaurant = self._restaurant({**(who[0] if who else {}), "FacilityId": official_id}) if programs else None
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        if not programs:
            return response("not_found", message="No food permit under that facility id.", sources=sources, warnings=warnings)
        cut = len(programs) > MAX_PROGRAMS
        if cut:
            warnings.append(f"Only {MAX_PROGRAMS} of this facility's {len(programs)} departments were read.")
        if len(programs) > 1:
            warnings.append("This facility has several departments, each inspected on its own: `program` says which.")
        visits.sort(key=lambda i: i["date"] or "", reverse=True)
        shown = visits[:history]
        warn_same_day(shown, warnings, next_day=visits[history]["date"] if len(visits) > history else None)
        return response(
            "partial" if cut else "ok" if shown else "no_inspections",
            restaurant=restaurant,
            inspections=shown,
            has_more_history=len(visits) > history or cut,
            capabilities=CAPABILITIES,
            portal_url=PORTAL_URL,
            facility_url=f"{SITE}/#/pa1/programs/{official_id}",
            sources=sources,
            warnings=warnings,
        )

    def coverage(self) -> dict:
        return response(
            "ok",
            county=COUNTY,
            history_window=CAPABILITIES["history_window"],
            feed_date=None,
            earliest_inspection_date=None,
            latest_inspection_date=None,
            datasets={"portal": PORTAL_URL},
            portal_url=PORTAL_URL,
            capabilities=CAPABILITIES,
            warnings=["Snohomish County is looked up live, one facility at a time; there is no feed date."],
        )
