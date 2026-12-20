"""Contra Costa County adapter (Environmental Health "Food Facility Inspection Search").

There is no open-data feed. The county's public search page,
hsdmobile.cchealth.org/ffinspectionsearch, is an ASP.NET WebForms page: GET it, POST the
search form with its hidden state fields, and (when several facilities match) "click" a
row with a __doPostBack target. The details page lists five years of inspections with
each violation's category labelled MAJOR or Minor; one more postback ("show full
reports") adds a public PDF link for every report, including re-inspections.

USE LIMITS (agreed with the user): the site's robots.txt asks robots not to crawl it.
This adapter only does what a person does in a browser for ONE restaurant the user asked
about: 2-4 page requests per lookup, cached for an hour (stale copy for a week). Never
loop it over a list of places, never crawl the result grid.

No score, no inspector text on the web page (the PDF has it: `report`), no per-inspection
placard (only the facility's current one). Details: references/counties/contra-costa.md
"""

from __future__ import annotations

import base64
import binascii
import html
import http.cookiejar
import json
import re
import socket
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPCookieProcessor, Request, build_opener

from ..calcode import classify_title
from ..common import (
    MAX_RESPONSE_BYTES,
    USER_AGENT,
    CachedFetcher,
    SourceError,
    address_tokens,
    clean_text,
    download_pdf,
    response,
)

COUNTY = "contra_costa"
ID_PREFIX = "cc"
DISPLAY_NAME = "Contra Costa County"
CITIES = {
    "ALAMO", "ANTIOCH", "BAY POINT", "BETHEL ISLAND", "BLACKHAWK", "BRENTWOOD", "BYRON",
    "CLAYTON", "CONCORD", "CROCKETT", "DANVILLE", "DIABLO", "DISCOVERY BAY", "EL CERRITO",
    "EL SOBRANTE", "HERCULES", "KENSINGTON", "KNIGHTSEN", "LAFAYETTE", "MARTINEZ", "MORAGA",
    "OAKLEY", "ORINDA", "PACHECO", "PINOLE", "PITTSBURG", "PLEASANT HILL", "PORT COSTA",
    "RICHMOND", "RODEO", "SAN PABLO", "SAN RAMON", "WALNUT CREEK",
}
BASE_URL = "https://hsdmobile.cchealth.org/ffinspectionsearch/"
SEARCH_URL = BASE_URL + "InspectionSearch.aspx?AgencyID=2"
PORTAL_URL = SEARCH_URL
CTL = "ctl00$MainContent$CCCHSDSearchCtl$"
FULL_REPORTS_TARGET = CTL + "CCCHSDFacilityInspectionReportsCtl$ShowFullReportsLBTN"
PLACARDS = {"green": ("pass", "G"), "yellow": ("conditional_pass", "Y"), "red": ("closure", "R")}
MAX_PAGE_BYTES = MAX_RESPONSE_BYTES
SLOW_TIMEOUT = 40.0  # seconds per page; the county server can be slow
CAPABILITIES = {
    "has_score": False,
    "has_critical_flag": True,
    "lists_clean_inspections": True,
    "has_inspection_type": True,
    "has_inspector_comments": False,
    "violation_text_truncated": False,
    "has_measurements": False,
    "has_official_report_pdf": True,
    "history_window": "5 years on the county website",
    "update_frequency": "live county website (on-demand lookups only; see USE LIMITS)",
}
HISTORY_NOTE = (
    "Contra Costa's web page gives each violation's category and MAJOR/Minor, not what the "
    "inspector saw; that text, temperatures and the placard per visit are in each inspection's "
    "official PDF (report_url; `report cc:...` downloads it). Only the facility's current placard "
    "is shown (Green = at most one major violation, Yellow = two or more, Red = closed)."
)


# ---------- HTTP: one cookie-keeping browser-like session per lookup ----------


