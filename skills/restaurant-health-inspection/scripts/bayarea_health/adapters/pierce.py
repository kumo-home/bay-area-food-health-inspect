"""Pierce County, Washington adapter: Tacoma, Lakewood, Puyallup, Gig Harbor...

Tacoma-Pierce County Health Department uses Accela Citizen Access. The search is an ASP.NET form
(GET it, POST it with its hidden fields; a single hit goes straight to the facility page), the
facility page has a stable address and lists the ten newest visits with their outcome, and every
visit has a public PDF. What the inspector found is only in that PDF: `report pierce:...`.
Points are penalties, 0 is best; the page shows the red ones only. Details: references/counties/pierce.md
"""

from __future__ import annotations

import html
import re
from urllib.parse import urlencode

from .. import match
from ..common import CachedFetcher, SourceError, clean_text, download_pdf, number, response, warn_same_day
from ..forms import Session

COUNTY = "pierce"
ID_PREFIX = "pierce"
DISPLAY_NAME = "Pierce County, Washington (Tacoma, Lakewood)"
CITIES = {
    "AUBURN", "PACIFIC", "ENUMCLAW",
    "ANDERSON ISLAND", "ASHFORD", "BONNEY LAKE", "BUCKLEY", "CARBONADO", "DUPONT", "EATONVILLE", "EDGEWOOD", "ELBE",
    "FIFE", "FIRCREST", "FOX ISLAND", "GIG HARBOR", "GRAHAM", "LAKE TAPPS", "LAKEBAY", "LAKEWOOD", "MILTON", "ORTING",
    "PARKLAND", "PUYALLUP", "ROY", "RUSTON", "SOUTH PRAIRIE", "SPANAWAY", "STEILACOOM", "SUMNER", "TACOMA",
    "UNIVERSITY PLACE", "VAUGHN", "WILKESON",
}
SITE = "https://aca-prod.accela.com/TPCHD"
SEARCH_URL = f"{SITE}/GeneralProperty/PropertyLookUp.aspx?isFoodFacility=Y&TabName=APO"
PORTAL_URL = SEARCH_URL
FORM = "ctl00$PlaceHolderMain$refFoodFacilitySearchForm$"
SEARCH_BUTTON = "ctl00$PlaceHolderMain$btnNewSearch"
MAX_PAGES = 5  # ten rows each
SLOW_TIMEOUT = 60.0  # a facility page takes 2-30 seconds
ID = re.compile(r"PR\d{4,10}|[A-Z]{2,5}\d{4}-\d{3,8}")
CAPABILITIES = {
    "has_score": False,
    "has_penalty_points": True,
    "has_rating": True,
    "has_critical_flag": False,
    "lists_clean_inspections": True,
    "has_inspection_type": True,
    "has_inspector_comments": False,
    "violation_text_truncated": False,
    "has_official_report_pdf": True,
    "history_window": "the 10 newest visits",
    "update_frequency": "live county website",
}
HISTORY_NOTE = (
    "Pierce County's page gives each visit's outcome, not its violations: those, the temperatures and the points are in "
    "the official PDF (`report_url`), so `violations` is null, which does not mean clean. Points are penalties, 0 is "
    "best; the page has one number, the newest visit's red (high-risk) points (`red_points`), so 0 there can still "
    "hide low-risk violations: the total is in the PDF. unsatisfactory = the county required a reinspection; it is "
    "not a yellow placard. `rating` is the county's current grade."
)


def outcome(text: str | None) -> str:
    text = (text or "").upper()
    if "CLOSED" in text:
        return "closure"
    if "REINSPECTION IS REQUIRED" in text:
        return "unsatisfactory"
    return "pass" if text.startswith("MEETS") else "unknown"


def _text(fragment: str | None) -> str:
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", fragment or "")).replace("\xa0", " ").split())


def _date(mdy: str) -> str | None:
    m = re.fullmatch(r"(\d{2})/(\d{2})/(\d{4})", mdy.strip())
    return f"{m[3]}-{m[1]}-{m[2]}" if m else None


