"""San Mateo County adapter (MyEHS community portal, smcehs.my.site.com).

There is no open-data feed. The county's public "Inspection Report Search" page is a
Salesforce community whose data comes from a public Apex class,
smcehs_InspectionReportSearchHandler, called through the Aura endpoint as a guest
(aura.token=null). The adapter POSTs the same calls the page makes:

  getBlaRecordList{fN, fS, fC, bN, vR}  -> facilities (permit = "BLA")
  getInspectionRecordList{blaId}        -> visits: date, result, inspector comment
  getViolationRecordList{visitRecId}    -> inspector's finding text + code citation
  getFieldReadingRecordList{visitRecId} -> measured temperatures / sanitizer ppm

No score, no major flag (the comment sometimes says "Major"), no inspection type field
(inferred from the comment). Details: references/counties/san-mateo.md
"""

from __future__ import annotations

import json
import re

from ..calcode import ITEMS, RISK_FACTOR_MAX, classify
from ..common import CachedFetcher, recent_item, SourceError, address_tokens, clean_text, date_value, response, strip_html, warn_same_day

COUNTY = "san_mateo"
ID_PREFIX = "smc"
DISPLAY_NAME = "San Mateo County"
CITIES = {
    "ATHERTON", "BELMONT", "BRISBANE", "BURLINGAME", "COLMA", "DALY CITY", "EAST PALO ALTO",
    "EL GRANADA", "FOSTER CITY", "HALF MOON BAY", "HILLSBOROUGH", "MENLO PARK", "MILLBRAE",
    "MONTARA", "MOSS BEACH", "PACIFICA", "PESCADERO", "PORTOLA VALLEY", "REDWOOD CITY",
    "SAN BRUNO", "SAN CARLOS", "SAN MATEO", "SOUTH SAN FRANCISCO", "WOODSIDE",
}
BASE_URL = "https://smcehs.my.site.com"
AURA_URL = f"{BASE_URL}/s/sfsites/aura?r=1&aura.ApexAction.execute=1"
PORTAL_URL = f"{BASE_URL}/s/inspection-report-search"
FACILITY_URL = f"{BASE_URL}/s/inspection-additional-details?applicationId={{id}}&language=en_US"
APEX_CLASS = "smcehs_InspectionReportSearchHandler"
# The framework id only triggers a harmless "page has changes" warning when stale.
AURA_CONTEXT = json.dumps(
    {"mode": "PROD", "fwuid": "x", "app": "siteforce:communityApp", "loaded": {}, "dn": [],
     "globals": {}, "uad": True},
    separators=(",", ":"),
)
RESULTS = {
    "pass": ("pass", "G"),
    "conditional pass": ("conditional_pass", "Y"),
    "failed/closed": ("closure", "R"),
}
SF_ID = re.compile(r"[A-Za-z0-9]{15,18}")
MAX_CANDIDATES_SCANNED = 2000
CAPABILITIES = {
    "has_score": False,
    "has_critical_flag": False,
    "lists_clean_inspections": True,
    "has_inspection_type": False,
    "has_inspector_comments": True,
    "violation_text_truncated": False,
    "has_measurements": True,
    "history_window": "several years on the county portal",
    "update_frequency": "live portal (same data the county website shows)",
}
HISTORY_NOTE = (
    "San Mateo has no score and no major/minor flag (some comments say 'Major'); the inspection "
    "type is inferred from the inspector's comment. A complaint visit may have no placard result "
    "and refer to a separate complaint report that is not public online."
)