class Session:
    """GET/POST that keep the ASP.NET session cookie. Returns the page as text."""

    def __init__(self, timeout: float) -> None:
        self.timeout = timeout
        self.opener = build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def open(self, url: str, form: dict | None = None) -> str:
        """The county server is sometimes slow to answer (seen from both the cloud and a home
        Mac), so wait up to SLOW_TIMEOUT and try once more after a timeout."""
        data = urlencode(form).encode() if form is not None else None
        headers = {"User-Agent": USER_AGENT}
        if data is not None:
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        for attempt in (1, 2):
            try:
                with self.opener.open(Request(url, data=data, headers=headers), timeout=self.timeout) as resp:
                    body = resp.read(MAX_PAGE_BYTES + 1)
                break
            except HTTPError as exc:
                raise SourceError(f"County website request failed (HTTP {exc.code}).") from exc
            except (URLError, TimeoutError, OSError) as exc:
                reason = getattr(exc, "reason", exc)
                if attempt == 1 and isinstance(reason, (TimeoutError, socket.timeout)):
                    continue
                raise SourceError(
                    f"County website could not be reached: {reason}. It is sometimes slow; "
                    "try again in a minute, or open portal_url in a browser."
                ) from exc
        if len(body) > MAX_PAGE_BYTES:
            raise SourceError("County website page exceeded the size limit.")
        return body.decode("utf-8", errors="replace")


def hidden_fields(page: str) -> dict:
    return {
        html.unescape(n): html.unescape(v)
        for n, v in re.findall(r'<input type="hidden" name="([^"]+)" id="[^"]*" value="([^"]*)"', page)
    }


def postback(session, page: str, target: str) -> str:
    form = hidden_fields(page)
    if "__VIEWSTATE" not in form:
        raise SourceError("County website page had no form state (layout changed?).")
    form.update({"__EVENTTARGET": target, "__EVENTARGUMENT": ""})
    return session.open(SEARCH_URL, form)


def run_search(session, name: str, city: str, address: str) -> str:
    page = session.open(SEARCH_URL)
    form = hidden_fields(page)
    if "__VIEWSTATE" not in form:
        raise SourceError("County search page had no form state (layout changed?).")
    form.update({
        CTL + "FacilityNameTB": name, CTL + "AddressTB": address, CTL + "CityTB": city,
        CTL + "PostalCodeTB": "", CTL + "LatitudeTB": "0", CTL + "LongitudeTB": "0",
        CTL + "SearchBTN": "Search",
    })
    return session.open(SEARCH_URL, form)


# ---------- parsing ----------


def _text(fragment: str) -> str:
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", fragment)).replace("\xa0", " ").split())


def _date(mdy: str) -> str | None:
    m = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{4})", mdy.strip())
    return f"{m.group(3)}-{int(m.group(1)):02d}-{int(m.group(2)):02d}" if m else None


def placard(title: str | None) -> dict:
    title = html.unescape(title or "").strip()
    result, code = PLACARDS.get(title.split(":")[0].strip().lower(), ("unknown", None))
    return {"result": result, "placard_code": code, "placard_text": title or None}


def page_kind(page: str) -> str:
    if "ResultsGridView" in page:
        return "grid"
    if "CCCHSDFacilityCtl_NameLBL" in page:
        return "details"
    if re.search(r"No facilities were found", page, re.I):
        return "none"
    raise SourceError("Unexpected page from the county website (layout changed?).")


def parse_grid(page: str) -> list[dict]:
    rows = []
    pattern = re.compile(
        r"__doPostBack\(&#39;(?P<target>[^&]*FacilityNameLBTN)&#39;,&#39;&#39;\)\">(?P<name>[^<]*)</a>"
        r".*?AddressLBL_\d+\">(?P<address>[^<]*)</span>\s*<span[^>]*>(?P<city>[^<]*)</span>"
        r"(?P<rest>.*?)</tr>",
        re.S,
    )
    for m in pattern.finditer(page):
        grade = re.search(r'GradeIMG_\d+" title="([^"]*)"', m.group("rest"))
        rows.append({
            "target": m.group("target"),
            "name": _text(m.group("name")),
            "address": _text(m.group("address")).rstrip(","),
            "city": _text(m.group("city")),
            "grade": html.unescape(grade.group(1)) if grade else None,
        })
    return rows