def form_fields(page: str) -> dict:
    """What a browser would send back: every hidden and text input with its current value."""
    out = {}
    for tag in re.findall(r"<input[^>]*>", page):
        a = dict(re.findall(r'([\w-]+)="([^"]*)"', tag))
        if a.get("name") and a.get("type", "text") in ("hidden", "text"):
            out[html.unescape(a["name"])] = html.unescape(a.get("value", ""))
    if "__VIEWSTATE" not in out:
        raise SourceError("County search page had no form state (layout changed?).")
    return out


def _place(value: str) -> tuple[str, str, str]:
    """'9205 S Tacoma WAY # 112<br/> Lakewood&nbsp;WA&nbsp;98499<br/> United States' -> street, city, ZIP."""
    lines = [_text(x) for x in re.split(r"<br\s*/?>", value)]
    m = next((m for m in (re.fullmatch(r"(.*?),?\s+WA\s+(\d{5})(?:-?\d*)", x) for x in lines[1:]) if m), None)
    return lines[0], m[1] if m else "", m[2] if m else ""


def parse_grid(page: str) -> list[dict]:
    rows = []
    for block in re.split(r'(?=<a id="[^"]*gdvRefLicenseeList_ctl\d+_lnkBusinessName")', page)[1:]:
        def cell(name: str) -> str:
            m = re.search(rf'gdvRefLicenseeList_ctl\d+_{name}"[^>]*>(.*?)</(?:a|span)>', block, re.S)
            return m[1] if m else ""

        permit = _text(cell("lnkLicenseRefNumber"))
        if not permit:
            continue
        street, city, postal = _place(cell("lblAddress"))
        rows.append({"id": permit, "name": _text(cell("lnkBusinessName")), "program": _text(cell("lblBusiName2")),
                     "address": street, "city": _text(cell("lblCity")) or city,
                     "postal_code": _text(cell("lblZip"))[:5] or postal})
    return rows


def parse_facility(page: str) -> dict:
    def value(name: str) -> str:
        m = re.search(rf'id="ctl00_PlaceHolderMain_{name}"[^>]*>(.*?)</span>', page, re.S)
        return m[1] if m else ""

    permit = _text(value("foodFacilityGeneralInfo_lblLicenseeNumberValue"))
    if not permit:
        raise SourceError("Unexpected facility page from the county website (layout changed?).")
    street, city, postal = _place(value("foodFacilityGeneralInfo_lblAddressValue"))
    visits = []
    for block in re.split(r'(?=id="[^"]*gdvPreviousInspectionList_ctl\d+_lblInspectionDate")', page)[1:]:
        def cell(name: str) -> str:
            m = re.search(rf'gdvPreviousInspectionList_ctl\d+_{name}"[^>]*>(.*?)</span>', block, re.S)
            return _text(m[1]) if m else ""

        visits.append({"date": _date(cell("lblInspectionDate")), "type": cell("lblInspectionTypeText"),
                       "result": cell("lblInspectionResult"), "id": cell("lblInspectionID")})
    listed = re.search(r"Showing\s+\d+-(\d+)\s+of\s+(\d+)(\+?)", page[page.find("gdvPreviousInspectionList"):])
    return {
        "id": permit, "name": _text(value("lblPropertyInfo")), "address": street, "city": city, "postal_code": postal,
        "last_date": _date(_text(value("lblLastInspectionDateValue"))), "points": _text(value("lblScoreValue")),
        "grade": _text(value("lblGradeValue")), "visits": visits,
        "more": bool(listed and (listed[3] or int(listed[2]) > int(listed[1]))),
    }