def _squash(text: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", text.upper())


def similar_name(query: str | None, name: str) -> bool:
    """True if the county's name looks like the user's, ignoring spaces and punctuation."""
    q, n = _squash(query or ""), _squash(name)
    if not q or not n:
        return False
    if q in n or n in q:
        return True
    words = [_squash(w) for w in re.findall(r"[A-Za-z0-9']+", query or "") if len(w) >= 3]
    # most of the words: both of two, two of three ("Kabul Afghan Restaurant" ~ "KABUL AFGHAN CUISINE")
    return bool(words) and sum(w in n for w in words) * 3 >= len(words) * 2


def form_item(comment: str | None, citation: str | None) -> dict | None:
    """The inspector's '#23' is the standard form item; otherwise classify the cited sections."""
    m = re.match(r"\s*#\s*(\d{1,2})\b", comment or "")
    if m:
        title = next((t for i, t, _ in ITEMS if i == m.group(1)), None)
        if title:
            n = int(m.group(1))
            return {"item": n, "title": title,
                    "category": "risk_factor" if n <= RISK_FACTOR_MAX else "good_retail_practice"}
    return classify(citation)


def infer_type(comment: str | None) -> str | None:
    """Guess the visit type from the comment's first line (later lines carry billing boilerplate
    such as 'reinspections will be billed')."""
    text = (comment or "").split("\n", 1)[0].lower()
    if "complaint" in text:
        return "COMPLAINT"
    if re.search(r"^\W*(a\s+)?(re-?inspection|follow[- ]?up)", text):
        return "REINSPECTION"
    if "critical risk" in text or "critical hazard" in text:
        return "CRITICAL RISK INSPECTION"
    if "routine" in text:
        return "ROUTINE"
    return None


def action(n: int, method: str, params: dict) -> dict:
    return {
        "id": f"{n};a",
        "descriptor": "aura://ApexActionController/ACTION$execute",
        "callingDescriptor": "UNKNOWN",
        "params": {"namespace": "", "classname": APEX_CLASS, "method": method, "params": params,
                   "cacheable": False, "isContinuation": False},
    }


class Adapter:
    county = COUNTY
    capabilities = CAPABILITIES
    id_prefix = ID_PREFIX
    display_name = DISPLAY_NAME
    cities = CITIES

    def __init__(self, fetcher: CachedFetcher | None = None) -> None:
        self.fetcher = fetcher or CachedFetcher()

    def _call(self, calls: list[tuple[str, dict]], label: str, sources: list, warnings: list,
              failures: list | None = None) -> list:
        """Run several Apex calls in one Aura request; return each call's result (list, dict or None).
        With `failures`, a failed call yields None and its position is added there instead of raising."""
        actions = [action(i + 1, m, p) for i, (m, p) in enumerate(calls)]
        form = {
            "message": json.dumps({"actions": actions}, separators=(",", ":")),
            "aura.context": AURA_CONTEXT,
            "aura.pageURI": "/s/inspection-report-search",
            "aura.token": "null",
        }
        key = "aura:" + json.dumps(calls, sort_keys=True, separators=(",", ":"))
        payload, source, extra = self.fetcher.get(AURA_URL, f"{COUNTY}.{label}", form=form, cache_key=key)
        source = {**source, "url": PORTAL_URL}
        sources.append(source)
        warnings.extend(extra)
        if not isinstance(payload, dict) or not isinstance(payload.get("actions"), list):
            raise SourceError(f"{label}: unexpected response from the county portal.")
        by_id = {a.get("id"): a for a in payload["actions"] if isinstance(a, dict)}
        results = []
        for i in range(len(calls)):
            act = by_id.get(f"{i + 1};a")
            if not act or act.get("state") != "SUCCESS":
                if failures is not None:
                    failures.append(i)
                    results.append(None)
                    continue
                err = (act or {}).get("error") or "no result"
                raise SourceError(f"{label}: county portal call failed ({str(err)[:200]}).")
            value = (act.get("returnValue") or {}).get("returnValue")
            results.append(value)
        return results

    def _restaurant(self, row: dict) -> dict:
        rid = row.get("recordId")
        if not rid or not row.get("facilityName"):
            raise SourceError("Facility row is missing its ID or name.")
        parts = [p.strip() for p in (row.get("facilityAddress") or "").split(",")]
        state_zip = (parts[2] if len(parts) > 2 else "").split()
        return {
            "restaurant_id": f"{ID_PREFIX}:{rid}",
            "county": COUNTY,
            "official_id": rid,
            "permit_number": row.get("name"),
            "permit_status": row.get("status"),
            "name": row["facilityName"],
            "address": parts[0] if parts else "",
            "city": parts[1] if len(parts) > 1 else "",
            "state": state_zip[0] if state_zip else "",
            "postal_code": state_zip[1] if len(state_zip) > 1 else "",
            "latitude": None,
            "longitude": None,
            "latest_result": row.get("visitResult"),
            "facility_url": FACILITY_URL.format(id=rid),
        }

    # ---------- operations ----------

    @staticmethod
    def _attempts(name: str | None, city: str | None) -> list[tuple[str, str, str | None]]:
        """Searches to try in order. The portal matches the name as a substring, so a name the
        county spells differently ("Mumu Hotpot" vs "MUMU HOT POT") needs a one-word retry, and a
        postal city that differs from the county's ("Belmont" vs "SAN CARLOS") needs a retry
        without the city."""
        out: list[tuple[str, str, str | None]] = [(name or "", city or "", None)]
        other = f"Not found in {city}; these matches are elsewhere in San Mateo County - check the address."
        if not name:
            return out + [("", "", other)] if city else out
        # A single word still counts when the name has more to it ("ChinoYang 家湘菜").
        words = {w for w in re.findall(r"[A-Za-z0-9']+", name) if len(w) >= 3 and w != name}
        words = sorted(words, key=lambda w: (-len(w), w))[:3]
        for w in words:
            out.append((w, city or "", f"No exact name match; searched for '{w}' instead."))
        if city:
            out.append((name, "", other))
            out += [(w, "", other + f" (searched for '{w}')") for w in words[:2]]
        return out

    def search(self, name: str | None, city: str | None, address: str | None, limit: int) -> dict:
        name = clean_text(name, "name")
        city = clean_text(city, "city")
        address = clean_text(address, "address")
        if not name and not address:
            return response("invalid_argument", message="Give a name, an address, or both.")
        tokens = address_tokens(address) if address else []
        number = tokens[0] if tokens and tokens[0].isdigit() else None
        street_word = next((t for t in tokens if not t.isdigit()), None)
        if address and not number and not name:
            return response("invalid_argument", message="Give the street number, or a name.")
        params = {"fN": name or "", "fS": number or "", "fC": city or "", "bN": "", "vR": ""}
        sources: list = []
        warnings: list = []
        try:
            found: list = []
            loose: tuple[list, str | None] | None = None
            for query, in_city, note in self._attempts(name, city):
                (rows,) = self._call(
                    [("getBlaRecordList", {**params, "fN": query, "fC": in_city})],
                    "facilities", sources, warnings,
                )
                found = []
                for row in (rows if isinstance(rows, list) else [])[:MAX_CANDIDATES_SCANNED]:
                    if row.get("type") not in (None, "BLA") or not row.get("recordId"):
                        continue
                    r = self._restaurant(row)
                    street = r["address"].upper()
                    if number and not re.match(rf"{number}\b", street):
                        continue
                    if street_word and street_word not in re.findall(r"[A-Z0-9]+", street):
                        continue
                    found.append(r)
                if found and name and query != name:
                    # A one-word retry pulls in unrelated places; keep only names that look like the user's.
                    close = [r for r in found if similar_name(name, r["name"])]
                    if not close and loose is None:
                        loose = (found, (note or "") + " None of these names closely match; confirm by address.")
                    found = close
                if found:
                    if note:
                        warnings.append(note)
                    break
            if not found and loose:
                found = loose[0]
                warnings.append(loose[1].strip())
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        # Open permits first; closed ones are former businesses at that address.
        found.sort(key=lambda r: ("CLOSED" in (r["permit_status"] or "").upper(), r["name"], r["address"]))
        if any("CLOSED" in (r["permit_status"] or "").upper() for r in found):
            warnings.append("Some matches have a closed permit (permit_status); they are past businesses.")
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
            sources=sources,
            warnings=warnings,
        )

    def health(self, official_id: str, history: int) -> dict:
        if not SF_ID.fullmatch(official_id):
            return response("invalid_argument", message="Use a restaurant_id returned by `search`.")
        sources: list = []
        warnings: list = [HISTORY_NOTE]
        try:
            facility, visits = self._call(
                [("getFacilityDetailsFromBLA", {"blaId": official_id}),
                 ("getInspectionRecordList", {"blaId": official_id})],
                "visits",
                sources,
                warnings,
            )
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        facility = facility if isinstance(facility, dict) else {}
        visits = visits if isinstance(visits, list) else []
        if not facility and not visits:
            return response("not_found", message="No facility with that ID on the county portal.",
                            sources=sources, warnings=warnings)
        info = facility.get("smcehs_Address__r") or {}
        restaurant = self._restaurant({
            "recordId": official_id,
            "facilityName": info.get("smcehs_Location_Name__c") or "(name not returned)",
            "facilityAddress": info.get("smcehs_Formula_Address__c") or "",
        })
        visits = sorted(
            (v for v in visits if isinstance(v, dict) and v.get("visitId")),
            key=lambda v: str(v.get("visitEndDateTime") or ""),
            reverse=True,
        )
        shown = visits[:history]
        details: list = []
        missing: list = []
        if shown:
            calls = []
            for v in shown:
                calls += [("getViolationRecordList", {"visitRecId": v["visitId"]}),
                          ("getFieldReadingRecordList", {"visitRecId": v["visitId"]})]
            try:
                details = self._call(calls, "violations", sources, warnings, missing)
                if missing:  # keep what arrived; ask once more for the rest
                    again: list = []
                    retried = self._call([calls[i] for i in missing], "violations", sources, warnings, again)
                    for i, value in zip(missing, retried):
                        details[i] = value
                    missing = [missing[i] for i in again]
            except SourceError as exc:
                warnings.append(f"Violation details unavailable: {exc}")
            if details and missing:
                days = sorted({date_value(shown[i // 2].get("visitEndDateTime")) or "?" for i in missing})
                warnings.append(f"The county portal did not return every violation or reading for {', '.join(days)}; "
                                "null there means unavailable, not none.")
        inspections = []
        for i, v in enumerate(shown):
            comment = strip_html(v.get("visitComment"))
            result, code = RESULTS.get(str(v.get("visitResult") or "").strip().lower(), ("unknown", None))
            violations = details[2 * i] if details else None
            readings = details[2 * i + 1] if details else None
            violations = violations if isinstance(violations, list) or violations is None else []
            readings = readings if isinstance(readings, list) or readings is None else []
            inspections.append({
                "inspection_id": v.get("visitName") or v["visitId"],
                "date": date_value(v.get("visitEndDateTime")),
                "type": infer_type(comment),
                "placard_code": code,
                "result": result,
                "result_raw": v.get("visitResult"),
                "score": None,
                "description": None,
                "comment": comment,
                "violations": None if violations is None else [
                    {
                        "code": (re.match(r"\s*#\s*(\d+)", x.get("violationComment") or "") or [None, None])[1],
                        "description": x.get("violationRegCodeCitation"),
                        "critical": None,
                        "comment": strip_html(x.get("violationComment")),
                        "form_item": form_item(x.get("violationComment"), x.get("violationRegCodeCitation")),
                        "corrected_on": date_value(x.get("violationCompliedOnDate")),
                        "due": date_value(x.get("violationComplianceDueDate")),
                    }
                    for x in violations if isinstance(x, dict)
                ],
                "measurements": None if readings is None else [
                    {"item": r.get("frDescription"), "value": r.get("frMeasurment")}
                    for r in readings if isinstance(r, dict) and (r.get("frDescription") or r.get("frMeasurment"))
                ],
                "violations_complete": violations is not None,
                "critical_violation_count": None,
            })
        status = "partial" if shown and (missing or not details) else "ok"
        warn_same_day(inspections, warnings, "check facility_url",
                      date_value(visits[history].get("visitEndDateTime")) if len(visits) > history else None)
        return response(
            status,
            restaurant=restaurant,
            inspections=inspections,
            has_more_history=len(visits) > history,
            capabilities=CAPABILITIES,
            portal_url=PORTAL_URL,
            facility_url=restaurant["facility_url"],
            sources=sources,
            warnings=warnings,
        )

    def recent(self, since: str, until: str, city: str | None, problems_only: bool) -> dict:
        """The portal can't list inspections by date. It can list facilities whose CURRENT result is
        Conditional Pass / Failed-Closed; for those, fetch the visit list (one batched request) and
        keep the ones whose latest visit falls in the window."""
        sources: list = []
        warnings: list = [
            "San Mateo can't list inspections by date: these are facilities whose latest result is "
            "yellow or red, filtered by the date of that latest visit. Green inspections aren't listed."
        ]
        if not problems_only:
            warnings.append("--all-results isn't possible for San Mateo; showing yellow/red only.")
        try:
            lists = self._call([("getBlaRecordList", {"fN": "", "fS": "", "fC": city or "", "bN": "", "vR": vr})
                                for vr in ("Conditional Pass", "Failed/Closed")], "recent", sources, warnings)
            rows = [r for lst in lists if isinstance(lst, list) for r in lst
                    if isinstance(r, dict) and r.get("recordId") and r.get("type") in (None, "BLA")]
            visits = self._call([("getInspectionRecordList", {"blaId": r["recordId"]}) for r in rows],
                                "recent_visits", sources, warnings) if rows else []
        except SourceError as exc:
            return response("source_unavailable", message=str(exc), sources=sources, warnings=warnings)
        items = []
        for row, vlist in zip(rows, visits):
            vlist = sorted((v for v in (vlist or []) if isinstance(v, dict)),
                           key=lambda v: str(v.get("visitEndDateTime") or ""), reverse=True)
            latest = next((v for v in vlist if str(v.get("visitResult") or "").strip()), None)
            day = date_value((latest or {}).get("visitEndDateTime"))
            if not day or not since <= day <= until:
                continue
            raw = str(latest.get("visitResult") or "").strip()
            result, code = RESULTS.get(raw.lower(), ("unknown", None))
            rest = self._restaurant(row)
            comment = strip_html(latest.get("visitComment")) or ""
            items.append(recent_item(rest, latest.get("visitName") or latest.get("visitId"), day, result,
                                     placard_code=code, type=infer_type(comment),
                                     facility_url=rest["facility_url"]))
        items.sort(key=lambda i: i["date"], reverse=True)
        return response("ok", county=COUNTY, items=items, truncated=False, sources=sources, warnings=warnings)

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
            warnings=["San Mateo is queried live from the county portal; there is no feed date."],
        )