def parse_details(page: str) -> dict:
    name = re.search(r'CCCHSDFacilityCtl_NameLBL"(?: title="([^"]*)")?[^>]*>(.*?)</span>', page, re.S)
    if not name:
        raise SourceError("County details page had no facility name (layout changed?).")
    grade = re.search(r'CCCHSDFacilityCtl_GradeIMG" title="([^"]*)"', page)
    addr = re.search(r'CCCHSDFacilityCtl_AddressHL"[^>]*>(.*?)</a>', page, re.S)
    lines = [_text(x) for x in re.split(r"<br\s*/?>", addr.group(1))] if addr else []
    city_line = lines[1] if len(lines) > 1 else ""
    m = re.match(r"(.*?),\s*([A-Z]{2})\s+(\d{5})", city_line)
    phone = re.search(r'CCCHSDFacilityCtl_PhoneLBL"[^>]*>(.*?)</span>', page, re.S)

    inspections = []
    start = page.find('InspectionsGridView"')
    if start >= 0:
        # The site sends different markup to different browsers (<b> vs style="font-weight"),
        # so split the grid on the date that heads each inspection row.
        section = page[start:]
        heads = list(re.finditer(r"<td valign=\"top\"[^>]*>(?:\s*<[^>]+>)*\s*(\d{1,2}/\d{1,2}/\d{4})\s*<", section))
        for n, head in enumerate(heads):
            block = section[head.end():heads[n + 1].start() if n + 1 < len(heads) else len(section)]
            typ = re.search(r'InspectionsGridView_Label1_\d+"[^>]*>(.*?)</span>', block, re.S)
            desc = re.search(r'FacilityDescriptionLBL_\d+"[^>]*>(.*?)</span>', block, re.S)
            violations = []
            for raw in re.findall(r'ViolationDescriptionLBL_\d+"[^>]*>(.*?)</span>', block, re.S):
                label = _text(raw)
                sev, _, title = label.partition(" - ")
                sev = sev.strip().lower()
                title = title.strip() or label
                violations.append({
                    "code": None,
                    "description": title,
                    "critical": sev.startswith("major") if sev.startswith(("major", "minor")) else None,
                    "comment": None,
                    "form_item": classify_title(title),
                })
            inspections.append({
                "date": _date(head.group(1)),
                "type": _text(typ.group(1)) if typ else None,
                "facility_type": _text(desc.group(1)) if desc else None,
                "violations": violations,
            })

    reports = []
    for href, title, rest in re.findall(
        r'ReportsGridView_DocumentTitleHL_\d+"[^>]*href="([^"]+)"[^>]*>(.*?)</a>(.*?)</tr>', page, re.S
    ):
        title = _text(title)
        program = re.search(r'Label3_\d+" title="([^"]*)"[^>]*>(.*?)</span>', rest, re.S)
        d, _, kind = title.partition(" ")
        reports.append({
            "date": _date(d),
            "title": kind.strip() or title,
            "url": html.unescape(href),
            "program_record": program.group(1) if program else None,
            "program": _text(program.group(2)) if program else None,
        })
    return {
        "facility_id": name.group(1),
        "name": _text(name.group(2)),
        "grade": html.unescape(grade.group(1)) if grade else None,
        "address": lines[0] if lines else "",
        "city": m.group(1).strip() if m else city_line,
        "state": m.group(2) if m else "CA",
        "postal_code": m.group(3) if m else "",
        "phone": _text(phone.group(1)) if phone else None,
        "inspections": inspections,
        "reports": reports,
    }


# ---------- restaurant ids: the site has no stable facility URL, so the id carries the
# exact name / address / city the county shows, and `health` repeats the search. ----------


def encode_id(name: str, address: str, city: str) -> str:
    raw = json.dumps([name, address, city], separators=(",", ":")).encode()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def decode_id(official_id: str) -> tuple[str, str, str] | None:
    try:
        raw = base64.urlsafe_b64decode(official_id + "=" * (-len(official_id) % 4))
        value = json.loads(raw)
    except (binascii.Error, ValueError):
        return None
    if isinstance(value, list) and len(value) == 3 and all(isinstance(v, str) for v in value):
        return value[0], value[1], value[2]
    return None


def _norm(text: str) -> str:
    return " ".join(re.findall(r"[A-Z0-9]+", (text or "").upper()))