class Adapter:
    county = COUNTY
    state = "WA"
    capabilities = CAPABILITIES
    id_prefix = ID_PREFIX
    display_name = DISPLAY_NAME
    cities = CITIES
    quadrants = True
    health_workers = 3  # up to 30 seconds a page

    def __init__(self, fetcher: CachedFetcher | None = None, session_factory=None) -> None:
        self.fetcher = fetcher or CachedFetcher()
        # The form only accepts a POST that names the page it came from.
        self.session_factory = session_factory or (lambda: Session(
            max(self.fetcher.settings.timeout, SLOW_TIMEOUT), {"Referer": SEARCH_URL}))

    @staticmethod
    def _detail_url(official_id: str) -> str:
        return f"{SITE}/GeneralProperty/FoodFacilityInspectionDetail.aspx?" + urlencode(
            {"LicenseeNumber": official_id, "LicenseeType": "Food Facility"})

    def _search(self, name: str, address: str, city: str, warnings: list) -> dict:
        session = self.session_factory()
        form = form_fields(session.open(SEARCH_URL))
        form.update({FORM + "txtBusiName": name, FORM + "txtAddress1": address, FORM + "txtCity": city,
                     "__EVENTTARGET": SEARCH_BUTTON, "__EVENTARGUMENT": ""})
        page = session.open(SEARCH_URL, form)
        if "lblLicenseeNumberValue" in page:
            one = parse_facility(page)
            self.fetcher.store(self._detail_url(one["id"]), one, self.fetcher.clock(), warnings)
            return {"rows": [{k: one[k] for k in ("id", "name", "address", "city", "postal_code")}], "more": False}
        rows = parse_grid(page)
        if not rows:
            if "returned no results" not in page:
                raise SourceError("Unexpected page from the county website (layout changed?).")
            return {"rows": [], "more": False}
        for number_ in range(2, MAX_PAGES + 1):
            link = re.search(r"__doPostBack\(&#39;([^&]*gdvRefLicenseeList[^&]*)&#39;,&#39;&#39;\)\"[^>]*>"
                             rf"\s*{number_}\s*</a>", page)
            if not link:
                return {"rows": rows, "more": False}
            page = session.open(SEARCH_URL, {**form_fields(page), "__EVENTTARGET": link[1], "__EVENTARGUMENT": ""})
            more = parse_grid(page)
            if not more:
                raise SourceError("Could not read the next page of search results.")
            rows += more
        return {"rows": rows, "more": bool(re.search(r"Showing\s+\d+-\d+\s+of\s+\d+\+", page))}

    def _cached(self, key: str, url: str, label: str, loader, sources: list, warnings: list):
        payload, source, notes = self.fetcher.get(url, f"{COUNTY}.{label}", cache_key=key, loader=loader)
        sources.append(source)
        warnings.extend(notes)
        return payload

    @staticmethod
    def _restaurant(row: dict, **extra) -> dict:
        return {
            "restaurant_id": f"{ID_PREFIX}:{row['id']}",
            "county": COUNTY,
            "official_id": row["id"],
            "name": row["name"],
            "address": row["address"],
            "city": row["city"],
            "state": "WA",
            "postal_code": row["postal_code"],
            "latitude": None,
            "longitude": None,
            **extra,
        }

    # ---------- operations ----------

    def search(self, name: str | None, city: str | None, address: str | None, limit: int) -> dict:
        name, city = clean_text(name, "name"), clean_text(city, "city")
        address = clean_text(address, "address")
        # % is the form's own wildcard; without it only the start of a name matches.
        parts = [w for w in re.findall(r"[A-Z0-9']+", (name or "").upper()) if w.strip("'")]
        name_query = "%" + "%".join(parts) + "%" if parts else ""
        address_query = ""
        if address:
            typed = match.street(address, quadrants=True)
            if typed:
                word = match.street_word(typed)
                address_query = f"{typed.number} %{word}%" if word else typed.number
            else:
                tokens = re.findall(r"[A-Z0-9]+", match.street_part(address).upper())
                word = next((w for w in tokens if w.isdigit() or len(w) > 2), "")
                address_query = word if word.isdigit() else f"%{word}%" if word else ""
        if not name_query and not address_query:
            return response("invalid_argument", message="Give a name, an address, or both.")
        town = " ".join(re.findall(r"[A-Z]+", (city or "").upper()))
        sources: list = []
        warnings: list = []
        try:
            out = self._cached(f"{SEARCH_URL} {name_query}|{address_query}|{town}", SEARCH_URL, "facilities",
                               lambda: self._search(name_query, address_query, town, warnings), sources, warnings)
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        candidates = list({r["id"]: self._restaurant(r, facility_type=r.get("program") or None) for r in out["rows"]}.values())
        if out["more"]:
            warnings.append("Too many matching facilities; add more name or address words, or a city.")
        if len(candidates) > 1:
            status, message = "ambiguous", "Several matches: confirm the address before fetching history."
        elif candidates:
            status, message = "ok", "Check the address, then pass restaurant_id to `health`."
        else:
            status, message = "not_found", "No match. Try the address only, or fewer name words."
        return response(status, county=COUNTY, candidates=candidates[:limit],
                        has_more=len(candidates) > limit or out["more"], message=message, sources=sources, warnings=warnings)

    def health(self, official_id: str, history: int) -> dict:
        if not ID.fullmatch(official_id):
            return response("invalid_argument", message="Use a restaurant_id returned by `search`.")
        sources: list = []
        warnings: list = [HISTORY_NOTE]
        url = self._detail_url(official_id)
        try:
            page = self._cached(url, url, "inspections", lambda: parse_facility(self.session_factory().open(url)),
                                sources, warnings)
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        # "Scheduled" is a visit whose outcome isn't posted yet.
        visits = [v for v in page["visits"] if v["result"].upper() != "SCHEDULED"]
        pending = [v["date"] or "?" for v in page["visits"] if v not in visits]
        if pending:
            warnings.append(f"The county lists a visit dated {', '.join(pending)} as scheduled, with no outcome posted yet.")
        visits.sort(key=lambda v: v["date"] or "", reverse=True)
        newest = [v for v in visits if v["date"] and v["date"] == page["last_date"]]
        inspections = []
        for v in visits[:history]:
            inspections.append({
                "inspection_id": v["id"] or None,
                "date": v["date"],
                "type": v["type"] or None,
                "placard_code": None,
                "result": outcome(v["result"]),
                "result_text": v["result"] or None,
                "score": None,
                "penalty_points": None,
                # The page has one number, for the newest day; with two visits that day it could be either's,
                # and it prints 0 for a visit that was not scored.
                "red_points": number(page["points"]) if newest == [v] and outcome(v["result"]) != "unknown" else None,
                "comment": None,
                "violations": None,
                "violations_complete": False,
                "critical_violation_count": None,
                "report_url": f"{SITE}/GET_INSP_DOCHandler.ashx?" + urlencode({"AltId": official_id, "InspId": v["id"]})
                if v["id"] else None,
            })
        more = len(visits) > history or page["more"]
        if page["more"] and history > len(visits):
            warnings.append(f"The county's page lists the {len(visits)} newest visits; older ones are on facility_url.")
        warn_same_day(inspections, warnings, next_day=visits[history]["date"] if len(visits) > history else None)
        return response(
            "ok" if inspections else "no_inspections",
            restaurant=self._restaurant(page, rating=page["grade"] or None),
            inspections=inspections,
            has_more_history=more,
            capabilities=CAPABILITIES,
            portal_url=PORTAL_URL,
            facility_url=url,
            sources=sources,
            warnings=warnings,
        )

    def report(self, official_id: str, day: str | None, pdf_fetch=None) -> dict:
        """Download the official PDF(s) of one day: the newest, or `day`."""
        detail = self.health(official_id, 20)
        if detail["status"] != "ok":
            return detail
        visits = detail["inspections"]
        chosen = [i for i in visits if i["date"] == (day or visits[0]["date"])]
        if not chosen:
            return response("not_found", message=f"No inspection on {day}. Available: "
                            f"{', '.join(i['date'] or '?' for i in visits)}.")
        reports, warnings = [], list(detail["warnings"])
        folder = self.fetcher.settings.cache_path.parent / "reports"
        for i in chosen:
            entry = {k: i[k] for k in ("inspection_id", "date", "type", "result", "result_text", "red_points", "report_url")}
            entry["pdf_path"] = None
            try:
                if not i["report_url"]:
                    raise SourceError("No report link for this inspection.")
                name = re.sub(r"[^A-Za-z0-9-]", "", f"{official_id}-{i['inspection_id']}")
                entry["pdf_path"] = str(download_pdf(i["report_url"], folder / f"pierce_{name}.pdf",
                                                     max(self.fetcher.settings.timeout, 30), fetch=pdf_fetch))
            except SourceError as exc:
                warnings.append(f"{i['date']}: {exc}")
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
            warnings=["Pierce County is looked up live, one facility at a time; there is no feed date."],
        )