class Adapter:
    county = COUNTY
    capabilities = CAPABILITIES
    id_prefix = ID_PREFIX
    display_name = DISPLAY_NAME
    cities = CITIES

    def __init__(self, fetcher: CachedFetcher | None = None, session_factory=None) -> None:
        self.fetcher = fetcher or CachedFetcher()
        self.session_factory = session_factory or (
            lambda: Session(max(self.fetcher.settings.timeout, SLOW_TIMEOUT)))

    def _cached(self, key: str, label: str, loader, sources: list, warnings: list):
        payload, source, extra = self.fetcher.get(SEARCH_URL, f"{COUNTY}.{label}", cache_key=key, loader=loader)
        sources.append(source)
        warnings.extend(extra)
        return payload

    def _restaurant(self, name: str, address: str, city: str, grade: str | None, **extra) -> dict:
        p = placard(grade)
        out = {
            "restaurant_id": f"{ID_PREFIX}:{encode_id(name, address, city)}",
            "county": COUNTY,
            "official_id": encode_id(name, address, city),
            "name": name,
            "address": address,
            "city": city,
            "state": "CA",
            "postal_code": "",
            "latitude": None,
            "longitude": None,
            "latest_result": p["result"],
            "current_placard": p["placard_text"],
        }
        out.update({k: v for k, v in extra.items() if v is not None})
        return out

    # ---------- operations ----------

    def search(self, name: str | None, city: str | None, address: str | None, limit: int) -> dict:
        name = clean_text(name, "name")
        city = clean_text(city, "city")
        address = clean_text(address, "address")
        if not name and not address:
            return response("invalid_argument", message="Give a name, an address, or both.")
        tokens = address_tokens(address) if address else []
        number = tokens[0] if tokens and tokens[0].isdigit() else None
        street_word = next((t for t in tokens if not t.isdigit()), None)
        # The site matches a substring of its own address text, so send only the street
        # number (or street word) and filter on the rest here.
        address_query = number or street_word or ""
        sources: list = []
        warnings: list = []

        def load(q_name: str) -> dict:
            page = run_search(self.session_factory(), q_name, city or "", address_query)
            kind = page_kind(page)
            if kind == "grid":
                return {"kind": kind, "rows": [{k: v for k, v in r.items() if k != "target"}
                                               for r in parse_grid(page)]}
            if kind == "details":
                d = parse_details(page)
                return {"kind": kind, "rows": [{"name": d["name"], "address": d["address"], "city": d["city"],
                                                "grade": d["grade"], "facility_id": d["facility_id"],
                                                "postal_code": d["postal_code"]}]}
            return {"kind": kind, "rows": []}

        def key(q_name: str) -> str:
            return "cc:search:" + json.dumps([q_name.upper(), (city or "").upper(), address_query])

        try:
            result = self._cached(key(name or ""), "search", lambda: load(name or ""), sources, warnings)
            if not result["rows"] and name and len(name.split()) > 1:
                longest = max(re.findall(r"[A-Za-z0-9']+", name), key=len, default="")
                if len(longest) >= 3:
                    result = self._cached(key(longest), "search", lambda: load(longest), sources, warnings)
                    if result["rows"]:
                        warnings.append(f"No exact name match; searched for '{longest}' instead.")
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        found = []
        for row in result["rows"]:
            street = row["address"].upper()
            if number and not re.match(rf"{number}\b", street):
                continue
            if street_word and street_word not in re.findall(r"[A-Z0-9]+", street):
                continue
            found.append(self._restaurant(row["name"], row["address"], row["city"], row.get("grade"),
                                          facility_id=row.get("facility_id"),
                                          postal_code=row.get("postal_code") or None))
        if len(found) > 1:
            status, message = "ambiguous", "Several matches: confirm the full address before fetching history."
        elif found:
            status, message = "ok", "Check the address, then pass restaurant_id to `health`."
        else:
            status, message = "not_found", "No match. Try the street number only, or part of the name."
        return response(
            status,
            county=COUNTY,
            candidates=found[:limit],
            has_more=len(found) > limit,
            message=message,
            portal_url=PORTAL_URL,
            sources=sources,
            warnings=warnings,
        )

    def _load_facility(self, name: str, address: str, city: str) -> dict:
        session = self.session_factory()
        page = run_search(session, name, city, address)
        kind = page_kind(page)
        if kind == "grid":
            want = (_norm(name), _norm(address))
            row = next((r for r in parse_grid(page) if (_norm(r["name"]), _norm(r["address"])) == want), None)
            if row is None:
                return {"found": False}
            page = postback(session, page, row["target"])
        elif kind == "none":
            return {"found": False}
        details = parse_details(page)
        if _norm(details["name"]) != _norm(name):
            return {"found": False}
        if "ShowFullReportsLBTN" in page:
            details = parse_details(postback(session, page, FULL_REPORTS_TARGET))
        return {"found": True, **details}

    def health(self, official_id: str, history: int) -> dict:
        decoded = decode_id(official_id)
        if not decoded:
            return response("invalid_argument", message="Use a restaurant_id returned by `search`.")
        name, address, city = decoded
        sources: list = []
        warnings: list = [HISTORY_NOTE]
        try:
            facility = self._cached(
                "cc:health:" + official_id, "facility",
                lambda: self._load_facility(name, address, city), sources, warnings,
            )
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        if not facility.get("found"):
            return response("not_found", message="That facility is no longer listed on the county website.",
                            portal_url=PORTAL_URL, sources=sources, warnings=warnings)
        reports = facility["reports"]
        programs = sorted({r["program_record"] for r in reports if r.get("program_record")})
        restaurant = self._restaurant(
            name, address, city, facility["grade"],
            facility_id=facility["facility_id"], postal_code=facility["postal_code"] or None,
            phone=facility["phone"], permit_number=", ".join(programs) or None,
        )
        rows = facility["inspections"]
        shown = rows[:history]
        current = placard(facility["grade"])
        inspections = []
        for i, row in enumerate(shown):
            urls = [r["url"] for r in reports if r["date"] == row["date"]]
            majors = sum(1 for v in row["violations"] if v["critical"])
            # The current placard belongs to the newest inspection only.
            result = current if i == 0 else {"result": "unknown", "placard_code": None}
            inspections.append({
                "inspection_id": f"{row['date']}:{row['type']}",
                "date": row["date"],
                "type": row["type"],
                "placard_code": result["placard_code"],
                "result": result["result"],
                "score": None,
                "description": row.get("facility_type"),
                "comment": None,
                "violations": row["violations"],
                "violations_complete": True,
                "critical_violation_count": majors,
                "report_url": urls[0] if urls else None,
                "report_urls": urls,
            })
        listed = {r["date"] for r in rows}
        extra_reports = [r for r in reports if r["date"] not in listed]
        return response(
            "ok",
            restaurant=restaurant,
            inspections=inspections,
            has_more_history=len(rows) > history,
            other_reports=extra_reports,
            capabilities=CAPABILITIES,
            portal_url=PORTAL_URL,
            sources=sources,
            warnings=warnings,
        )

    def report(self, official_id: str, day: str | None, history: int = 20, pdf_fetch=None) -> dict:
        """Download the official PDF(s) of one inspection (latest, or the one on `day`)."""
        detail = self.health(official_id, history)
        if detail["status"] != "ok":
            return detail
        inspections = detail["inspections"]
        chosen = [i for i in inspections if i["date"] == day] if day else inspections[:1]
        if not chosen:
            dates = ", ".join(i["date"] or "?" for i in inspections)
            return response("not_found", message=f"No inspection on {day}. Available: {dates}.")
        reports, warnings = [], list(detail["warnings"])
        cache_dir = self.fetcher.settings.cache_path.parent / "reports"
        for insp in chosen:
            for url in insp["report_urls"] or [None]:
                entry = {k: insp[k] for k in ("inspection_id", "date", "type", "result", "score")}
                entry["report_url"] = url
                try:
                    if not url:
                        raise SourceError("No report link for this inspection.")
                    guid = re.sub(r"[^A-Za-z0-9-]", "", url.rsplit("=", 1)[-1])[:64]
                    path = download_pdf(url, cache_dir / f"cc_{guid}.pdf", self.fetcher.settings.timeout,
                                        fetch=pdf_fetch)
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
            sources=[],
            warnings=["Contra Costa is looked up live, one restaurant at a time; there is no feed date."],
        )
